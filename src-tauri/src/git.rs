use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Output, Stdio};

use serde::Serialize;

#[derive(Serialize, Debug, PartialEq)]
pub struct Worktree {
    path: PathBuf,
    branch: Option<String>,
}

/// The worktrees of the repository holding `path`, main one first; detached ones have no branch.
/// Outside a git work tree the list is empty.
#[tauri::command]
pub fn list_worktrees(path: &Path) -> Result<Vec<Worktree>, String> {
    if !inside_work_tree(path)? {
        return Ok(Vec::new());
    }
    let out = git(path, &["worktree", "list", "--porcelain", "-z"], "")?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).into_owned());
    }
    Ok(parse_worktrees(&String::from_utf8_lossy(&out.stdout)))
}

/// Parses `git worktree list --porcelain -z`: NUL-ended lines, each worktree ended by an empty one.
/// Bare repositories and worktrees whose folder is gone are left out; paths are canonical to match opened folders.
fn parse_worktrees(porcelain: &str) -> Vec<Worktree> {
    let mut worktrees = Vec::new();
    for record in porcelain.split("\0\0").filter(|r| !r.is_empty()) {
        let lines: Vec<&str> = record.split('\0').collect();
        if lines.contains(&"bare") {
            continue;
        }
        let Some(path) = lines.iter().find_map(|l| l.strip_prefix("worktree ")) else { continue };
        let Ok(path) = Path::new(path).canonicalize() else { continue };
        let branch = lines.iter().find_map(|l| l.strip_prefix("branch refs/heads/")).map(String::from);
        worktrees.push(Worktree { path, branch });
    }
    worktrees
}

#[derive(Serialize, Debug, PartialEq)]
pub struct BranchInfo {
    branch: Option<String>,
    head: String,
    parent: Option<String>,
    guessed: bool,
}

/// The checked-out branch of the work tree at `path` (none when detached), its short commit hash and its parent
/// branch: the one stored in `branch.<branch>.mite-parent`, else a guess (see `guess_parent`).
/// Outside a git work tree, or before the first commit, there is none.
#[tauri::command]
pub fn branch_info(path: &Path) -> Result<Option<BranchInfo>, String> {
    if !inside_work_tree(path)? {
        return Ok(None);
    }
    let Some(head) = output(path, &["rev-parse", "--short", "HEAD"])? else { return Ok(None) };
    let branch = output(path, &["symbolic-ref", "--short", "-q", "HEAD"])?;
    let stored = match &branch {
        Some(b) => output(path, &["config", "--get", &format!("branch.{b}.mite-parent")])?,
        None => None,
    };
    let guessed = stored.is_none();
    let parent = match stored {
        Some(parent) => Some(parent),
        None => guess_parent(path)?,
    };
    Ok(Some(BranchInfo { branch, head, parent, guessed }))
}

/// The local branch HEAD left most recently: among branches that don't contain HEAD (so not its own branch
/// or ones cut from it), the one with the fewest HEAD commits past their merge base; ties go to the first by name.
fn guess_parent(dir: &Path) -> Result<Option<String>, String> {
    let refs = output(dir, &["for-each-ref", "--no-contains", "HEAD", "--format=%(refname:short)", "refs/heads"])?;
    let mut best: Option<(u64, String)> = None;
    for branch in refs.iter().flat_map(|r| r.lines()) {
        let Some(count) = output(dir, &["rev-list", "--count", &format!("{branch}..HEAD")])? else { continue };
        let count: u64 = count.parse().map_err(|e| format!("git rev-list: {e}"))?;
        if best.as_ref().is_none_or(|(fewest, _)| count < *fewest) {
            best = Some((count, branch.to_owned()));
        }
    }
    Ok(best.map(|(_, branch)| branch))
}

/// Trimmed stdout of a git command that succeeded with output; none when it failed or printed nothing.
fn output(dir: &Path, args: &[&str]) -> Result<Option<String>, String> {
    let out = git(dir, args, "")?;
    let text = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    Ok((out.status.success() && !text.is_empty()).then_some(text))
}

pub(crate) fn inside_work_tree(dir: &Path) -> Result<bool, String> {
    let out = git(dir, &["rev-parse", "--is-inside-work-tree"], "")?;
    Ok(out.status.success() && out.stdout.starts_with(b"true"))
}

pub(crate) fn git(dir: &Path, args: &[&str], stdin: &str) -> Result<Output, String> {
    let mut child = Command::new("git")
        .arg("-C")
        .arg(dir)
        .args(args)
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
    writer.join().expect("stdin writer panicked").map_err(|e| format!("git: {e}"))?;
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(dir: &Path, args: &[&str]) {
        let status = Command::new("git").arg("-C").arg(dir).args(args).status();
        assert!(status.unwrap().success(), "git {args:?}");
    }

    fn worktree(path: &Path, branch: Option<&str>) -> Worktree {
        Worktree { path: path.canonicalize().unwrap(), branch: branch.map(String::from) }
    }

    #[test]
    fn lists_the_main_worktree_and_added_ones_with_their_branches() {
        let dir = tempfile::tempdir().unwrap();
        let main = dir.path().join("main");
        let linked = dir.path().join("linked");
        std::fs::create_dir(&main).unwrap();
        run(&main, &["init", "-q", "-b", "trunk"]);
        run(&main, &["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", "x"]);
        run(&main, &["worktree", "add", "-q", "-b", "feature", linked.to_str().unwrap()]);

        assert_eq!(
            list_worktrees(&linked).unwrap(),
            [worktree(&main, Some("trunk")), worktree(&linked, Some("feature"))]
        );
    }

    fn commit(dir: &Path, message: &str) {
        run(dir, &["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "--allow-empty", "-m", message]);
    }

    /// A repository with `main` two commits deep, `old` cut at its first commit, and `feature` cut from `main`
    /// with one commit of its own and a child branch `sub` ahead of it; `feature` is checked out.
    fn branches() -> tempfile::TempDir {
        let dir = tempfile::tempdir().unwrap();
        let repo = dir.path();
        run(repo, &["init", "-q", "-b", "main"]);
        commit(repo, "one");
        run(repo, &["branch", "old"]);
        commit(repo, "two");
        run(repo, &["switch", "-q", "-c", "feature"]);
        commit(repo, "three");
        run(repo, &["branch", "sub"]);
        run(repo, &["switch", "-q", "sub"]);
        commit(repo, "four");
        run(repo, &["switch", "-q", "feature"]);
        dir
    }

    #[test]
    fn guesses_the_nearest_branch_behind_head_as_parent() {
        let dir = branches();

        let info = branch_info(dir.path()).unwrap().unwrap();

        assert_eq!(info.branch.as_deref(), Some("feature"));
        assert_eq!(info.parent.as_deref(), Some("main"));
        assert!(info.guessed);
    }

    #[test]
    fn a_stored_parent_wins_over_the_guess() {
        let dir = branches();
        run(dir.path(), &["config", "branch.feature.mite-parent", "old"]);

        let info = branch_info(dir.path()).unwrap().unwrap();

        assert_eq!(info.parent.as_deref(), Some("old"));
        assert!(!info.guessed);
    }

    #[test]
    fn detached_head_has_no_branch_but_a_commit() {
        let dir = branches();
        run(dir.path(), &["switch", "-q", "--detach", "main"]);

        let info = branch_info(dir.path()).unwrap().unwrap();

        assert_eq!(info.branch, None);
        assert!(!info.head.is_empty());
    }

    #[test]
    fn no_branch_info_outside_a_git_repository() {
        let dir = tempfile::tempdir().unwrap();

        assert_eq!(branch_info(dir.path()).unwrap(), None);
    }

    #[test]
    fn lists_nothing_outside_a_git_repository() {
        let dir = tempfile::tempdir().unwrap();

        assert_eq!(list_worktrees(dir.path()).unwrap(), []);
    }
}
