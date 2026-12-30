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

    #[test]
    fn lists_nothing_outside_a_git_repository() {
        let dir = tempfile::tempdir().unwrap();

        assert_eq!(list_worktrees(dir.path()).unwrap(), []);
    }
}
