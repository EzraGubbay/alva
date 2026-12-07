//! Turning "the system asked us to open these" into something the page can show.

use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::Url;

use crate::files::{self, Document};
use crate::settings::Settings;

/// Set on a payload only when the app runs in benchmark mode.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchInfo {
    pub scenario: String,
    /// For the `probe` scenario: what the page should do before each report.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub steps: Option<String>,
}

/// What the page receives for each open: the files that could be read and a message for each that could not.
/// Both are empty for a new, empty window.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenPayload {
    pub files: Vec<Document>,
    pub errors: Vec<String>,
    pub bench: Option<BenchInfo>,
    /// The file to show when several are opened at once. Without it, the last one is shown.
    pub active: Option<String>,
}

/// What a new window's page starts with, so its first paint needs nothing more from Rust.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Boot {
    #[serde(flatten)]
    pub open: OpenPayload,
    pub settings: Settings,
    pub macros: String,
    pub macros_path: String,
}

/// The local Markdown files among the URLs of an open-document event, in order.
pub fn markdown_paths(urls: &[Url]) -> Vec<PathBuf> {
    urls.iter()
        .filter(|url| url.scheme() == "file")
        .filter_map(|url| url.to_file_path().ok())
        .filter(|path| files::is_markdown(path))
        .collect()
}

/// Reads files for display. Never fails: an unreadable file becomes a message.
pub fn load<P: AsRef<Path>>(paths: &[P]) -> OpenPayload {
    let mut payload = OpenPayload::default();
    for path in paths {
        let path = path.as_ref();
        match files::read(path) {
            Ok(document) => payload.files.push(document),
            Err(err) => payload.errors.push(format!("Could not read {}: {}", path.display(), err)),
        }
    }
    payload
}

/// How a payload reaches the page.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Route {
    /// No window yet: create one with the payload embedded in its first page load.
    NewWindow,
    /// A window exists but its page is not listening yet: hold the payload until it asks.
    Queue,
    /// The page is listening: send the payload as an event.
    Emit,
}

pub fn route(window_exists: bool, page_ready: bool) -> Route {
    match (window_exists, page_ready) {
        (false, _) => Route::NewWindow,
        (true, false) => Route::Queue,
        (true, true) => Route::Emit,
    }
}

/// Payloads waiting for a window's page while it is still loading.
#[derive(Default)]
pub struct Inbox {
    page_ready: bool,
    queued: Vec<OpenPayload>,
}

impl Inbox {
    pub fn push(&mut self, payload: OpenPayload) {
        self.queued.push(payload);
    }

    pub fn page_ready(&self) -> bool {
        self.page_ready
    }

    /// The page is listening from now on; returns what arrived before it was.
    pub fn mark_ready(&mut self) -> Vec<OpenPayload> {
        self.page_ready = true;
        std::mem::take(&mut self.queued)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("alva-open-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn keeps_markdown_file_urls_and_decodes_their_paths() {
        let urls: Vec<Url> = [
            "file:///tmp/notes/a%20b.md",
            "file:///tmp/%D7%A9%D7%9C%D7%95%D7%9D.MARKDOWN",
            "file:///tmp/picture.png",
            "https://example.com/c.md",
        ]
        .iter()
        .map(|u| Url::parse(u).unwrap())
        .collect();
        assert_eq!(
            markdown_paths(&urls),
            [PathBuf::from("/tmp/notes/a b.md"), PathBuf::from("/tmp/שלום.MARKDOWN")]
        );
    }

    #[test]
    fn loads_what_it_can_and_reports_the_rest() {
        let dir = scratch("load");
        let good = dir.join("a.md");
        fs::write(&good, "# hi\n").unwrap();
        let payload = load(&[good, dir.join("missing.md")]);
        assert_eq!(payload.files.len(), 1);
        assert_eq!(payload.files[0].text, "# hi\n");
        assert_eq!(payload.errors.len(), 1);
        assert!(payload.errors[0].starts_with("Could not read "));
    }

    #[test]
    fn routes_by_whether_a_window_exists_and_its_page_is_listening() {
        assert_eq!(route(false, false), Route::NewWindow);
        assert_eq!(route(true, false), Route::Queue);
        assert_eq!(route(true, true), Route::Emit);
    }

    #[test]
    fn inbox_holds_files_until_the_page_is_ready_and_hands_them_over_once() {
        let mut inbox = Inbox::default();
        inbox.push(OpenPayload::default());
        assert!(!inbox.page_ready());
        assert_eq!(inbox.mark_ready().len(), 1);
        assert!(inbox.page_ready());
        assert!(inbox.mark_ready().is_empty());
    }
}
