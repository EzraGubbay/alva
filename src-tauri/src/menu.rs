//! The menu bar. Items the page acts on are forwarded to the focused window as `menu` events; the rest are handled
//! in `lib.rs`.

use tauri::menu::{CheckMenuItemBuilder, Menu, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Wry};

use crate::settings::{LineWidth, Settings, ThemeSetting};

pub fn build(app: &AppHandle, settings: &Settings) -> tauri::Result<Menu<Wry>> {
    let item = |id: &str, text: &str, keys: Option<&str>| {
        let builder = MenuItemBuilder::with_id(id, text);
        match keys {
            Some(keys) => builder.accelerator(keys).build(app),
            None => builder.build(app),
        }
    };
    let theme = |id: &str, text: &str, setting: ThemeSetting| {
        CheckMenuItemBuilder::with_id(id, text).checked(settings.theme == setting).build(app)
    };

    let width = |id: &str, text: &str, setting: LineWidth| {
        CheckMenuItemBuilder::with_id(id, text).checked(settings.line_width == setting).build(app)
    };

    let app_menu = SubmenuBuilder::new(app, "Alva")
        .item(&PredefinedMenuItem::about(app, Some("About Alva"), None)?)
        .separator()
        .item(&PredefinedMenuItem::hide(app, Some("Hide Alva"))?)
        .item(&PredefinedMenuItem::hide_others(app, None)?)
        .item(&PredefinedMenuItem::show_all(app, None)?)
        .separator()
        // Not the built-in Quit: that one cannot ask about unsaved changes first.
        .item(&item("quit", "Quit Alva", Some("Cmd+Q"))?)
        .build()?;

    let mut recent = SubmenuBuilder::new(app, "Open Recent");
    for (index, path) in settings.recent.iter().enumerate() {
        let name = path.rsplit('/').next().unwrap_or(path);
        recent = recent.item(&item(&format!("recent:{index}"), name, None)?);
    }
    if !settings.recent.is_empty() {
        recent = recent.separator();
    }
    let recent = recent.item(&item("recent-clear", "Clear Menu", None)?).build()?;

    let file = SubmenuBuilder::new(app, "File")
        .item(&item("new-tab", "New Tab", Some("Cmd+T"))?)
        .item(&item("new-window", "New Window", Some("Cmd+N"))?)
        .item(&item("open", "Open…", Some("Cmd+O"))?)
        .item(&recent)
        .separator()
        .item(&item("save", "Save", Some("Cmd+S"))?)
        .item(&item("save-as", "Save As…", Some("Cmd+Shift+S"))?)
        .item(&item("export-pdf", "Export as PDF…", Some("Cmd+Shift+P"))?)
        .separator()
        .item(&item("close-tab", "Close Tab", Some("Cmd+W"))?)
        .item(&item("close-window", "Close Window", Some("Cmd+Shift+W"))?)
        .build()?;

    let edit = SubmenuBuilder::new(app, "Edit")
        // Not the built-in pair: undo belongs to the editor, which keeps one history per tab.
        .item(&item("undo", "Undo", Some("Cmd+Z"))?)
        .item(&item("redo", "Redo", Some("Cmd+Shift+Z"))?)
        .separator()
        .item(&PredefinedMenuItem::cut(app, None)?)
        .item(&PredefinedMenuItem::copy(app, None)?)
        .item(&PredefinedMenuItem::paste(app, None)?)
        .item(&PredefinedMenuItem::select_all(app, None)?)
        .separator()
        .item(&item("find", "Find…", Some("Cmd+F"))?)
        .item(&item("replace", "Replace…", Some("Alt+Cmd+F"))?)
        .item(&item("find-next", "Find Next", Some("Cmd+G"))?)
        .item(&item("find-previous", "Find Previous", Some("Cmd+Shift+G"))?)
        .build()?;

    let mut heading = SubmenuBuilder::new(app, "Heading");
    for level in 1..=6 {
        heading = heading.item(&item(&format!("fmt-h{level}"), &format!("Heading {level}"), Some(&format!("Cmd+{level}")))?);
    }
    let heading = heading
        .item(&item("fmt-paragraph", "Plain Paragraph", Some("Cmd+0"))?)
        .separator()
        .item(&item("fmt-heading-up", "Level Up", Some("Cmd+="))?)
        .item(&item("fmt-heading-down", "Level Down", Some("Cmd+-"))?)
        .build()?;
    let label = SubmenuBuilder::new(app, "Label")
        .item(&item("label-definition", "Definition", Some("Ctrl+Alt+D"))?)
        .item(&item("label-claim", "Claim", Some("Ctrl+Alt+C"))?)
        .item(&item("label-theorem", "Theorem", Some("Ctrl+Alt+T"))?)
        .item(&item("label-question", "Question", Some("Ctrl+Alt+Q"))?)
        .build()?;
    let format = SubmenuBuilder::new(app, "Format")
        .item(&item("fmt-bold", "Bold", Some("Cmd+B"))?)
        .item(&item("fmt-italic", "Italic", Some("Cmd+I"))?)
        .item(&item("fmt-strike", "Strikethrough", Some("Cmd+D"))?)
        .item(&item("fmt-highlight", "Highlight", Some("Cmd+Shift+H"))?)
        .item(&item("fmt-code", "Inline Code", Some("Ctrl+Cmd+C"))?)
        .item(&item("fmt-link", "Link", Some("Cmd+L"))?)
        .separator()
        .item(&item("fmt-math", "Inline Math", Some("Cmd+E"))?)
        .item(&item("fmt-math-block", "Display Math", Some("Cmd+Shift+E"))?)
        .separator()
        .item(&heading)
        .item(&item("fmt-quote", "Quote", Some("Alt+Cmd+Q"))?)
        .item(&item("fmt-bullet", "Bullet List", Some("Alt+Cmd+U"))?)
        .item(&item("fmt-numbered", "Numbered List", Some("Alt+Cmd+O"))?)
        .item(&item("fmt-task", "Task List", Some("Alt+Cmd+X"))?)
        .separator()
        .item(&item("fmt-code-block", "Code Block", Some("Alt+Cmd+C"))?)
        .item(&item("fmt-table", "Table", Some("Cmd+Shift+T"))?)
        .item(&item("fmt-rule", "Horizontal Rule", Some("Alt+Cmd+-"))?)
        .item(&label)
        .separator()
        .item(&item("macros", "Math Macros…", None)?)
        .build()?;

    let line_width = SubmenuBuilder::new(app, "Line Width")
        .item(&width("width-standard", "Standard", LineWidth::Standard)?)
        .item(&width("width-wide", "Wide", LineWidth::Wide)?)
        .item(&width("width-full", "Full Window", LineWidth::Full)?)
        .build()?;
    let view = SubmenuBuilder::new(app, "View")
        .item(&item("view-edit", "Edit", None)?)
        .item(&item("view-reading", "Reading", Some("Ctrl+Cmd+R"))?)
        .item(&item("view-raw", "Raw", Some("Alt+Cmd+S"))?)
        .separator()
        .item(&item("text-bigger", "Bigger Text", Some("Ctrl+Cmd+="))?)
        .item(&item("text-smaller", "Smaller Text", Some("Ctrl+Cmd+-"))?)
        .item(&item("text-reset", "Actual Size", Some("Ctrl+Cmd+0"))?)
        .item(&line_width)
        .separator()
        .item(&PredefinedMenuItem::fullscreen(app, None)?)
        .build()?;

    let theme_menu = SubmenuBuilder::new(app, "Theme")
        .item(&theme("theme-light", "Light", ThemeSetting::Light)?)
        .item(&theme("theme-dark", "Dark", ThemeSetting::Dark)?)
        .item(&theme("theme-system", "Match System", ThemeSetting::System)?)
        .build()?;

    let window = SubmenuBuilder::new(app, "Window")
        // Not the built-in Minimise: that one takes ⌘M, which belongs to inline math here.
        .item(&item("minimize", "Minimise", None)?)
        .item(&PredefinedMenuItem::maximize(app, Some("Zoom"))?)
        .separator()
        .item(&item("next-tab", "Show Next Tab", Some("Ctrl+Tab"))?)
        .item(&item("previous-tab", "Show Previous Tab", Some("Ctrl+Shift+Tab"))?)
        .build()?;

    Menu::with_items(app, &[&app_menu, &file, &edit, &format, &view, &theme_menu, &window])
}
