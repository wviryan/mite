use std::collections::HashMap;
use std::path::Path;
use std::sync::Mutex;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Duration;

use notify_debouncer_mini::notify::{RecommendedWatcher, RecursiveMode};
use notify_debouncer_mini::{DebounceEventResult, DebouncedEventBatch, Debouncer, new_debouncer};
use tauri::State;
use tauri::ipc::Channel;

/// Folder watchers by id; dropping one stops it.
#[derive(Default)]
pub struct Watchers {
    next_id: AtomicU32,
    watchers: Mutex<HashMap<u32, Debouncer<RecommendedWatcher>>>,
}

impl Watchers {
    /// Watches `root`, recursively unless `shallow`; `on_change` gets the changed paths, spelled under `root` as given
    /// (FSEvents reports resolved paths, e.g. /private/var for /var). `root` itself means rescan it all.
    fn start(&self, root: &Path, shallow: bool, mut on_change: impl FnMut(Vec<String>) + Send + 'static) -> Result<u32, String> {
        let resolved = root.canonicalize().map_err(|e| format!("{}: {e}", root.display()))?;
        let given = root.to_path_buf();
        let spell = move |path: &Path| match path.strip_prefix(&resolved) {
            Ok(rel) if rel.as_os_str().is_empty() => given.clone(),
            Ok(rel) => given.join(rel),
            Err(_) => path.to_path_buf(),
        };
        let root_spelled = root.display().to_string();
        let handler = move |result: DebounceEventResult| match result {
            Ok(DebouncedEventBatch::Events(events)) => {
                on_change(events.iter().map(|e| spell(&e.path).display().to_string()).collect())
            }
            // Rescan (and any later batch kind): events were dropped, so which paths changed is unknown.
            Ok(_) => on_change(vec![root_spelled.clone()]),
            Err(e) => eprintln!("watching {root_spelled}: {e}"),
        };
        let mut debouncer = new_debouncer(Duration::from_millis(200), handler).map_err(|e| e.to_string())?;
        let mode = if shallow { RecursiveMode::NonRecursive } else { RecursiveMode::Recursive };
        debouncer.watcher().watch(root, mode).map_err(|e| e.to_string())?;
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        self.watchers.lock().unwrap().insert(id, debouncer);
        Ok(id)
    }

    /// Stops the watcher; unknown ids are already stopped.
    fn stop(&self, id: u32) {
        let watcher = self.watchers.lock().unwrap().remove(&id);
        drop(watcher);
    }
}

/// Watches the folder `path`, without its subfolders when `shallow`; `on_change` gets the paths changed in each
/// 200 ms burst.
#[tauri::command]
pub fn watch(
    watchers: State<Watchers>,
    path: &Path,
    shallow: Option<bool>,
    on_change: Channel<Vec<String>>,
) -> Result<u32, String> {
    watchers.start(path, shallow.unwrap_or(false), move |paths| {
        let _ = on_change.send(paths);
    })
}

#[tauri::command]
pub fn unwatch(watchers: State<Watchers>, id: u32) {
    watchers.stop(id)
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::{self, Receiver};
    use std::time::{Duration, Instant};

    use super::*;

    fn start(watchers: &Watchers, root: &Path) -> (u32, Receiver<Vec<String>>) {
        let (tx, rx) = mpsc::channel();
        let id = watchers.start(root, false, move |paths| tx.send(paths).unwrap_or(())).unwrap();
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
    fn a_shallow_watch_skips_subfolders() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::create_dir(dir.path().join("sub")).unwrap();
        let watchers = Watchers::default();
        let (tx, rx) = mpsc::channel();
        watchers.start(dir.path(), true, move |paths| tx.send(paths).unwrap_or(())).unwrap();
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
