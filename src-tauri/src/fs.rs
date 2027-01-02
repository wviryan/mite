use std::collections::HashSet;
use std::fs::File;
use std::io::Read;
use std::os::unix::fs::MetadataExt;
use std::path::{Path, PathBuf};
use std::process::Command;

use serde::Serialize;
use tauri::{AppHandle, Manager, Runtime};
use trash::TrashContext;
use trash::macos::{DeleteMethod, TrashContextExtMacos};

use crate::error::Error;
use crate::git::{failure, git, inside_work_tree, stdout};

#[derive(Serialize)]
pub struct Entry {
    name: String,
    path: String,
    is_dir: bool,
    ignored: bool,
}

/// One level of `path`, directories first, without `.git`; gitignored entries are flagged, not hidden.
#[tauri::command(async)]
pub fn list_dir(path: &Path) -> Result<Vec<Entry>, Error> {
    let mut entries = Vec::new();
    for found in std::fs::read_dir(path).map_err(|e| Error::path(path, e))? {
        let found = found.map_err(|e| Error::path(path, e))?;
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

/// Whether a change to any of `paths` under `root` can change what git reports: not so when git ignores them all.
#[tauri::command(async)]
pub fn affects_git(root: &Path, paths: Vec<PathBuf>) -> Result<bool, Error> {
    let mut names = Vec::new();
    for path in &paths {
        match path.strip_prefix(root) {
            // `root` itself means anything may have changed, and git's own folder is never "ignored".
            Ok(name) if !name.as_os_str().is_empty() && !name.iter().any(|part| part == ".git") => {
                names.push(name.to_string_lossy())
            }
            _ => return Ok(true),
        }
    }
    let ignored = git_ignored(root, names.iter().map(|name| name.as_ref()))?;
    Ok(names.iter().any(|name| !ignored.contains(name.as_ref())))
}

/// The `names` in `dir` that git ignores, including everything inside an ignored folder.
/// A tracked file, or a folder holding one, is never ignored. Outside a git work tree nothing is.
fn git_ignored<'a>(dir: &Path, names: impl Iterator<Item = &'a str>) -> Result<HashSet<String>, Error> {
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
        _ => return Err(failure(&out)),
    }
    let mut ignored: HashSet<String> = String::from_utf8_lossy(&out.stdout)
        .split_terminator('\0')
        .map(String::from)
        .collect();
    if !ignored.is_empty() {
        let tracked = stdout(dir, &["ls-files", "-z", "--", "."])?;
        for file in tracked.split_terminator('\0') {
            ignored.remove(file);
            for (end, _) in file.match_indices('/') {
                ignored.remove(&file[..end]);
            }
        }
    }
    Ok(ignored)
}

#[tauri::command(async)]
pub fn read_file(path: &Path) -> Result<String, Error> {
    std::fs::read_to_string(path).map_err(|e| Error::path(path, e))
}

/// How far into a file a NUL byte is looked for.
const BINARY_PROBE: u64 = 8 * 1024;

/// Whether `path` holds no text: a NUL byte near its start, as search skips such files.
#[tauri::command(async)]
pub fn check_is_binary(path: &Path) -> Result<bool, Error> {
    let mut start = Vec::new();
    File::open(path)
        .and_then(|file| file.take(BINARY_PROBE).read_to_end(&mut start))
        .map_err(|e| Error::path(path, e))?;
    Ok(start.contains(&0))
}

/// Whether `path` starts with the PDF signature. Only then does the asset protocol, which judges a file by its content,
/// serve it as a PDF: an HTML file named .pdf would come as a page whose scripts run.
#[tauri::command(async)]
pub fn check_is_pdf(path: &Path) -> Result<bool, Error> {
    let mut start = Vec::new();
    File::open(path)
        .and_then(|file| file.take(4).read_to_end(&mut start))
        .map_err(|e| Error::path(path, e))?;
    Ok(start == b"%PDF")
}

/// Lets the webview load each of `paths` that is `loadable`, from within the folder `inside` when given, over the asset
/// protocol, whose configured scope is empty. The others are left out, so a Markdown file naming a key file, a file
/// outside its folder or a missing image shows a broken image.
#[tauri::command(async)]
pub fn allow_asset<R: Runtime>(app: AppHandle<R>, paths: Vec<PathBuf>, inside: Option<PathBuf>) -> Result<(), Error> {
    let inside = inside
        .map(|dir| dir.canonicalize().map_err(|e| Error::path(&dir, e)))
        .transpose()?;
    let scope = app.asset_protocol_scope();
    for path in paths.into_iter().filter(|path| loadable(path, inside.as_deref())) {
        scope.allow_file(path)?;
    }
    Ok(())
}

/// Extensions of the files the media view and Markdown images show: `mediaKind` and `isSvg` in the frontend.
const MEDIA: [&str; 20] = [
    "png", "jpg", "jpeg", "gif", "webp", "ico", "bmp", "svg", "mp3", "m4a", "aac", "wav", "flac", "ogg", "opus", "mp4",
    "m4v", "mov", "webm", "pdf",
];

/// Whether `path` is a media file that exists, within the folder `inside` (spelled without links) when given, judged
/// by where a link leads.
fn loadable(path: &Path, inside: Option<&Path>) -> bool {
    let Ok(real) = path.canonicalize() else { return false };
    if inside.is_some_and(|dir| !real.starts_with(dir)) {
        return false;
    }
    let ext = real
        .extension()
        .and_then(|ext| ext.to_str())
        .map(str::to_ascii_lowercase);
    ext.is_some_and(|ext| MEDIA.contains(&ext.as_str()))
}

/// The length of `path` in bytes.
#[tauri::command(async)]
pub fn read_file_size(path: &Path) -> Result<u64, Error> {
    let metadata = std::fs::metadata(path).map_err(|e| Error::path(path, e))?;
    Ok(metadata.len())
}

/// A mark of `path`'s size and modification time, which changes whenever the file is written.
#[tauri::command(async)]
pub fn read_file_stamp(path: &Path) -> Result<String, Error> {
    let metadata = std::fs::metadata(path).map_err(|e| Error::path(path, e))?;
    Ok(format!(
        "{}-{}.{}",
        metadata.len(),
        metadata.mtime(),
        metadata.mtime_nsec()
    ))
}

/// Whether something is at `path`; a path that can't be checked counts as there.
#[tauri::command(async)]
pub fn check_path_exists(path: &Path) -> bool {
    path.try_exists().unwrap_or(true)
}

#[tauri::command(async)]
pub fn write_file(path: &Path, contents: &str) -> Result<(), Error> {
    std::fs::write(path, contents).map_err(|e| Error::path(path, e))
}

/// The `paths` that are folders, for picking what a drop can open.
#[tauri::command(async)]
pub fn filter_folders(mut paths: Vec<PathBuf>) -> Vec<PathBuf> {
    paths.retain(|path| path.is_dir());
    paths
}

/// Copies the files and folders `paths` into the folder `dir`, refusing to replace anything already there.
/// The first failure stops the rest. Async, so a large copy doesn't freeze the window.
#[tauri::command(async)]
pub fn copy_into(paths: Vec<PathBuf>, dir: &Path) -> Result<(), Error> {
    for path in paths {
        let to = dir.join(
            path.file_name()
                .ok_or_else(|| Error::Message(format!("{} has no name", path.display())))?,
        );
        if to.symlink_metadata().is_ok() {
            return Err(Error::Message(format!("{} already exists", to.display())));
        }
        let real = |path: &Path| path.canonicalize();
        if path.is_dir() && real(dir)?.starts_with(real(&path)?) {
            return Err(Error::Message("cannot copy a folder into itself".into()));
        }
        // `cp` copies folders whole and links as links.
        let out = Command::new("cp")
            .arg("-R")
            .arg(&path)
            .arg(&to)
            .output()
            .map_err(|e| Error::Message(format!("cp: {e}")))?;
        if !out.status.success() {
            return Err(Error::Message(String::from_utf8_lossy(&out.stderr).into_owned()));
        }
    }
    Ok(())
}

/// Creates an empty file, refusing to replace an existing one.
#[tauri::command(async)]
pub fn create_file(path: &Path) -> Result<(), Error> {
    File::create_new(path).map(drop).map_err(|e| Error::path(path, e))
}

#[tauri::command(async)]
pub fn create_dir(path: &Path) -> Result<(), Error> {
    std::fs::create_dir(path).map_err(|e| Error::path(path, e))
}

/// Renames or moves `from` to `to`, refusing to replace anything already there.
#[tauri::command(async)]
pub fn rename_path(from: &Path, to: &Path) -> Result<(), Error> {
    if to != from && to.starts_with(from) {
        return Err(Error::Message("cannot move a folder into itself".into()));
    }
    if let Ok(target) = to.symlink_metadata() {
        let source = from.symlink_metadata().map_err(|e| Error::path(from, e))?;
        // On a case-insensitive disk, a case-only rename finds `from` itself at `to`.
        if (source.dev(), source.ino()) != (target.dev(), target.ino()) {
            return Err(Error::Message(format!("{} already exists", to.display())));
        }
    }
    std::fs::rename(from, to).map_err(|e| Error::path(from, e))
}

#[tauri::command(async)]
pub fn trash_paths(paths: Vec<PathBuf>) -> Result<(), Error> {
    let mut trash = TrashContext::new();
    // The default method drives Finder, which needs the user to grant mite automation access.
    trash.set_delete_method(DeleteMethod::NsFileManager);
    trash.delete_all(paths).map_err(Error::message)
}

/// Whether `path` is a file, or a link to one.
#[tauri::command(async)]
pub fn check_is_file(path: &Path) -> bool {
    path.is_file()
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::git::tests::run;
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
        run(dir.path(), &["init", "-q"]);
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
    fn allows_the_webview_to_load_only_the_listed_files() {
        let dir = folder(&[("a.png", ""), ("b.png", "")]);
        let app = tauri::test::mock_app();

        allow_asset(app.handle().clone(), vec![dir.path().join("a.png")], None).unwrap();

        let scope = app.asset_protocol_scope();
        assert!(scope.is_allowed(dir.path().join("a.png")));
        assert!(!scope.is_allowed(dir.path().join("b.png")));
    }

    #[test]
    fn allows_only_media_files_within_the_given_folder_judged_by_where_links_lead() {
        let dir = folder(&[("docs/in.png", ""), ("docs/id_rsa", ""), ("out.png", "")]);
        let docs = dir.path().join("docs");
        std::os::unix::fs::symlink(docs.join("id_rsa"), docs.join("key.png")).unwrap();
        std::os::unix::fs::symlink(dir.path().join("out.png"), docs.join("link.png")).unwrap();
        let names = ["in.png", "id_rsa", "key.png", "link.png", "../out.png"];
        let app = tauri::test::mock_app();

        let paths = names.map(|name| docs.join(name)).to_vec();
        allow_asset(app.handle().clone(), paths, Some(docs.clone())).unwrap();

        let scope = app.asset_protocol_scope();
        let allowed = names.map(|name| scope.is_allowed(docs.join(name)));
        assert_eq!(allowed, [true, false, false, false, false]);
    }

    #[test]
    fn a_file_with_a_nul_byte_near_its_start_is_binary() {
        let late = format!("{}\0", "a".repeat(BINARY_PROBE as usize));
        let dir = folder(&[("text", "one\n"), ("binary", "PK\0\x03"), ("late", &late)]);
        let binary = |name| check_is_binary(&dir.path().join(name)).unwrap();

        assert_eq!([binary("text"), binary("binary"), binary("late")], [false, true, false]);
    }

    #[test]
    fn only_a_file_starting_with_the_pdf_signature_is_a_pdf() {
        let dir = folder(&[
            ("real.pdf", "%PDF-1.7\n"),
            ("page.pdf", "<html>%PDF-1.7"),
            ("empty.pdf", ""),
        ]);
        let pdf = |name| check_is_pdf(&dir.path().join(name)).unwrap();

        assert_eq!(
            [pdf("real.pdf"), pdf("page.pdf"), pdf("empty.pdf")],
            [true, false, false]
        );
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
    fn only_paths_git_ignores_leave_git_unaffected() {
        let dir = repo(&[(".gitignore", "*.log\nout/\n"), ("out/deep/kept", ""), ("out/new", "")]);
        let root = dir.path();
        git(root, &["add", "-f", "out/deep/kept"], "").unwrap();
        let affects = |names: &[&str]| affects_git(root, names.iter().map(|name| root.join(name)).collect()).unwrap();

        assert!(!affects(&["out/new", "out/deep/other", "app.log"]));
        for name in ["a.rs", "out/deep/kept", "out/deep", ".git/index"] {
            assert!(affects(&["out/new", name]), "{name}");
        }
        // The folder itself: the watcher lost track of what changed.
        assert!(affects(&[""]));
    }

    #[test]
    fn every_path_affects_git_outside_a_repository() {
        let dir = folder(&[(".gitignore", "*.log\n"), ("app.log", "")]);

        assert!(affects_git(dir.path(), vec![dir.path().join("app.log")]).unwrap());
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
    fn read_error_names_the_file() {
        let dir = folder(&[]);
        let path = dir.path().join("gone");

        let error = read_file(&path).unwrap_err().to_string();

        assert!(error.starts_with(&format!("{}: ", path.display())), "{error}");
    }

    #[test]
    fn list_and_write_errors_name_the_path() {
        let dir = folder(&[]);
        let path = dir.path().join("gone/file");
        let named = |error: Error| error.to_string().starts_with(&format!("{}: ", path.display()));

        assert!(named(list_dir(&path).err().unwrap()));
        assert!(named(write_file(&path, "").unwrap_err()));
    }

    #[test]
    fn create_and_rename_errors_name_the_path() {
        let dir = folder(&[("a/x", "")]);
        let (taken, gone) = (dir.path().join("a"), dir.path().join("gone"));
        let named = |result: Result<(), Error>, path: &Path| {
            let error = result.unwrap_err().to_string();
            assert!(error.starts_with(&format!("{}: ", path.display())), "{error}");
        };

        named(create_file(&taken), &taken);
        named(create_dir(&taken), &taken);
        named(rename_path(&gone, &dir.path().join("b")), &gone);
        named(rename_path(&gone, &taken), &gone);
    }

    #[test]
    fn file_size_is_the_byte_count() {
        let dir = folder(&[("a", "h\u{e9}llo")]);

        assert_eq!(read_file_size(&dir.path().join("a")).unwrap(), 6);
        let missing = dir.path().join("missing");
        let error = read_file_size(&missing).unwrap_err().to_string();
        assert!(error.starts_with(&format!("{}: ", missing.display())), "{error}");
    }

    #[test]
    fn path_exists_says_no_only_for_a_path_known_to_be_missing() {
        let dir = folder(&[("locked/x", "")]);
        let locked = dir.path().join("locked");
        let mode = |mode| fs::set_permissions(&locked, fs::Permissions::from_mode(mode)).unwrap();

        assert!(!check_path_exists(&dir.path().join("gone")));
        assert!(check_path_exists(&locked.join("x")));
        mode(0o000);
        let hidden = check_path_exists(&locked.join("x"));
        mode(0o755);
        assert!(hidden);
    }

    #[test]
    fn is_file_is_true_only_for_a_file() {
        let dir = folder(&[("sub/x", "")]);

        assert!(check_is_file(&dir.path().join("sub/x")));
        assert!(!check_is_file(&dir.path().join("sub")));
        assert!(!check_is_file(&dir.path().join("gone")));
    }

    #[test]
    fn folders_keeps_only_the_directories() {
        let dir = folder(&[("a.txt", ""), ("sub/x", "")]);

        let kept = filter_folders(vec![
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

        assert!(refused.unwrap_err().to_string().ends_with("already exists"));
        assert_eq!(names(&dir.path().join("to/sub")), ["old"]);
    }

    #[test]
    fn copy_into_refuses_to_copy_a_folder_into_itself() {
        let dir = folder(&[("a/b/x", "")]);

        let refused = copy_into(vec![dir.path().join("a")], &dir.path().join("a/b"));

        assert_eq!(refused.unwrap_err().to_string(), "cannot copy a folder into itself");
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

        assert_eq!(refused.unwrap_err().to_string(), "cannot move a folder into itself");
        assert!(dir.path().join("a/b/x").exists());
    }

    #[test]
    fn rename_moves_into_another_folder() {
        let dir = folder(&[("a.txt", "a"), ("sub/x", "")]);

        rename_path(&dir.path().join("a.txt"), &dir.path().join("sub/a.txt")).unwrap();

        assert_eq!(fs::read_to_string(dir.path().join("sub/a.txt")).unwrap(), "a");
        assert!(!dir.path().join("a.txt").exists());
    }
}

#[cfg(test)]
mod bench {
    use super::*;
    use crate::bench::{clone, generated, time};

    #[test]
    #[ignore = "bench: `make bench`"]
    fn bench_ignored_files() {
        // The generated folder's `mixed` holds as many ignored files as others; a clone is listed at its root.
        let (dir, _guard) = match clone() {
            Some(root) => (root, None),
            None => {
                let repo = generated();
                (repo.path().join("mixed"), Some(repo))
            }
        };

        time("ignored files", || list_dir(&dir).unwrap());
    }
}
