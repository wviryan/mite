#!/bin/zsh
# Usage: scripts/smoke/repo.sh <dir>. Creates a throwaway git repo (main + other, two commits) for smoke runs.
set -e
mkdir -p "$1/sub" && cd "$1"
git init -q -b main
printf 'one\n' > sub/a.txt; printf 'hello\n' > b.txt
git add sub/a.txt b.txt
git -c user.name=smoke -c user.email=smoke@localhost commit -qm first
printf 'two\n' >> sub/a.txt
git -c user.name=smoke -c user.email=smoke@localhost commit -qm second -- sub/a.txt
git branch other
