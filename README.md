# mite

A personal macOS editor built with Tauri 2, Svelte 5 and TypeScript: a file tree, editor tabs and terminals, with one
tab per open folder.

How to use the app is in the [guide](docs/GUIDE.md); how to cut a release is in [releasing](docs/RELEASING.md).

## Start

You need macOS, Node 26 or newer, Rust and git.

```sh
npm install
npm run tauri dev
```

`make build` puts `mite.app` in `src-tauri/target/release/bundle/macos/` and `mite_<version>_aarch64.dmg` in
`src-tauri/target/release/bundle/dmg/`. The app's binary takes a folder to open:

```sh
mite.app/Contents/MacOS/mite /path/to/project
```

The `Makefile` has the development commands as `make <verb> [web|rust]`: `make` lints and tests, `make test rust` runs
only the Rust tests, `make help` lists them all. In a new git worktree run `make setup` first to start from the main
checkout's build caches. `make bench` times the hot paths and compares them
with this machine's baseline; `MITE_BENCH_REPO=<clone>` runs the Rust ones on a real repository. The reference
repository is rust-lang/rust (about 66k files): `git clone --depth 1 https://github.com/rust-lang/rust ~/src/rust`,
then `MITE_BENCH_REPO=~/src/rust make bench`. There, no-match search and the file listing are only reported, and
searches at once is over its limit until search gets faster.

## Install

Open the DMG and drag `mite.app` to Applications. The app is signed ad-hoc and not notarized, so macOS may block the
first launch of a downloaded copy. If it does, open System Settings > Privacy & Security and click **Open Anyway**. If
there is no such button, or macOS says the app is damaged, run `xattr -dr com.apple.quarantine /Applications/mite.app`.

## Roadmap

- **Language servers (LSP):** errors in the editor, go to definition, completion and rename.
- **Format on save** with the project's own formatters, such as Prettier and rustfmt.
- **Split editor:** two files side by side.
