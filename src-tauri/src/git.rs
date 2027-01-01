use std::collections::{HashMap, HashSet};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

use serde::Serialize;

pub(crate) mod branches;
pub(crate) mod worktrees;

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum BaseKind {
    Head,
    Commit,
}

#[derive(Serialize, Debug, PartialEq)]
pub struct BaseCommit {
    hash: String,
    short: String,
    subject: String,
    kind: BaseKind,
}

/// The commits the folder at `path` can compare against: the last 50, newest first, so HEAD leads.
/// Outside a git work tree, or before the first commit, the list is empty.
#[tauri::command(async)]
pub fn base_commits(path: &Path) -> Result<Vec<BaseCommit>, String> {
    if !inside_work_tree(path)? || output(path, &["rev-parse", "--verify", "-q", "HEAD"])?.is_none() {
        return Ok(Vec::new());
    }
    log(path, &["-n", "50"])
}

/// The commits `git log` selects with `range`, newest first, HEAD marked as such.
fn log(dir: &Path, range: &[&str]) -> Result<Vec<BaseCommit>, String> {
    let head = output(dir, &["rev-parse", "HEAD"])?;
    let format = ["log", "--no-show-signature", "--format=%H%x00%h%x00%s"];
    let out = list(dir, &[&format[..], range].concat())?;
    let commits = out.lines().filter_map(|line| {
        let mut fields = line.splitn(3, '\0');
        let (hash, short, subject) = (fields.next()?, fields.next()?, fields.next()?);
        let kind = if head.as_deref() == Some(hash) {
            BaseKind::Head
        } else {
            BaseKind::Commit
        };
        Some(BaseCommit {
            hash: hash.to_owned(),
            short: short.to_owned(),
            subject: subject.to_owned(),
            kind,
        })
    });
    Ok(commits.collect())
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Change {
    Added,
    Modified,
    Deleted,
}

/// How the files under `path` differ from the commit `base`, untracked ones counting as added; keys are spelled
/// under `path`. Outside a git work tree, or when `base` names no commit, there is none.
#[tauri::command(async)]
pub fn changes(path: &Path, base: String) -> Result<Option<HashMap<PathBuf, Change>>, String> {
    let commit = format!("{base}^{{commit}}");
    if !inside_work_tree(path)? || output(path, &["rev-parse", "--verify", "-q", &commit])?.is_none() {
        return Ok(None);
    }
    // Each takes long in a large repository, so they run at the same time.
    let (diffed, untracked) = std::thread::scope(|scope| {
        let untracked = scope.spawn(|| list(path, &["ls-files", "--others", "--exclude-standard", "-z", "--", "."]));
        (diff(path, &base), untracked.join().expect("untracked listing panicked"))
    });
    let mut changes = HashMap::new();
    for (code, file) in diffed? {
        let file = path.join(file);
        let change = match code.as_str() {
            "A" => Change::Added,
            // No longer tracked, yet a file is still there.
            "D" if file.symlink_metadata().is_ok_and(|m| !m.is_dir()) => Change::Modified,
            "D" => Change::Deleted,
            _ => Change::Modified,
        };
        changes.insert(file, change);
    }
    for file in untracked?.split_terminator('\0') {
        // A nested repository is listed as a folder, with a trailing slash.
        changes
            .entry(path.join(file.trim_end_matches('/')))
            .or_insert(Change::Added);
    }
    Ok(Some(changes))
}

/// The files under `dir` that differ from `base`, each with its status letter and named from `dir`.
/// Diff would refresh the index itself, even without optional locks, so that is off. It then also lists files whose
/// stat data alone changed: `--numstat` leaves out the text ones, and binary ones are compared by hash.
fn diff(dir: &Path, base: &str) -> Result<Vec<(String, String)>, String> {
    let options = ["--raw", "--numstat", "--no-abbrev", "-z", "--no-renames", "--relative"];
    let args = [
        &["-c", "diff.autoRefreshIndex=false", "diff"][..],
        &options,
        &[base, "--", "."],
    ]
    .concat();
    let out = list(dir, &args)?;
    let mut raw = Vec::new();
    // Whether each file with a line count is binary.
    let mut counted = HashMap::new();
    let mut fields = out.split_terminator('\0');
    while let Some(field) = fields.next() {
        // `:mode mode hash hash status NUL file`, or `added TAB deleted TAB file`.
        if let Some(entry) = field.strip_prefix(':') {
            raw.extend(fields.next().map(|file| (entry, file)));
        } else if let Some((count, rest)) = field.split_once('\t') {
            counted.extend(rest.split_once('\t').map(|(_, file)| (file, count == "-")));
        }
    }
    let mut files = Vec::new();
    let mut binaries = Vec::new();
    for (entry, file) in raw {
        let [old_mode, new_mode, old_hash, _, code] = entry.split(' ').collect::<Vec<_>>()[..] else {
            continue;
        };
        let Some(&binary) = counted.get(file) else { continue };
        if binary && code == "M" && old_mode == new_mode {
            binaries.push((file, old_hash));
        }
        files.push((code.to_owned(), file.to_owned()));
    }
    let unchanged = unchanged(dir, &binaries)?;
    files.retain(|(_, file)| !unchanged.contains(file.as_str()));
    Ok(files)
}

/// Those of `files`, each with the hash it had, that still have it.
fn unchanged<'a>(dir: &Path, files: &[(&'a str, &str)]) -> Result<HashSet<&'a str>, String> {
    let mut unchanged = HashSet::new();
    // Chunked to stay under the limit on argument length.
    for chunk in files.chunks(500) {
        let names: Vec<&str> = chunk.iter().map(|&(file, _)| file).collect();
        let hashes = output(dir, &[&["hash-object", "--"][..], &names].concat())?.unwrap_or_default();
        let same = chunk.iter().zip(hashes.lines()).filter(|((_, old), new)| old == new);
        unchanged.extend(same.map(|(&(file, _), _)| file));
    }
    Ok(unchanged)
}

/// The content of `file`, a file under `path`, as committed at `base`; none when `base` lacks it or it isn't UTF-8.
#[tauri::command(async)]
pub fn base_text(path: &Path, file: &Path, base: String) -> Result<Option<String>, String> {
    let file = file
        .strip_prefix(path)
        .map_err(|e| format!("{}: {e}", file.display()))?;
    let out = git(path, &["cat-file", "blob", &format!("{base}:./{}", file.display())], "")?;
    Ok(out
        .status
        .success()
        .then(|| String::from_utf8(out.stdout).ok())
        .flatten())
}

/// Runs a git command for its effect; a failure is what git wrote to stderr.
fn succeed(dir: &Path, args: &[&str]) -> Result<(), String> {
    let out = git(dir, args, "")?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).trim().to_owned());
    }
    Ok(())
}

/// Stdout of a git command that lists files. No optional locks: it must not rewrite the index under a running
/// git command or wake the watcher.
fn list(dir: &Path, args: &[&str]) -> Result<String, String> {
    let out = git(dir, &[&["--no-optional-locks"], args].concat(), "")?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).into_owned());
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

/// Trimmed stdout of a git command that succeeded with output; none when it failed or printed nothing.
pub(crate) fn output(dir: &Path, args: &[&str]) -> Result<Option<String>, String> {
    let out = git(dir, args, "")?;
    let text = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    Ok((out.status.success() && !text.is_empty()).then_some(text))
}

pub(crate) fn inside_work_tree(dir: &Path) -> Result<bool, String> {
    let out = git(dir, &["rev-parse", "--is-inside-work-tree"], "")?;
    Ok(out.status.success() && out.stdout.starts_with(b"true"))
}

/// Runs git in `dir`, feeding it `stdin`. mite has no terminal to answer a password prompt, so git fails instead.
/// Opening a folder runs git in it, so its config can't name an fsmonitor command or enable `ext::` remotes.
pub(crate) fn git(dir: &Path, args: &[&str], stdin: &str) -> Result<Output, String> {
    let mut child = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(["-c", "core.fsmonitor=false", "-c", "protocol.ext.allow=never"])
        .args(args)
        .env("GIT_TERMINAL_PROMPT", "0")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| format!("git: {e}"))?;
    // Write from another thread: git may fill its stdout pipe before it has read all of stdin.
    let mut pipe = child.stdin.take().expect("stdin is piped");
    let stdin = stdin.to_owned();
    let writer = std::thread::spawn(move || pipe.write_all(stdin.as_bytes()));
    let out = child.wait_with_output().map_err(|e| format!("git: {e}"))?;
    match writer.join().expect("stdin writer panicked") {
        // Git exited without reading all of it: its own status and output say why.
        Err(e) if e.kind() != ErrorKind::BrokenPipe => Err(format!("git: {e}")),
        _ => Ok(out),
    }
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;

    pub(crate) fn run(dir: &Path, args: &[&str]) {
        let status = Command::new("git").arg("-C").arg(dir).args(args).status();
        assert!(status.unwrap().success(), "git {args:?}");
    }

    #[test]
    fn reports_gits_own_result_when_it_exits_without_reading_all_of_stdin() {
        let dir = tempfile::tempdir().unwrap();
        // Far more than a pipe holds, so the write is still going when git exits outside a repository.
        let paths = "file\0".repeat(200_000);

        let out = git(dir.path(), &["check-ignore", "--stdin", "-z"], &paths).unwrap();

        assert!(!out.status.success());
    }

    pub(crate) fn commit(dir: &Path, message: &str) {
        run(
            dir,
            &[
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "commit",
                "-q",
                "--allow-empty",
                "-m",
                message,
            ],
        );
    }

    /// A repository with `main` two commits deep and `feature`, checked out, one commit past it.
    pub(crate) fn branches() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let repo = dir.path();
        run(repo, &["init", "-q", "-b", "main"]);
        commit(repo, "one");
        commit(repo, "two");
        run(repo, &["switch", "-q", "-c", "feature"]);
        commit(repo, "three");
        dir
    }

    #[test]
    fn listing_changes_does_not_run_the_fsmonitor_command_of_the_repository() {
        let dir = branches();
        std::fs::write(dir.path().join("file"), "x").unwrap();
        run(dir.path(), &["add", "file"]);
        let ran = dir.path().join("ran");
        run(
            dir.path(),
            &["config", "core.fsmonitor", &format!("touch '{}'; false", ran.display())],
        );

        changes(dir.path(), "HEAD".into()).unwrap();

        assert!(!ran.exists());
    }

    /// A repository with one commit holding `kept`, `edited`, `removed` and `sub/with space`.
    fn committed() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let repo = dir.path();
        run(repo, &["init", "-q"]);
        std::fs::create_dir(repo.join("sub")).unwrap();
        for file in ["kept", "edited", "removed", "sub/with space"] {
            std::fs::write(repo.join(file), "old\n").unwrap();
        }
        run(repo, &["add", "."]);
        commit(repo, "one");
        dir
    }

    #[test]
    fn reports_added_modified_and_deleted_files_under_the_folder() {
        let dir = committed();
        let repo = dir.path();
        std::fs::write(repo.join("edited"), "new\n").unwrap();
        std::fs::write(repo.join("sub/with space"), "new\n").unwrap();
        std::fs::remove_file(repo.join("removed")).unwrap();
        std::fs::write(repo.join("staged"), "").unwrap();
        run(repo, &["add", "staged"]);
        std::fs::write(repo.join("sub/untracked"), "").unwrap();

        assert_eq!(
            changes(repo, "HEAD".into()).unwrap().unwrap(),
            HashMap::from([
                (repo.join("edited"), Change::Modified),
                (repo.join("sub/with space"), Change::Modified),
                (repo.join("removed"), Change::Deleted),
                (repo.join("staged"), Change::Added),
                (repo.join("sub/untracked"), Change::Added),
            ])
        );
        assert_eq!(
            changes(&repo.join("sub"), "HEAD".into()).unwrap().unwrap(),
            HashMap::from([
                (repo.join("sub/with space"), Change::Modified),
                (repo.join("sub/untracked"), Change::Added),
            ])
        );
    }

    #[test]
    fn listing_changes_leaves_the_index_alone_and_skips_files_only_touched() {
        let dir = committed();
        let repo = dir.path();
        std::fs::write(repo.join("image"), "a\0b").unwrap();
        std::fs::write(repo.join("photo"), "a\0b").unwrap();
        run(repo, &["add", "image", "photo"]);
        commit(repo, "two");
        std::fs::write(repo.join("photo"), "a\0c").unwrap();
        for file in ["kept", "image"] {
            let file = std::fs::File::options().write(true).open(repo.join(file)).unwrap();
            file.set_modified(std::time::SystemTime::UNIX_EPOCH).unwrap();
        }
        let index = std::fs::read(repo.join(".git/index")).unwrap();

        let found = changes(repo, "HEAD".into()).unwrap().unwrap();

        assert_eq!(found, HashMap::from([(repo.join("photo"), Change::Modified)]));
        assert!(
            std::fs::read(repo.join(".git/index")).unwrap() == index,
            "the index was rewritten"
        );
    }

    #[test]
    fn no_changes_to_report_without_a_commit_to_compare_with() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(changes(dir.path(), "HEAD".into()).unwrap(), None);

        run(dir.path(), &["init", "-q"]);
        assert_eq!(changes(dir.path(), "HEAD".into()).unwrap(), None);
    }

    #[test]
    fn base_text_is_the_committed_content_of_a_file() {
        let dir = committed();
        let sub = dir.path().join("sub");
        std::fs::write(sub.join("with space"), "new\n").unwrap();
        std::fs::write(sub.join("untracked"), "new\n").unwrap();

        assert_eq!(
            base_text(&sub, &sub.join("with space"), "HEAD".into())
                .unwrap()
                .as_deref(),
            Some("old\n")
        );
        assert_eq!(base_text(&sub, &sub.join("untracked"), "HEAD".into()).unwrap(), None);
    }

    #[test]
    fn compares_files_and_their_content_with_an_older_commit() {
        let dir = committed();
        let repo = dir.path();
        std::fs::write(repo.join("edited"), "new\n").unwrap();
        std::fs::write(repo.join("added"), "").unwrap();
        std::fs::remove_file(repo.join("removed")).unwrap();
        run(repo, &["add", "-A"]);
        commit(repo, "two");

        assert_eq!(
            changes(repo, "HEAD~1".into()).unwrap().unwrap(),
            HashMap::from([
                (repo.join("edited"), Change::Modified),
                (repo.join("added"), Change::Added),
                (repo.join("removed"), Change::Deleted),
            ])
        );
        let old = base_text(repo, &repo.join("edited"), "HEAD~1".into()).unwrap();
        assert_eq!(old.as_deref(), Some("old\n"));
        assert_eq!(changes(repo, "no-such-commit".into()).unwrap(), None);
    }

    #[test]
    fn a_file_no_longer_tracked_but_still_on_disk_is_not_deleted() {
        let dir = committed();
        let repo = dir.path();
        std::fs::write(repo.join(".gitignore"), "kept\n").unwrap();
        run(repo, &["rm", "-q", "--cached", "kept", "edited"]);

        assert_eq!(
            changes(repo, "HEAD".into()).unwrap().unwrap(),
            HashMap::from([
                (repo.join(".gitignore"), Change::Added),
                (repo.join("kept"), Change::Modified),
                (repo.join("edited"), Change::Modified),
            ])
        );
    }

    fn picks(dir: &Path) -> Vec<(BaseKind, String)> {
        let commits = base_commits(dir).unwrap();
        commits.into_iter().map(|c| (c.kind, c.subject)).collect()
    }

    #[test]
    fn offers_the_last_commits_as_bases() {
        let dir = branches();
        let history = [
            (BaseKind::Head, "three"),
            (BaseKind::Commit, "two"),
            (BaseKind::Commit, "one"),
        ]
        .map(|(kind, subject)| (kind, subject.to_owned()));

        assert_eq!(picks(dir.path()), history);
        let head = &base_commits(dir.path()).unwrap()[0];
        assert!(head.hash.starts_with(&head.short) && head.hash.len() > head.short.len());
    }

    #[test]
    fn offers_no_bases_without_a_commit() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(picks(dir.path()), []);

        run(dir.path(), &["init", "-q"]);
        assert_eq!(picks(dir.path()), []);
    }
}
