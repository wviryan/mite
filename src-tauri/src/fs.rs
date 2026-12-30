use std::collections::HashSet;
use std::path::Path;

use serde::Serialize;

use crate::git::{git, inside_work_tree};

#[derive(Serialize)]
pub struct Entry {
    name: String,
    path: String,
    is_dir: bool,
    ignored: bool,
}

/// One level of `path`, directories first, without `.git`; gitignored entries are flagged, not hidden.
#[tauri::command]
pub fn list_dir(path: &Path) -> Result<Vec<Entry>, String> {
    let mut entries = Vec::new();
    for found in std::fs::read_dir(path).map_err(|e| e.to_string())? {
        let found = found.map_err(|e| e.to_string())?;
        let name = found.file_name().to_string_lossy().into_owned();
        if name == ".git" {
            continue;
        }
        entries.push(Entry {
            path: found.path().to_string_lossy().into_owned(),
            is_dir: found.path().is_dir(),
            ignored: false,
            name,
        });
    }
    let ignored = git_ignored(path, entries.iter().map(|e| e.name.as_str()))?;
    for entry in &mut entries {
        entry.ignored = ignored.contains(&entry.name);
    }
    entries.sort_by_cached_key(|e| (!e.is_dir, e.name.to_lowercase()));
    Ok(entries)
}

/// The `names` in `dir` that git ignores, including everything inside an ignored folder.
/// Outside a git work tree nothing is ignored.
fn git_ignored<'a>(dir: &Path, names: impl Iterator<Item = &'a str>) -> Result<HashSet<String>, String> {
    let mut stdin = String::new();
    for name in names {
        stdin.push_str(name);
        stdin.push('\0');
    }
    let out = git(dir, &["check-ignore", "--stdin", "-z"], &stdin)?;
    // Exit 1 means no name is ignored; anything else but 0 is a failure, unless dir is not in a repo.
    match out.status.code() {
        Some(0) | Some(1) => {}
        _ if !inside_work_tree(dir)? => return Ok(HashSet::new()),
        _ => return Err(String::from_utf8_lossy(&out.stderr).into_owned()),
    }
    Ok(String::from_utf8_lossy(&out.stdout).split_terminator('\0').map(String::from).collect())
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
pub(crate) mod tests {
    use super::*;
    use std::fs;
    use std::process::Command;

    pub(crate) fn folder(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        for (file, contents) in files {
            let file = dir.path().join(file);
            fs::create_dir_all(file.parent().unwrap()).unwrap();
            fs::write(file, contents).unwrap();
        }
        dir
    }

    pub(crate) fn repo(files: &[(&str, &str)]) -> tempfile::TempDir {
        let dir = folder(files);
        let init = Command::new("git").arg("-C").arg(dir.path()).args(["init", "-q"]).status();
        assert!(init.unwrap().success());
        dir
    }

    fn listed(path: &Path) -> Vec<(String, bool)> {
        list_dir(path).unwrap().into_iter().map(|e| (e.name, e.ignored)).collect()
    }

    fn names(path: &Path) -> Vec<String> {
        listed(path).into_iter().map(|(name, _)| name).collect()
    }

    #[test]
    fn lists_directories_first_then_names_ignoring_case_without_git_folder() {
        let dir = repo(&[("b.txt", ""), ("A.txt", ""), ("zeta/x", ""), (".editorconfig", "")]);

        assert_eq!(names(dir.path()), ["zeta", ".editorconfig", "A.txt", "b.txt"]);
    }

    #[test]
    fn flags_gitignored_entries_and_everything_inside_ignored_folders() {
        let dir = repo(&[
            (".gitignore", "*.log\nout/\n"),
            ("app.log", ""),
            ("out/nested/x", ""),
            ("kept", ""),
        ]);
        let yes = |name: &str| (name.to_string(), true);
        let no = |name: &str| (name.to_string(), false);

        assert_eq!(listed(dir.path()), [yes("out"), no(".gitignore"), yes("app.log"), no("kept")]);
        assert_eq!(listed(&dir.path().join("out")), [yes("nested")]);
        assert_eq!(listed(&dir.path().join("out/nested")), [yes("x")]);
    }

    #[test]
    fn flags_nothing_outside_a_git_repository() {
        let dir = folder(&[(".gitignore", "*.log\n"), ("app.log", "")]);

        assert_eq!(listed(dir.path()), [(".gitignore".to_string(), false), ("app.log".to_string(), false)]);
    }
}
