use std::io::{ErrorKind, Write};
use std::path::Path;
use std::process::{Command, Output, Stdio};

use crate::error::Error;

pub(crate) mod branches;
pub(crate) mod changes;
pub(crate) mod worktrees;

/// Runs a git command for its effect.
fn succeed(dir: &Path, args: &[&str]) -> Result<(), Error> {
    stdout(dir, args).map(drop)
}

/// Stdout of a git command that lists files. No optional locks: it must not rewrite the index under a running
/// git command or wake the watcher.
fn list(dir: &Path, args: &[&str]) -> Result<String, Error> {
    stdout(dir, &[&["--no-optional-locks"], args].concat())
}

/// Stdout of a git command, failing with what it wrote to stderr.
pub(crate) fn stdout(dir: &Path, args: &[&str]) -> Result<String, Error> {
    let out = git(dir, args, "")?;
    if !out.status.success() {
        return Err(failure(&out));
    }
    Ok(String::from_utf8_lossy(&out.stdout).into_owned())
}

/// The error of a git run that failed: what it wrote to stderr.
pub(crate) fn failure(out: &Output) -> Error {
    Error::Git(String::from_utf8_lossy(&out.stderr).trim().to_owned())
}

/// Trimmed stdout of a git command that succeeded with output; none when it failed or printed nothing.
pub(crate) fn output(dir: &Path, args: &[&str]) -> Result<Option<String>, Error> {
    let out = git(dir, args, "")?;
    let text = String::from_utf8_lossy(&out.stdout).trim().to_owned();
    Ok((out.status.success() && !text.is_empty()).then_some(text))
}

pub(crate) fn inside_work_tree(dir: &Path) -> Result<bool, Error> {
    let out = git(dir, &["rev-parse", "--is-inside-work-tree"], "")?;
    Ok(out.status.success() && out.stdout.starts_with(b"true"))
}

/// Runs git in `dir`, feeding it `stdin`. mite has no terminal to answer a password prompt, so git fails instead.
/// Opening a folder runs git in it, so its config can't name an fsmonitor command or enable `ext::` remotes.
pub(crate) fn git(dir: &Path, args: &[&str], stdin: &str) -> Result<Output, Error> {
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
        .map_err(|e| Error::Message(format!("git: {e}")))?;
    // Write from another thread: git may fill its stdout pipe before it has read all of stdin.
    let mut pipe = child.stdin.take().expect("stdin is piped");
    let stdin = stdin.to_owned();
    let writer = std::thread::spawn(move || pipe.write_all(stdin.as_bytes()));
    let out = child
        .wait_with_output()
        .map_err(|e| Error::Message(format!("git: {e}")))?;
    match writer.join().expect("stdin writer panicked") {
        // Git exited without reading all of it: its own status and output say why.
        Err(e) if e.kind() != ErrorKind::BrokenPipe => Err(Error::Message(format!("git: {e}"))),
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

    #[test]
    fn a_failed_listing_reports_what_git_said_without_the_trailing_newline() {
        let dir = tempfile::tempdir().unwrap();

        let error = list(dir.path(), &["ls-files"]).unwrap_err().to_string();

        assert!(error.starts_with("fatal:") && !error.ends_with('\n'), "{error:?}");
    }

    pub(crate) fn commit(dir: &Path, message: &str) {
        let status = committing(dir, message).status();
        assert!(status.unwrap().success(), "git commit {message}");
    }

    /// The command `commit` runs, for a test that sets more on it first.
    pub(crate) fn committing(dir: &Path, message: &str) -> Command {
        let mut command = Command::new("git");
        command
            .arg("-C")
            .arg(dir)
            .args(["-c", "user.name=t", "-c", "user.email=t@t"])
            .args(["commit", "-q", "--allow-empty", "-m", message]);
        command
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
}
