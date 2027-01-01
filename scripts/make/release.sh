#!/usr/bin/env bash
# make release X.Y.Z: commits the version bump on release/vX.Y.Z, cut from an up-to-date main, for a PR.
set -euo pipefail

die() {
  echo "release: $*" >&2
  exit 1
}

[[ $# == 1 && $1 =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "usage: make release X.Y.Z"
version=$1

[[ -z $(git status --porcelain) ]] || die "commit or stash your changes first"
[[ $(git branch --show-current) == main ]] || die "switch to main first"
git fetch -q
[[ $(git rev-parse HEAD) == $(git rev-parse origin/main) ]] || die "main differs from origin/main"
! git rev-parse -q --verify "refs/tags/v$version" >/dev/null || die "tag v$version already exists"
[[ $(node -p "require('./package.json').version") != "$version" ]] || die "the version is already $version"

files=(package.json package-lock.json src-tauri/Cargo.toml src-tauri/Cargo.lock)
# A failed step leaves main as it was, so the same command can be run again.
undo() {
  git checkout -q HEAD -- "${files[@]}"
  git switch -q main
  git branch -q -d "release/v$version"
  echo "release: failed, nothing changed" >&2
}

git switch -c "release/v$version"
trap undo EXIT
npm version "$version" --no-git-tag-version >/dev/null
sed -i '' "1,/^version = /s/^version = .*/version = \"$version\"/" src-tauri/Cargo.toml
cargo update -w --offline --manifest-path src-tauri/Cargo.toml
git add "${files[@]}"
git commit -q -m "chore: release v$version"
trap - EXIT

echo "Next: push release/v$version, open a PR and merge it, then run make tag on main."
