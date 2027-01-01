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
    /// `ignored` are left out, unless kept.
    fn start(
        &self,
        root: &Path,
        shallow: bool,
        mut on_change: impl FnMut(Vec<String>) + Send + 'static,
    ) -> Result<u32, Error> {
        let resolved = root.canonicalize().map_err(|e| Error::Path {
            path: root.to_path_buf(),
            source: e.into(),
        })?;
        let given = root.to_path_buf();
        let spell = move |path: &Path| match path.strip_prefix(&resolved) {
            Ok(rel) if rel.as_os_str().is_empty() => given.clone(),
            Ok(rel) => given.join(rel),
            Err(_) => path.to_path_buf(),
        };
        let root_spelled = root.display().to_string();
        let watched = root.to_path_buf();
        let kept = Kept::default();
        let reported = kept.clone();
        let handler = move |result: DebounceEventResult| match result {
            Ok(DebouncedEventBatch::Events(events)) => {
                let kept = reported.lock().unwrap();
                let paths: Vec<String> = events
                    .iter()
                    .map(|e| spell(&e.path))
                    .filter(|path| !path.strip_prefix(&watched).is_ok_and(ignored) || is_kept(path, &kept))
                    .map(|path| path.display().to_string())
                    .collect();
                if !paths.is_empty() {
                    on_change(paths)
                }
            }
            // Rescan (and any later batch kind): events were dropped, so which paths changed is unknown.
            Ok(_) => on_change(vec![root_spelled.clone()]),
            Err(e) => eprintln!("watching {root_spelled}: {e}"),
        };
        let mut debouncer =
            new_debouncer(Duration::from_millis(200), handler).map_err(|e| Error::Message(e.to_string()))?;
        let mode = if shallow {
            RecursiveMode::NonRecursive
        } else {
            RecursiveMode::Recursive
        };
        debouncer
            .watcher()
            .watch(root, mode)
            .map_err(|e| Error::Message(e.to_string()))?;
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
    use std::sync::mpsc::{self, Receiver};
    use std::time::{Duration, Instant};

    use super::*;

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
        let dirs = [
            "node_modules/pkg",
            "target",
            ".git/objects",
            ".git/refs/heads",
            ".git/info",
            ".git/reftable",
        ];
        for sub in dirs.into_iter().chain([
            ".git/modules/lib/objects",
            ".git/modules/lib/refs",
            ".git/modules/lib/info",
        ]) {
            std::fs::create_dir_all(root.join(sub)).unwrap();
        }
        let watchers = Watchers::default();
        let (_, rx) = start(&watchers, root);
        let write = |names: &[&str]| {
            names
                .iter()
                .for_each(|name| std::fs::write(root.join(name), "x").unwrap())
        };
        let batches = || {
            std::thread::sleep(Duration::from_secs(1));
            rx.try_iter().collect::<Vec<_>>()
        };
        let ignored = [
            "node_modules/pkg/x",
            "target/x",
            ".git/objects/x",
            ".git/index.lock",
            ".git/modules/lib/objects/x",
        ];

        write(&ignored);
        for batch in batches() {
            assert!(!batch.is_empty(), "sent an empty batch");
            for name in ignored {
                assert!(
                    !batch.contains(&root.join(name).display().to_string()),
                    "reported {name}"
                );
            }
        }

        let kept = [
            ".git/HEAD",
            ".git/index",
            ".git/packed-refs",
            ".git/refs/heads/main",
            ".git/info/exclude",
            ".git/reftable/tables.list",
            ".git/modules/lib/HEAD",
            ".git/modules/lib/index",
            ".git/modules/lib/refs/main",
            ".git/modules/lib/info/exclude",
            "a.txt",
        ];
        write(&kept);
        let seen = batches().concat();
        for name in kept {
            assert!(seen.contains(&root.join(name).display().to_string()), "missed {name}");
        }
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
        let seen = || {
            std::thread::sleep(Duration::from_secs(1));
            rx.try_iter().flatten().map(PathBuf::from).collect::<Vec<_>>()
        };
        let kept = ["node_modules/pkg/index.js", "target/x"];
        let unopened = ["node_modules/pkg/other.js", "node_modules/other/x", "target/debug/x"];

        for name in kept.iter().chain(&unopened) {
            std::fs::write(root.join(name), "x").unwrap();
        }
        let written = seen();
        for name in kept {
            assert!(written.contains(&root.join(name)), "missed {name}");
        }
        for name in unopened {
            assert!(!written.contains(&root.join(name)), "reported {name}");
        }

        // Moving a folder reports only the folder, yet takes the open file with it.
        std::fs::rename(root.join("node_modules/pkg"), root.join("node_modules/old")).unwrap();
        assert!(
            seen().contains(&root.join("node_modules/pkg")),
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
        assert!(!reported(&rx, &nested, Duration::from_secs(1)));

        let file = dir.path().join("a.txt");
        std::fs::write(&file, "x").unwrap();
        assert!(reported(&rx, &file, Duration::from_secs(2)));
    }

    #[test]
    fn reports_nothing_after_unwatch() {
        let dir = tempfile::tempdir().unwrap();
        let watchers = Watchers::default();
        let (id, rx) = start(&watchers, dir.path());
        let file = dir.path().join("a.txt");

        watchers.stop(id);
        std::fs::write(&file, "x").unwrap();

        assert!(!reported(&rx, &file, Duration::from_secs(1)));
    }

    #[test]
    fn missing_folder_is_an_error() {
        let watchers = Watchers::default();

        assert!(watchers.start(Path::new("/no/such/folder"), false, |_| {}).is_err());
    }
}
