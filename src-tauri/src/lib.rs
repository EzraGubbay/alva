//! Alva's native side: it receives files from the system, reads and writes them, and looks after the windows, the
//! menu bar and the settings.

mod bench;
mod files;
mod menu;
mod open;
mod pdf;
mod settings;
mod window;

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::json;
use tauri::{AppHandle, DragDropEvent, Emitter, Manager, RunEvent, State, WebviewWindow, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogResult};

use bench::Bench;
use files::Document;
use open::{Boot, Inbox, OpenPayload, Route};
use settings::{LineWidth, Settings, ThemeSetting};

/// Wall-clock milliseconds since the Unix epoch.
pub fn now_ms() -> f64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|elapsed| elapsed.as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

/// A lock that is still usable after a panic elsewhere: a panic here would abort the app.
fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

struct Shell {
    config_dir: PathBuf,
    settings: Mutex<Settings>,
    /// One per window, by label.
    inboxes: Mutex<HashMap<String, Inbox>>,
    /// Window labels, most recently focused last.
    focus: Mutex<Vec<String>>,
    next_window: AtomicU32,
    /// Set once the launch events have been handled, so a launch without a file gets its empty window exactly once.
    launched: AtomicBool,
    quitting: AtomicBool,
    /// The files each window has open, watched for changes made by other programs.
    watched: Mutex<HashMap<String, Vec<String>>>,
    /// The file each window is showing.
    showing: Mutex<HashMap<String, Option<String>>>,
    /// The version of each watched file that its windows already know about.
    seen: Mutex<HashMap<String, (f64, u64)>>,
}

impl Shell {
    fn new(config_dir: PathBuf) -> Self {
        Self {
            settings: Mutex::new(Settings::load(&config_dir)),
            config_dir,
            inboxes: Mutex::default(),
            focus: Mutex::default(),
            next_window: AtomicU32::new(1),
            launched: AtomicBool::new(false),
            quitting: AtomicBool::new(false),
            watched: Mutex::default(),
            showing: Mutex::default(),
            seen: Mutex::default(),
        }
    }

    fn note_version(&self, path: &str) {
        if let Some(stamp) = files::stamp(Path::new(path)) {
            lock(&self.seen).insert(path.to_owned(), stamp);
        }
    }
}

fn bench(app: &AppHandle) -> Option<&Bench> {
    app.state::<Option<Bench>>().inner().as_ref()
}

/// The window that should receive what the user does next: the one focused most recently.
fn front_window(app: &AppHandle) -> Option<WebviewWindow> {
    let shell = app.state::<Shell>();
    let focus = lock(&shell.focus);
    focus.iter().rev().find_map(|label| app.get_webview_window(label))
}

fn new_window(app: &AppHandle, payload: OpenPayload) {
    let shell = app.state::<Shell>();
    let label = format!("w{}", shell.next_window.fetch_add(1, Ordering::Relaxed));
    let boot = Boot {
        open: payload,
        settings: lock(&shell.settings).clone(),
        macros: settings::load_macros(&shell.config_dir),
        macros_path: settings::macros_path(&shell.config_dir).to_string_lossy().into_owned(),
    };
    lock(&shell.inboxes).insert(label.clone(), Inbox::default());
    lock(&shell.focus).push(label.clone());
    if let Err(err) = window::create(app, &label, &boot) {
        eprintln!("alva: could not create the window: {err}");
    }
    if let Some(bench) = bench(app) {
        bench.mark("tWindowBuilt");
    }
}

/// Gets a payload on screen: as tabs in the front window, or in a new window when there is none.
fn deliver(app: &AppHandle, mut payload: OpenPayload) {
    let shell = app.state::<Shell>();
    let bench = bench(app);
    payload.bench = bench.map(Bench::info);
    for file in &payload.files {
        shell.note_version(&file.path);
    }
    let front = front_window(app);
    let mut inboxes = lock(&shell.inboxes);
    let ready = front.as_ref().and_then(|window| inboxes.get(window.label())).is_some_and(Inbox::page_ready);
    match (open::route(front.is_some(), ready), front) {
        (Route::Queue, Some(window)) => {
            inboxes.entry(window.label().to_owned()).or_default().push(payload);
        }
        (Route::Emit, Some(window)) => {
            drop(inboxes);
            if let Err(err) = window.emit_to(window.label(), "open-files", &payload) {
                eprintln!("alva: could not send the file to the window: {err}");
            }
            if let Some(bench) = bench {
                bench.mark("tEmitted");
            }
            let _ = window.unminimize();
            let _ = window.set_focus();
        }
        _ => {
            drop(inboxes);
            new_window(app, payload);
        }
    }
}

/// Opens files the user picked, and remembers them under Open Recent.
fn open_paths(app: &AppHandle, paths: &[PathBuf]) {
    let payload = open::load(paths);
    if let Some(bench) = bench(app) {
        bench.mark("tRead");
    }
    let opened: Vec<String> = payload.files.iter().map(|file| file.path.clone()).collect();
    deliver(app, payload);
    remember(app, &opened);
}

fn remember(app: &AppHandle, paths: &[String]) {
    let shell = app.state::<Shell>();
    let macros = settings::macros_path(&shell.config_dir);
    let mut settings = lock(&shell.settings);
    let before = settings.recent.clone();
    for path in paths.iter().filter(|path| Path::new(path) != macros) {
        settings.remember(path);
    }
    if settings.recent != before {
        let _ = settings.save(&shell.config_dir);
        // Building the menu waits for the main thread, which may itself be waiting for the settings: let go first.
        let current = settings.clone();
        drop(settings);
        refresh_menu(app, &current);
    }
}

fn refresh_menu(app: &AppHandle, settings: &Settings) {
    if let Ok(menu) = menu::build(app, settings) {
        let _ = app.set_menu(menu);
    }
}

fn set_theme(app: &AppHandle, theme: ThemeSetting) {
    let shell = app.state::<Shell>();
    let mut settings = lock(&shell.settings);
    settings.theme = theme;
    let _ = settings.save(&shell.config_dir);
    refresh_menu(app, &settings);
    drop(settings);
    for window in app.webview_windows().values() {
        window::paint(window, theme);
    }
    let _ = app.emit("theme", theme);
}

/// Applies to every window at once, and to every document opened from now on.
fn set_line_width(app: &AppHandle, width: LineWidth) {
    let shell = app.state::<Shell>();
    let mut settings = lock(&shell.settings);
    settings.line_width = width;
    let _ = settings.save(&shell.config_dir);
    refresh_menu(app, &settings);
    drop(settings);
    let _ = app.emit("line-width", width);
}

/// Asks every window to close. Each one checks for unsaved changes first; the app quits when the last has gone.
fn request_quit(app: &AppHandle) {
    let windows = app.webview_windows();
    if windows.is_empty() {
        return app.exit(0);
    }
    let shell = app.state::<Shell>();
    shell.quitting.store(true, Ordering::Relaxed);
    for window in windows.values() {
        ask_to_close(app, window, true);
    }
}

/// A window whose page is running decides for itself when it may close. One that never loaded just closes.
fn ask_to_close(app: &AppHandle, window: &WebviewWindow, quit: bool) {
    let shell = app.state::<Shell>();
    let ready = lock(&shell.inboxes).get(window.label()).is_some_and(Inbox::page_ready);
    if !ready || window.emit_to(window.label(), "close-requested", json!({ "quit": quit })).is_err() {
        let _ = window.destroy();
    }
}

fn on_menu(app: &AppHandle, id: &str) {
    let shell = app.state::<Shell>();
    match id {
        "theme-light" => set_theme(app, ThemeSetting::Light),
        "theme-dark" => set_theme(app, ThemeSetting::Dark),
        "theme-system" => set_theme(app, ThemeSetting::System),
        "width-standard" => set_line_width(app, LineWidth::Standard),
        "width-wide" => set_line_width(app, LineWidth::Wide),
        "width-full" => set_line_width(app, LineWidth::Full),
        "quit" => request_quit(app),
        "new-window" => new_window(app, OpenPayload::default()),
        "open" => {
            let handle = app.clone();
            let mut dialog = app.dialog().file().add_filter("Markdown", &["md", "markdown"]);
            if let Some(window) = front_window(app) {
                dialog = dialog.set_parent(&window);
            }
            dialog.pick_files(move |picked| {
                let paths: Vec<PathBuf> =
                    picked.unwrap_or_default().into_iter().filter_map(|path| path.into_path().ok()).collect();
                if !paths.is_empty() {
                    open_paths(&handle, &paths);
                }
            });
        }
        "macros" => {
            // Make sure the file exists, then open it like any other.
            settings::load_macros(&shell.config_dir);
            deliver(app, open::load(&[settings::macros_path(&shell.config_dir)]));
        }
        "recent-clear" => {
            let mut settings = lock(&shell.settings);
            settings.recent.clear();
            let _ = settings.save(&shell.config_dir);
            refresh_menu(app, &settings);
        }
        "minimize" => {
            if let Some(window) = front_window(app) {
                let _ = window.minimize();
            }
        }
        "close-window" => {
            if let Some(window) = front_window(app) {
                ask_to_close(app, &window, false);
            }
        }
        _ => {
            if let Some(index) = id.strip_prefix("recent:").and_then(|index| index.parse::<usize>().ok()) {
                let path = lock(&shell.settings).recent.get(index).cloned();
                if let Some(path) = path {
                    open_paths(app, &[PathBuf::from(path)]);
                }
                return;
            }
            // Everything else is the page's to act on.
            match front_window(app) {
                Some(window) => {
                    let _ = window.emit_to(window.label(), "menu", json!({ "id": id }));
                }
                None if id == "new-tab" => new_window(app, OpenPayload::default()),
                None => {}
            }
        }
    }
}

/// Tells windows when a file they have open was changed by another program.
fn watch_files(app: AppHandle) {
    std::thread::spawn(move || loop {
        std::thread::sleep(Duration::from_millis(700));
        let shell = app.state::<Shell>();
        let mut paths: Vec<String> = lock(&shell.watched).values().flatten().cloned().collect();
        paths.sort();
        paths.dedup();
        for path in paths {
            let now = files::stamp(Path::new(&path));
            let mut seen = lock(&shell.seen);
            let changed = match (seen.get(&path), now) {
                (Some(known), Some(now)) => *known != now,
                (None, Some(_)) => false,
                (_, None) => false,
            };
            if let Some(now) = now {
                seen.insert(path.clone(), now);
            }
            drop(seen);
            if changed {
                let _ = app.emit("file-changed", json!({ "path": path }));
            }
        }
    });
}

/// The page calls this once it listens for `open-files`; it gets whatever arrived while it was loading.
#[tauri::command]
fn frontend_ready(window: WebviewWindow, shell: State<'_, Shell>) -> Vec<OpenPayload> {
    lock(&shell.inboxes).entry(window.label().to_owned()).or_default().mark_ready()
}

#[tauri::command]
fn read_document(shell: State<'_, Shell>, path: String) -> Result<Document, String> {
    let document = files::read(Path::new(&path)).map_err(|err| format!("Could not read {path}: {err}"))?;
    shell.note_version(&document.path);
    Ok(document)
}

/// Saves a document and returns it as it now is on disk (its path may be new, after Save As).
#[tauri::command]
fn save_document(app: AppHandle, shell: State<'_, Shell>, path: String, text: String, bom: bool) -> Result<Document, String> {
    let target = PathBuf::from(&path);
    files::write(&target, &text, bom).map_err(|err| format!("Could not save {path}: {err}"))?;
    let saved = files::read(&target).map_err(|err| format!("Could not read {path} back: {err}"))?;
    shell.note_version(&saved.path);
    if Path::new(&saved.path) == fs_canonical(&settings::macros_path(&shell.config_dir)) {
        let _ = app.emit("macros", &saved.text);
    } else {
        remember(&app, std::slice::from_ref(&saved.path));
    }
    Ok(saved)
}

fn fs_canonical(path: &Path) -> PathBuf {
    std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf())
}

#[tauri::command]
async fn pick_save_path(app: AppHandle, window: WebviewWindow, suggested: Option<String>) -> Option<String> {
    let mut dialog = app.dialog().file().add_filter("Markdown", &["md", "markdown"]).set_parent(&window);
    match suggested.as_deref().map(Path::new) {
        Some(path) if path.is_absolute() => {
            if let Some(dir) = path.parent() {
                dialog = dialog.set_directory(dir);
            }
            if let Some(name) = path.file_name() {
                dialog = dialog.set_file_name(name.to_string_lossy());
            }
        }
        Some(name) => dialog = dialog.set_file_name(name.to_string_lossy()),
        None => dialog = dialog.set_file_name("Untitled.md"),
    }
    let path = dialog.blocking_save_file()?.into_path().ok()?;
    Some(path.to_string_lossy().into_owned())
}

/// Asks where the PDF of a document should go, suggesting the document's own name.
#[tauri::command]
async fn pick_pdf_path(app: AppHandle, window: WebviewWindow, document: Option<String>) -> Option<String> {
    let document = PathBuf::from(document.unwrap_or_else(|| "Untitled".into()));
    let name = document.with_extension("pdf").file_name()?.to_string_lossy().into_owned();
    let mut dialog = app.dialog().file().add_filter("PDF", &["pdf"]).set_parent(&window).set_file_name(name);
    if let Some(dir) = document.parent().filter(|dir| dir.is_absolute()) {
        dialog = dialog.set_directory(dir);
    }
    let path = dialog.blocking_save_file()?.into_path().ok()?;
    Some(path.to_string_lossy().into_owned())
}

/// Writes the page's print version to a PDF. Async, so the wait is not on the main thread.
#[tauri::command]
async fn export_pdf(window: WebviewWindow, path: String) -> Result<(), String> {
    pdf::export(&window, Path::new(&path)).map_err(|err| format!("Could not export {path}: {err}"))
}

/// Asks what to do with unsaved changes: `save`, `discard` or `cancel`.
#[tauri::command]
async fn confirm_close(app: AppHandle, window: WebviewWindow, name: String) -> &'static str {
    const SAVE: &str = "Save";
    const DISCARD: &str = "Don't Save";
    let answer = app
        .dialog()
        .message("Your changes will be lost if you don't save them.")
        .title(format!("Do you want to save the changes you made to {name}?"))
        .buttons(MessageDialogButtons::YesNoCancelCustom(SAVE.into(), DISCARD.into(), "Cancel".into()))
        .parent(&window)
        .blocking_show_with_result();
    match answer {
        MessageDialogResult::Yes | MessageDialogResult::Ok => "save",
        MessageDialogResult::No => "discard",
        MessageDialogResult::Custom(label) if label == SAVE => "save",
        MessageDialogResult::Custom(label) if label == DISCARD => "discard",
        _ => "cancel",
    }
}

/// The page has dealt with its unsaved changes and the window may go.
#[tauri::command]
fn close_window(window: WebviewWindow) {
    let _ = window.destroy();
}

/// The user cancelled a quit at one of the unsaved-changes questions.
#[tauri::command]
fn cancel_quit(shell: State<'_, Shell>) {
    shell.quitting.store(false, Ordering::Relaxed);
}

#[tauri::command]
fn set_watched(app: AppHandle, window: WebviewWindow, shell: State<'_, Shell>, paths: Vec<String>, active: Option<String>) {
    for path in &paths {
        if !lock(&shell.seen).contains_key(path) {
            shell.note_version(path);
        }
    }
    lock(&shell.watched).insert(window.label().to_owned(), paths);
    lock(&shell.showing).insert(window.label().to_owned(), active);
    save_session(&app);
}

/// Remembers the open tabs of every window, front window last, for the next start.
fn save_session(app: &AppHandle) {
    let shell = app.state::<Shell>();
    // A benchmark run must not change what the app opens next time, and quitting closes nothing.
    if bench(app).is_some() || shell.quitting.load(Ordering::Relaxed) {
        return;
    }
    let order = lock(&shell.focus).clone();
    let watched = lock(&shell.watched);
    let mut session: Vec<String> = Vec::new();
    for path in order.iter().filter_map(|label| watched.get(label)).flatten() {
        if !session.contains(path) {
            session.push(path.clone());
        }
    }
    let active = order.last().and_then(|label| lock(&shell.showing).get(label).cloned()).flatten();
    drop(watched);
    let mut settings = lock(&shell.settings);
    if settings.session != session || settings.session_active != active {
        settings.session = session;
        settings.session_active = active;
        let _ = settings.save(&shell.config_dir);
    }
}

/// The tabs of the last run that still exist, to open at the start of this one.
fn last_session(app: &AppHandle) -> (Vec<PathBuf>, Option<String>) {
    if bench(app).is_some() {
        return (Vec::new(), None);
    }
    let shell = app.state::<Shell>();
    let settings = lock(&shell.settings);
    let paths = settings.session.iter().map(PathBuf::from).filter(|path| path.is_file()).collect();
    (paths, settings.session_active.clone())
}

#[tauri::command]
fn resolve_link(document: String, href: String) -> Option<String> {
    files::resolve_link(Path::new(&document), &href).map(|path| path.to_string_lossy().into_owned())
}

#[tauri::command]
fn resolve_wiki(document: String, name: String) -> Option<String> {
    files::resolve_wiki(Path::new(&document), &name).map(|path| path.to_string_lossy().into_owned())
}

#[tauri::command]
async fn read_image(document: String, src: String) -> Result<String, String> {
    files::read_image(Path::new(&document), &src)
}

#[tauri::command]
fn set_text_scale(shell: State<'_, Shell>, scale: f64) -> f64 {
    let mut settings = lock(&shell.settings);
    settings.text_scale = settings::clamp_scale(scale);
    let _ = settings.save(&shell.config_dir);
    settings.text_scale
}

fn window_gone(app: &AppHandle, label: &str) {
    pdf::window_closed(label);
    let shell = app.state::<Shell>();
    lock(&shell.inboxes).remove(label);
    lock(&shell.focus).retain(|known| known != label);
    lock(&shell.watched).remove(label);
    lock(&shell.showing).remove(label);
    // Closing the last window is not closing its tabs: they come back at the next start.
    if !lock(&shell.watched).is_empty() {
        save_session(app);
    }
    let others = app.webview_windows().keys().any(|known| known != label);
    if shell.quitting.load(Ordering::Relaxed) && !others {
        app.exit(0);
    }
}

pub fn run(t_main: f64) {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .manage(Bench::from_env(t_main))
        .invoke_handler(tauri::generate_handler![
            frontend_ready,
            read_document,
            save_document,
            pick_save_path,
            pick_pdf_path,
            export_pdf,
            confirm_close,
            close_window,
            cancel_quit,
            set_watched,
            resolve_link,
            resolve_wiki,
            read_image,
            set_text_scale,
            bench::bench_report
        ])
        .on_menu_event(|app, event| on_menu(app, event.id().as_ref()))
        .build(tauri::generate_context!());
    let app = match app {
        Ok(app) => app,
        Err(err) => {
            eprintln!("alva: could not start: {err}");
            std::process::exit(1);
        }
    };
    let config_dir = app.path().app_config_dir().unwrap_or_else(|_| std::env::temp_dir().join("alva"));
    app.manage(Shell::new(config_dir));
    if let Some(bench) = bench(app.handle()) {
        bench.mark("tBuilt");
    }
    watch_files(app.handle().clone());

    app.run(|app, event| match event {
        RunEvent::Ready => {
            let shell = app.state::<Shell>();
            refresh_menu(app, &lock(&shell.settings));
        }
        // A double-clicked file arrives as an open-document event, not as a command-line argument.
        #[cfg(target_os = "macos")]
        RunEvent::Opened { urls } => {
            if let Some(bench) = bench(app) {
                bench.mark_open();
            }
            let paths = open::markdown_paths(&urls);
            let starting = !app.state::<Shell>().launched.load(Ordering::Relaxed) && front_window(app).is_none();
            if !paths.is_empty() && starting {
                // A file opened by starting the app goes on top of the tabs from last time.
                let (mut all, _) = last_session(app);
                all.retain(|known| !paths.contains(known));
                all.extend(paths.iter().cloned());
                let payload = open::load(&all);
                let opened: Vec<String> = payload.files.iter().rev().take(paths.len()).map(|file| file.path.clone()).collect();
                deliver(app, payload);
                remember(app, &opened);
            } else if !paths.is_empty() {
                open_paths(app, &paths);
            } else if front_window(app).is_none() {
                deliver(app, OpenPayload::default());
            }
        }
        // The first idle moment comes after any open-document event that was part of the launch. If none created a
        // window, the app was started on its own and gets an empty one.
        RunEvent::MainEventsCleared => {
            let shell = app.state::<Shell>();
            if !shell.launched.swap(true, Ordering::Relaxed) && app.webview_windows().is_empty() {
                let (paths, active) = last_session(app);
                let mut payload = open::load(&paths);
                // A file that has gone since is simply not there any more.
                payload.errors.clear();
                payload.active = active;
                deliver(app, payload);
            }
        }
        // Clicking the Dock icon: a new window when there is none, otherwise bring the front one back.
        #[cfg(target_os = "macos")]
        RunEvent::Reopen { .. } => match front_window(app) {
            Some(window) => {
                let _ = window.unminimize();
                let _ = window.show();
                let _ = window.set_focus();
            }
            None => deliver(app, OpenPayload::default()),
        },
        RunEvent::WindowEvent { label, event, .. } => match event {
            WindowEvent::Focused(true) => {
                let shell = app.state::<Shell>();
                let mut focus = lock(&shell.focus);
                focus.retain(|known| *known != label);
                focus.push(label);
            }
            WindowEvent::CloseRequested { api, .. } => {
                if let Some(window) = app.get_webview_window(&label) {
                    api.prevent_close();
                    ask_to_close(app, &window, false);
                }
            }
            WindowEvent::DragDrop(DragDropEvent::Drop { paths, .. }) => {
                let dropped: Vec<PathBuf> = paths.into_iter().filter(|path| files::is_markdown(path)).collect();
                if !dropped.is_empty() {
                    let shell = app.state::<Shell>();
                    let mut focus = lock(&shell.focus);
                    focus.retain(|known| *known != label);
                    focus.push(label);
                    drop(focus);
                    open_paths(app, &dropped);
                }
            }
            WindowEvent::Destroyed => window_gone(app, &label),
            _ => {}
        },
        // Closing the last window leaves the app running, so the next open is a warm one. Quit still quits.
        RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
        _ => {}
    });
}
