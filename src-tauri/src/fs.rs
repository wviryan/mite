use std::collections::HashSet;
use std::fs::File;
use std::io::Write;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use serde::Serialize;
use trash::TrashContext;
use trash::macos::{DeleteMethod, TrashContextExtMacos};

use crate::git::{git, inside_work_tree};

#[derive(Serialize)]
pub struct Entry {
    name: String,
    path: String,
    is_dir: bool,
    ignored: bool,
}

/// One level of `path`, directories first, without `.git`; gitignored entries are flagged, not hidden.
#[tauri::command(async)]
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
/// A tracked file, or a folder holding one, is never ignored. Outside a git work tree nothing is.
fn git_ignored<'a>(dir: &Path, names: impl Iterator<Item = &'a str>) -> Result<HashSet<String>, String> {
    let mut stdin = String::new();
    for name in names {
        stdin.push_str(name);
        stdin.push('\0');
    }
    // Without `--no-index` git searches its whole index once per name: ~0.9 s for a big folder.
    let out = git(dir, &["check-ignore", "--no-index", "--stdin", "-z"], &stdin)?;
    // Exit 1 means no name is ignored; anything else but 0 is a failure, unless dir is not in a repo.
    match out.status.code() {
        Some(0) | Some(1) => {}
        _ if !inside_work_tree(dir)? => return Ok(HashSet::new()),
        _ => return Err(String::from_utf8_lossy(&out.stderr).into_owned()),
    }
    let mut ignored: HashSet<String> = String::from_utf8_lossy(&out.stdout)
        .split_terminator('\0')
        .map(String::from)
        .collect();
    if !ignored.is_empty() {
        let tracked = git(dir, &["ls-files", "-z", "--", "."], "")?;
        if !tracked.status.success() {
            return Err(String::from_utf8_lossy(&tracked.stderr).into_owned());
        }
        for file in String::from_utf8_lossy(&tracked.stdout).split_terminator('\0') {
            ignored.remove(file.split_once('/').map_or(file, |(folder, _)| folder));
        }
    }
    Ok(ignored)
}

#[tauri::command(async)]
pub fn read_file(path: &Path) -> Result<String, String> {
    std::fs::read_to_string(path).map_err(|e| e.to_string())
}

/// The length of `path` in bytes.
#[tauri::command(async)]
pub fn file_size(path: &Path) -> Result<u64, String> {
    std::fs::metadata(path).map(|m| m.len()).map_err(|e| e.to_string())
}

/// Whether something is at `path`; a path that can't be checked counts as there.
#[tauri::command(async)]
pub fn path_exists(path: &Path) -> bool {
    path.try_exists().unwrap_or(true)
}

#[tauri::command(async)]
pub fn write_file(path: &Path, contents: &str) -> Result<(), String> {
    std::fs::write(path, contents).map_err(|e| e.to_string())
}

/// The `paths` that are folders, for picking what a drop can open.
#[tauri::command(async)]
pub fn folders(mut paths: Vec<PathBuf>) -> Vec<PathBuf> {
    paths.retain(|path| path.is_dir());
    paths
}

/// Copies the files and folders `paths` into the folder `dir`, refusing to replace anything already there.
/// The first failure stops the rest. Async, so a large copy doesn't freeze the window.
#[tauri::command(async)]
pub fn copy_into(paths: Vec<PathBuf>, dir: &Path) -> Result<(), String> {
    for path in paths {
        let to = dir.join(
            path.file_name()
                .ok_or_else(|| format!("{} has no name", path.display()))?,
        );
        if to.symlink_metadata().is_ok() {
            return Err(format!("{} already exists", to.display()));
        }
        let real = |path: &Path| path.canonicalize().map_err(|e| e.to_string());
        if path.is_dir() && real(dir)?.starts_with(real(&path)?) {
            return Err("cannot copy a folder into itself".into());
        }
        // `cp` copies folders whole and links as links.
        let out = Command::new("cp")
            .arg("-R")
            .arg(&path)
            .arg(&to)
            .output()
            .map_err(|e| format!("cp: {e}"))?;
        if !out.status.success() {
            return Err(String::from_utf8_lossy(&out.stderr).into_owned());
        }
    }
    Ok(())
}

/// Creates an empty file, refusing to replace an existing one.
#[tauri::command(async)]
pub fn create_file(path: &Path) -> Result<(), String> {
    File::create_new(path).map(drop).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn create_dir(path: &Path) -> Result<(), String> {
    std::fs::create_dir(path).map_err(|e| e.to_string())
}

/// Renames or moves `from` to `to`, refusing to replace anything already there.
#[tauri::command(async)]
pub fn rename_path(from: &Path, to: &Path) -> Result<(), String> {
    if to != from && to.starts_with(from) {
        return Err("cannot move a folder into itself".into());
    }
    if let Ok(target) = to.symlink_metadata() {
        let source = from.symlink_metadata().map_err(|e| e.to_string())?;
        // On a case-insensitive disk, a case-only rename finds `from` itself at `to`.
        if (source.dev(), source.ino()) != (target.dev(), target.ino()) {
            return Err(format!("{} already exists", to.display()));
        }
    }
    std::fs::rename(from, to).map_err(|e| e.to_string())
}

#[tauri::command(async)]
pub fn trash_paths(paths: Vec<PathBuf>) -> Result<(), String> {
    let mut trash = TrashContext::new();
    // The default method drives Finder, which needs the user to grant mite automation access.
    trash.set_delete_method(DeleteMethod::NsFileManager);
    trash.delete_all(paths).map_err(|e| e.to_string())
}

/// Whether `path` is a file, or a link to one.
#[tauri::command(async)]
pub fn is_file(path: &Path) -> bool {
    path.is_file()
}

/// Shows `path` selected in a Finder window.
#[tauri::command(async)]
pub fn reveal_path(path: &Path) -> Result<(), String> {
    open(Command::new("open").arg("-R").arg(path))
}

/// Opens a web address in the default browser. Anything else is refused: `open` would start apps and files too.
#[tauri::command(async)]
pub fn open_url(url: &str) -> Result<(), String> {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err(format!("not a web address: {url}"));
    }
    open(Command::new("open").arg(url))
}

fn open(command: &mut Command) -> Result<(), String> {
    let out = command.output().map_err(|e| format!("open: {e}"))?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).into_owned());
    }
    Ok(())
}

#[tauri::command(async)]
pub fn copy_text(text: &str) -> Result<(), String> {
    let mut child = Command::new("pbcopy")
        .stdin(Stdio::piped())
        .spawn()
        .map_err(|e| format!("pbcopy: {e}"))?;
    let mut pipe = child.stdin.take().expect("stdin is piped");
    pipe.write_all(text.as_bytes()).map_err(|e| format!("pbcopy: {e}"))?;
    drop(pipe);
    let status = child.wait().map_err(|e| format!("pbcopy: {e}"))?;
    if !status.success() {
        return Err(format!("pbcopy exited with {status}"));
    }
    Ok(())
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use std::fs;
    use std::os::unix::fs::PermissionsExt;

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
        let init = Command::new("git")
            .arg("-C")
            .arg(dir.path())
            .args(["init", "-q"])
            .status();
        assert!(init.unwrap().success());
        dir
    }

    fn listed(path: &Path) -> Vec<(String, bool)> {
        list_dir(path)
            .unwrap()
            .into_iter()
            .map(|e| (e.name, e.ignored))
            .collect()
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

        assert_eq!(
            listed(dir.path()),
            [yes("out"), no(".gitignore"), yes("app.log"), no("kept")]
        );
        assert_eq!(listed(&dir.path().join("out")), [yes("nested")]);
        assert_eq!(listed(&dir.path().join("out/nested")), [yes("x")]);
    }

    #[test]
    fn does_not_flag_tracked_files_or_folders_holding_them() {
        let dir = repo(&[("out/kept", ""), ("out/new", ""), ("app.log", "")]);
        git(dir.path(), &["add", "out/kept", "app.log"], "").unwrap();
        fs::write(dir.path().join(".gitignore"), "*.log\nout/\n").unwrap();

        assert_eq!(listed(dir.path()).iter().filter(|(_, ignored)| *ignored).count(), 0);
        assert_eq!(
            listed(&dir.path().join("out")),
            [("kept".to_string(), false), ("new".to_string(), true)]
        );
    }

    #[test]
    fn flags_nothing_outside_a_git_repository() {
        let dir = folder(&[(".gitignore", "*.log\n"), ("app.log", "")]);

        assert_eq!(
            listed(dir.path()),
            [(".gitignore".to_string(), false), ("app.log".to_string(), false)]
        );
    }

    #[test]
    fn file_size_is_the_byte_count() {
        let dir = folder(&[("a", "h\u{e9}llo")]);

        assert_eq!(file_size(&dir.path().join("a")), Ok(6));
        assert!(file_size(&dir.path().join("missing")).is_err());
    }

    #[test]
    fn path_exists_says_no_only_for_a_path_known_to_be_missing() {
        let dir = folder(&[("locked/x", "")]);
        let locked = dir.path().join("locked");
        let mode = |mode| fs::set_permissions(&locked, fs::Permissions::from_mode(mode)).unwrap();

        assert!(!path_exists(&dir.path().join("gone")));
        assert!(path_exists(&locked.join("x")));
        mode(0o000);
        let hidden = path_exists(&locked.join("x"));
        mode(0o755);
        assert!(hidden);
    }

    #[test]
    fn is_file_is_true_only_for_a_file() {
        let dir = folder(&[("sub/x", "")]);

        assert!(is_file(&dir.path().join("sub/x")));
        assert!(!is_file(&dir.path().join("sub")));
        assert!(!is_file(&dir.path().join("gone")));
    }

    #[test]
    fn open_url_refuses_anything_but_a_web_address() {
        for url in ["file:///etc/hosts", "/Applications/Calculator.app", "-a Calculator"] {
            assert_eq!(open_url(url), Err(format!("not a web address: {url}")));
        }
    }

    #[test]
    fn folders_keeps_only_the_directories() {
        let dir = folder(&[("a.txt", ""), ("sub/x", "")]);

        let kept = folders(vec![
            dir.path().join("a.txt"),
            dir.path().join("sub"),
            dir.path().join("gone"),
        ]);

        assert_eq!(kept, [dir.path().join("sub")]);
    }

    #[test]
    fn copy_into_copies_files_and_folders_keeping_the_originals() {
        let dir = folder(&[("from/a.txt", "a"), ("from/sub/deep/b.txt", "b"), ("to/x", "")]);
        let (from, to) = (dir.path().join("from"), dir.path().join("to"));

        copy_into(vec![from.join("a.txt"), from.join("sub")], &to).unwrap();

        for root in [from, to] {
            assert_eq!(fs::read_to_string(root.join("a.txt")).unwrap(), "a");
            assert_eq!(fs::read_to_string(root.join("sub/deep/b.txt")).unwrap(), "b");
        }
    }

    #[test]
    fn copy_into_refuses_an_existing_name_and_leaves_it_untouched() {
        let dir = folder(&[("from/sub/new", "new"), ("to/sub/old", "old")]);

        let refused = copy_into(vec![dir.path().join("from/sub")], &dir.path().join("to"));

        assert!(refused.unwrap_err().ends_with("already exists"));
        assert_eq!(names(&dir.path().join("to/sub")), ["old"]);
    }

    #[test]
    fn copy_into_refuses_to_copy_a_folder_into_itself() {
        let dir = folder(&[("a/b/x", "")]);

        let refused = copy_into(vec![dir.path().join("a")], &dir.path().join("a/b"));

        assert_eq!(refused.unwrap_err(), "cannot copy a folder into itself");
        assert_eq!(names(&dir.path().join("a/b")), ["x"]);
    }

    #[test]
    fn create_refuses_an_existing_file() {
        let dir = folder(&[("a.txt", "kept")]);

        assert!(create_file(&dir.path().join("a.txt")).is_err());
        assert_eq!(fs::read_to_string(dir.path().join("a.txt")).unwrap(), "kept");
    }

    #[test]
    fn rename_refuses_an_existing_target_and_leaves_both_untouched() {
        let dir = folder(&[("a.txt", "a"), ("b.txt", "b")]);

        assert!(rename_path(&dir.path().join("a.txt"), &dir.path().join("b.txt")).is_err());
        assert_eq!(fs::read_to_string(dir.path().join("a.txt")).unwrap(), "a");
        assert_eq!(fs::read_to_string(dir.path().join("b.txt")).unwrap(), "b");
    }

    #[test]
    fn rename_changes_only_the_case_of_a_name() {
        let dir = folder(&[("a.txt", "")]);

        rename_path(&dir.path().join("a.txt"), &dir.path().join("A.txt")).unwrap();

        assert_eq!(names(dir.path()), ["A.txt"]);
    }

    #[test]
    fn rename_refuses_to_move_a_folder_into_its_own_child() {
        let dir = folder(&[("a/b/x", "")]);

        let refused = rename_path(&dir.path().join("a"), &dir.path().join("a/b/a"));

        assert_eq!(refused.unwrap_err(), "cannot move a folder into itself");
        assert!(dir.path().join("a/b/x").exists());
    }

    #[test]
    fn rename_moves_into_another_folder() {
        let dir = folder(&[("a.txt", "a"), ("sub/x", "")]);

        rename_path(&dir.path().join("a.txt"), &dir.path().join("sub/a.txt")).unwrap();

        assert_eq!(fs::read_to_string(dir.path().join("sub/a.txt")).unwrap(), "a");
        assert!(!dir.path().join("a.txt").exists());
    }

    #[test]
    fn copy_text_puts_the_text_on_the_clipboard() {
        copy_text("mite-test\nsecond line").unwrap();

        let pasted = Command::new("pbpaste").output().unwrap();
        assert_eq!(String::from_utf8(pasted.stdout).unwrap(), "mite-test\nsecond line");
    }
}
