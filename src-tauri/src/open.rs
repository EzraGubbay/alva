//! Turning "the system asked us to open these" into something the page can show.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use tauri::Url;

/// A Markdown file as read from disk.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenedFile {
    pub path: String,
    pub text: String,
}

/// Set on a payload only when the app runs in benchmark mode.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BenchInfo {
    pub scenario: String,
    /// For the `probe` scenario: what the page should do before each report.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub steps: Option<String>,
}

/// What the page receives for each open: a file, or the reason it could not be read, or neither for an empty window.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OpenPayload {
    pub file: Option<OpenedFile>,
    pub error: Option<String>,
    pub bench: Option<BenchInfo>,
}

impl OpenPayload {
    pub fn empty() -> Self {
        Self { file: None, error: None, bench: None }
    }
}

fn is_markdown(path: &Path) -> bool {
    path.extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("md") || ext.eq_ignore_ascii_case("markdown"))
}

/// The local Markdown files among the URLs of an open-document event, in order.
pub fn markdown_paths(urls: &[Url]) -> Vec<PathBuf> {
    urls.iter()
        .filter(|url| url.scheme() == "file")
        .filter_map(|url| url.to_file_path().ok())
        .filter(|path| is_markdown(path))
        .collect()
}

/// Reads a file for display. Never fails: an unreadable file becomes a message, and bytes that are not UTF-8 are
/// shown with replacement characters.
pub fn load(path: &Path) -> OpenPayload {
    match fs::read(path) {
        Ok(bytes) => OpenPayload {
            file: Some(OpenedFile {
                path: path.to_string_lossy().into_owned(),
                text: String::from_utf8_lossy(&bytes).into_owned(),
            }),
            error: None,
            bench: None,
        },
        Err(err) => OpenPayload {
            file: None,
            error: Some(format!("Could not read {}: {}", path.display(), err)),
            bench: None,
        },
    }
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

/// Payloads waiting for a page that is still loading.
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

    /// A new window starts with a page that is not listening and nothing waiting.
    pub fn reset(&mut self) {
        self.page_ready = false;
        self.queued.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tauri::Url;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("alva-open-test-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        dir.join(name)
    }

    #[test]
    fn keeps_markdown_file_urls_and_decodes_their_paths() {
        let urls = [
            "file:///a/b.md",
            "file:///a/My%20Notes/c.MARKDOWN",
            "file:///a/%D7%A9%D7%9C%D7%95%D7%9D.md",
            "file:///a/d.txt",
            "file:///a/noextension",
            "https://example.com/e.md",
        ]
        .map(|u| Url::parse(u).unwrap());
        assert_eq!(
            markdown_paths(&urls),
            ["/a/b.md", "/a/My Notes/c.MARKDOWN", "/a/שלום.md"].map(PathBuf::from)
        );
    }

    #[test]
    fn loads_a_file_with_its_path_and_text() {
        let path = scratch("plain.md");
        fs::write(&path, "# hi\n").unwrap();
        let payload = load(&path);
        let file = payload.file.unwrap();
        assert_eq!(file.text, "# hi\n");
        assert_eq!(file.path, path.to_string_lossy());
        assert_eq!(payload.error, None);
    }

    #[test]
    fn loads_bytes_that_are_not_utf8_with_replacement_characters() {
        let path = scratch("latin.md");
        fs::write(&path, [b'a', 0xff, b'b']).unwrap();
        let payload = load(&path);
        assert_eq!(payload.file.unwrap().text, "a\u{fffd}b");
        assert_eq!(payload.error, None);
    }

    #[test]
    fn reports_a_missing_file_instead_of_failing() {
        let payload = load(&scratch("gone.md"));
        assert_eq!(payload.file, None);
        assert!(payload.error.unwrap().contains("gone.md"));
    }

    #[test]
    fn routes_by_whether_a_window_exists_and_its_page_is_listening() {
        assert_eq!(route(false, false), Route::NewWindow);
        assert_eq!(route(false, true), Route::NewWindow);
        assert_eq!(route(true, false), Route::Queue);
        assert_eq!(route(true, true), Route::Emit);
    }

    #[test]
    fn inbox_holds_files_until_the_page_is_ready_and_hands_them_over_once() {
        let a = load(&scratch("a-missing.md"));
        let b = OpenPayload::empty();
        let mut inbox = Inbox::default();
        assert!(!inbox.page_ready());
        inbox.push(a.clone());
        inbox.push(b.clone());
        assert_eq!(inbox.mark_ready(), vec![a, b]);
        assert!(inbox.page_ready());
        assert_eq!(inbox.mark_ready(), vec![]);
        inbox.reset();
        assert!(!inbox.page_ready());
    }
}
