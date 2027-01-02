use std::io::Write;
use std::os::unix::fs::PermissionsExt;
use std::path::Path;
use std::process::{Command, Stdio};

use crate::error::Error;

/// Shows `path` selected in a Finder window.
#[tauri::command(async)]
pub fn reveal_path(path: &Path) -> Result<(), Error> {
    open(Command::new("open").arg("-R").arg(path))
}

/// Opens `path` in its default app. A program is shown in Finder instead: opening would run it.
#[tauri::command(async)]
pub fn open_path(path: &Path) -> Result<(), Error> {
    if is_program(path) {
        return reveal_path(path);
    }
    open(Command::new("open").arg(path))
}

/// Extensions of files that `open` runs: Terminal scripts and settings, and Java archives.
const RUNNABLE: [&str; 4] = ["command", "tool", "terminal", "jar"];

/// Whether `open` would run `path`: a folder (an app bundle, say), an executable, or a runnable script or archive.
/// One that can't be read counts as a program.
fn is_program(path: &Path) -> bool {
    let runnable = path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| RUNNABLE.contains(&ext.to_ascii_lowercase().as_str()));
    runnable || std::fs::metadata(path).map_or(true, |meta| meta.is_dir() || meta.permissions().mode() & 0o111 != 0)
}

/// Opens a web address in the default browser. Anything else is refused: `open` would start apps and files too.
#[tauri::command(async)]
pub fn open_url(url: &str) -> Result<(), Error> {
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err(Error::Message(format!("not a web address: {url}")));
    }
    open(Command::new("open").arg(url))
}

fn open(command: &mut Command) -> Result<(), Error> {
    let out = command.output().map_err(|e| Error::Message(format!("open: {e}")))?;
    if !out.status.success() {
        return Err(Error::Message(String::from_utf8_lossy(&out.stderr).into_owned()));
    }
    Ok(())
}

#[tauri::command(async)]
pub fn copy_text(text: &str) -> Result<(), Error> {
    pipe_into(&mut Command::new("pbcopy"), text)
}

/// Runs `command` with `text` as its input.
fn pipe_into(command: &mut Command, text: &str) -> Result<(), Error> {
    let name = command.get_program().to_string_lossy().into_owned();
    let failed = |e| Error::Message(format!("{name}: {e}"));
    let mut child = command.stdin(Stdio::piped()).spawn().map_err(failed)?;
    let mut pipe = child.stdin.take().expect("stdin is piped");
    pipe.write_all(text.as_bytes()).map_err(failed)?;
    drop(pipe);
    let status = child.wait().map_err(failed)?;
    if !status.success() {
        return Err(Error::Message(format!("{name} exited with {status}")));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_url_refuses_anything_but_a_web_address() {
        for url in ["file:///etc/hosts", "/Applications/Calculator.app", "-a Calculator"] {
            assert_eq!(
                open_url(url).unwrap_err().to_string(),
                format!("not a web address: {url}")
            );
        }
    }

    #[test]
    fn apps_scripts_and_executables_count_as_programs() {
        let dir = tempfile::tempdir().unwrap();
        let file = |name: &str, mode: u32| {
            let path = dir.path().join(name);
            std::fs::write(&path, "").unwrap();
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(mode)).unwrap();
            path
        };
        let app = dir.path().join("Some.app");
        std::fs::create_dir(&app).unwrap();

        let programs = [
            app,
            file("tool", 0o755),
            file("run.command", 0o644),
            file("lib.jar", 0o644),
            file("logo.png", 0o644),
        ]
        .map(|path| is_program(&path));
        assert_eq!(programs, [true, true, true, true, false]);
    }

    #[test]
    fn piped_text_reaches_the_command_whole() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("pasted");

        // Stands in for pbcopy, which would overwrite the clipboard.
        pipe_into(
            Command::new("tee").arg(&file).stdout(Stdio::null()),
            "mite-test\nsecond line",
        )
        .unwrap();

        assert_eq!(std::fs::read_to_string(file).unwrap(), "mite-test\nsecond line");
    }
}
