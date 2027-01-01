use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use tauri::{AppHandle, Manager, Runtime};

use crate::error::Error;

/// The user's shortcut overrides (command id -> chord or `{ chord, passToTerminal }`) from
/// `<app config dir>/keybindings.json`; the frontend checks them and merges them over its defaults.
#[tauri::command(async)]
pub fn load_keymap<R: Runtime>(app: AppHandle<R>) -> Result<BTreeMap<String, Value>, Error> {
    read_overrides(&app_dir(&app)?.join("keybindings.json"))
}

/// The user's setting overrides from `<app config dir>/settings.json`; the frontend checks them.
#[tauri::command(async)]
pub fn load_settings<R: Runtime>(app: AppHandle<R>) -> Result<BTreeMap<String, Value>, Error> {
    read_overrides(&app_dir(&app)?.join("settings.json"))
}

/// Sets `key` in `settings.json` or `keybindings.json`, keeping the other keys.
#[tauri::command(async)]
pub fn set_override<R: Runtime>(app: AppHandle<R>, file: &str, key: &str, value: Value) -> Result<(), Error> {
    change_override(&app_dir(&app)?, file, key, Some(value))
}

/// Removes `key` from `settings.json` or `keybindings.json`, so its default applies again.
#[tauri::command(async)]
pub fn reset_override<R: Runtime>(app: AppHandle<R>, file: &str, key: &str) -> Result<(), Error> {
    change_override(&app_dir(&app)?, file, key, None)
}

/// Where the symlinked ones of `settings.json` and `keybindings.json` point, so edits there can be watched too.
#[tauri::command(async)]
pub fn list_config_targets<R: Runtime>(app: AppHandle<R>) -> Result<Vec<String>, Error> {
    Ok(link_targets(&app_dir(&app)?))
}

/// The app config dir, created when missing so it can be watched.
#[tauri::command(async)]
pub fn read_config_dir<R: Runtime>(app: AppHandle<R>) -> Result<String, Error> {
    let dir = app_dir(&app)?;
    std::fs::create_dir_all(&dir).map_err(|e| Error::path(&dir, e))?;
    Ok(dir.to_string_lossy().into_owned())
}

fn link_targets(dir: &Path) -> Vec<String> {
    ["settings.json", "keybindings.json"]
        .into_iter()
        .map(|name| dir.join(name))
        .filter(|path| path.is_symlink())
        .filter_map(|path| path.canonicalize().ok())
        .map(|target| target.to_string_lossy().into_owned())
        .collect()
}

pub(crate) fn app_dir<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, Error> {
    Ok(app.path().app_config_dir()?)
}

fn change_override(dir: &Path, file: &str, key: &str, value: Option<Value>) -> Result<(), Error> {
    if !matches!(file, "settings" | "keybindings") {
        return Err(Error::Message(format!("unknown config file: {file}")));
    }
    let path = dir.join(format!("{file}.json"));
    let mut overrides = read_overrides(&path)?;
    match value {
        Some(value) => overrides.insert(key.to_string(), value),
        None => overrides.remove(key),
    };
    write_json(&path, &overrides)
}

fn read_overrides(path: &Path) -> Result<BTreeMap<String, Value>, Error> {
    read_json(path)
}

/// No file means the default value; unreadable or malformed JSON is an error naming the file.
pub(crate) fn read_json<T: DeserializeOwned + Default>(path: &Path) -> Result<T, Error> {
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(T::default()),
        Err(e) => {
            return Err(Error::path(path, e));
        }
    };
    serde_json::from_str(&text).map_err(|e| Error::path(path, e))
}

/// Writes `value` to `path` through a temporary file beside it, so a crash never leaves a half-written file;
/// creates the directory when missing. A symlinked `path` stays a link: its target is written.
pub(crate) fn write_json(path: &Path, value: &impl Serialize) -> Result<(), Error> {
    // `canonicalize` fails on a link whose target is missing, so that one is read; a plain missing file stays as given.
    let path = &std::fs::canonicalize(path)
        .or_else(|_| std::fs::read_link(path).map(|target| path.with_file_name("").join(target)))
        .unwrap_or_else(|_| path.to_path_buf());
    let error = |e: std::io::Error| Error::path(path, e);
    let text = serde_json::to_string_pretty(value).map_err(|e| Error::path(path, e))?;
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

        assert_eq!(
            read_overrides(&dir.path().join("keybindings.json")).unwrap(),
            BTreeMap::new()
        );
    }

    #[test]
    fn reads_overrides_from_the_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("keybindings.json");
        std::fs::write(&path, r#"{ "file.save": "Ctrl+S" }"#).unwrap();

        let expected = BTreeMap::from([("file.save".to_string(), Value::from("Ctrl+S"))]);
        assert_eq!(read_overrides(&path).unwrap(), expected);
    }

    #[test]
    fn malformed_file_is_an_error_naming_it() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("keybindings.json");
        std::fs::write(&path, "{ not json").unwrap();

        assert!(
            read_overrides(&path)
                .unwrap_err()
                .to_string()
                .contains("keybindings.json")
        );
    }

    #[test]
    fn set_adds_a_key_and_keeps_the_others() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, r#"{ "editor.fontSize": 15 }"#).unwrap();

        change_override(dir.path(), "settings", "editor.tabWidth", Some(Value::from(4))).unwrap();

        let expected = BTreeMap::from([
            ("editor.fontSize".to_string(), Value::from(15)),
            ("editor.tabWidth".to_string(), Value::from(4)),
        ]);
        assert_eq!(read_overrides(&path).unwrap(), expected);
    }

    #[test]
    fn reset_removes_only_that_key() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("keybindings.json");
        std::fs::write(&path, r#"{ "file.save": "Ctrl+S", "file.close": "" }"#).unwrap();

        change_override(dir.path(), "keybindings", "file.save", None).unwrap();

        let expected = BTreeMap::from([("file.close".to_string(), Value::from(""))]);
        assert_eq!(read_overrides(&path).unwrap(), expected);
    }

    #[test]
    fn set_creates_a_missing_file() {
        let dir = tempfile::tempdir().unwrap();

        change_override(dir.path(), "settings", "editor.fontSize", Some(Value::from(15))).unwrap();

        let expected = BTreeMap::from([("editor.fontSize".to_string(), Value::from(15))]);
        assert_eq!(read_overrides(&dir.path().join("settings.json")).unwrap(), expected);
    }

    #[test]
    fn set_keeps_a_symlinked_file_a_link() {
        let dir = tempfile::tempdir().unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        let target = elsewhere.path().join("settings.json");
        std::fs::write(&target, "{}").unwrap();
        let link = dir.path().join("settings.json");
        std::os::unix::fs::symlink(&target, &link).unwrap();

        change_override(dir.path(), "settings", "editor.fontSize", Some(Value::from(15))).unwrap();

        assert!(link.symlink_metadata().unwrap().is_symlink());
        let expected = BTreeMap::from([("editor.fontSize".to_string(), Value::from(15))]);
        assert_eq!(read_overrides(&target).unwrap(), expected);
    }

    #[test]
    fn set_keeps_a_dangling_link_and_creates_its_target() {
        let dir = tempfile::tempdir().unwrap();
        let link = dir.path().join("settings.json");
        std::os::unix::fs::symlink("dotfiles/settings.json", &link).unwrap();

        change_override(dir.path(), "settings", "editor.fontSize", Some(Value::from(15))).unwrap();

        assert!(link.symlink_metadata().unwrap().is_symlink());
        let expected = BTreeMap::from([("editor.fontSize".to_string(), Value::from(15))]);
        assert_eq!(
            read_overrides(&dir.path().join("dotfiles/settings.json")).unwrap(),
            expected
        );
    }

    #[test]
    fn a_malformed_file_is_refused_and_left_untouched() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        std::fs::write(&path, "{ not json").unwrap();

        let result = change_override(dir.path(), "settings", "editor.fontSize", Some(Value::from(15)));

        assert!(result.unwrap_err().to_string().contains("settings.json"));
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "{ not json");
    }

    #[test]
    fn only_symlinked_config_files_have_targets() {
        let dir = tempfile::tempdir().unwrap();
        let elsewhere = tempfile::tempdir().unwrap();
        let target = elsewhere.path().join("mine.json");
        std::fs::write(&target, "{}").unwrap();
        std::fs::write(dir.path().join("keybindings.json"), "{}").unwrap();
        std::os::unix::fs::symlink(&target, dir.path().join("settings.json")).unwrap();

        let expected = target.canonicalize().unwrap().to_string_lossy().into_owned();
        assert_eq!(link_targets(dir.path()), vec![expected]);
    }

    #[test]
    fn an_unknown_file_name_is_refused() {
        let dir = tempfile::tempdir().unwrap();

        assert!(change_override(dir.path(), "session", "active", None).is_err());
        assert!(!dir.path().join("session.json").exists());
    }
}
