use std::collections::HashMap;
use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{DebounceEventResult, DebouncedEventBatch, Debouncer, new_debouncer};
use tauri::State;
use tauri::ipc::Channel;

use crate::error::Error;
use crate::git::output;

/// Paths a watcher reports even inside ignored folders.
type Kept = Arc<Mutex<Vec<PathBuf>>>;

/// Folder watchers by id; dropping one stops it.
#[derive(Default)]
pub struct Watchers {
    next_id: AtomicU32,
    watchers: Mutex<HashMap<u32, (Debouncer<RecommendedWatcher>, Kept)>>,
}

impl Watchers {
    /// Watches `root`, recursively unless `shallow`; `on_change` gets the changed paths, spelled under `root` as given
    /// (FSEvents reports resolved paths, e.g. /private/var for /var). `root` itself means rescan it all. Paths that are
    /// `ignored` are left out, unless kept. A recursive watch also reports the git state that `root` keeps outside
    /// itself, as a linked worktree does.
    fn start(
        &self,
        root: &Path,
        shallow: bool,
        on_change: impl FnMut(Vec<String>) + Send + 'static,
    ) -> Result<u32, Error> {
        let resolved = root.canonicalize().map_err(|e| Error::path(root, e))?;
        let git_dirs = if shallow { None } else { git_dirs_outside(&resolved)? };
        let kept = Kept::default();
        let handler = handler(root, &resolved, kept.clone(), git_dirs.clone(), on_change);
        let mut debouncer = new_debouncer(Duration::from_millis(200), handler).map_err(Error::message)?;
        let mode = if shallow {
            RecursiveMode::NonRecursive
        } else {
            RecursiveMode::Recursive
        };
        debouncer.watcher().watch(root, mode).map_err(Error::message)?;
        if let Some(GitDirs { own, common }) = &git_dirs {
            // Not all of `common`: it holds the objects and the other worktrees' state.
            for (dir, mode) in [
                (own.clone(), RecursiveMode::NonRecursive),
                (common.clone(), RecursiveMode::NonRecursive),
                (common.join("refs"), RecursiveMode::Recursive),
            ] {
                debouncer.watcher().watch(&dir, mode).map_err(Error::message)?;
            }
        }
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        self.watchers.lock().unwrap().insert(id, (debouncer, kept));
        Ok(id)
    }

    /// Replaces the watcher's kept paths, spelled under its root: a folder keeps itself and what is directly in it, a
    /// file keeps itself and the folders holding it. Unknown ids are already stopped.
    fn keep(&self, id: u32, paths: Vec<PathBuf>) {
        if let Some((_, kept)) = self.watchers.lock().unwrap().get(&id) {
            *kept.lock().unwrap() = paths;
        }
    }

    /// Stops the watcher; unknown ids are already stopped.
    fn stop(&self, id: u32) {
        let watcher = self.watchers.lock().unwrap().remove(&id);
        drop(watcher);
    }
}

/// A repository's git folder for one work tree, and the one its work trees share.
#[derive(Clone)]
struct GitDirs {
    own: PathBuf,
    common: PathBuf,
}

impl GitDirs {
    /// Whether the branch label or git colors depend on `path`.
    fn follows(&self, path: &Path) -> bool {
        // `own` first: a linked worktree's is inside `common`.
        path.strip_prefix(&self.own)
            .or_else(|_| path.strip_prefix(&self.common))
            .is_ok_and(followed_by_git_views)
    }
}

/// The git folders of the work tree holding `root`, when they are not inside `root`; none outside a repository.
fn git_dirs_outside(root: &Path) -> Result<Option<GitDirs>, Error> {
    let args = ["rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir"];
    let Some(out) = output(root, &args)? else {
        return Ok(None);
    };
    let Some((own, common)) = out.split_once('\n') else {
        return Ok(None);
    };
    let (own, common) = (PathBuf::from(own), PathBuf::from(common));
    Ok((!own.starts_with(root)).then_some(GitDirs { own, common }))
}

/// The debouncer callback for a watch of `root`: `on_change` gets the paths as [`Watchers::start`] describes them.
/// `resolved` is `root` canonicalized; paths in `git_dirs` outside `root` pass when git views follow them.
fn handler(
    root: &Path,
    resolved: &Path,
    kept: Kept,
    git_dirs: Option<GitDirs>,
    mut on_change: impl FnMut(Vec<String>) + Send + 'static,
) -> impl FnMut(DebounceEventResult) + Send + 'static {
    let resolved = resolved.to_path_buf();
    let given = root.to_path_buf();
    let spell = move |path: &Path| match path.strip_prefix(&resolved) {
        Ok(rel) if rel.as_os_str().is_empty() => given.clone(),
        Ok(rel) => given.join(rel),
        Err(_) => path.to_path_buf(),
    };
    let root_spelled = root.display().to_string();
    let watched = root.to_path_buf();
    move |result: DebounceEventResult| match result {
        Ok(DebouncedEventBatch::Events(events)) => {
            let kept = kept.lock().unwrap();
            let paths: Vec<String> = events
                .iter()
                .map(|e| spell(&e.path))
                .filter(|path| match path.strip_prefix(&watched) {
                    Ok(inside) => !ignored(inside) || is_kept(path, &kept),
                    Err(_) => git_dirs.as_ref().is_some_and(|dirs| dirs.follows(path)),
                })
                .map(|path| path.display().to_string())
                .collect();
            if !paths.is_empty() {
                on_change(paths)
            }
        }
        // Rescan (and any later batch kind): events were dropped, so which paths changed is unknown.
        Ok(_) => on_change(vec![root_spelled.clone()]),
        Err(e) => eprintln!("watching {root_spelled}: {e}"),
    }
}

/// Whether a change to `path`, relative to the watched folder, is churn: anything inside a `node_modules` or `target`
/// folder (the folder itself is reported), or inside `.git` other than what the branch label and git colors follow.
fn ignored(path: &Path) -> bool {
    let mut parts = path.iter();
    while let Some(part) = parts.next() {
        let inside = parts.as_path();
        if inside.as_os_str().is_empty() {
            break;
        }
        if part == "node_modules" || part == "target" {
            return true;
        }
        if part == ".git" {
            return !followed_by_git_views(inside);
        }
    }
    false
}

/// Whether the branch label or git colors depend on `path`, relative to a `.git` folder; submodules keep their own
/// git folders under `modules`.
fn followed_by_git_views(path: &Path) -> bool {
    let is_state = |name: &Path| {
        ["HEAD", "index", "packed-refs"]
            .iter()
            .any(|state| name == Path::new(state))
    };
    let is_refs = |part: &OsStr| part == "refs" || part == "reftable";
    if path.ends_with("info/exclude") {
        true
    } else if path.starts_with("modules") {
        path.file_name().is_some_and(|name| is_state(Path::new(name))) || path.iter().any(is_refs)
    } else {
        is_state(path) || path.iter().next().is_some_and(is_refs)
    }
}

/// Whether `path` is one of `kept`, holds one, or is directly in one.
fn is_kept(path: &Path, kept: &[PathBuf]) -> bool {
    kept.iter()
        .any(|keep| keep.starts_with(path) || path.parent() == Some(keep))
}

/// Watches the folder `path`, without its subfolders when `shallow`; `on_change` gets the paths changed in each
/// 200 ms burst.
#[tauri::command(async)]
pub fn watch_folder(
    watchers: State<Watchers>,
    path: &Path,
    shallow: Option<bool>,
    on_change: Channel<Vec<String>>,
) -> Result<u32, Error> {
    watchers.start(path, shallow.unwrap_or(false), move |paths| {
        let _ = on_change.send(paths);
    })
}

/// Reports changes to `paths`, the open tabs and expanded folders, even where the watcher `id` ignores them.
#[tauri::command]
pub fn keep_watched(watchers: State<Watchers>, id: u32, paths: Vec<PathBuf>) {
    watchers.keep(id, paths)
}

#[tauri::command(async)]
pub fn unwatch_folder(watchers: State<Watchers>, id: u32) {
    watchers.stop(id)
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
    use std::time::{Duration, Instant};

    use super::*;
    use crate::git::stdout;
    use crate::git::tests::commit;

    fn start(watchers: &Watchers, root: &Path) -> (u32, Receiver<Vec<String>>) {
        let (tx, rx) = mpsc::channel();
        let id = watchers
            .start(root, false, move |paths| tx.send(paths).unwrap_or(()))
            .unwrap();
        (id, rx)
    }

    /// Whether `path` is reported within `wait`.
    fn reported(rx: &Receiver<Vec<String>>, path: &Path, wait: Duration) -> bool {
        let deadline = Instant::now() + wait;
        while let Ok(paths) = rx.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
            if paths.iter().any(|p| Path::new(p) == path) {
                return true;
            }
        }
        false
    }

    /// Writes `marker` and returns what is reported up to the batch holding it. Earlier writes are reported no later
    /// than that, so one that is missing is left out, not late.
    fn reported_until(rx: &Receiver<Vec<String>>, marker: &Path) -> Vec<PathBuf> {
        std::fs::write(marker, "x").unwrap();
        let deadline = Instant::now() + Duration::from_secs(2);
        let mut seen = Vec::new();
        while !seen.iter().any(|path| path == marker) {
            let batch = rx
                .recv_timeout(deadline.saturating_duration_since(Instant::now()))
                .unwrap_or_else(|e| panic!("no {marker:?} ({e}): {seen:?}"));
            assert!(!batch.is_empty(), "sent an empty batch");
            seen.extend(batch.into_iter().map(PathBuf::from));
        }
        seen
    }

    #[test]
    fn ignores_churn_in_build_output_and_git_folders() {
        for (path, expected) in [
            ("", false),
            ("a.txt", false),
            ("node_modules", false),
            ("web/target", false),
            ("node_modules/pkg/x", true),
            ("web/node_modules/x", true),
            ("target/debug/x", true),
            ("targets/x", false),
            (".gitignore", false),
            (".git", false),
            (".git/HEAD", false),
            (".git/index.lock", true),
            (".git/objects/x", true),
            ("sub/.git/index", false),
            ("sub/.git/objects/x", true),
        ] {
            assert_eq!(ignored(Path::new(path)), expected, "{path:?}");
        }
    }

    #[test]
    fn follows_only_the_git_state_that_views_show() {
        for (path, expected) in [
            ("HEAD", true),
            ("index", true),
            ("packed-refs", true),
            ("info/exclude", true),
            ("refs/heads/main", true),
            ("reftable/tables.list", true),
            ("modules/lib/HEAD", true),
            ("modules/lib/index", true),
            ("modules/lib/packed-refs", true),
            ("modules/lib/refs/main", true),
            ("modules/lib/info/exclude", true),
            ("HEAD.lock", false),
            ("index.lock", false),
            ("config", false),
            ("logs/HEAD", false),
            ("objects/ab/cd", false),
            ("modules/lib/objects/x", false),
            ("modules/lib/config", false),
        ] {
            assert_eq!(followed_by_git_views(Path::new(path)), expected, "{path:?}");
        }
    }

    #[test]
    fn keeps_open_paths_and_what_is_directly_in_open_folders() {
        // An open file and an expanded folder.
        let kept = [PathBuf::from("/r/a/open.js"), PathBuf::from("/r/b")];
        for (path, expected) in [
            ("/r/a/open.js", true),
            ("/r/a", true),
            ("/r/b", true),
            ("/r/b/x", true),
            ("/r/b/x/y", false),
            ("/r/a/other.js", false),
            ("/r/c", false),
        ] {
            assert_eq!(is_kept(Path::new(path), &kept), expected, "{path}");
        }
    }

    #[test]
    fn dropped_events_report_the_root_for_a_rescan() {
        let dir = tempfile::tempdir().unwrap();
        let (tx, rx) = mpsc::channel();
        let resolved = dir.path().canonicalize().unwrap();
        let on_change = move |paths| tx.send(paths).unwrap_or(());
        let mut handle = handler(dir.path(), &resolved, Kept::default(), None, on_change);

        handle(Ok(DebouncedEventBatch::Rescan));

        assert_eq!(rx.try_recv(), Ok(vec![dir.path().display().to_string()]));
    }

    #[test]
    fn reports_a_written_file() {
        let dir = tempfile::tempdir().unwrap();
        let watchers = Watchers::default();
        let (_, rx) = start(&watchers, dir.path());
        let file = dir.path().join("sub").join("a.txt");

        std::fs::create_dir(dir.path().join("sub")).unwrap();
        std::fs::write(&file, "x").unwrap();

        assert!(reported(&rx, &file, Duration::from_secs(2)));
    }

    #[test]
    fn drops_build_output_and_git_internals() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for sub in ["node_modules/pkg", "target", ".git/objects"] {
            std::fs::create_dir_all(root.join(sub)).unwrap();
        }
        let watchers = Watchers::default();
        let (_, rx) = start(&watchers, root);
        let ignored = ["node_modules/pkg/x", "target/x", ".git/objects/x", ".git/index.lock"];

        for name in ignored {
            std::fs::write(root.join(name), "x").unwrap();
        }
        // Past the debounce, so the ignored files are a burst of their own, which must send nothing.
        std::thread::sleep(Duration::from_millis(500));
        std::fs::write(root.join(".git/HEAD"), "x").unwrap();
        let seen = reported_until(&rx, &root.join("a.txt"));

        assert!(seen.contains(&root.join(".git/HEAD")), "missed .git/HEAD");
        for name in ignored {
            assert!(!seen.contains(&root.join(name)), "reported {name}");
        }
    }

    #[test]
    fn reports_a_commit_in_a_linked_worktree() {
        let dir = tempfile::tempdir().unwrap();
        let base = dir.path().canonicalize().unwrap();
        let (main, linked) = (base.join("main"), base.join("linked"));
        std::fs::create_dir(&main).unwrap();
        stdout(&main, &["init", "-q"]).unwrap();
        commit(&main, "first");
        stdout(&main, &["worktree", "add", "-q", "-b", "side", "../linked"]).unwrap();
        let watchers = Watchers::default();
        let (_, rx) = start(&watchers, &linked);

        commit(&linked, "second");

        let branch = main.join(".git/refs/heads/side");
        assert!(reported(&rx, &branch, Duration::from_secs(2)));
    }

    #[test]
    fn reports_kept_paths_inside_ignored_folders() {
        let dir = tempfile::tempdir().unwrap();
        let root = dir.path();
        for sub in ["node_modules/pkg", "node_modules/other", "target/debug"] {
            std::fs::create_dir_all(root.join(sub)).unwrap();
        }
        let watchers = Watchers::default();
        let (id, rx) = start(&watchers, root);
        // An open tab and an expanded folder.
        watchers.keep(id, vec![root.join("node_modules/pkg/index.js"), root.join("target")]);
        let kept = ["node_modules/pkg/index.js", "target/x"];
        let unopened = ["node_modules/pkg/other.js", "node_modules/other/x", "target/debug/x"];

        for name in kept.iter().chain(&unopened) {
            std::fs::write(root.join(name), "x").unwrap();
        }
        let written = reported_until(&rx, &root.join("a.txt"));
        for name in kept {
            assert!(written.contains(&root.join(name)), "missed {name}");
        }
        for name in unopened {
            assert!(!written.contains(&root.join(name)), "reported {name}");
        }

        // Moving a folder reports only the folder, yet takes the open file with it.
        std::fs::rename(root.join("node_modules/pkg"), root.join("node_modules/old")).unwrap();
        assert!(
            reported(&rx, &root.join("node_modules/pkg"), Duration::from_secs(2)),
            "missed the moved folder"
        );
    }

    #[test]
    fn reports_an_ignored_folder_appearing() {
        let dir = tempfile::tempdir().unwrap();
        let watchers = Watchers::default();
        let (_, rx) = start(&watchers, dir.path());
        let target = dir.path().join("target");

        std::fs::create_dir(&target).unwrap();

        assert!(reported(&rx, &target, Duration::from_secs(2)));
    }

    #[test]
    fn a_shallow_watch_skips_subfolders() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("sub")).unwrap();
        let watchers = Watchers::default();
        let (tx, rx) = mpsc::channel();
        watchers
            .start(dir.path(), true, move |paths| tx.send(paths).unwrap_or(()))
            .unwrap();
        let nested = dir.path().join("sub").join("a.txt");

        std::fs::write(&nested, "x").unwrap();
        let seen = reported_until(&rx, &dir.path().join("a.txt"));

        assert!(!seen.contains(&nested), "reported {nested:?}");
    }

    #[test]
    fn reports_nothing_after_unwatch() {
        let dir = tempfile::tempdir().unwrap();
        let watchers = Watchers::default();
        let (id, rx) = start(&watchers, dir.path());
        let file = dir.path().join("a.txt");

        watchers.stop(id);
        std::fs::write(&file, "x").unwrap();

        // Stopping drops the callback; a live watcher would report the file, or time out.
        assert_eq!(
            rx.recv_timeout(Duration::from_secs(2)),
            Err(RecvTimeoutError::Disconnected)
        );
    }

    #[test]
    fn missing_folder_is_an_error() {
        let watchers = Watchers::default();

        assert!(watchers.start(Path::new("/no/such/folder"), false, |_| {}).is_err());
    }
}
