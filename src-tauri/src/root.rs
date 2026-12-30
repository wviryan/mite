use std::path::PathBuf;

use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

/// The workspace folder: the first CLI argument, else the one picked in a dialog.
/// `None` when the dialog is cancelled. Async because the blocking dialog must stay off the main thread.
#[tauri::command]
pub async fn get_root(app: AppHandle) -> Result<Option<PathBuf>, String> {
    let picked = match std::env::args_os().nth(1) {
        Some(arg) => Some(PathBuf::from(arg)),
        None => app
            .dialog()
            .file()
            .blocking_pick_folder()
            .map(|folder| folder.into_path().map_err(|e| e.to_string()))
            .transpose()?,
    };
    picked
        .map(|path| path.canonicalize().map_err(|e| format!("{}: {e}", path.display())))
        .transpose()
}
