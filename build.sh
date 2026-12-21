#!/usr/bin/env bash
# Builds BetterSelect.snplg: the JS bundle, its assets, the config and the
# icon, zipped. No native code, so no gradle.
set -euo pipefail
cd "$(dirname "$0")"

out=build/generated
rm -rf build
mkdir -p "$out"

npx react-native bundle \
  --entry-file index.js \
  --bundle-output "$out/BetterSelect.bundle" \
  --assets-dest "$out" \
  --platform android \
  --dev false

# The device only installs a higher versionCode over an installed plugin, so
# use the date and hour, such as 2026122114: readable, rising, and it fits in
# an int. Releases pass the commit's name and time, local builds are "dev" and
# now.
version_name="${VERSION_NAME:-dev}"
version_code="${VERSION_CODE:-$(TZ=UTC date +%Y%m%d%H)}"
jq --arg name "$version_name" --arg code "$version_code" \
  '.versionName = $name | .versionCode = $code' \
  PluginConfig.json > "$out/PluginConfig.json"
cp assets/icon.png "$out/icon.png"

rm -f BetterSelect.snplg
python3 -c '
import os, sys, zipfile
src, dst = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as z:
    for root, _, files in os.walk(src):
        for f in files:
            p = os.path.join(root, f)
            z.write(p, os.path.relpath(p, src))
' "$out" BetterSelect.snplg

echo "built BetterSelect.snplg"
