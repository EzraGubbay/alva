//! Alva's native side: it receives files from the system, reads them, and hands them to the document window.

mod bench;
mod open;
mod window;

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::{SystemTime, UNIX_EPOCH};

use tauri::{AppHandle, Emitter, Manager, RunEvent, State};

use bench::Bench;
use open::{Inbox, OpenPayload, Route};

/// Wall-clock milliseconds since the Unix epoch.
pub fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

#[derive(Default)]
struct Shell {
    inbox: Mutex<Inbox>,
    /// Set once the launch events have been handled, so a launch without a file gets its empty window exactly once.
    launched: AtomicBool,
}

impl Shell {
    fn inbox(&self) -> MutexGuard<'_, Inbox> {
        // A poisoned lock still guards a usable inbox, and a panic here would abort the app.
        self.inbox.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }
}

fn bench(app: &AppHandle) -> Option<&Bench> {
    app.state::<Option<Bench>>().inner().as_ref()
}

/// Gets a payload on screen: in a new window, or in the existing one.
fn deliver(app: &AppHandle, mut payload: OpenPayload) {
    let shell = app.state::<Shell>();
    let bench = bench(app);
    payload.bench = bench.map(Bench::info);
    let existing = app.get_webview_window(window::LABEL);
    let mut inbox = shell.inbox();
    match open::route(existing.is_some(), inbox.page_ready()) {
        Route::NewWindow => {
            inbox.reset();
            drop(inbox);
            if let Err(err) = window::create(app, &payload) {
                eprintln!("alva: could not create the window: {err}");
            }
            if let Some(bench) = bench {
                bench.mark("tWindowBuilt");
            }
        }
        Route::Queue => inbox.push(payload),
        Route::Emit => {
            drop(inbox);
            if let Some(window) = existing {
                if let Err(err) = window.emit("open-file", &payload) {
                    eprintln!("alva: could not send the file to the window: {err}");
                }
                if let Some(bench) = bench {
                    bench.mark("tEmitted");
                }
                let _ = window.unminimize();
                let _ = window.set_focus();
            }
        }
    }
}

fn has_window(app: &AppHandle) -> bool {
    app.get_webview_window(window::LABEL).is_some()
}

/// The page calls this once it listens for `open-file`; it gets whatever arrived while it was loading.
#[tauri::command]
fn frontend_ready(shell: State<'_, Shell>) -> Vec<OpenPayload> {
    shell.inbox().mark_ready()
}

pub fn run(t_main: f64) {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .manage(Shell::default())
        .manage(Bench::from_env(t_main))
        .invoke_handler(tauri::generate_handler![frontend_ready, bench::bench_report])
        .build(tauri::generate_context!());
    let app = match app {
        Ok(app) => app,
        Err(err) => {
            eprintln!("alva: could not start: {err}");
            std::process::exit(1);
        }
    };
    if let Some(bench) = bench(app.handle()) {
        bench.mark("tBuilt");
    }

    app.run(|app, event| match event {
        // A double-clicked file arrives as an open-document event, not as a command-line argument.
        #[cfg(target_os = "macos")]
        RunEvent::Opened { urls } => {
            if let Some(bench) = bench(app) {
                bench.mark_open();
            }
            // One document per window for now, so the last file of a multi-file open wins.
            match open::markdown_paths(&urls).last() {
                Some(path) => {
                    let payload = open::load(path);
                    if let Some(bench) = bench(app) {
                        bench.mark("tRead");
                    }
                    deliver(app, payload);
                }
                None if !has_window(app) => deliver(app, OpenPayload::empty()),
                None => {}
            }
        }
        // The first idle moment comes after any open-document event that was part of the launch. If none created a
        // window, the app was started on its own and gets an empty one.
        RunEvent::MainEventsCleared => {
            let shell = app.state::<Shell>();
            if !shell.launched.swap(true, Ordering::Relaxed) && !has_window(app) {
                deliver(app, OpenPayload::empty());
            }
        }
        // Clicking the Dock icon while no window is open.
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { has_visible_windows: false, .. } => {
            if !has_window(app) {
                deliver(app, OpenPayload::empty());
            }
        }
        // Closing the last window leaves the app running, so the next open is a warm one. Quit still quits.
        RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
        _ => {}
    });
}
