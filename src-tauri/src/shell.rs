use std::io::Write;
use std::path::Path;
use std::process::{Command, Stdio};

use crate::error::Error;

/// Shows `path` selected in a Finder window.
#[tauri::command(async)]
pub fn reveal_path(path: &Path) -> Result<(), Error> {
    open(Command::new("open").arg("-R").arg(path))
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
    let mut child = Command::new("pbcopy")
        .stdin(Stdio::piped())
        .spawn()
        .map_err(|e| Error::Message(format!("pbcopy: {e}")))?;
    let mut pipe = child.stdin.take().expect("stdin is piped");
    pipe.write_all(text.as_bytes())
        .map_err(|e| Error::Message(format!("pbcopy: {e}")))?;
    drop(pipe);
    let status = child.wait().map_err(|e| Error::Message(format!("pbcopy: {e}")))?;
    if !status.success() {
        return Err(Error::Message(format!("pbcopy exited with {status}")));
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
    fn copy_text_puts_the_text_on_the_clipboard() {
        copy_text("mite-test\nsecond line").unwrap();

        let pasted = Command::new("pbpaste").output().unwrap();
        assert_eq!(String::from_utf8(pasted.stdout).unwrap(), "mite-test\nsecond line");
    }
}
