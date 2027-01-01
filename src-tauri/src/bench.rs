//! What the `bench_*` tests share: their limits, the timing, the results file and the folder they run on.
//! `make bench` runs them.

use std::hint::black_box;
use std::path::{Path, PathBuf};
use std::time::Instant;

use serde_json::{Value, json};
use tempfile::TempDir;

use crate::git::tests::{commit, run};

/// What the median run of each bench may take, in ms.
const LIMITS: [(&str, f64); 8] = [
    ("list_files", 500.0),
    ("search no match", 200.0),
    ("search common", 200.0),
    ("searches at once", 500.0),
    ("replace_in_files", 1000.0),
    ("git changes", 200.0),
    ("ignored files", 200.0),
    ("shell flood 2M lines", 3000.0),
];

/// Only reported on a real clone, which can be far larger than the generated folder.
const UNLIMITED_ON_CLONE: [&str; 2] = ["list_files", "search no match"];

/// Timed runs per bench, after one to warm up.
const RUNS: usize = 5;

/// Runs `action` and records its median time as the result of the bench `name`.
pub fn time<T>(name: &str, mut action: impl FnMut() -> T) {
    black_box(action());
    let mut times: Vec<f64> = (0..RUNS)
        .map(|_| {
            let start = Instant::now();
            black_box(action());
            start.elapsed().as_secs_f64() * 1000.0
        })
        .collect();
    times.sort_by(f64::total_cmp);
    record(name, times[RUNS / 2]);
}

/// Adds a result to `.local/bench/rust.json`, which `make bench` removes before the run.
fn record(name: &str, median_ms: f64) {
    let (_, limit) = LIMITS
        .into_iter()
        .find(|(limited, _)| *limited == name)
        .expect("every bench has a limit");
    let unlimited = clone().is_some() && UNLIMITED_ON_CLONE.contains(&name);
    let folder = Path::new(env!("CARGO_MANIFEST_DIR")).join("../.local/bench");
    std::fs::create_dir_all(&folder).unwrap();
    let file = folder.join("rust.json");
    let mut results: Vec<Value> = match std::fs::read(&file) {
        Ok(contents) => serde_json::from_slice(&contents).unwrap(),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(e) => panic!("{}: {e}", file.display()),
    };
    results.push(json!({ "name": name, "median_ms": median_ms, "limit_ms": (!unlimited).then_some(limit) }));
    std::fs::write(file, serde_json::to_vec_pretty(&results).unwrap()).unwrap();
}

/// The real clone named by `MITE_BENCH_REPO`.
pub fn clone() -> Option<PathBuf> {
    std::env::var_os("MITE_BENCH_REPO").map(PathBuf::from)
}

/// The clone, else a generated repository that is removed when the guard drops. Only for benches that don't write.
pub fn folder() -> (PathBuf, Option<TempDir>) {
    match clone() {
        Some(path) => (path, None),
        None => {
            let dir = generated();
            (dir.path().to_path_buf(), Some(dir))
        }
    }
}

/// The same pseudo-random numbers on every run.
struct Random(u64);

impl Random {
    fn below(&mut self, limit: u64) -> u64 {
        self.0 = self.0.wrapping_mul(6_364_136_223_846_793_005).wrapping_add(1);
        (self.0 >> 33) % limit
    }

    fn lines(&mut self, count: usize) -> String {
        const WORDS: [&str; 8] = ["open", "close", "read", "write", "parse", "emit", "load", "store"];
        (0..count)
            .map(|_| {
                let word = WORDS[self.below(8) as usize];
                let number = self.below(100_000);
                format!("fn {word}_{number}() {{ let value = {number}; }}\n")
            })
            .collect()
    }
}

/// A repository of about 5000 files in nested folders, with three commits, modified, untracked and ignored files, and
/// one file of about 11 MB. Every fifth source file holds `marker_old`.
pub fn generated() -> TempDir {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    let mut random = Random(42);
    let write = |file: &str, contents: &str| {
        let file = root.join(file);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, contents).unwrap();
    };
    let source = |i: usize| format!("dir{}/sub{}/file{i}.rs", i / 100, i / 20 % 5);
    write(".gitignore", "*.log\n");
    for i in 0..4000 {
        let marker = if i % 5 == 0 { "// marker_old\n" } else { "" };
        write(&source(i), &format!("{marker}{}", random.lines(40)));
    }
    for i in 0..500 {
        write(&format!("mixed/{i}.rs"), "");
        write(&format!("mixed/{i}.log"), "");
    }
    write("big.txt", &random.lines(240_000));
    run(root, &["init", "-q"]);
    run(root, &["add", "."]);
    commit(root, "one");
    for (first, message) in [(1, "two"), (2, "three")] {
        for i in (first..4000).step_by(400) {
            write(&source(i), &random.lines(40));
        }
        run(root, &["add", "."]);
        commit(root, message);
    }
    for i in (3..4000).step_by(40) {
        write(&source(i), &random.lines(40));
    }
    for i in 0..200 {
        write(&format!("new{}/file{i}.rs", i % 10), &random.lines(40));
    }
    dir
}
