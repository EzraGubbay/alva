//! The document window.

use tauri::window::Color;
use tauri::{AppHandle, Theme, TitleBarStyle, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::open::Boot;
use crate::settings::ThemeSetting;

/// The script that runs before the page's own: it hands over the first files and fixes the theme and the line width,
/// so the first paint already has the text, the right colours and the right line breaks.
pub fn boot_script(boot: &Boot) -> String {
    // The payload holds only strings and numbers, so serialising cannot fail; fall back to nothing all the same.
    let json = serde_json::to_string(boot)
        .unwrap_or_else(|_| String::from("null"))
        .replace('<', "\\u003c")
        .replace('\u{2028}', "\\u2028")
        .replace('\u{2029}', "\\u2029");
    let theme = match boot.settings.theme {
        ThemeSetting::Light => "'light'",
        ThemeSetting::Dark => "'dark'",
        ThemeSetting::System => "matchMedia('(prefers-color-scheme: dark)').matches?'dark':'light'",
    };
    let width = boot.settings.line_width.name();
    format!(
        "window.__ALVA_BOOT__={json};document.documentElement.dataset.width='{width}';document.documentElement.dataset.theme={theme};"
    )
}

/// Folio's page colour (`--eg-bg`), for the native window behind the page.
pub fn background(setting: ThemeSetting, system: Theme) -> Color {
    let dark = match setting {
        ThemeSetting::Dark => true,
        ThemeSetting::Light => false,
        ThemeSetting::System => system == Theme::Dark,
    };
    if dark {
        Color(0x1c, 0x19, 0x15, 255)
    } else {
        Color(0xf6, 0xf1, 0xe7, 255)
    }
}

/// Gives a window the page colour of the current theme.
pub fn paint(window: &WebviewWindow, setting: ThemeSetting) {
    let system = window.theme().unwrap_or(Theme::Light);
    let _ = window.set_background_color(Some(background(setting, system)));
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

/// Creates a window with `boot` embedded in its first page load.
pub fn create(app: &AppHandle, label: &str, boot: &Boot) -> tauri::Result<WebviewWindow> {
    let window = WebviewWindowBuilder::new(app, label, WebviewUrl::App("index.html".into()))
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
    paint(&window, boot.settings.theme);
    window.show()?;
    window.set_focus()?;
    Ok(window)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::files::Document;
    use crate::open::OpenPayload;
    use crate::settings::{LineWidth, Settings};

    fn boot(text: &str, theme: ThemeSetting) -> Boot {
        Boot {
            open: OpenPayload {
                files: vec![Document { path: "/a/b.md".into(), text: text.into(), bom: false, read_only: false, modified: 1.0 }],
                errors: vec![],
                bench: None,
                active: None,
            },
            settings: Settings { theme, ..Settings::default() },
            macros: String::new(),
            macros_path: "/c/macros.tex".into(),
        }
    }

    #[test]
    fn boot_script_carries_the_payload_as_script_safe_json() {
        let payload = boot("q\"</script>\u{2028}\u{2029}\\\n", ThemeSetting::System);
        let script = boot_script(&payload);
        let rest = script.strip_prefix("window.__ALVA_BOOT__=").unwrap();
        let json = &rest[..rest.find(";document.documentElement").unwrap()];
        assert_eq!(serde_json::from_str::<Boot>(json).unwrap(), payload);
        assert!(json.contains("\\u2028") && json.contains("\\u2029"));
        assert!(!json.contains('<') && !json.contains('\u{2028}'));
    }

    #[test]
    fn boot_script_sets_the_theme_the_user_chose() {
        assert!(boot_script(&boot("", ThemeSetting::System)).ends_with("prefers-color-scheme: dark)').matches?'dark':'light';"));
        assert!(boot_script(&boot("", ThemeSetting::Dark)).ends_with("dataset.theme='dark';"));
        assert!(boot_script(&boot("", ThemeSetting::Light)).ends_with("dataset.theme='light';"));
    }

    #[test]
    fn boot_script_sets_the_line_width_the_user_chose() {
        let mut wide = boot("", ThemeSetting::Dark);
        assert!(boot_script(&wide).contains("dataset.width='standard';"));
        wide.settings.line_width = LineWidth::Wide;
        assert!(boot_script(&wide).contains("dataset.width='wide';"));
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
    fn background_follows_the_setting_and_then_the_system() {
        assert_eq!(background(ThemeSetting::Light, Theme::Dark), Color(0xf6, 0xf1, 0xe7, 255));
        assert_eq!(background(ThemeSetting::Dark, Theme::Light), Color(0x1c, 0x19, 0x15, 255));
        assert_eq!(background(ThemeSetting::System, Theme::Dark), Color(0x1c, 0x19, 0x15, 255));
        assert_eq!(background(ThemeSetting::System, Theme::Light), Color(0xf6, 0xf1, 0xe7, 255));
    }
}
