use std::path::Path;

use ignore::WalkBuilder;
use serde::Serialize;

#[derive(Serialize)]
pub struct Entry {
    name: String,
    path: String,
    is_dir: bool,
}

/// One level of `path`, directories first, without `.git` and gitignored entries.
#[tauri::command]
pub fn list_dir(path: &Path) -> Result<Vec<Entry>, String> {
    let walk = WalkBuilder::new(path)
        .max_depth(Some(1))
        // Dotfiles are part of the project; only git's ignore rules hide entries.
        .hidden(false)
        .ignore(false)
        .filter_entry(|e| e.file_name() != ".git")
        .build();
    let mut entries = Vec::new();
    for found in walk {
        let found = found.map_err(|e| e.to_string())?;
        if found.depth() == 0 {
            continue;
        }
        entries.push(Entry {
            name: found.file_name().to_string_lossy().into_owned(),
            path: found.path().to_string_lossy().into_owned(),
            is_dir: found.path().is_dir(),
        });
    }
    entries.sort_by_cached_key(|e| (!e.is_dir, e.name.to_lowercase()));
    Ok(entries)
}

#[tauri::command]
pub fn read_file(path: &Path) -> Result<String, String> {
    std::fs::read_to_string(path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn write_file(path: &Path, contents: &str) -> Result<(), String> {
    std::fs::write(path, contents).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    fn repo(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        fs::create_dir(dir.path().join(".git")).unwrap();
        for (file, contents) in files {
            let file = dir.path().join(file);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, contents).unwrap();
        }
        dir
    }

    fn names(path: &Path) -> Vec<String> {
        list_dir(path).unwrap().into_iter().map(|e| e.name).collect()
    }

    #[test]
    fn lists_directories_first_then_names_ignoring_case() {
        let dir = repo(&[("b.txt", ""), ("A.txt", ""), ("zeta/x", ""), (".env", "")]);

        assert_eq!(names(dir.path()), ["zeta", ".env", "A.txt", "b.txt"]);
    }

    #[test]
    fn hides_gitignored_entries_at_any_depth() {
        let dir = repo(&[
            (".gitignore", "*.log\n/sub/out/\n"),
            ("app.log", ""),
            ("sub/app.log", ""),
            ("sub/out/x", ""),
            ("sub/kept", ""),
        ]);

        assert_eq!(names(dir.path()), ["sub", ".gitignore"]);
        assert_eq!(names(&dir.path().join("sub")), ["kept"]);
    }
}
