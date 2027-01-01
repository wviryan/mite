#!/bin/zsh
# Usage: scripts/smoke/shot.sh <out.png>
# Polls every 0.5 s (up to 120 s) for the dev app's main window, then captures it without focusing it.
dir=${0:A:h}
for i in {1..240}; do
  pid=$(pgrep -f '^target/debug/mite ' | head -1)
  [[ -n $pid ]] && id=$(osascript -l JavaScript "$dir/winid.js" "$pid")
  if [[ -n $id ]]; then sleep 1; screencapture -x -o -l "$id" "$1" && echo "shot window $id after $i polls"; exit 0; fi
  sleep 0.5
done
echo "no window"; exit 1
