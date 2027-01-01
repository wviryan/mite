# Backend standards

Rust, Tauri 2. A rule marked **(pending)** is the target of a follow-up task and today's code doesn't
meet it yet: follow it in new code.

## Layout

- One module per area, `snake_case.rs`. Over about 400 non-test lines, or with more than one concern, it becomes
  `area.rs` plus `area/*.rs` (no `mod.rs`).
- Commands are registered in the `with_commands!` list in `src/lib.rs`.

## Commands

- Names are `verb_noun`, verb first (`watch_folder`, not `watch`). Verbs: ask, cancel, check, copy, create, fetch,
  filter, keep, kill, list, load, open, pick, quit, read, rename, replace, reset, resize, reveal, save, search, set,
  spawn, switch, trash, unwatch, watch, write.
- Anything that touches the disk, git or a process is async (`#[tauri::command(async)]` or `async fn`), so the window
  never stalls. A test in `lib.rs` fails on a sync command that its `SYNC_EXCEPTIONS` doesn't name.
- A command that only queues or sets something in memory stays sync, so its calls run in order (`write_pty`). Async
  commands may run at once and finish out of order: a caller whose order matters awaits one before the next.
- Take a single path as `&Path`; own it only when it moves into a thread.
- Managed state is a `Default` struct with a plural name (`Ptys`, `Watchers`, `Searches`), registered in `lib.rs`.
- Streams go through `tauri::ipc::Channel`; events are only for app-wide signals (`quit-requested`).
- Run git only through the helpers in `git.rs`: they block prompts, fsmonitor and `ext::` remotes, and security tests
  there cover it.

## Errors

- Commands return `crate::error::Error`, serialized as its message, and use `?` instead of `map_err(to_string)`.
- Outside tests, `unwrap` only on a mutex lock; `expect` only for what can't happen, with a message saying why.

## Tests

- Inline `#[cfg(test)] mod tests`, test names are sentences, files in `tempfile` folders.
- Shared fixtures: `fs::tests::{folder, repo}` and `git::tests::{branches, commit, run}`.

## Format and lint

- `cargo fmt` (width 120) and `cargo clippy --all-targets -- -D warnings` are clean; `make lint` checks both.
