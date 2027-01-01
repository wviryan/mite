# make <verb> [web|rust]: no area means both; `make help` prints the `##` lines, which are also the step headers.
# In a fresh worktree `make setup` first, so nothing is built from scratch.

# The main checkout, whose node_modules and Rust build cache a worktree starts from.
MAIN := $(patsubst %/.git,%,$(shell git rev-parse --path-format=absolute --git-common-dir))
CARGO_TOML := --manifest-path src-tauri/Cargo.toml

VERBS := all setup lint test dev build bench release tag help
SELECTED := $(filter web rust,$(MAKECMDGOALS))
AREAS := $(or $(SELECTED),web rust)
# The one area asked for, else `app`: dev and build treat both as the whole app.
APP := $(or $(if $(word 2,$(SELECTED)),,$(SELECTED)),app)
# release takes its version as a goal word.
VERSION := $(filter-out $(VERBS) web rust baseline,$(MAKECMDGOALS))
empty :=
space := $(empty) $(empty)
comma := ,
in-order = $(subst $(space),$(comma),$(strip $(1)))
# Runs its lanes side by side; the steps of a comma-separated lane run in order.
LANES := node scripts/make/lanes.js

.PHONY: $(VERBS) web rust baseline setup.web setup.rust lint.web lint.rust test.web test.rust dev.app dev.web \
	dev.rust build.app build.web build.rust bench.web bench.rust bench.report bench.baseline

all: ## lint and test both areas, side by side (bare make)
	@$(LANES) lint.web,test.web lint.rust,test.rust

setup: ## get a new worktree ready
	@$(LANES) $(AREAS:%=setup.%)

# Copy-on-write clones (APFS, no extra disk) of the main checkout's caches where this worktree has none, so cargo
# only compiles mite itself; then npm brings node_modules in line with this worktree's lockfile.
setup.web: ## clone the main checkout's node_modules, then npm install
	if [ "$(MAIN)" != "$(CURDIR)" ] && [ ! -d node_modules ]; then cp -c -Rp "$(MAIN)/node_modules" .; fi
	npm install

setup.rust: ## clone the main checkout's Rust build cache
	if [ "$(MAIN)" != "$(CURDIR)" ] && [ ! -d src-tauri/target/debug ]; then \
	  mkdir -p src-tauri/target && cp -c -Rp "$(MAIN)/src-tauri/target/debug" src-tauri/target/; \
	fi

lint: ## check format, lint and types
	@$(LANES) $(AREAS:%=lint.%)

lint.web: ## Prettier, ESLint and svelte-check
	npx prettier --check .
	npx eslint .
	npm run check

lint.rust: ## rustfmt check and clippy
	cargo fmt $(CARGO_TOML) --check
	cargo clippy $(CARGO_TOML) --all-targets -- -D warnings

test: ## run the tests
	@$(LANES) $(AREAS:%=test.%)

test.web: ## vitest
	npm test

test.rust: ## cargo test
	cargo test $(CARGO_TOML)

dev: ## run the app with live reload
	@$(LANES) dev.$(APP)

dev.app: ## tauri dev
	npm run tauri dev

dev.web: ## the Vite server alone
	npm run dev

dev.rust: ## the app binary alone, against a running `make dev web`
	cargo run $(CARGO_TOML)

build: ## build the app bundle
	@$(LANES) build.$(APP)

build.app: ## tauri build
	npm run tauri build

build.web: ## vite build into dist/
	npm run build

build.rust: ## cargo debug build
	cargo build $(CARGO_TOML)

# Timings: not part of `all`, and only comparable on one machine. MITE_BENCH_REPO=<clone> times Rust on a real one.
# The areas run one after the other, so they don't skew each other.
bench: ## time the hot paths and compare with this machine's baseline
	@rm -f .local/bench/rust.json .local/bench/frontend.json
	@$(LANES) $(call in-order,$(AREAS:%=bench.%) bench.$(if $(filter baseline,$(MAKECMDGOALS)),baseline,report))

bench.web: ## vitest bench
	npx vitest bench --run --no-file-parallelism --reporter=default --reporter=./scripts/bench/reporter.js

bench.rust: ## the ignored bench_ tests, in release
	cargo test --release $(CARGO_TOML) -- --ignored bench_ --test-threads=1

bench.report: ## compare with the baseline
	node scripts/bench/report.js

bench.baseline: ## compare, then save as the baseline
	node scripts/bench/report.js --baseline

release: ## bump the version on a release/vX.Y.Z branch (make release X.Y.Z)
	@scripts/make/release.sh $(VERSION)

tag: ## tag main with its version, for the release workflow
	@scripts/make/tag.sh

help: ## list the verbs and areas
	@echo "make <verb> [web|rust]   no area means both"
	@awk -F ':.*## ' '/^[a-z]+([.](web|rust))?:.*## /{sub(/[.]/, " ", $$1); printf "  %-12s %s\n", $$1, $$2}' Makefile

web: ## area: the Svelte and TypeScript frontend
rust: ## area: the Rust backend in src-tauri
baseline: ## with bench: save this run as the baseline

# Area words do nothing by themselves; without a verb they show the help.
web rust baseline: $(if $(filter $(VERBS),$(MAKECMDGOALS)),,help)
	@:

# The version word does nothing by itself; only with release, so a mistyped verb still fails.
ifneq ($(filter release,$(MAKECMDGOALS)),)
$(VERSION):
	@:
endif
