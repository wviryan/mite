#!/usr/bin/env bash
# make tag: tags an up-to-date main with vX.Y.Z, the version the app is built with. The user pushes the tag.
set -euo pipefail

die() {
  echo "tag: $*" >&2
  exit 1
}

[[ -z $(git status --porcelain) ]] || die "commit or stash your changes first"
[[ $(git branch --show-current) == main ]] || die "switch to main first"
git fetch -q
[[ $(git rev-parse HEAD) == $(git rev-parse origin/main) ]] || die "main differs from origin/main"

version=$(sed -n '/^version = /{s/.*"\(.*\)".*/\1/p;q;}' src-tauri/Cargo.toml)
[[ $(node -p "require('./package.json').version") == "$version" ]] ||
  die "package.json and src-tauri/Cargo.toml ($version) have different versions"
! git rev-parse -q --verify "refs/tags/v$version" >/dev/null || die "tag v$version already exists"
remote_tag=$(git ls-remote --tags origin "refs/tags/v$version")
[[ -z $remote_tag ]] || die "tag v$version already exists on origin"

git tag -a "v$version" -m "mite v$version"

echo "Next: git push origin v$version"
