//! Opt-in timing for the benchmark runner. Off unless `ALVA_BENCH_LOG` names a file; then every open appends one
//! JSON line to it: wall-clock stamps taken here, plus the report the page sends once the text is on screen.

use std::collections::BTreeMap;
use std::fs::OpenOptions;
use std::io::{self, Write};
use std::path::PathBuf;
use std::sync::Mutex;

use serde_json::{json, Value};
use tauri::{State, WebviewWindow};

use crate::now_ms;
use crate::open::BenchInfo;

const SCENARIOS: [&str; 4] = ["open", "switch", "typing", "probe"];

pub struct Bench {
    log: PathBuf,
    scenario: String,
    steps: Option<String>,
    close_after: bool,
    marks: Mutex<BTreeMap<&'static str, f64>>,
}

impl Bench {
    pub fn from_env(t_main: f64) -> Option<Bench> {
        let var = |name: &str| std::env::var(name).ok();
        Bench::from_vars(
            var("ALVA_BENCH_LOG"),
            var("ALVA_BENCH_SCENARIO"),
            var("ALVA_BENCH_CLOSE"),
            var("ALVA_BENCH_STEPS"),
            t_main,
        )
    }

    pub fn from_vars(
        log: Option<String>,
        scenario: Option<String>,
        close: Option<String>,
        steps: Option<String>,
        t_main: f64,
    ) -> Option<Bench> {
        let log = log.filter(|path| !path.is_empty())?;
        let scenario = scenario
            .filter(|name| SCENARIOS.contains(&name.as_str()))
            .unwrap_or_else(|| String::from("open"));
        Some(Bench {
            log: PathBuf::from(log),
            scenario,
            steps: steps.filter(|steps| !steps.is_empty()),
            close_after: close.as_deref() == Some("1"),
            marks: Mutex::new(BTreeMap::from([("tMain", t_main)])),
        })
    }

    fn marks(&self) -> std::sync::MutexGuard<'_, BTreeMap<&'static str, f64>> {
        self.marks.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Stamps the current time under `name`, replacing an earlier stamp.
    pub fn mark(&self, name: &'static str) {
        self.marks().insert(name, now_ms());
    }

    /// Starts the stamps of a new open: only the process-wide ones survive.
    pub fn mark_open(&self) {
        let mut marks = self.marks();
        marks.retain(|name, _| matches!(*name, "tMain" | "tBuilt"));
        marks.insert("tOpened", now_ms());
    }

    pub fn info(&self) -> BenchInfo {
        BenchInfo { scenario: self.scenario.clone(), steps: self.steps.clone() }
    }

    /// Whether the window closes after each report, so the next open finds the app running without a window.
    pub fn close_after(&self) -> bool {
        self.close_after
    }

    pub fn line(&self, js: &Value) -> String {
        let mut line = json!({ "rust": *self.marks(), "js": js }).to_string();
        line.push('\n');
        line
    }

    pub fn append(&self, js: &Value) -> io::Result<()> {
        let mut file = OpenOptions::new().create(true).append(true).open(&self.log)?;
        file.write_all(self.line(js).as_bytes())
    }
}

/// The page reports here once an opened file has been painted (or a scenario has finished).
#[tauri::command]
pub fn bench_report(window: WebviewWindow, bench: State<'_, Option<Bench>>, report: Value) {
    let Some(bench) = bench.inner() else { return };
    if let Err(err) = bench.append(&report) {
        eprintln!("alva: could not write the benchmark log: {err}");
    }
    if bench.close_after() {
        let _ = window.destroy();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn bench(scenario: Option<&str>, close: Option<&str>) -> Bench {
        Bench::from_vars(Some("/nowhere/log.jsonl".into()), scenario.map(String::from), close.map(String::from), None, 5.0)
            .unwrap()
    }

    #[test]
    fn is_off_without_a_log_path() {
        assert!(Bench::from_vars(None, Some("typing".into()), Some("1".into()), None, 1.0).is_none());
        assert!(Bench::from_vars(Some(String::new()), None, None, None, 1.0).is_none());
    }

    #[test]
    fn defaults_to_the_open_scenario_and_keeping_the_window() {
        let b = bench(None, None);
        assert_eq!(b.info().scenario, "open");
        assert!(!b.close_after());
    }

    #[test]
    fn reads_scenario_and_close_flag() {
        let b = bench(Some("typing"), Some("1"));
        assert_eq!(b.info().scenario, "typing");
        assert!(b.close_after());
        assert_eq!(bench(Some("nonsense"), Some("0")).info().scenario, "open");
        assert!(!bench(None, Some("0")).close_after());
    }

    #[test]
    fn a_probe_carries_its_steps_to_the_page() {
        let b = Bench::from_vars(Some("/nowhere/log.jsonl".into()), Some("probe".into()), None, Some("raw,theme:dark".into()), 5.0)
            .unwrap();
        assert_eq!(b.info().scenario, "probe");
        assert_eq!(b.info().steps.as_deref(), Some("raw,theme:dark"));
        assert_eq!(bench(None, None).info().steps, None);
    }

    #[test]
    fn line_joins_rust_marks_with_the_page_report() {
        let b = bench(None, None);
        b.mark("tOpened");
        let line = b.line(&json!({ "painted": 9.0 }));
        assert!(line.ends_with('\n') && !line.trim_end().contains('\n'));
        let v: serde_json::Value = serde_json::from_str(&line).unwrap();
        assert_eq!(v["rust"]["tMain"], 5.0);
        assert!(v["rust"]["tOpened"].as_f64().unwrap() > 5.0);
        assert_eq!(v["js"]["painted"], 9.0);
    }

    #[test]
    fn a_new_open_forgets_the_marks_of_the_previous_one() {
        let b = bench(None, None);
        b.mark("tRead");
        b.mark("tWindowBuilt");
        b.mark_open();
        let v: serde_json::Value = serde_json::from_str(&b.line(&json!({}))).unwrap();
        assert!(v["rust"]["tOpened"].is_number());
        assert_eq!(v["rust"]["tMain"], 5.0);
        assert!(v["rust"].get("tRead").is_none() && v["rust"].get("tWindowBuilt").is_none());
    }

    #[test]
    fn appends_lines_to_the_log_file() {
        let path = std::env::temp_dir().join(format!("alva-bench-test-{}.jsonl", std::process::id()));
        let _ = std::fs::remove_file(&path);
        let b = Bench::from_vars(Some(path.to_string_lossy().into_owned()), None, None, None, 5.0).unwrap();
        b.append(&json!({ "n": 1 })).unwrap();
        b.append(&json!({ "n": 2 })).unwrap();
        let text = std::fs::read_to_string(&path).unwrap();
        assert_eq!(text.lines().count(), 2);
        let _ = std::fs::remove_file(&path);
    }
}
