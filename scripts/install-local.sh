#!/usr/bin/env bash
# Build the musicd desktop app and install it for this user (~/.local), with no
# sudo. Skips the build when the sources haven't changed since the last install.
# If musicd is running, it is restarted on the new build.
#
#   scripts/install-local.sh          build and install if anything changed
#   scripts/install-local.sh --force  build and install anyway
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
STATE="${XDG_STATE_HOME:-$HOME/.local/state}/musicd"
BIN="$HOME/.local/bin/musicd"
APPS="$HOME/.local/share/applications"
ICONS="$HOME/.local/share/icons/hicolor"
mkdir -p "$STATE" "$(dirname "$BIN")" "$APPS"

# One build at a time; a second request while building waits, then re-checks.
exec 9>"$STATE/lock"
flock 9

cd "$ROOT"
hash=$(git ls-files -co --exclude-standard -- \
  src src-tauri/src src-tauri/Cargo.toml src-tauri/tauri.conf.json src-tauri/capabilities src-tauri/icons \
  public ':!public/vendor' index.html app.html package.json package-lock.json vite.config.ts tsconfig.json \
  | sort | xargs -d '\n' sha1sum 2>/dev/null | sha1sum | cut -d' ' -f1)
if [[ "${1:-}" != "--force" && -f "$STATE/installed.hash" && "$(cat "$STATE/installed.hash")" == "$hash" ]]; then
  echo "musicd: already up to date"
  exit 0
fi

notify() { command -v notify-send >/dev/null && notify-send -a musicd -i musicd "$@" || true; }

echo "musicd: building ($(date '+%F %T'))"
if ! npm run tauri build -- --no-bundle; then
  notify -u critical "musicd build failed" "See $STATE/install.log"
  exit 1
fi

# Replace the binary without disturbing a running copy.
install -m755 src-tauri/target/release/musicd "$BIN.new"
mv -f "$BIN.new" "$BIN"
for size in 32x32 128x128; do
  install -Dm644 "src-tauri/icons/$size.png" "$ICONS/$size/apps/musicd.png"
done
install -Dm644 "src-tauri/icons/128x128@2x.png" "$ICONS/256x256/apps/musicd.png"
cat >"$APPS/musicd.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=musicd
Comment=Drop in a song, watch every part of it perform.
Exec=$BIN
Icon=musicd
StartupWMClass=musicd
Categories=AudioVideo;Audio;
Terminal=false
EOF
update-desktop-database "$APPS" 2>/dev/null || true
echo "$hash" >"$STATE/installed.hash"

# Restart musicd on the new build if it is open.
if pgrep -x musicd >/dev/null; then
  pkill -x musicd || true
  for _ in $(seq 20); do pgrep -x musicd >/dev/null || break; sleep 0.25; done
  # 9>&-: the app must not inherit the build lock.
  setsid -f "$BIN" >/dev/null 2>&1 </dev/null 9>&-
  notify "musicd updated" "Restarted on the new build."
else
  notify "musicd updated" "The new build opens next time you start musicd."
fi
echo "musicd: installed to $BIN"
