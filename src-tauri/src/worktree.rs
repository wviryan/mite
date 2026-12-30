use std::path::{Path, PathBuf};

use ignore::gitignore::GitignoreBuilder;

use crate::git::{git, list_worktrees, output};

/// Creates a worktree on a new `branch` cut from the HEAD of `path`, in `<main checkout>-<branch>` beside the main
/// checkout, records the branch `path` is on, if any, as its parent and copies the main checkout's files listed in
/// `.worktreeinclude`. Returns the new folder.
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
    copy_included(main, &target)?;
    target.canonicalize().map_err(|e| format!("{}: {e}", target.display()))
}

/// Copies the files of `main` that git ignores and its `.worktreeinclude` (gitignore syntax) lists to the same place
/// in `target`, keeping what is already there.
fn copy_included(main: &Path, target: &Path) -> Result<(), String> {
    let list = main.join(".worktreeinclude");
    if !list.exists() {
        return Ok(());
    }
    let mut builder = GitignoreBuilder::new(main);
    if let Some(e) = builder.add(list) {
        return Err(e.to_string());
    }
    let included = builder.build().map_err(|e| e.to_string())?;
    let ignored = run(main, &["ls-files", "--others", "--ignored", "--exclude-standard", "-z"])?;
    // A name ending in / is a repository nested in an ignored folder, not a file.
    for file in String::from_utf8_lossy(&ignored).split_terminator('\0').filter(|f| !f.ends_with('/')) {
        let to = target.join(file);
        if !included.matched_path_or_any_parents(file, false).is_ignore() || to.symlink_metadata().is_ok() {
            continue;
        }
        let parent = to.parent().ok_or("a copied file has no folder")?;
        std::fs::create_dir_all(parent)
            .and_then(|()| std::fs::copy(main.join(file), &to))
            .map_err(|e| format!("copying {file}: {e}"))?;
    }
    Ok(())
}

/// Runs a git command in `dir` and returns its stdout, failing with what it wrote to stderr.
fn run(dir: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    let out = git(dir, args, "")?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).into_owned());
    }
    Ok(out.stdout)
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

    fn write(root: &Path, file: &str, text: &str) {
        let path = root.join(file);
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, text).unwrap();
    }

    #[test]
    fn copies_the_ignored_files_listed_in_worktreeinclude_from_the_main_checkout() {
        let (_dir, repo) = repo();
        write(&repo, "tracked", "committed");
        run(&repo, &["add", "tracked"]);
        commit(&repo, "two");
        let linked = create_worktree(&repo, "x".into()).unwrap();
        write(&repo, "tracked", "edited");
        write(&repo, ".gitignore", ".env\nsecret\nlocal/\n");
        write(&repo, ".worktreeinclude", ".env\ntracked\nlocal/notes\n");
        for file in [".env", "secret", "local/notes", "local/other"] {
            write(&repo, file, file);
        }

        let target = create_worktree(&linked, "y".into()).unwrap();

        let read = |file: &str| std::fs::read_to_string(target.join(file)).ok();
        assert_eq!(read(".env").as_deref(), Some(".env"));
        assert_eq!(read("local/notes").as_deref(), Some("local/notes"));
        assert_eq!(read("local/other"), None);
        assert_eq!(read("secret"), None);
        assert_eq!(read("tracked").as_deref(), Some("committed"));
    }

    #[test]
    fn copies_nothing_without_a_worktreeinclude() {
        let (_dir, repo) = repo();
        write(&repo, ".gitignore", ".env\n");
        write(&repo, ".env", "");

        let target = create_worktree(&repo, "x".into()).unwrap();

        assert!(!target.join(".env").exists());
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
