use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::{Arc, Mutex};
use std::time::Duration;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{Sender, channel};

use portable_pty::{Child, CommandBuilder, MasterPty, PtySize, native_pty_system};
use tauri::State;
use tauri::ipc::{Channel, InvokeResponseBody};

/// Shell sessions by id, each a pty whose output a reader thread forwards until the shell exits.
#[derive(Default)]
pub struct Ptys {
    next_id: AtomicU32,
    sessions: Arc<Mutex<HashMap<u32, Session>>>,
}

/// Waits for shell `id` to exit and removes it; `None` if `kill` removed it first. A process can close its tty and
/// live on, so the session stays in the map, where `kill` finds it, until the exit.
fn reap(sessions: &Mutex<HashMap<u32, Session>>, id: u32) -> Option<u32> {
    loop {
        let mut sessions = sessions.lock().unwrap();
        match sessions.get_mut(&id)?.child.try_wait() {
            Ok(None) => {}
            status => {
                sessions.remove(&id);
                return status.ok().flatten().map(|status| status.exit_code());
            }
        }
        drop(sessions);
        std::thread::sleep(Duration::from_millis(50));
    }
}

struct Session {
    master: Box<dyn MasterPty + Send>,
    /// Input queued for the shell's writer thread, which ends when this is dropped.
    input: Sender<Vec<u8>>,
    child: Box<dyn Child + Send + Sync>,
}

impl Drop for Session {
    fn drop(&mut self) {
        // portable-pty signals the pid even after a wait, when it may belong to another process.
        if let Ok(None) = self.child.try_wait() {
            let _ = self.child.kill();
            let _ = self.child.wait();
        }
    }
}

impl Ptys {
    /// Starts `command` in a new pty; `on_data` gets each chunk of output, and is dropped when the output ends.
    /// Then `on_exit` gets the exit code, or `None` if the shell was killed.
    fn spawn(
        &self,
        command: CommandBuilder,
        cols: u16,
        rows: u16,
        mut on_data: impl FnMut(Vec<u8>) + Send + 'static,
        on_exit: impl FnOnce(Option<u32>) + Send + 'static,
    ) -> Result<u32, String> {
        let pair = native_pty_system()
            .openpty(PtySize { rows, cols, pixel_width: 0, pixel_height: 0 })
            .map_err(|e| e.to_string())?;
        let child = pair.slave.spawn_command(command).map_err(|e| e.to_string())?;
        // The output only ends once every handle on the slave side is closed, ours included.
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
        let mut writer = pair.master.take_writer().map_err(|e| e.to_string())?;
        // A write blocks while the shell isn't reading, so it can't happen on the caller's thread.
        let (input, queued) = channel::<Vec<u8>>();
        std::thread::spawn(move || {
            for data in queued {
                if writer.write_all(&data).is_err() {
                    break;
                }
            }
        });
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let session = Session { master: pair.master, input, child };
        self.sessions.lock().unwrap().insert(id, session);
        let sessions = Arc::clone(&self.sessions);
        std::thread::spawn(move || {
            let mut buf = [0u8; 8192];
            while let Ok(n @ 1..) = reader.read(&mut buf) {
                on_data(buf[..n].to_vec());
            }
            drop(on_data);
            on_exit(reap(&sessions, id));
        });
        Ok(id)
    }

    /// Queues `data` for the shell; it doesn't wait for the shell to read it.
    fn write(&self, id: u32, data: &[u8]) -> Result<(), String> {
        let sessions = self.sessions.lock().unwrap();
        let input = sessions.get(&id).ok_or_else(|| format!("no shell {id}"))?.input.clone();
        drop(sessions);
        input.send(data.to_vec()).map_err(|_| format!("shell {id} has ended"))
    }

    fn resize(&self, id: u32, cols: u16, rows: u16) -> Result<(), String> {
        let sessions = self.sessions.lock().unwrap();
        let session = sessions.get(&id).ok_or_else(|| format!("no shell {id}"))?;
        session
            .master
            .resize(PtySize { rows, cols, pixel_width: 0, pixel_height: 0 })
            .map_err(|e| e.to_string())
    }

    /// Kills the shell; its output ends, so the reader thread stops. Unknown ids are already gone.
    fn kill(&self, id: u32) {
        let session = self.sessions.lock().unwrap().remove(&id);
        drop(session);
    }

    /// Kills every shell, for when the window closes.
    pub fn kill_all(&self) {
        let sessions = std::mem::take(&mut *self.sessions.lock().unwrap());
        drop(sessions);
    }
}

/// The user's login shell in `cwd` (no folder open: the home folder); output arrives on `on_data` as raw bytes.
#[tauri::command]
pub fn pty_spawn(
    ptys: State<Ptys>,
    cwd: Option<&Path>,
    cols: u16,
    rows: u16,
    on_data: Channel,
    on_exit: Channel<u32>,
) -> Result<u32, String> {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let mut command = CommandBuilder::new(shell);
    command.arg("-l");
    if let Some(cwd) = cwd {
        command.cwd(cwd);
    }
    command.env("TERM", "xterm-256color");
    ptys.spawn(
        command,
        cols,
        rows,
        move |data| {
            let _ = on_data.send(InvokeResponseBody::Raw(data));
        },
        move |code| {
            if let Some(code) = code {
                let _ = on_exit.send(code);
            }
        },
    )
}

#[tauri::command]
pub fn pty_write(ptys: State<Ptys>, id: u32, data: String) -> Result<(), String> {
    ptys.write(id, data.as_bytes())
}

#[tauri::command]
pub fn pty_resize(ptys: State<Ptys>, id: u32, cols: u16, rows: u16) -> Result<(), String> {
    ptys.resize(id, cols, rows)
}

#[tauri::command]
pub fn pty_kill(ptys: State<Ptys>, id: u32) {
    ptys.kill(id)
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::{self, Receiver, RecvTimeoutError};
    use std::time::Instant;

    use super::*;

    fn sh(script: &str) -> CommandBuilder {
        let mut command = CommandBuilder::new("/bin/sh");
        command.args(["-c", script]);
        command
    }

    fn spawn(ptys: &Ptys, command: CommandBuilder) -> (u32, Receiver<Vec<u8>>) {
        let (id, rx, _) = spawn_with_exit(ptys, command);
        (id, rx)
    }

    fn spawn_with_exit(ptys: &Ptys, command: CommandBuilder) -> (u32, Receiver<Vec<u8>>, Receiver<Option<u32>>) {
        let (tx, rx) = mpsc::channel();
        let (exit_tx, exit_rx) = mpsc::channel();
        let on_data = move |data| tx.send(data).unwrap();
        // Most tests drop the exit receiver, so a failed send is fine.
        let on_exit = move |code| drop(exit_tx.send(code));
        let id = ptys.spawn(command, 80, 24, on_data, on_exit).unwrap();
        (id, rx, exit_rx)
    }

    /// All output until the reader drops its callback; panics if that takes over 5 s.
    fn output_until_end(rx: &Receiver<Vec<u8>>) -> String {
        let deadline = Instant::now() + Duration::from_secs(5);
        let mut out = Vec::new();
        loop {
            match rx.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
                Ok(data) => out.extend(data),
                Err(RecvTimeoutError::Disconnected) => return String::from_utf8_lossy(&out).into(),
                Err(RecvTimeoutError::Timeout) => panic!("output never ended: {:?}", String::from_utf8_lossy(&out)),
            }
        }
    }

    #[test]
    fn forwards_shell_output() {
        let ptys = Ptys::default();
        let (_, rx) = spawn(&ptys, sh("echo hi"));

        assert!(output_until_end(&rx).contains("hi"));
    }

    #[test]
    fn written_input_reaches_the_shell() {
        let ptys = Ptys::default();
        let (id, rx) = spawn(&ptys, sh("read line; echo got-$line"));

        ptys.write(id, b"abc\r").unwrap();

        assert!(output_until_end(&rx).contains("got-abc"));
    }

    #[test]
    fn write_returns_while_the_shell_is_not_reading() {
        let ptys = std::sync::Arc::new(Ptys::default());
        let (id, _rx) = spawn(&ptys, sh("sleep 30"));
        let (done, written) = mpsc::channel();
        let writer = ptys.clone();

        // Far more than the pty's input buffer holds.
        std::thread::spawn(move || done.send(writer.write(id, &b"x\n".repeat(1 << 19))));

        assert_eq!(written.recv_timeout(Duration::from_secs(5)), Ok(Ok(())));
    }

    #[test]
    fn resize_reaches_the_shell() {
        let ptys = Ptys::default();
        let (id, rx) = spawn(&ptys, sh("read _; stty size"));

        ptys.resize(id, 100, 30).unwrap();
        ptys.write(id, b"\r").unwrap();

        assert!(output_until_end(&rx).contains("30 100"));
    }

    #[test]
    fn kill_ends_the_output() {
        let ptys = Ptys::default();
        let (id, rx) = spawn(&ptys, sh("sleep 30"));

        ptys.kill(id);

        output_until_end(&rx);
    }

    #[test]
    fn exit_code_is_reported() {
        let ptys = Ptys::default();
        let (_, _rx, exit) = spawn_with_exit(&ptys, sh("exit 3"));

        assert_eq!(exit.recv_timeout(Duration::from_secs(5)), Ok(Some(3)));
    }

    #[test]
    fn kill_reports_no_exit() {
        let ptys = Ptys::default();
        let (id, _rx, exit) = spawn_with_exit(&ptys, sh("sleep 30"));

        ptys.kill(id);

        assert_eq!(exit.recv_timeout(Duration::from_secs(5)), Ok(None));
    }

    #[test]
    fn a_shell_that_closed_its_tty_can_still_be_killed() {
        let ptys = Ptys::default();
        // zsh, not sh: on macOS only zsh's exec ends the output here.
        let mut command = CommandBuilder::new("/bin/zsh");
        command.args(["-f", "-c", "exec sleep 30 </dev/null >/dev/null 2>&1"]);
        let (id, _rx, exit) = spawn_with_exit(&ptys, command);
        // Lets the output end while the process lives on.
        std::thread::sleep(Duration::from_millis(500));

        ptys.kill(id);

        assert_eq!(exit.recv_timeout(Duration::from_secs(5)), Ok(None));
    }

    #[test]
    fn unknown_session_is_an_error() {
        let ptys = Ptys::default();

        assert!(ptys.write(7, b"x").is_err());
    }
}
