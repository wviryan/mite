use std::collections::HashMap;
use std::path::Path;

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Manager};

/// The user's shortcut overrides (command id -> chord or `{ chord, passToTerminal }`) from
/// `<app config dir>/keybindings.json`; the frontend checks them and merges them over its defaults.
#[tauri::command]
pub fn load_keymap(app: AppHandle) -> Result<HashMap<String, Value>, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?;
    read_keymap(&dir.join("keybindings.json"))
}

/// No file means no overrides; unreadable or malformed JSON is an error naming the file.
fn read_keymap(path: &Path) -> Result<HashMap<String, Value>, String> {
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(HashMap::new()),
        Err(e) => return Err(format!("{}: {e}", path.display())),
    };
    serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))
}

/// Writes `value` to `path` through a temporary file beside it, so a crash never leaves a half-written file;
/// creates the directory when missing.
pub(crate) fn write_json(path: &Path, value: &impl Serialize) -> Result<(), String> {
    let error = |e: std::io::Error| format!("{}: {e}", path.display());
    let text = serde_json::to_string_pretty(value).map_err(|e| format!("{}: {e}", path.display()))?;
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(error)?;
    }
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, text).map_err(error)?;
    std::fs::rename(&tmp, path).map_err(error)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn missing_file_means_no_overrides() {
        let dir = tempfile::tempdir().unwrap();

        assert_eq!(read_keymap(&dir.path().join("keybindings.json")), Ok(HashMap::new()));
    }

    #[test]
    fn reads_overrides_from_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("keybindings.json");
        std::fs::write(&path, r#"{ "file.save": "Ctrl+S" }"#).unwrap();

        let expected = HashMap::from([("file.save".to_string(), Value::from("Ctrl+S"))]);
        assert_eq!(read_keymap(&path), Ok(expected));
    }

    #[test]
    fn malformed_file_is_an_error_naming_it() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("keybindings.json");
        std::fs::write(&path, "{ not json").unwrap();

        assert!(read_keymap(&path).unwrap_err().contains("keybindings.json"));
    }
}
