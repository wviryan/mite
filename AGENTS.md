# mite

Personal macOS editor/IDE: Tauri 2 (Rust backend) + Svelte 5 + TypeScript, plain Vite (no SvelteKit).

## Layout

- `src/lib/<area>/`: frontend, one folder per feature; shared state in rune stores (`*.svelte.ts`).
- `src-tauri/src/<area>.rs`: Rust commands, registered in the `invoke_handler` in `src-tauri/src/lib.rs`.
- The frontend calls Rust with `invoke`; streams use `tauri::ipc::Channel`.

## Commands

Run builds and tests through the build skill (`~/.claude/skills/build/run.sh <cmd>`).

- Frontend tests: `npm test`
- Backend tests: `cargo test --manifest-path src-tauri/Cargo.toml`
- Typecheck: `npm run check`
- Dev app: `npm run tauri dev`

## Rules

- Work on a branch, never commit on `main`.
- Decisions live in `TODO.md` (Inferences & Decisions), the plan in `.local/plans/mite.md`.
