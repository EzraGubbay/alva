//! What Alva remembers between runs, kept as small files in its config folder: `settings.json` and `macros.tex`.

use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};

pub const MACROS_FILE: &str = "macros.tex";
const SETTINGS_FILE: &str = "settings.json";
const RECENT_LIMIT: usize = 12;

/// The macros Alva ships with: Quire's autocomplete suggests them and MathJax does not define them.
pub const DEFAULT_MACROS: &str = "\
% Math macros for Alva: one \\newcommand per line. Saving this file applies them to every open document.
\\newcommand{\\argmin}{\\operatorname*{arg\\,min}}
\\newcommand{\\argmax}{\\operatorname*{arg\\,max}}
\\newcommand{\\KL}{\\operatorname{KL}}
";

#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum ThemeSetting {
    #[default]
    System,
    Light,
    Dark,
}

/// How wide the lines of a document may get. The widths themselves are in `tokens.css`.
#[derive(Clone, Copy, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum LineWidth {
    #[default]
    Standard,
    Wide,
    Full,
}

impl LineWidth {
    /// The page's name for it, in `data-width`.
    pub fn name(self) -> &'static str {
        match self {
            LineWidth::Standard => "standard",
            LineWidth::Wide => "wide",
            LineWidth::Full => "full",
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub theme: ThemeSetting,
    pub text_scale: f64,
    pub line_width: LineWidth,
    /// Recently opened files, newest first.
    pub recent: Vec<String>,
    /// The files that were open in tabs, to open again at the next start.
    pub session: Vec<String>,
    /// The one of them that was showing.
    pub session_active: Option<String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            theme: ThemeSetting::System,
            text_scale: 1.0,
            line_width: LineWidth::Standard,
            recent: Vec::new(),
            session: Vec::new(),
            session_active: None,
        }
    }
}

pub fn clamp_scale(scale: f64) -> f64 {
    if scale.is_finite() {
        scale.clamp(0.85, 1.6)
    } else {
        1.0
    }
}

impl Settings {
    /// A missing or damaged file gives the defaults: settings are never a reason not to start.
    pub fn load(dir: &Path) -> Settings {
        let mut settings: Settings = fs::read_to_string(dir.join(SETTINGS_FILE))
            .ok()
            .and_then(|text| serde_json::from_str(&text).ok())
            .unwrap_or_default();
        settings.text_scale = clamp_scale(settings.text_scale);
        settings
    }

    pub fn save(&self, dir: &Path) -> std::io::Result<()> {
        fs::create_dir_all(dir)?;
        let text = serde_json::to_string_pretty(self).unwrap_or_default();
        let temp = dir.join(format!("{SETTINGS_FILE}.tmp"));
        fs::write(&temp, text)?;
        fs::rename(temp, dir.join(SETTINGS_FILE))
    }

    pub fn remember(&mut self, path: &str) {
        self.recent.retain(|known| known != path);
        self.recent.insert(0, path.to_owned());
        self.recent.truncate(RECENT_LIMIT);
    }
}

pub fn macros_path(dir: &Path) -> PathBuf {
    dir.join(MACROS_FILE)
}

/// The user's macros. The file is created with the defaults the first time.
pub fn load_macros(dir: &Path) -> String {
    let path = macros_path(dir);
    match fs::read_to_string(&path) {
        Ok(text) => text,
        Err(_) => {
            let _ = fs::create_dir_all(dir);
            let _ = fs::write(&path, DEFAULT_MACROS);
            DEFAULT_MACROS.to_owned()
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("alva-settings-{}-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        dir
    }

    #[test]
    fn missing_or_damaged_settings_give_the_defaults() {
        let dir = scratch("defaults");
        assert_eq!(Settings::load(&dir), Settings::default());
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(SETTINGS_FILE), "{ not json").unwrap();
        assert_eq!(Settings::load(&dir), Settings::default());
        fs::write(dir.join(SETTINGS_FILE), r#"{"theme":"dark","textScale":9}"#).unwrap();
        let loaded = Settings::load(&dir);
        assert_eq!((loaded.theme, loaded.text_scale), (ThemeSetting::Dark, 1.6));
        // A file from before the setting existed.
        assert_eq!(loaded.line_width, LineWidth::Standard);
    }

    #[test]
    fn settings_survive_a_save() {
        let dir = scratch("save");
        let mut settings = Settings {
            theme: ThemeSetting::Light,
            text_scale: 1.25,
            line_width: LineWidth::Wide,
            session: vec![String::from("/a.md")],
            session_active: Some(String::from("/a.md")),
            ..Settings::default()
        };
        settings.remember("/a.md");
        settings.remember("/b.md");
        settings.remember("/a.md");
        settings.save(&dir).unwrap();
        let loaded = Settings::load(&dir);
        assert_eq!(loaded, settings);
        assert_eq!(loaded.recent, ["/a.md", "/b.md"]);
    }

    #[test]
    fn macros_are_created_once_and_then_left_alone() {
        let dir = scratch("macros");
        let first = load_macros(&dir);
        for name in ["\\argmin", "\\argmax", "\\KL"] {
            assert!(first.contains(name));
        }
        fs::write(macros_path(&dir), "\\newcommand{\\R}{\\mathbb{R}}\n").unwrap();
        assert_eq!(load_macros(&dir), "\\newcommand{\\R}{\\mathbb{R}}\n");
    }
}
