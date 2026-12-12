#!/bin/zsh
set -euo pipefail
SRC=/tmp/gamist_work
DST=/Users/mmuazahmar/Documents/GitHub/Gamist
if [[ ! -d "$SRC/app/src/games" ]]; then
  echo "Missing $SRC — abort"
  exit 1
fi
rsync -a --delete "$SRC/app/src/games/" "$DST/app/src/games/"
cp "$SRC/app/src/index.css" "$DST/app/src/index.css"
# cleanup probe files
rm -f "$DST/app/src/_anim_sync_test.txt" "$DST/app/src/main.anim-patch.ts" "$DST/app/vite.anim.config.ts" \
  "$DST/app/src/games/farm/Game2.tsx" "$DST/app/src/games/farm/Game.tsx.new" 2>/dev/null || true
echo "SYNC_OK $(date)"
ls "$DST/app/src/games/shell/"
