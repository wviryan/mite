use std::path::PathBuf;

use tauri::{AppHandle, Runtime};
use tauri_plugin_dialog::DialogExt;

use crate::error::Error;

/// The folder given as the first CLI argument, opened at startup; `None` without one.
#[tauri::command(async)]
pub fn read_initial_root() -> Result<Option<PathBuf>, Error> {
    std::env::args_os()
        .nth(1)
        .map(|arg| canonical(PathBuf::from(arg)))
        .transpose()
}

/// A folder picked in a dialog; `None` when the dialog is cancelled.
/// Async because the blocking dialog must stay off the main thread.
#[tauri::command]
pub async fn pick_folder<R: Runtime>(app: AppHandle<R>) -> Result<Option<PathBuf>, Error> {
    app.dialog()
        .file()
        .blocking_pick_folder()
        .map(|folder| {
            folder
                .into_path()
                .map_err(|e| Error::Message(e.to_string()))
                .and_then(canonical)
        })
        .transpose()
}

fn canonical(path: PathBuf) -> Result<PathBuf, Error> {
    path.canonicalize().map_err(|e| Error::Path { path, source: e.into() })
}
