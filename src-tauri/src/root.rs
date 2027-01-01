use std::path::PathBuf;

use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

/// The folder given as the first CLI argument, opened at startup; `None` without one.
#[tauri::command]
pub fn initial_root() -> Result<Option<PathBuf>, String> {
    std::env::args_os()
        .nth(1)
        .map(|arg| canonical(PathBuf::from(arg)))
        .transpose()
}

/// A folder picked in a dialog; `None` when the dialog is cancelled.
/// Async because the blocking dialog must stay off the main thread.
#[tauri::command]
pub async fn pick_folder(app: AppHandle) -> Result<Option<PathBuf>, String> {
    app.dialog()
        .file()
        .blocking_pick_folder()
        .map(|folder| folder.into_path().map_err(|e| e.to_string()).and_then(canonical))
        .transpose()
}

fn canonical(path: PathBuf) -> Result<PathBuf, String> {
    path.canonicalize().map_err(|e| format!("{}: {e}", path.display()))
}
