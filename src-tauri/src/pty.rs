use std::collections::HashMap;
use std::io::{Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::mpsc::{Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use portable_pty::{Child, CommandBuilder, MasterPty, PtySize, native_pty_system};
use tauri::State;
use tauri::ipc::{Channel, InvokeResponseBody};

use crate::error::Error;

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
    /// Starts `command` in a new pty; `on_message` gets each chunk of output as `Raw`, then, once the output has ended
    /// and the shell exited, `{"exit":code}` as `Json`; a killed shell gets no exit message.
    fn spawn(
        &self,
        command: CommandBuilder,
        cols: u16,
        rows: u16,
        mut on_message: impl FnMut(InvokeResponseBody) + Send + 'static,
    ) -> Result<u32, Error> {
        let pair = native_pty_system()
            .openpty(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(Error::message)?;
        let child = pair.slave.spawn_command(command).map_err(Error::message)?;
        // The output only ends once every handle on the slave side is closed, ours included.
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().map_err(Error::message)?;
        let mut writer = pair.master.take_writer().map_err(Error::message)?;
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
        let session = Session {
            master: pair.master,
            input,
            child,
        };
        self.sessions.lock().unwrap().insert(id, session);
        let sessions = Arc::clone(&self.sessions);
        std::thread::spawn(move || {
            let mut buf = [0u8; 8192];
            while let Ok(n @ 1..) = reader.read(&mut buf) {
                on_message(InvokeResponseBody::Raw(buf[..n].to_vec()));
            }
            if let Some(code) = reap(&sessions, id) {
                on_message(InvokeResponseBody::Json(format!(r#"{{"exit":{code}}}"#)));
            }
        });
        Ok(id)
    }

    /// Queues `data` for the shell; it doesn't wait for the shell to read it.
    fn write(&self, id: u32, data: &[u8]) -> Result<(), Error> {
        let sessions = self.sessions.lock().unwrap();
        let input = sessions
            .get(&id)
            .ok_or_else(|| Error::Message(format!("no shell {id}")))?
            .input
            .clone();
        drop(sessions);
        input
            .send(data.to_vec())
            .map_err(|_| Error::Message(format!("shell {id} has ended")))
    }

    fn resize(&self, id: u32, cols: u16, rows: u16) -> Result<(), Error> {
        let sessions = self.sessions.lock().unwrap();
        let session = sessions
            .get(&id)
            .ok_or_else(|| Error::Message(format!("no shell {id}")))?;
        session
            .master
            .resize(PtySize {
                rows,
                cols,
                pixel_width: 0,
                pixel_height: 0,
            })
            .map_err(Error::message)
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

/// The user's login shell in `cwd`, told it may use 24-bit color (Claude Code and others check COLORTERM).
fn login_shell(cwd: Option<&Path>) -> CommandBuilder {
    let shell = std::env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let mut command = CommandBuilder::new(shell);
    command.arg("-l");
    if let Some(cwd) = cwd {
        command.cwd(cwd);
    }
    command.env("TERM", "xterm-256color");
    command.env("COLORTERM", "truecolor");
    command
}

/// The user's login shell in `cwd` (no folder open: the home folder). `on_data` gets output as raw bytes, then the exit
/// code; one channel keeps them in order.
#[tauri::command(async)]
pub fn spawn_pty(ptys: State<Ptys>, cwd: Option<&Path>, cols: u16, rows: u16, on_data: Channel) -> Result<u32, Error> {
    ptys.spawn(login_shell(cwd), cols, rows, move |message| {
        let _ = on_data.send(message);
    })
}

#[tauri::command]
pub fn write_pty(ptys: State<Ptys>, id: u32, data: String) -> Result<(), Error> {
    ptys.write(id, data.as_bytes())
}

#[tauri::command]
pub fn resize_pty(ptys: State<Ptys>, id: u32, cols: u16, rows: u16) -> Result<(), Error> {
    ptys.resize(id, cols, rows)
}

#[tauri::command(async)]
pub fn kill_pty(ptys: State<Ptys>, id: u32) {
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

    fn spawn(ptys: &Ptys, command: CommandBuilder) -> (u32, Receiver<InvokeResponseBody>) {
        let (tx, rx) = mpsc::channel();
        // A test may stop listening while the shell is still ending.
        let on_message = move |message| {
            let _ = tx.send(message);
        };
        let id = ptys.spawn(command, 80, 24, on_message).unwrap();
        (id, rx)
    }

    /// All output and the exit message, once the reader drops its callback. Panics if that takes over 5 s, or if
    /// anything follows the exit message.
    fn output_until_end(rx: &Receiver<InvokeResponseBody>) -> (String, Option<String>) {
        let deadline = Instant::now() + Duration::from_secs(5);
        let mut out = Vec::new();
        let mut exit = None;
        loop {
            match rx.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
                Ok(message) => {
                    assert_eq!(exit, None, "a message followed the exit");
                    match message {
                        InvokeResponseBody::Raw(data) => out.extend(data),
                        InvokeResponseBody::Json(json) => exit = Some(json),
                    }
                }
                Err(RecvTimeoutError::Disconnected) => return (String::from_utf8_lossy(&out).into(), exit),
                Err(RecvTimeoutError::Timeout) => panic!("output never ended: {:?}", String::from_utf8_lossy(&out)),
            }
        }
    }

    /// Reads output until it holds `reply`. Doesn't wait for the end: a process another test spawned can keep the pty
    /// open.
    fn wait_for_output(rx: &Receiver<InvokeResponseBody>, reply: &str) {
        let deadline = Instant::now() + Duration::from_secs(20);
        let mut out = Vec::new();
        while !String::from_utf8_lossy(&out).contains(reply) {
            match rx.recv_timeout(deadline.saturating_duration_since(Instant::now())) {
                Ok(InvokeResponseBody::Raw(data)) => out.extend(data),
                end => panic!(
                    "no {reply:?} from the shell ({end:?}): {:?}",
                    String::from_utf8_lossy(&out)
                ),
            }
        }
    }

    #[test]
    fn login_shell_offers_truecolor() {
        let command = login_shell(None);

        // Only what mite sets, not what it inherited: opened from Finder, mite has no COLORTERM to pass on.
        assert!(
            command
                .iter_extra_env_as_str()
                .any(|entry| entry == ("COLORTERM", "truecolor"))
        );
    }

    #[test]
    fn forwards_shell_output() {
        let ptys = Ptys::default();
        let (_, rx) = spawn(&ptys, sh("echo hi"));

        wait_for_output(&rx, "hi");
    }

    #[test]
    fn written_input_reaches_the_shell() {
        let ptys = Ptys::default();
        let (id, rx) = spawn(&ptys, sh("read line; echo got-$line"));

        ptys.write(id, b"abc\r").unwrap();

        wait_for_output(&rx, "got-abc");
    }

    #[test]
    fn write_returns_while_the_shell_is_not_reading() {
        let ptys = std::sync::Arc::new(Ptys::default());
        let (id, _rx) = spawn(&ptys, sh("sleep 30"));
        let (done, written) = mpsc::channel();
        let writer = ptys.clone();

        // Far more than the pty's input buffer holds.
        std::thread::spawn(move || done.send(writer.write(id, &b"x\n".repeat(1 << 19))));

        written.recv_timeout(Duration::from_secs(5)).unwrap().unwrap();
    }

    #[test]
    fn resize_reaches_the_shell() {
        let ptys = Ptys::default();
        let (id, rx) = spawn(&ptys, sh("read _; stty size"));

        ptys.resize(id, 100, 30).unwrap();
        ptys.write(id, b"\r").unwrap();

        wait_for_output(&rx, "30 100");
    }

    #[test]
    fn kill_ends_the_output() {
        let ptys = Ptys::default();
        let (id, rx) = spawn(&ptys, sh("sleep 30"));

        ptys.kill(id);

        output_until_end(&rx);
    }

    #[test]
    fn exit_code_follows_the_last_output() {
        let ptys = Ptys::default();
        let (_, rx) = spawn(&ptys, sh("echo bye; exit 3"));

        let (output, exit) = output_until_end(&rx);

        assert!(output.contains("bye"));
        assert_eq!(exit.as_deref(), Some(r#"{"exit":3}"#));
    }

    #[test]
    fn kill_reports_no_exit() {
        let ptys = Ptys::default();
        let (id, rx) = spawn(&ptys, sh("sleep 30"));

        ptys.kill(id);

        assert_eq!(output_until_end(&rx).1, None);
    }

    /// Waits until shell `id`'s process runs `program`.
    fn wait_for_program(ptys: &Ptys, id: u32, program: &str) {
        let pid = ptys.sessions.lock().unwrap()[&id]
            .child
            .process_id()
            .unwrap()
            .to_string();
        let deadline = Instant::now() + Duration::from_secs(20);
        loop {
            let ps = std::process::Command::new("ps")
                .args(["-o", "comm=", "-p", &pid])
                .output()
                .unwrap();
            if String::from_utf8_lossy(&ps.stdout).trim().ends_with(program) {
                return;
            }
            assert!(Instant::now() < deadline, "{program} never started");
            std::thread::sleep(Duration::from_millis(10));
        }
    }

    #[test]
    fn a_shell_that_closed_its_tty_can_still_be_killed() {
        let ptys = Ptys::default();
        // zsh, not sh: on macOS only zsh's exec ends the output here.
        let mut command = CommandBuilder::new("/bin/zsh");
        command.args(["-f", "-c", "exec sleep 30 </dev/null >/dev/null 2>&1"]);
        let (id, rx) = spawn(&ptys, command);
        // Once `sleep` runs, nothing holds the tty: the output ends while the process lives on.
        wait_for_program(&ptys, id, "sleep");

        ptys.kill(id);

        assert_eq!(output_until_end(&rx).1, None);
    }

    #[test]
    fn unknown_session_is_an_error() {
        let ptys = Ptys::default();

        assert!(ptys.write(7, b"x").is_err());
    }
}

#[cfg(test)]
mod bench {
    use std::sync::mpsc;

    use super::*;
    use crate::bench::time;

    #[test]
    #[ignore = "bench: `make bench`"]
    fn bench_shell_flood() {
        let ptys = Ptys::default();

        time("shell flood 2M lines", || {
            let (lines, received) = mpsc::channel();
            let on_message = move |message| {
                if let InvokeResponseBody::Raw(data) = message {
                    lines.send(data.iter().filter(|&&byte| byte == b'\n').count()).unwrap();
                }
            };
            let mut command = CommandBuilder::new("/usr/bin/jot");
            command.arg("2000000");
            ptys.spawn(command, 80, 24, on_message).unwrap();
            // Ends once the reader thread drops its callback.
            assert_eq!(received.iter().sum::<usize>(), 2_000_000);
        });
    }
}
