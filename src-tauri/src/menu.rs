//! The menu bar. Items the page acts on are forwarded to the focused window as `menu` events; the rest are handled
//! in `lib.rs`.

use tauri::menu::{CheckMenuItemBuilder, Menu, MenuItemBuilder, PredefinedMenuItem, SubmenuBuilder};
use tauri::{AppHandle, Wry};

use crate::settings::{Settings, ThemeSetting};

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
        .separator()
        .item(&item("close-tab", "Close Tab", Some("Cmd+W"))?)
        .item(&item("close-window", "Close Window", Some("Cmd+Shift+W"))?)
        .build()?;

    let edit = SubmenuBuilder::new(app, "Edit")
        .item(&PredefinedMenuItem::undo(app, None)?)
        .item(&PredefinedMenuItem::redo(app, None)?)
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

    let format = SubmenuBuilder::new(app, "Format").item(&item("macros", "Math Macros…", None)?).build()?;

    let view = SubmenuBuilder::new(app, "View")
        .item(&item("view-reading", "Reading", Some("Ctrl+Cmd+R"))?)
        .item(&item("view-raw", "Raw", Some("Alt+Cmd+S"))?)
        .separator()
        .item(&item("text-bigger", "Bigger Text", Some("Ctrl+Cmd+="))?)
        .item(&item("text-smaller", "Smaller Text", Some("Ctrl+Cmd+-"))?)
        .item(&item("text-reset", "Actual Size", Some("Ctrl+Cmd+0"))?)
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
