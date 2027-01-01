# Backend standards

Rust, Tauri 2. A rule marked **(pending)** is the target of the `arch` task or its follow-ups and today's code doesn't
meet it yet: follow it in new code.

## Layout

- One module per area, `snake_case.rs`. Over about 400 non-test lines, or with more than one concern, it becomes
  `area.rs` plus `area/*.rs` (no `mod.rs`). **(pending:** `fs.rs` also runs `open` and `pbcopy`; `git.rs` is to be
  split**)**
- Commands are registered in the `invoke_handler` in `src/lib.rs`.

## Commands

- Names are `verb_noun`, verb first. **(pending)**
- Anything that touches the disk, git or a process is async (`#[tauri::command(async)]` or `async fn`), so the window
  never stalls. A test in `lib.rs` checks the file and git commands: add new ones to it.
  **(pending:** the commands in `config.rs`, `session.rs`, `pty.rs` and `watch.rs`, and `initial_root`, are still sync.
  Terminal writes must stay in order when they move.**)**
- Take a single path as `&Path`; own it only when it moves into a thread.
- Managed state is a `Default` struct with a plural name (`Ptys`, `Watchers`, `Searches`), registered in `lib.rs`.
- Streams go through `tauri::ipc::Channel`; events are only for app-wide signals (`quit-requested`).
- Run git only through the helpers in `git.rs`: they block prompts, fsmonitor and `ext::` remotes, and security tests
  there cover it.

## Errors

- Commands return `crate::error::Error`, serialized as its message, and use `?` instead of `map_err(to_string)`.
  **(pending:** errors are `String` today**)**
- Outside tests, `unwrap` only on a mutex lock; `expect` only for what can't happen, with a message saying why.

## Tests

- Inline `#[cfg(test)] mod tests`, test names are sentences, files in `tempfile` folders.
- Shared fixtures: `fs::tests::{folder, repo}` and `git::tests::{commit, run}`.

## Format and lint

- `cargo fmt` (width 120) is clean; `make lint` checks it.
- `cargo clippy --all-targets -- -D warnings` is clean. **(pending)**
