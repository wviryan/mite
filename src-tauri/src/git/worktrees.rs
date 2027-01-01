use std::path::{Path, PathBuf};

use ignore::gitignore::GitignoreBuilder;
use serde::Serialize;

use super::{git, inside_work_tree, output};
use crate::error::Error;

#[derive(Serialize, Debug, PartialEq)]
pub struct Worktree {
    path: PathBuf,
    branch: Option<String>,
}

impl Worktree {
    pub(crate) fn path(&self) -> &Path {
        &self.path
    }
}

/// The worktrees of the repository holding `path`, main one first; detached ones have no branch.
/// Outside a git work tree the list is empty.
#[tauri::command(async)]
pub fn list_worktrees(path: &Path) -> Result<Vec<Worktree>, Error> {
    if !inside_work_tree(path)? {
        return Ok(Vec::new());
    }
    let out = git(path, &["worktree", "list", "--porcelain", "-z"], "")?;
    if !out.status.success() {
        return Err(Error::Git(String::from_utf8_lossy(&out.stderr).into_owned()));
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
        let Some(path) = lines.iter().find_map(|l| l.strip_prefix("worktree ")) else {
            continue;
        };
        let Ok(path) = Path::new(path).canonicalize() else {
            continue;
        };
        let branch = lines
            .iter()
            .find_map(|l| l.strip_prefix("branch refs/heads/"))
            .map(String::from);
        worktrees.push(Worktree { path, branch });
    }
    worktrees
}

/// Creates a worktree on a new `branch` cut from the HEAD of `path`, in `<main checkout>-<branch>` beside the main
/// checkout, and copies the main checkout's files listed in `.worktreeinclude`. Returns the new folder.
#[tauri::command(async)]
pub fn create_worktree(path: &Path, branch: String) -> Result<PathBuf, Error> {
    let worktrees = list_worktrees(path)?;
    let main = worktrees
        .first()
        .ok_or_else(|| Error::Message("not a git repository".into()))?
        .path();
    if !git(path, &["check-ref-format", "--branch", &branch], "")?
        .status
        .success()
    {
        return Err(Error::Message(format!("invalid branch name: {branch}")));
    }
    if output(path, &["rev-parse", "--verify", "-q", &format!("refs/heads/{branch}")])?.is_some() {
        return Err(Error::Message(format!("branch {branch} already exists")));
    }
    let mut name = main
        .file_name()
        .ok_or_else(|| Error::Message("the main checkout has no folder name".into()))?
        .to_owned();
    name.push(format!("-{}", branch.replace('/', "-")));
    let target = main.with_file_name(name);
    // git would take over an existing empty folder.
    if target.symlink_metadata().is_ok() {
        return Err(Error::Message(format!("{} already exists", target.display())));
    }
    let target_arg = target
        .to_str()
        .ok_or_else(|| Error::Message("the worktree path is not UTF-8".into()))?;
    run(path, &["worktree", "add", "-q", "-b", &branch, target_arg, "HEAD"])?;
    copy_included(main, &target)?;
    target.canonicalize().map_err(|e| Error::Path {
        path: target,
        source: e.into(),
    })
}

/// Copies the files of `main` that git ignores and its `.worktreeinclude` (gitignore syntax) lists to the same place
/// in `target`, keeping what is already there.
fn copy_included(main: &Path, target: &Path) -> Result<(), Error> {
    let list = main.join(".worktreeinclude");
    if !list.exists() {
        return Ok(());
    }
    let mut builder = GitignoreBuilder::new(main);
    if let Some(e) = builder.add(list) {
        return Err(Error::Message(e.to_string()));
    }
    let included = builder.build().map_err(|e| Error::Message(e.to_string()))?;
    let ignored = run(main, &["ls-files", "--others", "--ignored", "--exclude-standard", "-z"])?;
    // A name ending in / is a repository nested in an ignored folder, not a file.
    for file in String::from_utf8_lossy(&ignored)
        .split_terminator('\0')
        .filter(|f| !f.ends_with('/'))
    {
        let to = target.join(file);
        if !included.matched_path_or_any_parents(file, false).is_ignore() || to.symlink_metadata().is_ok() {
            continue;
        }
        let parent = to
            .parent()
            .ok_or_else(|| Error::Message("a copied file has no folder".into()))?;
        std::fs::create_dir_all(parent)
            .and_then(|()| copy_or_link(&main.join(file), &to))
            .map_err(|e| Error::Message(format!("copying {file}: {e}")))?;
    }
    Ok(())
}

/// Copies the file `from` to `to`. A symlink to a folder is recreated with the same target text, so a relative one stays
/// relative; a symlink to a file is copied as that file's content.
fn copy_or_link(from: &Path, to: &Path) -> std::io::Result<()> {
    if from.is_symlink() && from.is_dir() {
        std::os::unix::fs::symlink(std::fs::read_link(from)?, to)
    } else {
        std::fs::copy(from, to).map(drop)
    }
}

/// Runs a git command in `dir` and returns its stdout, failing with what it wrote to stderr.
fn run(dir: &Path, args: &[&str]) -> Result<Vec<u8>, Error> {
    let out = git(dir, args, "")?;
    if !out.status.success() {
        return Err(Error::Git(String::from_utf8_lossy(&out.stderr).into_owned()));
    }
    Ok(out.stdout)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::git::branches::branch_info;
    use crate::git::tests::{commit, run};

    fn worktree(path: &Path, branch: Option<&str>) -> Worktree {
        Worktree {
            path: path.canonicalize().unwrap(),
            branch: branch.map(String::from),
        }
    }

    #[test]
    fn lists_the_main_worktree_and_added_ones_with_their_branches() {
        let dir = tempfile::tempdir().unwrap();
        let main = dir.path().join("main");
        let linked = dir.path().join("linked");
        std::fs::create_dir(&main).unwrap();
        run(&main, &["init", "-q", "-b", "trunk"]);
        run(
            &main,
            &[
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "commit",
                "-q",
                "--allow-empty",
                "-m",
                "x",
            ],
        );
        run(
            &main,
            &["worktree", "add", "-q", "-b", "feature", linked.to_str().unwrap()],
        );

        assert_eq!(
            list_worktrees(&linked).unwrap(),
            [worktree(&main, Some("trunk")), worktree(&linked, Some("feature"))]
        );
    }

    #[test]
    fn lists_nothing_outside_a_git_repository() {
        let dir = tempfile::tempdir().unwrap();

        assert_eq!(list_worktrees(dir.path()).unwrap(), []);
    }

    /// A folder holding the repository `repo`, on `trunk` with one commit.
    fn repo() -> (tempfile::TempDir, PathBuf) {
        let dir = tempfile::tempdir().unwrap();
        let repo = dir.path().canonicalize().unwrap().join("repo");
        std::fs::create_dir(&repo).unwrap();
        run(&repo, &["init", "-q", "-b", "trunk"]);
        commit(&repo, "one");
        (dir, repo)
    }

    fn branch_of(worktree: &Path) -> Option<String> {
        let info = serde_json::to_value(branch_info(worktree).unwrap().unwrap()).unwrap();
        info["branch"].as_str().map(String::from)
    }

    #[test]
    fn creates_a_worktree_beside_the_main_checkout() {
        let (_dir, repo) = repo();

        let target = create_worktree(&repo, "feat/x".into()).unwrap();

        assert_eq!(target, repo.with_file_name("repo-feat-x"));
        assert_eq!(branch_of(&target), Some("feat/x".into()));
        // From a linked worktree: still beside the main checkout, not the linked one.
        let second = create_worktree(&target, "y".into()).unwrap();
        assert_eq!(second, repo.with_file_name("repo-y"));
        assert_eq!(branch_of(&second), Some("y".into()));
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
    fn recreates_an_included_symlink_to_a_folder_as_the_same_link() {
        let (_dir, repo) = repo();
        write(&repo, ".gitignore", "shared/\nlink\n");
        write(&repo, ".worktreeinclude", "link\n");
        write(&repo, "shared/notes", "notes");
        std::os::unix::fs::symlink("shared", repo.join("link")).unwrap();

        let target = create_worktree(&repo, "x".into()).unwrap();

        assert_eq!(std::fs::read_link(target.join("link")).unwrap(), Path::new("shared"));
    }

    #[test]
    fn copies_an_included_symlink_to_a_file_as_the_content_of_its_target() {
        let (_dir, repo) = repo();
        write(&repo, ".gitignore", ".env\n.env.local\n");
        write(&repo, ".worktreeinclude", ".env\n");
        write(&repo, ".env.local", "local");
        std::os::unix::fs::symlink(".env.local", repo.join(".env")).unwrap();

        let target = create_worktree(&repo, "x".into()).unwrap();

        assert!(target.join(".env").symlink_metadata().unwrap().is_file());
        assert_eq!(std::fs::read_to_string(target.join(".env")).unwrap(), "local");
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
        let error = |path: &Path, branch: &str| create_worktree(path, branch.into()).unwrap_err().to_string();

        assert!(error(&repo, "taken").ends_with("already exists"));
        assert_eq!(error(&repo, "old"), "branch old already exists");
        assert_eq!(error(&repo, "a..b"), "invalid branch name: a..b");
        assert_eq!(error(dir.path(), "x"), "not a git repository");
        assert!(!repo.with_file_name("repo-old").exists());
    }
}
