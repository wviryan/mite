use std::collections::HashSet;
use std::path::{Path, PathBuf};

use serde::Serialize;

use super::{inside_work_tree, list, output, succeed};
use crate::error::Error;

#[derive(Serialize, Debug, PartialEq)]
pub struct BranchInfo {
    branch: Option<String>,
    head: String,
}

/// The checked-out branch of the work tree at `path` (none when detached) and its short commit hash.
/// Outside a git work tree, or before the first commit, there is none.
#[tauri::command(async)]
pub fn branch_info(path: &Path) -> Result<Option<BranchInfo>, Error> {
    if !inside_work_tree(path)? {
        return Ok(None);
    }
    let Some(head) = output(path, &["rev-parse", "--short", "HEAD"])? else {
        return Ok(None);
    };
    let branch = output(path, &["symbolic-ref", "--short", "-q", "HEAD"])?;
    Ok(Some(BranchInfo { branch, head }))
}

#[derive(Serialize, Debug, PartialEq)]
pub struct Branch {
    name: String,
    remote: Option<String>,
    current: bool,
    /// The folder of another worktree that has this branch checked out, canonical to match opened folders.
    worktree: Option<PathBuf>,
}

/// The local and remote branches of the repository holding `path`, newest commit first; a remote one is left out
/// when a local one has its name. Outside a git work tree the list is empty.
#[tauri::command(async)]
pub fn list_branches(path: &Path) -> Result<Vec<Branch>, Error> {
    if !inside_work_tree(path)? {
        return Ok(Vec::new());
    }
    let format = "--format=%(refname)%00%(HEAD)%00%(worktreepath)";
    let out = list(
        path,
        &[
            "for-each-ref",
            "--sort=-committerdate",
            format,
            "refs/heads",
            "refs/remotes",
        ],
    )?;
    Ok(parse_branches(&out))
}

fn parse_branches(refs: &str) -> Vec<Branch> {
    let mut branches: Vec<Branch> = refs.lines().filter_map(parse_branch).collect();
    let local: HashSet<String> = branches
        .iter()
        .filter(|b| b.remote.is_none())
        .map(|b| b.name.clone())
        .collect();
    branches.retain(|b| b.remote.is_none() || !local.contains(&b.name));
    branches
}

/// Parses one `refname NUL HEAD-mark NUL worktree-path` line; a remote's `HEAD` pointer is no branch.
fn parse_branch(line: &str) -> Option<Branch> {
    let mut fields = line.splitn(3, '\0');
    let (refname, head, worktree) = (fields.next()?, fields.next()?, fields.next()?);
    let (remote, name) = match refname.strip_prefix("refs/heads/") {
        Some(name) => (None, name),
        None => {
            let (remote, name) = refname.strip_prefix("refs/remotes/")?.split_once('/')?;
            (Some(remote.to_owned()), name)
        }
    };
    if remote.is_some() && name == "HEAD" {
        return None;
    }
    let current = head == "*";
    let worktree = if current || worktree.is_empty() {
        None
    } else {
        Path::new(worktree).canonicalize().ok()
    };
    Some(Branch {
        name: name.to_owned(),
        remote,
        current,
        worktree,
    })
}

/// Fetches every remote of the repository holding `path`, dropping refs of branches deleted there.
/// Async, as a fetch can take seconds and a sync command would block the main thread.
#[tauri::command]
pub async fn fetch_branches(path: PathBuf) -> Result<(), Error> {
    tauri::async_runtime::spawn_blocking(move || fetch(&path))
        .await
        .map_err(|e| Error::Message(e.to_string()))?
}

fn fetch(path: &Path) -> Result<(), Error> {
    succeed(path, &["fetch", "--all", "--prune", "--quiet"])
}

/// Checks out the local branch `name`, or with `remote` a new local one tracking it; a refusal is git's own words.
#[tauri::command(async)]
pub fn switch_branch(path: &Path, name: String, remote: Option<String>) -> Result<(), Error> {
    match remote {
        Some(remote) => succeed(path, &["switch", "-q", "--track", &format!("{remote}/{name}")]),
        None => succeed(path, &["switch", "-q", &name]),
    }
}

#[cfg(test)]
mod tests {
    use std::process::Command;

    use super::*;
    use crate::git::tests::{branches, run};

    fn branch(name: &str, remote: Option<&str>) -> Branch {
        Branch {
            name: name.into(),
            remote: remote.map(String::from),
            current: false,
            worktree: None,
        }
    }

    #[test]
    fn lists_branches_newest_first_with_a_local_one_hiding_its_remote_twin() {
        let source = branches();
        run(source.path(), &["switch", "-q", "-c", "aged"]);
        let status = Command::new("git")
            .arg("-C")
            .arg(source.path())
            .args([
                "-c",
                "user.name=t",
                "-c",
                "user.email=t@t",
                "commit",
                "-q",
                "--allow-empty",
                "-m",
                "old",
            ])
            .env("GIT_COMMITTER_DATE", "2000-01-01T00:00:00Z")
            .status();
        assert!(status.unwrap().success());
        run(source.path(), &["switch", "-q", "feature"]);
        let clone = tempfile::tempdir().unwrap();
        run(source.path(), &["clone", "-q", ".", clone.path().to_str().unwrap()]);

        // `origin/HEAD` and `origin/feature` are left out.
        assert_eq!(
            list_branches(clone.path()).unwrap(),
            [
                Branch {
                    current: true,
                    ..branch("feature", None)
                },
                branch("main", Some("origin")),
                branch("aged", Some("origin")),
            ]
        );
    }

    #[test]
    fn marks_a_branch_another_worktree_holds() {
        let dir = branches();
        let linked = tempfile::tempdir().unwrap();
        run(
            dir.path(),
            &["worktree", "add", "-q", linked.path().to_str().unwrap(), "main"],
        );

        let branches = list_branches(dir.path()).unwrap();

        let held = Branch {
            worktree: Some(linked.path().canonicalize().unwrap()),
            ..branch("main", None)
        };
        assert!(branches.contains(&held));
        assert!(branches.contains(&Branch {
            current: true,
            ..branch("feature", None)
        }));
    }

    #[test]
    fn lists_no_branches_outside_a_git_repository() {
        let dir = tempfile::tempdir().unwrap();

        assert_eq!(list_branches(dir.path()).unwrap(), []);
    }

    fn clone_of(source: &Path) -> tempfile::TempDir {
        let clone = tempfile::tempdir().unwrap();
        run(source, &["clone", "-q", ".", clone.path().to_str().unwrap()]);
        clone
    }

    fn current_branch(dir: &Path) -> Option<String> {
        branch_info(dir).unwrap().unwrap().branch
    }

    #[test]
    fn fetching_does_not_run_the_command_of_an_ext_remote() {
        let dir = branches();
        let ran = dir.path().join("ran");
        run(dir.path(), &["config", "protocol.ext.allow", "always"]);
        run(
            dir.path(),
            &["remote", "add", "origin", &format!("ext::touch {}", ran.display())],
        );

        assert!(fetch(dir.path()).is_err());

        assert!(!ran.exists());
    }

    #[test]
    fn switches_to_a_local_branch() {
        let dir = branches();

        switch_branch(dir.path(), "main".into(), None).unwrap();

        assert_eq!(current_branch(dir.path()).as_deref(), Some("main"));
    }

    #[test]
    fn switching_to_a_remote_branch_creates_a_local_one_tracking_it() {
        let source = branches();
        let clone = clone_of(source.path());

        switch_branch(clone.path(), "main".into(), Some("origin".into())).unwrap();

        assert_eq!(current_branch(clone.path()).as_deref(), Some("main"));
        let upstream = output(clone.path(), &["rev-parse", "--abbrev-ref", "main@{upstream}"]).unwrap();
        assert_eq!(upstream.as_deref(), Some("origin/main"));
    }

    #[test]
    fn refuses_to_switch_to_a_branch_another_worktree_holds() {
        let dir = branches();
        let linked = tempfile::tempdir().unwrap();
        run(
            dir.path(),
            &["worktree", "add", "-q", linked.path().to_str().unwrap(), "main"],
        );

        let refusal = switch_branch(dir.path(), "main".into(), None).unwrap_err();

        assert!(refusal.to_string().contains("worktree"), "{refusal}");
    }

    #[test]
    fn fetching_drops_a_branch_deleted_on_the_remote() {
        let source = branches();
        let clone = clone_of(source.path());
        run(source.path(), &["branch", "-q", "-D", "main"]);

        fetch(clone.path()).unwrap();

        assert_eq!(
            list_branches(clone.path()).unwrap(),
            [Branch {
                current: true,
                ..branch("feature", None)
            }]
        );
    }

    #[test]
    fn a_failed_fetch_reports_what_git_said() {
        let source = branches();
        let clone = clone_of(source.path());
        run(clone.path(), &["remote", "set-url", "origin", "no-such-repository"]);

        let error = fetch(clone.path()).unwrap_err();

        assert!(error.to_string().contains("no-such-repository"), "{error}");
    }

    #[test]
    fn git_never_prompts_on_a_terminal() {
        let dir = branches();

        let prompt = output(dir.path(), &["-c", "alias.prompt=!echo $GIT_TERMINAL_PROMPT", "prompt"]).unwrap();

        assert_eq!(prompt.as_deref(), Some("0"));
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
}
