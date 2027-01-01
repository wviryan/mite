# Shortcuts for building and testing; in a fresh worktree `make setup` first, so nothing is built from scratch.

# The main checkout, whose node_modules and Rust build cache a worktree starts from.
MAIN := $(patsubst %/.git,%,$(shell git rev-parse --path-format=absolute --git-common-dir))

.PHONY: all setup test test-front test-back check lint lint-front lint-back dev build \
	bench bench-baseline bench-run

all: check lint test

# Copy-on-write clones (APFS, no extra disk) of the main checkout's caches where this worktree has none, so cargo
# only compiles mite itself; then npm brings node_modules in line with this worktree's lockfile.
setup:
	@if [ "$(MAIN)" != "$(CURDIR)" ]; then \
	  [ -d node_modules ] || cp -c -Rp "$(MAIN)/node_modules" .; \
	  [ -d src-tauri/target/debug ] || { mkdir -p src-tauri/target && cp -c -Rp "$(MAIN)/src-tauri/target/debug" src-tauri/target/; }; \
	fi
	npm install

test: test-front test-back

test-front:
	npm test

test-back:
	cargo test --manifest-path src-tauri/Cargo.toml

check:
	npm run check

# Timings: not part of `all`, and only comparable on one machine. MITE_BENCH_REPO=<clone> times Rust on a real one.
bench: bench-run
	node scripts/bench/report.js

bench-baseline: bench-run
	node scripts/bench/report.js --baseline

bench-run:
	rm -f .local/bench/rust.json .local/bench/frontend.json
	cargo test --release --manifest-path src-tauri/Cargo.toml -- --ignored bench_ --test-threads=1
	npx vitest bench --run --no-file-parallelism --reporter=default --reporter=./scripts/bench/reporter.js

lint: lint-front lint-back

lint-front:
	npx prettier --check .
	npx eslint .

lint-back:
	cargo fmt --manifest-path src-tauri/Cargo.toml --check
	cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings

dev:
	npm run tauri dev

build:
	npm run tauri build
