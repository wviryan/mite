# mite

Personal macOS editor/IDE: Tauri 2 (Rust backend) + Svelte 5 + TypeScript, plain Vite (no SvelteKit).

## Layout

- `src/lib/<area>/`: frontend, one folder per feature; shared state in rune stores (`*.svelte.ts`).
- `src-tauri/src/<area>.rs` (plus `<area>/*.rs`): Rust commands, registered in the `with_commands!` list in
  `src-tauri/src/lib.rs`.
- The frontend calls Rust with `invoke`; streams use `tauri::ipc::Channel`.
- Follow the standards for code under these folders: [frontend](src/README.md), [backend](src-tauri/README.md).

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
