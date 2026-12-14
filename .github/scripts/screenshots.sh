#!/usr/bin/env bash
# Runs inside the emulator job of .github/workflows/screenshots.yml with app.apk downloaded.
# Records cold launches (light and dark) and walks to More → About → Check for updates.
set -uo pipefail
OUT=shots
mkdir -p "$OUT"
PKG=app.rnyomi

adb install -r app.apk

dump() {
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1
  adb pull /sdcard/ui.xml ui.xml >/dev/null 2>&1
}

# tap "<text>": waits up to ~30 s for the text to appear, then taps it.
tap() {
  for _ in $(seq 1 15); do
    dump
    if XY=$(python3 .github/scripts/ui.py ui.xml "$1"); then
      adb shell input tap $XY
      return 0
    fi
    sleep 2
  done
  echo "::warning::'$1' not found on screen"
  return 1
}

shot() { adb exec-out screencap -p > "$OUT/$1.png"; }

launch() {
  local mode=$1
  adb shell am force-stop "$PKG"
  adb shell cmd uimode night "$mode"
  sleep 3
  adb shell rm -f /sdcard/launch.mp4
  adb shell screenrecord --time-limit 10 /sdcard/launch.mp4 &
  local rec=$!
  sleep 1
  adb shell am start -n "$PKG/.MainActivity"
  wait $rec
  adb pull /sdcard/launch.mp4 "$OUT/launch-$mode.mp4"
  mkdir -p "$OUT/launch-$mode"
  ffmpeg -loglevel error -i "$OUT/launch-$mode.mp4" -vf "fps=5,scale=360:-1" "$OUT/launch-$mode/%02d.png"
  shot "app-$mode"
}

launch no   # first launch also creates the database
launch no   # a normal cold start
mv "$OUT/launch-no" "$OUT/launch-light"; mv "$OUT/launch-no.mp4" "$OUT/launch-light.mp4"; mv "$OUT/app-no.png" "$OUT/app-light.png"
launch yes
mv "$OUT/launch-yes" "$OUT/launch-dark"; mv "$OUT/launch-yes.mp4" "$OUT/launch-dark.mp4"; mv "$OUT/app-yes.png" "$OUT/app-dark.png"

# More → About → Check for updates (dark).
tap "More" && sleep 2 && tap "About" && sleep 2 && shot about
tap "Check for updates" && sleep 6 && shot about-checked
adb logcat -d -t 400 > "$OUT/logcat.txt" || true
ls -R "$OUT"
exit 0
