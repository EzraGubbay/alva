//! The document window.

use tauri::window::Color;
use tauri::{AppHandle, Theme, TitleBarStyle, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::open::OpenPayload;

pub const LABEL: &str = "main";

/// The script that runs before the page's own: it hands over the first file and fixes the theme, so the first paint
/// already has the text and the right colours.
pub fn boot_script(payload: &OpenPayload) -> String {
    // The payload holds only strings, so serialising cannot fail; fall back to an empty window all the same.
    let json = serde_json::to_string(payload)
        .unwrap_or_else(|_| String::from(r#"{"file":null,"error":null,"bench":null}"#))
        .replace('<', "\\u003c")
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029");
    format!(
        "window.__ALVA_BOOT__={json};document.documentElement.dataset.theme=\
         matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light';"
    )
}

/// Folio's page colour (`--eg-bg`), for the native window behind the page.
pub fn background(theme: Theme) -> (u8, u8, u8) {
    match theme {
        Theme::Dark => (0x1c, 0x19, 0x15),
        _ => (0xf6, 0xf1, 0xe7),
    }
}

/// The page may only ever be the app's own: nothing in a document can send the window somewhere else.
pub fn may_navigate(url: &Url) -> bool {
    match url.scheme() {
        "tauri" => url.host_str() == Some("localhost"),
        // The development server.
        "http" => cfg!(debug_assertions) && url.host_str() == Some("localhost"),
        _ => false,
    }
}

/// Creates the window with `boot` embedded in its first page load.
pub fn create(app: &AppHandle, boot: &OpenPayload) -> tauri::Result<WebviewWindow> {
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
        .title("Alva")
        .inner_size(900.0, 760.0)
        .min_inner_size(480.0, 320.0)
        .title_bar_style(TitleBarStyle::Overlay)
        .hidden_title(true)
        // The web view is see-through until the page paints, so the native colour below shows instead of white.
        .transparent(true)
        .visible(false)
        .initialization_script(boot_script(boot))
        .on_navigation(may_navigate)
        .build()?;
    let (r, g, b) = background(window.theme().unwrap_or(Theme::Light));
    window.set_background_color(Some(Color(r, g, b, 255)))?;
    window.show()?;
    window.set_focus()?;
    Ok(window)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::open::OpenedFile;

    #[test]
    fn boot_script_carries_the_payload_as_script_safe_json() {
        let payload = OpenPayload {
            file: Some(OpenedFile {
                path: "/a/b.md".into(),
                text: "q\"</script>\u{2028}\u{2029}\\\n".into(),
            }),
            error: None,
            bench: None,
        };
        let script = boot_script(&payload);
        let rest = script.strip_prefix("window.__ALVA_BOOT__=").unwrap();
        let json = &rest[..rest.find(";document.documentElement").unwrap()];
        assert_eq!(serde_json::from_str::<OpenPayload>(json).unwrap(), payload);
        assert!(json.contains("\\u2028") && json.contains("\\u2029"));
        assert!(!json.contains('<') && !json.contains('\u{2028}'));
    }

    #[test]
    fn boot_script_sets_an_explicit_theme_on_the_root() {
        let script = boot_script(&OpenPayload::empty());
        assert!(script.contains("document.documentElement.dataset.theme="));
        assert!(script.contains("prefers-color-scheme: dark"));
    }

    #[test]
    fn the_window_never_leaves_the_app() {
        let url = |s: &str| Url::parse(s).unwrap();
        assert!(may_navigate(&url("tauri://localhost/index.html")));
        assert!(!may_navigate(&url("https://example.com/")));
        assert!(!may_navigate(&url("tauri://elsewhere/")));
        assert!(!may_navigate(&url("file:///etc/passwd")));
        assert!(!may_navigate(&url("javascript:alert(1)")));
        assert_eq!(may_navigate(&url("http://localhost:1420/")), cfg!(debug_assertions));
    }

    #[test]
    fn background_matches_the_folio_page_colour() {
        assert_eq!(background(tauri::Theme::Light), (0xf6, 0xf1, 0xe7));
        assert_eq!(background(tauri::Theme::Dark), (0x1c, 0x19, 0x15));
    }
}
