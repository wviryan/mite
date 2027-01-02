use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::{failure, git, inside_work_tree, list, output, stdout};
use crate::error::Error;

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
    /// What picking the commit compares against, so its own changes show: its first parent (`parentless_base` for
    /// a commit without one).
    parent: String,
}

/// The commits the folder at `path` can compare against: the last 8, newest first, so HEAD leads.
/// Outside a git work tree, or before the first commit, the list is empty.
#[tauri::command(async)]
pub fn list_base_commits(path: &Path) -> Result<Vec<BaseCommit>, Error> {
    if !inside_work_tree(path)? || output(path, &["rev-parse", "--verify", "-q", "HEAD"])?.is_none() {
        return Ok(Vec::new());
    }
    log(path, &["-n", "8"])
}

/// The commits `git log` selects with `range`, newest first, HEAD marked as such.
fn log(dir: &Path, range: &[&str]) -> Result<Vec<BaseCommit>, Error> {
    let head = output(dir, &["rev-parse", "HEAD"])?;
    let format = ["log", "--no-show-signature", "--format=%H%x00%h%x00%P%x00%s"];
    let out = list(dir, &[&format[..], range].concat())?;
    let mut commits = Vec::new();
    for line in out.lines() {
        let mut fields = line.splitn(4, '\0');
        let (Some(hash), Some(short), Some(parents), Some(subject)) =
            (fields.next(), fields.next(), fields.next(), fields.next())
        else {
            continue;
        };
        let parent = match parents.split(' ').next().filter(|first| !first.is_empty()) {
            Some(first) => first.to_owned(),
            None => parentless_base(dir, hash)?,
        };
        let kind = if head.as_deref() == Some(hash) {
            BaseKind::Head
        } else {
            BaseKind::Commit
        };
        commits.push(BaseCommit {
            hash: hash.to_owned(),
            short: short.to_owned(),
            subject: subject.to_owned(),
            kind,
            parent,
        });
    }
    Ok(commits)
}

/// What picking `hash`, a commit git lists without parents, compares against: the empty tree for a root commit. A
/// shallow clone's oldest commits list none though they have them, so their own changes are unknown: they compare
/// against themselves.
fn parentless_base(dir: &Path, hash: &str) -> Result<String, Error> {
    if stdout(dir, &["rev-parse", "--is-shallow-repository"])?.starts_with("true") {
        return Ok(hash.to_owned());
    }
    // Its hash depends on the repository's hash function.
    Ok(stdout(dir, &["hash-object", "-t", "tree", "/dev/null"])?
        .trim()
        .to_owned())
}

#[derive(Serialize, Debug, PartialEq)]
#[serde(rename_all = "lowercase")]
pub enum Change {
    Added,
    Modified,
    Deleted,
}

/// How the files under `path` differ from the commit or tree `base`, untracked ones counting as added; keys are
/// spelled under `path`. Outside a git work tree, or when `base` names neither, there is none.
#[tauri::command(async)]
pub fn list_changes(path: &Path, base: String) -> Result<Option<HashMap<PathBuf, Change>>, Error> {
    // The listings take long in a large repository, so they and the check run at the same time.
    let (checked, diffed, untracked) = std::thread::scope(|scope| {
        let checked = scope.spawn(|| has_tree(path, &base));
        let untracked = scope.spawn(|| list(path, &["ls-files", "--others", "--exclude-standard", "-z", "--", "."]));
        let diffed = diff(path, &[&base]);
        (
            checked.join().expect("base check panicked"),
            diffed,
            untracked.join().expect("untracked listing panicked"),
        )
    });
    // Outside a work tree or without the tree the listings fail, which is not an error to report.
    if !checked? {
        return Ok(None);
    }
    let mut changes = HashMap::new();
    for (code, file) in diffed? {
        let file = path.join(file);
        let change = match change(&code) {
            // No longer tracked, yet a file is still there.
            Change::Deleted if file.symlink_metadata().is_ok_and(|m| !m.is_dir()) => Change::Modified,
            change => change,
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

/// What the commit `commit` did to the files under `path`, compared with `parent`, whatever happened to them since;
/// keys are spelled under `path`. Outside a git work tree, or when either names no commit or tree, there is none.
#[tauri::command(async)]
pub fn list_commit_changes(
    path: &Path,
    parent: String,
    commit: String,
) -> Result<Option<HashMap<PathBuf, Change>>, Error> {
    if !has_tree(path, &parent)? || !has_tree(path, &commit)? {
        return Ok(None);
    }
    let files = diff(path, &[&parent, &commit])?;
    Ok(Some(
        files
            .into_iter()
            .map(|(code, file)| (path.join(file), change(&code)))
            .collect(),
    ))
}

/// Whether `dir` is in a git work tree and `rev` names a commit or tree there.
fn has_tree(dir: &Path, rev: &str) -> Result<bool, Error> {
    let tree = format!("{rev}^{{tree}}");
    let out = output(dir, &["rev-parse", "--is-inside-work-tree", "--verify", "-q", &tree])?;
    Ok(out.is_some_and(|out| out.starts_with("true")))
}

/// What a status letter of `git diff` says happened to a file.
fn change(code: &str) -> Change {
    match code {
        "A" => Change::Added,
        "D" => Change::Deleted,
        _ => Change::Modified,
    }
}

/// The files under `dir` that differ between `revs`, or between the one revision in it and the working tree, each
/// with its status letter and named from `dir`.
/// Diff would refresh the index itself, even without optional locks, so that is off. It then also lists files whose
/// stat data alone changed: `--numstat` leaves out the text ones, and binary ones are compared by hash.
fn diff(dir: &Path, revs: &[&str]) -> Result<Vec<(String, String)>, Error> {
    let options = ["--raw", "--numstat", "--no-abbrev", "-z", "--no-renames", "--relative"];
    let args = [
        &["-c", "diff.autoRefreshIndex=false", "diff"][..],
        &options,
        // `revs` may not be checked yet, so none must be read as an option.
        &["--end-of-options"],
        revs,
        &["--", "."],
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
        // Only against the working tree: two revisions list no file that is the same in both.
        if revs.len() == 1 && binary && code == "M" && old_mode == new_mode {
            binaries.push((file, old_hash));
        }
        files.push((code.to_owned(), file.to_owned()));
    }
    let unchanged = unchanged(dir, &binaries)?;
    files.retain(|(_, file)| !unchanged.contains(file.as_str()));
    Ok(files)
}

/// Those of `files`, each with the hash it had, that still have it.
fn unchanged<'a>(dir: &Path, files: &[(&'a str, &str)]) -> Result<HashSet<&'a str>, Error> {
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
pub fn read_base_text(path: &Path, file: &Path, base: String) -> Result<Option<String>, Error> {
    Ok(base_blob(path, file, &base)?.and_then(|bytes| String::from_utf8(bytes).ok()))
}

/// Whether `file`, a file under `path`, holds no text as committed at `base`: a NUL byte or bytes that aren't UTF-8.
/// False when `base` lacks it.
#[tauri::command(async)]
pub fn check_base_is_binary(path: &Path, file: &Path, base: String) -> Result<bool, Error> {
    Ok(base_blob(path, file, &base)?.is_some_and(|bytes| bytes.contains(&0) || std::str::from_utf8(&bytes).is_err()))
}

/// The bytes of `file`, a file under `path`, as committed at `base`; none when `base` lacks it.
fn base_blob(path: &Path, file: &Path, base: &str) -> Result<Option<Vec<u8>>, Error> {
    let file = file.strip_prefix(path).map_err(|e| Error::path(file, e))?;
    let out = git(path, &["cat-file", "blob", &format!("{base}:./{}", file.display())], "")?;
    Ok(out.status.success().then_some(out.stdout))
}

/// The numbers, from 1, of the lines of `contents`, the editor's text of `file`, a file under `path`, that `commit`
/// (a full hash) last wrote. Blaming that text rather than the saved file keeps unsaved edits from moving the lines.
#[tauri::command(async)]
pub fn list_commit_lines(path: &Path, file: &Path, commit: String, contents: String) -> Result<Vec<u32>, Error> {
    let file = file.strip_prefix(path).map_err(|e| Error::path(file, e))?;
    let name = file.display().to_string();
    // Blame fails on a file git doesn't track or that is gone.
    let tracked = list(path, &["--literal-pathspecs", "ls-files", "-z", "--", &name])?;
    if tracked.is_empty() || !path.join(file).is_file() {
        return Ok(Vec::new());
    }
    // No textconv: it runs a command the repository's config names. No revisions to skip: they would hide the commit's
    // own lines, and blame fails when the configured list is missing.
    let options = [
        "blame",
        "--porcelain",
        "--no-textconv",
        "--no-ignore-revs-file",
        "--contents",
        "-",
    ];
    let out = git(
        path,
        &[&["--no-optional-locks"], &options[..], &["--", &name]].concat(),
        &contents,
    )?;
    if !out.status.success() {
        return Err(failure(&out));
    }
    let out = String::from_utf8_lossy(&out.stdout);
    let mut lines = Vec::new();
    for line in out.lines() {
        // A run of lines starts with `hash original-line line count`.
        if let [hash, _, first, count] = line.split(' ').collect::<Vec<_>>()[..]
            && hash == commit
            && let (Ok(first), Ok(count)) = (first.parse::<u32>(), count.parse::<u32>())
        {
            lines.extend(first..first + count);
        }
    }
    Ok(lines)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::tests::{branches, commit, run};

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

        list_changes(dir.path(), "HEAD".into()).unwrap();

        assert!(!ran.exists());
    }

    #[test]
    fn a_base_that_reads_as_an_option_is_not_taken_as_one() {
        let dir = branches();
        let written = dir.path().join("written");

        let base = format!("--output={}", written.display());

        assert_eq!(list_changes(dir.path(), base).unwrap(), None);
        assert!(!written.exists());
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
            list_changes(repo, "HEAD".into()).unwrap().unwrap(),
            HashMap::from([
                (repo.join("edited"), Change::Modified),
                (repo.join("sub/with space"), Change::Modified),
                (repo.join("removed"), Change::Deleted),
                (repo.join("staged"), Change::Added),
                (repo.join("sub/untracked"), Change::Added),
            ])
        );
        assert_eq!(
            list_changes(&repo.join("sub"), "HEAD".into()).unwrap().unwrap(),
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

        let found = list_changes(repo, "HEAD".into()).unwrap().unwrap();

        assert_eq!(found, HashMap::from([(repo.join("photo"), Change::Modified)]));
        assert!(
            std::fs::read(repo.join(".git/index")).unwrap() == index,
            "the index was rewritten"
        );
    }

    #[test]
    fn no_changes_to_report_without_a_commit_to_compare_with() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(list_changes(dir.path(), "HEAD".into()).unwrap(), None);

        run(dir.path(), &["init", "-q"]);
        assert_eq!(list_changes(dir.path(), "HEAD".into()).unwrap(), None);
    }

    #[test]
    fn base_text_is_the_committed_content_of_a_file() {
        let dir = committed();
        let sub = dir.path().join("sub");
        std::fs::write(sub.join("with space"), "new\n").unwrap();
        std::fs::write(sub.join("untracked"), "new\n").unwrap();

        assert_eq!(
            read_base_text(&sub, &sub.join("with space"), "HEAD".into())
                .unwrap()
                .as_deref(),
            Some("old\n")
        );
        assert_eq!(
            read_base_text(&sub, &sub.join("untracked"), "HEAD".into()).unwrap(),
            None
        );
    }

    #[test]
    fn a_committed_file_with_a_nul_byte_or_bytes_that_are_not_utf8_is_binary() {
        let dir = committed();
        let sub = dir.path().join("sub");
        std::fs::write(sub.join("nul"), b"a\0b").unwrap();
        std::fs::write(sub.join("latin1"), b"caf\xe9").unwrap();
        run(&sub, &["add", "."]);
        run(&sub, &["commit", "-q", "-m", "binaries"]);

        let binary = |name: &str| check_base_is_binary(&sub, &sub.join(name), "HEAD".into()).unwrap();
        assert_eq!(
            [binary("nul"), binary("latin1"), binary("with space"), binary("absent")],
            [true, true, false, false]
        );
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
            list_changes(repo, "HEAD~1".into()).unwrap().unwrap(),
            HashMap::from([
                (repo.join("edited"), Change::Modified),
                (repo.join("added"), Change::Added),
                (repo.join("removed"), Change::Deleted),
            ])
        );
        let old = read_base_text(repo, &repo.join("edited"), "HEAD~1".into()).unwrap();
        assert_eq!(old.as_deref(), Some("old\n"));
        assert_eq!(list_changes(repo, "no-such-commit".into()).unwrap(), None);
    }

    #[test]
    fn a_commits_own_changes_leave_out_what_came_after_it() {
        let dir = committed();
        let repo = dir.path();
        std::fs::write(repo.join("image"), "a\0b").unwrap();
        run(repo, &["add", "image"]);
        commit(repo, "two");
        std::fs::write(repo.join("edited"), "new\n").unwrap();
        std::fs::write(repo.join("image"), "a\0c").unwrap();
        std::fs::write(repo.join("added"), "").unwrap();
        std::fs::remove_file(repo.join("removed")).unwrap();
        run(repo, &["add", "-A"]);
        commit(repo, "three");
        // Neither an edit since nor a binary file put back as it was changes what the commit did.
        std::fs::write(repo.join("kept"), "new\n").unwrap();
        std::fs::write(repo.join("image"), "a\0b").unwrap();
        std::fs::write(repo.join("untracked"), "").unwrap();

        assert_eq!(
            list_commit_changes(repo, "HEAD~1".into(), "HEAD".into()).unwrap(),
            Some(HashMap::from([
                (repo.join("edited"), Change::Modified),
                (repo.join("image"), Change::Modified),
                (repo.join("added"), Change::Added),
                (repo.join("removed"), Change::Deleted),
            ]))
        );
        assert_eq!(
            list_commit_changes(repo, "HEAD".into(), "no-such-commit".into()).unwrap(),
            None
        );
    }

    #[test]
    fn a_file_no_longer_tracked_but_still_on_disk_is_not_deleted() {
        let dir = committed();
        let repo = dir.path();
        std::fs::write(repo.join(".gitignore"), "kept\n").unwrap();
        run(repo, &["rm", "-q", "--cached", "kept", "edited"]);

        assert_eq!(
            list_changes(repo, "HEAD".into()).unwrap().unwrap(),
            HashMap::from([
                (repo.join(".gitignore"), Change::Added),
                (repo.join("kept"), Change::Modified),
                (repo.join("edited"), Change::Modified),
            ])
        );
    }

    #[test]
    fn a_commits_lines_are_those_of_the_working_file_it_last_wrote() {
        let dir = committed();
        let repo = dir.path();
        let file = repo.join("sub/with space");
        std::fs::write(&file, "one\ntwo\nthree\n").unwrap();
        run(repo, &["add", "-A"]);
        commit(repo, "two");
        std::fs::write(&file, "one\n2\nthree\nfour\nfive\n").unwrap();
        run(repo, &["add", "-A"]);
        commit(repo, "three");
        std::fs::write(&file, "new\none\n2\nthree\nfour\nfive\n").unwrap();
        // A list of revisions to skip that isn't there fails a plain blame.
        run(repo, &["config", "blame.ignoreRevsFile", "no-such-file"]);
        let [three, two, _] = &list_base_commits(repo).unwrap()[..] else {
            panic!("three commits")
        };
        let lines = |commit: &BaseCommit, text: &str| {
            list_commit_lines(&repo.join("sub"), &file, commit.hash.clone(), text.to_owned()).unwrap()
        };
        let saved = std::fs::read_to_string(&file).unwrap();

        assert_eq!(lines(three, &saved), [3, 5, 6]);
        assert_eq!(lines(two, &saved), [2, 4]);
        // Unsaved edits in the editor move the lines.
        assert_eq!(lines(two, &format!("typed\n{saved}")), [3, 5]);
    }

    #[test]
    fn an_untracked_or_missing_file_has_no_commit_lines() {
        let dir = committed();
        let repo = dir.path();
        std::fs::write(repo.join("untracked"), "x\n").unwrap();
        std::fs::remove_file(repo.join("removed")).unwrap();
        let head = list_base_commits(repo).unwrap()[0].hash.clone();

        for file in ["untracked", "removed", "never"] {
            let lines = list_commit_lines(repo, &repo.join(file), head.clone(), "x\n".to_owned()).unwrap();
            assert_eq!(lines, [0; 0]);
        }
    }

    #[test]
    fn listing_commit_lines_does_not_run_the_textconv_command_of_the_repository() {
        let dir = committed();
        let repo = dir.path();
        let ran = repo.join("ran");
        std::fs::write(repo.join(".gitattributes"), "kept diff=probe\n").unwrap();
        let textconv = format!("touch '{}'; cat", ran.display());
        run(repo, &["config", "diff.probe.textconv", &textconv]);
        let head = list_base_commits(repo).unwrap()[0].hash.clone();

        let text = std::fs::read_to_string(repo.join("kept")).unwrap();
        assert_eq!(list_commit_lines(repo, &repo.join("kept"), head, text).unwrap(), [1]);
        assert!(!ran.exists());
    }

    fn picks(dir: &Path) -> Vec<(BaseKind, String)> {
        let commits = list_base_commits(dir).unwrap();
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
        let head = &list_base_commits(dir.path()).unwrap()[0];
        assert!(head.hash.starts_with(&head.short) && head.hash.len() > head.short.len());
    }

    #[test]
    fn offers_at_most_eight_commits() {
        let dir = committed();
        for subject in 2..=9 {
            commit(dir.path(), &subject.to_string());
        }

        assert_eq!(list_base_commits(dir.path()).unwrap().len(), 8);
    }

    #[test]
    fn a_picked_commit_compares_against_its_parent_so_its_own_changes_show() {
        let dir = committed();
        let repo = dir.path();
        std::fs::write(repo.join("edited"), "new\n").unwrap();
        run(repo, &["add", "-A"]);
        commit(repo, "two");
        let [two, one] = &list_base_commits(repo).unwrap()[..] else {
            panic!("two commits")
        };

        assert_eq!(
            list_changes(repo, two.parent.clone()).unwrap().unwrap(),
            HashMap::from([(repo.join("edited"), Change::Modified)])
        );
        // The first commit has no parent: all its files count as added.
        let first = list_changes(repo, one.parent.clone()).unwrap().unwrap();
        assert_eq!(first.len(), 4);
        assert!(first.values().all(|change| *change == Change::Added));
        assert_eq!(
            read_base_text(repo, &repo.join("kept"), one.parent.clone()).unwrap(),
            None
        );
    }

    #[test]
    fn the_oldest_commit_of_a_shallow_clone_compares_against_itself_not_the_empty_tree() {
        let dir = committed();
        let clone = tempfile::tempdir().unwrap();
        let url = format!("file://{}", dir.path().display());
        run(clone.path(), &["clone", "-q", "--depth", "1", &url, "."]);

        let [oldest] = &list_base_commits(clone.path()).unwrap()[..] else {
            panic!("one commit")
        };

        assert_eq!(oldest.parent, oldest.hash);
    }

    #[test]
    fn offers_no_bases_without_a_commit() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(picks(dir.path()), []);

        run(dir.path(), &["init", "-q"]);
        assert_eq!(picks(dir.path()), []);
    }
}

#[cfg(test)]
mod bench {
    use super::*;
    use crate::bench::{folder, time};

    #[test]
    #[ignore = "bench: `make bench`"]
    fn bench_git_changes() {
        let (root, _guard) = folder();

        time("git changes", || list_changes(&root, "HEAD".into()).unwrap().unwrap());
    }
}
