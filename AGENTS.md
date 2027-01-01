# mite

Personal macOS editor/IDE: Tauri 2 (Rust backend) + Svelte 5 + TypeScript, plain Vite (no SvelteKit).

## Layout

- `src/lib/<area>/`: frontend, one folder per feature; shared state in rune stores (`*.svelte.ts`).
- `src-tauri/src/<area>.rs` (plus `<area>/*.rs`): Rust commands, registered in the `with_commands!` list in
  `src-tauri/src/lib.rs`.
- The frontend calls Rust with `invoke`; streams use `tauri::ipc::Channel`.
- Follow the standards for code under these folders: [frontend](src/README.md), [backend](src-tauri/README.md).

## Commands

Run builds and tests through the build skill (`~/.claude/skills/build/run.sh <cmd>`). The `Makefile` wraps them:

- New worktree: `make setup` first; it clones the main checkout's node_modules and Rust build cache (copy-on-write)
- Typecheck, lint and all tests: `make`
- Lint: `make lint` (Prettier, ESLint, Rust format check and clippy)
- Frontend tests: `make test-front` (`npm test`)
- Backend tests: `make test-back` (`cargo test --manifest-path src-tauri/Cargo.toml`)
- Typecheck: `make check` (`npm run check`)
- Benchmarks: `make bench` (report in `.local/bench/report.md`); `make bench-baseline` also resets the baseline
  - Real-repo run: `MITE_BENCH_REPO=~/src/rust make bench` on a shallow rust-lang/rust clone (setup in the README)
- Dev app: `make dev` (`npm run tauri dev`); app bundle: `make build`
- Dev app smoke run (macOS): the helpers in `scripts/smoke/`, usage at the top of each

## Rules

- Work on a branch, never commit on `main`.
- Decisions live in `TODO.md` (Inferences & Decisions).
