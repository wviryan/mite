# mite

Personal macOS editor/IDE: Tauri 2 (Rust backend) + Svelte 5 + TypeScript, plain Vite (no SvelteKit).

## Layout

- `src/lib/<area>/`: frontend, one folder per feature; shared state in rune stores (`*.svelte.ts`).
- `src-tauri/src/<area>.rs`: Rust commands, registered in the `with_commands!` list in `src-tauri/src/lib.rs`.
- The frontend calls Rust with `invoke`; streams use `tauri::ipc::Channel`.
- Standards (layout, layers, naming, rules): [frontend](src/README.md), [backend](src-tauri/README.md).

## Commands

Run builds and tests through the build skill (`~/.claude/skills/build/run.sh <cmd>`). The `Makefile` wraps them:

- New worktree: `make setup` first; it clones the main checkout's node_modules and Rust build cache (copy-on-write)
- Typecheck, lint and all tests: `make`
- Lint: `make lint` (Prettier, ESLint, Rust format check and clippy)
- Frontend tests: `make test-front` (`npm test`)
- Backend tests: `make test-back` (`cargo test --manifest-path src-tauri/Cargo.toml`)
- Typecheck: `make check` (`npm run check`)
- Dev app: `make dev` (`npm run tauri dev`); app bundle: `make build`

## Rules

- Work on a branch, never commit on `main`.
- Follow the standards in `src/README.md` and `src-tauri/README.md` for code under those folders.
- Decisions live in `TODO.md` (Inferences & Decisions), the plan in `.local/plans/mite.md`.
