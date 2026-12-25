//! Writing the page to a PDF file through the system's own printing, which splits it into sheets of the user's paper
//! size. The page prepares a print version of the document first (`src/export.ts`); its print styles hide the rest.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvTimeoutError, Sender};
use std::sync::Mutex;
use std::time::Duration;

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObject, ProtocolObject};
use objc2::{define_class, msg_send, sel, AnyThread, DefinedClass};
use objc2_app_kit::{NSPrintInfo, NSPrintJobSavingURL, NSPrintOperation, NSPrintSaveJob, NSPrintingPaginationMode};
use objc2_foundation::{NSCopying, NSPoint, NSRect, NSString, NSURL};
use objc2_web_kit::WKWebView;
use tauri::{Manager, WebviewWindow};

/// The margin on every side of a sheet, in points.
const MARGIN: f64 = 56.0;

/// How long an export will wait for the print system before giving up.
const TIMEOUT: Duration = Duration::from_secs(60);

static NEXT_JOB: AtomicU64 = AtomicU64::new(1);
static WAITING: Mutex<Vec<(u64, String, Sender<Outcome>)>> = Mutex::new(Vec::new());

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Outcome {
    Printed(bool),
    WindowClosed,
}

struct WaitingJob(u64);

impl WaitingJob {
    fn register(label: &str, done: Sender<Outcome>) -> Self {
        let id = NEXT_JOB.fetch_add(1, Ordering::Relaxed);
        let mut waiting = WAITING.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        waiting.push((id, label.to_owned(), done));
        Self(id)
    }
}

impl Drop for WaitingJob {
    fn drop(&mut self) {
        let mut waiting = WAITING.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        waiting.retain(|(id, _, _)| *id != self.0);
    }
}

/// Wakes any export waiting on `label`, which will never hear back from the print system once its window is gone.
pub fn window_closed(label: &str) {
    let mut waiting = WAITING.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    waiting.retain(|(_, owner, done)| {
        if owner == label {
            let _ = done.send(Outcome::WindowClosed);
            false
        } else {
            true
        }
    });
}

define_class!(
    // SAFETY: NSObject has no subclassing requirements, and the class does not implement Drop.
    #[unsafe(super(NSObject))]
    #[ivars = (Sender<Outcome>, PathBuf)]
    struct Finished;

    impl Finished {
        #[unsafe(method(printOperationDidRun:success:contextInfo:))]
        fn did_run(&self, _operation: &NSPrintOperation, success: bool, _context: *mut std::ffi::c_void) {
            let (done, temp) = self.ivars();
            // If the caller already gave up, throw away any file the print system wrote late.
            if done.send(Outcome::Printed(success)).is_err() {
                let _ = fs::remove_file(temp);
            }
        }
    }
);

impl Finished {
    fn new(done: Sender<Outcome>, temp: PathBuf) -> Retained<Self> {
        let this = Self::alloc().set_ivars((done, temp));
        // SAFETY: NSObject's `init` takes nothing and returns the object.
        unsafe { msg_send![super(this), init] }
    }
}

/// Starts printing the web view to `target`. Returns what must stay alive until the job reports back.
///
/// # Safety
/// Must run on the main thread.
unsafe fn start(view: &WKWebView, target: &Path, done: Sender<Outcome>) -> Option<Retained<Finished>> {
    let window = view.window()?;
    // A copy: the app's shared settings keep whatever they were.
    let info: Retained<NSPrintInfo> = NSPrintInfo::sharedPrintInfo().copy();
    info.setTopMargin(MARGIN);
    info.setBottomMargin(MARGIN);
    info.setLeftMargin(MARGIN);
    info.setRightMargin(MARGIN);
    info.setHorizontallyCentered(false);
    info.setVerticallyCentered(false);
    info.setHorizontalPagination(NSPrintingPaginationMode::Fit);
    info.setVerticalPagination(NSPrintingPaginationMode::Automatic);
    info.setJobDisposition(NSPrintSaveJob);
    let url = NSURL::fileURLWithPath(&NSString::from_str(&target.to_string_lossy()));
    let url: &AnyObject = &url;
    info.dictionary().setObject_forKey(url, ProtocolObject::from_ref(NSPrintJobSavingURL));

    let operation = view.printOperationWithPrintInfo(&info);
    operation.setShowsPrintPanel(false);
    operation.setShowsProgressPanel(false);
    // The web view answers from another process, so the main thread has to stay free while the sheets are drawn.
    operation.setCanSpawnSeparateThread(true);
    // WebKit's printing view starts out with no size, and then prints nothing.
    if let Some(sheet) = operation.view() {
        sheet.setFrame(NSRect::new(NSPoint::new(0.0, 0.0), info.paperSize()));
    }
    let finished = Finished::new(done, target.to_path_buf());
    operation.runOperationModalForWindow_delegate_didRunSelector_contextInfo(
        &window,
        Some(&finished),
        Some(sel!(printOperationDidRun:success:contextInfo:)),
        std::ptr::null_mut(),
    );
    Some(finished)
}

/// A hidden name next to `target`, unique to this export, so neither a failed export nor two windows writing to the
/// same place at once can damage the destination or each other.
fn temporary(target: &Path) -> Option<PathBuf> {
    let name = target.file_name()?.to_string_lossy();
    let job = NEXT_JOB.fetch_add(1, Ordering::Relaxed);
    Some(target.with_file_name(format!(".{name}.alva-{}-{job}.pdf", std::process::id())))
}

/// Makes sure a file can be made at `temp`. When it cannot, macOS does not fail the job: it sends the document to the
/// default printer instead.
fn check_writable(temp: &Path) -> Result<(), String> {
    fs::File::create(temp).and_then(|_| fs::remove_file(temp)).map_err(|err| err.to_string())
}

fn wait(result: &Receiver<Outcome>, timeout: Duration) -> Result<(), &'static str> {
    match result.recv_timeout(timeout) {
        Ok(Outcome::Printed(true)) => Ok(()),
        Ok(Outcome::Printed(false)) | Err(RecvTimeoutError::Disconnected) => Err("printing failed"),
        Ok(Outcome::WindowClosed) => Err("the window closed before printing finished"),
        Err(RecvTimeoutError::Timeout) => Err("printing timed out"),
    }
}

/// Prints the window's page to `target`. Waits for the job, so it must not be called on the main thread.
pub fn export(window: &WebviewWindow, target: &Path) -> Result<(), String> {
    let temp = temporary(target).ok_or("the file has no name")?;
    check_writable(&temp)?;
    let (done, result) = channel();
    let _guard = WaitingJob::register(window.label(), done.clone());
    if window.app_handle().get_webview_window(window.label()).is_none() {
        return Err("the window closed before printing finished".into());
    }
    let job = temp.clone();
    window
        .with_webview(move |webview| {
            // SAFETY: Tauri runs this on the main thread, and `inner` is the window's live WKWebView.
            unsafe {
                let view = &*webview.inner().cast::<WKWebView>();
                // The print system does not keep its delegate alive, and there is no later moment on this thread to
                // let go of it: this one small object per export is left behind on purpose.
                match start(view, &job, done.clone()) {
                    Some(finished) => {
                        let _ = Retained::into_raw(finished);
                    }
                    None => {
                        let _ = done.send(Outcome::WindowClosed);
                    }
                }
            }
        })
        .map_err(|err| err.to_string())?;
    let finish = match wait(&result, TIMEOUT) {
        Ok(()) if temp.is_file() => fs::rename(&temp, target).map_err(|err| err.to_string()),
        Ok(()) => Err("printing failed".into()),
        Err(reason) => Err(reason.into()),
    };
    if finish.is_err() {
        let _ = fs::remove_file(&temp);
    }
    finish
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_place_that_cannot_be_written_is_refused_before_printing() {
        let dir = std::env::temp_dir().join(format!("alva-pdf-{}", std::process::id()));
        let temp = temporary(&dir.join("x.pdf")).unwrap();
        assert!(check_writable(&temp).is_err());
        fs::create_dir_all(&dir).unwrap();
        assert!(check_writable(&temp).is_ok());
        assert!(!temp.exists());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn two_exports_to_the_same_file_use_distinct_temporary_paths() {
        let target = Path::new("/tmp/notes.pdf");
        assert_ne!(temporary(target), temporary(target));
    }

    #[test]
    fn closing_the_window_or_exceeding_the_time_limit_ends_the_wait() {
        let (done, result) = channel();
        let _guard = WaitingJob::register("w-test", done);
        window_closed("other-window");
        assert_eq!(wait(&result, Duration::from_millis(15)), Err("printing timed out"));
        window_closed("w-test");
        assert_eq!(wait(&result, Duration::from_secs(1)), Err("the window closed before printing finished"));
    }
}
