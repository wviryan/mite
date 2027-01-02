# mite

Personal macOS editor/IDE: Tauri 2 (Rust backend) + Svelte 5 + TypeScript, plain Vite (no SvelteKit).

## Layout

- `src/lib/<area>/`: frontend, one folder per feature; shared state in rune stores (`*.svelte.ts`).
- `src-tauri/src/<area>.rs` (plus `<area>/*.rs`): Rust commands, registered in the `with_commands!` list in
  `src-tauri/src/lib.rs`.
- The frontend calls Rust with `invoke`; streams use `tauri::ipc::Channel`.
- Follow the standards for code under these folders: [frontend](src/README.md), [backend](src-tauri/README.md).

## UI names

Use these names in chat, code comments, docs, commits and TODO.md; the component follows each name.

- **Title bar**: the macOS window title, "mite".
- **Folder bar** (`WorkspaceBar`): the top row of **folder tabs**, one per open folder (a *workspace* in code),
  each with its folder name and **branch label** (`BranchLabel`).
- **Sidebar**: the left column; it shows one **sidebar view** at a time:
  - **File tree** (`FileTree`): rows with change letters (A, M, D) and git colors.
  - **Search panel** (`SearchPanel`): find and replace across the folder.
- **Main area**: right of the sidebar; shows the editor pane, the terminal pane or the settings screen.
  - **Editor pane**: the **tab bar** (`TabBar`) of **file tabs** (a *preview tab* until kept) over the **editor**
    (`Editor`, or `MarkdownView` for a rendered Markdown file, or the **media view** (`MediaView`) for an image or, as a placeholder, another binary file; Cmd+=, Cmd+- and a pinch zoom an image). Its **gutter** shows **change marks** against the diff
    base; in *this commit only* mode, the lines that commit wrote.
  - **Terminal pane** (`TerminalTabs`): **terminal tabs** over the terminal, with its **find bar** (`FindBar`).
  - **Settings screen** (`SettingsScreen`): the settings and shortcut tables.
- **Status bar** (`StatusBar`), left to right:
  - **Branch picker** (`BranchSelector`) and its **fetch button**.
  - **Base picker** (`BaseSelector`): picks the **diff base**, the commit the file tree and gutter compare against.
    The **commit diff** setting sets its mode: *since commit* (everything after the base) or *this commit only*
    (just the base commit's own changes).
  - **Settings button**.
- **Popups**: **quick open** (`QuickOpen`), the **folder picker** (`FolderPicker`: worktrees, new worktree, other
  folder) and the **filter popup** (`FilterPopup`), the list under the branch and base pickers.
- **Toasts** (`Toasts`): error messages at the bottom right.

## Commands

Run builds and tests through the build skill (`~/.claude/skills/build/run.sh <cmd>`). The `Makefile` wraps them as
`make <verb> [web|rust]`: web is the Svelte/TS frontend, rust is `src-tauri`, no area means both. A new target follows
the same form and gets a `##` line, which `make help` prints.

- List the verbs and areas: `make help`
- New worktree: `make setup` first; it clones the main checkout's node_modules and Rust build cache (copy-on-write)
- Lint and all tests, web and rust side by side: `make`
- Format, lint and types: `make lint` (Prettier, ESLint, svelte-check; rustfmt check and clippy)
- Tests: `make test` (`npm test`; `cargo test --manifest-path src-tauri/Cargo.toml`)
- Benchmarks: `make bench` (report in `.local/bench/report.md`); `make bench baseline` also resets the baseline
  - Real-repo run: `MITE_BENCH_REPO=~/src/rust make bench` on a shallow rust-lang/rust clone (setup in the README)
- Dev app: `make dev` (`npm run tauri dev`); app bundle: `make build`
- Release: `make release X.Y.Z` on an up-to-date `main` (branch + PR), then `make tag` after the merge; push the tag (docs/RELEASING.md)
- Dev app smoke run (macOS): the helpers in `scripts/smoke/`, usage at the top of each
- CI (`.github/workflows/ci.yml`, PRs and pushes to `main`): `make lint` and `make test`, web on Ubuntu, rust on macOS
  only when `src-tauri/`, `scripts/make/`, the Makefile, the toolchain file or the CI workflow changed

## Rules

- Work on a branch, never commit on `main`.
- Decisions live in `TODO.md` (Inferences & Decisions).
