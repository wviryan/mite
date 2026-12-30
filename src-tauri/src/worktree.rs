use std::path::{Path, PathBuf};

use crate::git::{git, list_worktrees, output};

/// Creates a worktree on a new `branch` cut from the HEAD of `path`, in `<main checkout>-<branch>` beside the main
/// checkout, and records the branch `path` is on, if any, as its parent. Returns the new folder.
#[tauri::command(async)]
pub fn create_worktree(path: &Path, branch: String) -> Result<PathBuf, String> {
    let worktrees = list_worktrees(path)?;
    let main = worktrees.first().ok_or("not a git repository")?.path();
    if !git(path, &["check-ref-format", "--branch", &branch], "")?.status.success() {
        return Err(format!("invalid branch name: {branch}"));
    }
    if output(path, &["rev-parse", "--verify", "-q", &format!("refs/heads/{branch}")])?.is_some() {
        return Err(format!("branch {branch} already exists"));
    }
    let mut name = main.file_name().ok_or("the main checkout has no folder name")?.to_owned();
    name.push(format!("-{}", branch.replace('/', "-")));
    let target = main.with_file_name(name);
    // git would take over an existing empty folder.
    if target.symlink_metadata().is_ok() {
        return Err(format!("{} already exists", target.display()));
    }
    let parent = output(path, &["symbolic-ref", "--short", "-q", "HEAD"])?;
    let target_arg = target.to_str().ok_or("the worktree path is not UTF-8")?;
    run(path, &["worktree", "add", "-q", "-b", &branch, target_arg, "HEAD"])?;
    if let Some(parent) = parent {
        run(path, &["config", &format!("branch.{branch}.mite-parent"), &parent])?;
    }
    target.canonicalize().map_err(|e| format!("{}: {e}", target.display()))
}

/// Runs a git command in `dir`, failing with what it wrote to stderr.
fn run(dir: &Path, args: &[&str]) -> Result<(), String> {
    let out = git(dir, args, "")?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).into_owned());
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::branch_info;
    use crate::git::tests::{commit, run};

    /// A folder holding the repository `repo`, on `trunk` with one commit.
    fn repo() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let repo = dir.path().canonicalize().unwrap().join("repo");
        std::fs::create_dir(&repo).unwrap();
        run(&repo, &["init", "-q", "-b", "trunk"]);
        commit(&repo, "one");
        (dir, repo)
    }

    fn parent_of(worktree: &Path) -> (Option<String>, Option<String>, bool) {
        let info = serde_json::to_value(branch_info(worktree).unwrap().unwrap()).unwrap();
        let text = |key: &str| info[key].as_str().map(String::from);
        (text("branch"), text("parent"), info["guessed"].as_bool().unwrap())
    }

    #[test]
    fn creates_a_worktree_beside_the_main_checkout_and_records_its_parent() {
        let (_dir, repo) = repo();

        let target = create_worktree(&repo, "feat/x".into()).unwrap();

        assert_eq!(target, repo.with_file_name("repo-feat-x"));
        assert_eq!(parent_of(&target), (Some("feat/x".into()), Some("trunk".into()), false));
        // From a linked worktree: still beside the main checkout, parented on that worktree's branch.
        let second = create_worktree(&target, "y".into()).unwrap();
        assert_eq!(second, repo.with_file_name("repo-y"));
        assert_eq!(parent_of(&second), (Some("y".into()), Some("feat/x".into()), false));
    }

    #[test]
    fn a_detached_head_records_no_parent() {
        let (_dir, repo) = repo();
        run(&repo, &["switch", "-q", "--detach"]);

        let target = create_worktree(&repo, "x".into()).unwrap();

        let stored = crate::git::output(&target, &["config", "--get", "branch.x.mite-parent"]).unwrap();
        assert_eq!(stored, None);
    }

    #[test]
    fn refuses_an_existing_folder_or_branch_a_bad_name_and_a_plain_folder() {
        let (dir, repo) = repo();
        std::fs::create_dir(repo.with_file_name("repo-taken")).unwrap();
        run(&repo, &["branch", "old"]);
        let error = |path: &Path, branch: &str| create_worktree(path, branch.into()).unwrap_err();

        assert!(error(&repo, "taken").ends_with("already exists"));
        assert_eq!(error(&repo, "old"), "branch old already exists");
        assert_eq!(error(&repo, "a..b"), "invalid branch name: a..b");
        assert_eq!(error(dir.path(), "x"), "not a git repository");
        assert!(!repo.with_file_name("repo-old").exists());
    }
}
