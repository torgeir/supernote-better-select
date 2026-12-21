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

cp PluginConfig.json "$out/"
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
