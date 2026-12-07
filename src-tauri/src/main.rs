// Prevents an extra console window on Windows in release builds.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    // Stamped before anything else, so launch timings start at process entry.
    let t_main = alva_lib::now_ms();
    alva_lib::run(t_main);
}
