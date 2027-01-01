#!/usr/bin/env bash
# Prints the version the app is built with, and fails if package.json has another one.
set -euo pipefail

version=$(sed -n '/^version = /{s/.*"\(.*\)".*/\1/p;q;}' src-tauri/Cargo.toml)
if [[ $(node -p "require('./package.json').version") != "$version" ]]; then
  echo "version: package.json and src-tauri/Cargo.toml ($version) have different versions" >&2
  exit 1
fi
echo "$version"
