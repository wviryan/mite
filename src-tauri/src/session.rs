use std::path::Path;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Runtime};

use crate::config::write_json;
use crate::error::Error;

/// What was open, restored at the next start: the folders and the focused one.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    folders: Vec<Folder>,
    active: Option<String>,
}

/// An open folder: its editor tabs, how many terminals it had and whether they filled the main area.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Folder {
    root: String,
    tabs: Vec<OpenTab>,
    active_tab: Option<String>,
    terminals: u32,
    shown: bool,
}

/// An editor tab; `cursor` is its offset in the editor's text.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OpenTab {
    path: String,
    cursor: usize,
}

/// The session from `<app config dir>/session.json`, without what is gone from disk since.
#[tauri::command(async)]
pub fn load_session<R: Runtime>(app: AppHandle<R>) -> Result<Option<Session>, Error> {
    let dir = app.path().app_config_dir()?;
    read_session(&dir.join("session.json"))
}

#[tauri::command(async)]
pub fn save_session<R: Runtime>(app: AppHandle<R>, session: Session) -> Result<(), Error> {
    let dir = app.path().app_config_dir()?;
    write_json(&dir.join("session.json"), &session)
}

/// No file means no session; unreadable or malformed JSON is an error naming the file.
fn read_session(path: &Path) -> Result<Option<Session>, Error> {
    let text = match std::fs::read_to_string(path) {
        Ok(text) => text,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => {
            return Err(Error::Path {
                path: path.to_path_buf(),
                source: e.into(),
            });
        }
    };
    let mut session: Session = serde_json::from_str(&text).map_err(|e| Error::Path {
        path: path.to_path_buf(),
        source: e.into(),
    })?;
    drop_missing(&mut session);
    Ok(Some(session))
}

/// Drops folders and files no longer on disk, and unsets a focus that pointed at one.
fn drop_missing(session: &mut Session) {
    session.folders.retain(|folder| Path::new(&folder.root).is_dir());
    for folder in &mut session.folders {
        folder.tabs.retain(|tab| Path::new(&tab.path).is_file());
        folder
            .active_tab
            .take_if(|path| !folder.tabs.iter().any(|tab| tab.path == *path));
    }
    session
        .active
        .take_if(|root| !session.folders.iter().any(|folder| folder.root == *root));
}

#[cfg(test)]
mod tests {
    use super::*;

    fn folder(root: &Path, files: &[&Path], active_tab: &Path) -> Folder {
        let text = |path: &Path| path.to_str().unwrap().to_string();
        Folder {
            root: text(root),
            tabs: files
                .iter()
                .map(|file| OpenTab {
                    path: text(file),
                    cursor: 3,
                })
                .collect(),
            active_tab: Some(text(active_tab)),
            terminals: 2,
            shown: true,
        }
    }

    #[test]
    fn missing_file_means_no_session() {
        let dir = tempfile::tempdir().unwrap();

        assert_eq!(read_session(&dir.path().join("session.json")).unwrap(), None);
    }

    #[test]
    fn a_written_session_reads_back() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "text").unwrap();
        let path = dir.path().join("config/session.json");
        let session = Session {
            folders: vec![folder(dir.path(), &[&file], &file)],
            active: Some(dir.path().to_str().unwrap().to_string()),
        };

        write_json(&path, &session).unwrap();

        assert_eq!(read_session(&path).unwrap(), Some(session));
        let written: Vec<_> = std::fs::read_dir(path.parent().unwrap())
            .unwrap()
            .map(|entry| entry.unwrap().file_name())
            .collect();
        assert_eq!(written, ["session.json"]);
    }

    #[test]
    fn folders_and_files_gone_from_disk_are_dropped() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("a.txt");
        std::fs::write(&file, "text").unwrap();
        let gone_file = dir.path().join("gone.txt");
        let gone_dir = dir.path().join("gone");
        let path = dir.path().join("session.json");
        let session = Session {
            folders: vec![
                folder(dir.path(), &[&file, &gone_file], &gone_file),
                folder(&gone_dir, &[], &gone_file),
            ],
            active: Some(gone_dir.to_str().unwrap().to_string()),
        };
        write_json(&path, &session).unwrap();

        let mut kept = folder(dir.path(), &[&file], &file);
        kept.active_tab = None;
        assert_eq!(
            read_session(&path).unwrap(),
            Some(Session {
                folders: vec![kept],
                active: None
            })
        );
    }

    #[test]
    fn malformed_file_is_an_error_naming_it() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("session.json");
        std::fs::write(&path, "{ not json").unwrap();

        assert!(read_session(&path).unwrap_err().to_string().contains("session.json"));
    }
}
