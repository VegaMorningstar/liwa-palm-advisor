#!/bin/sh
# Bundle the owner's 3D farm (three.js + the scene) for the owner app. Needs node; installs nothing into the repo.
#   ESBUILD=<path to esbuild> THREE_DIR=<folder containing node_modules/three> sh scripts/owner3d/build.sh
# Out: src/advisor/owner/static/island/island.js (loaded only when the owner opens the 3D farm) and THREE-LICENSE.txt.
set -e
here="$(cd "$(dirname "$0")" && pwd)"; out="$here/../../src/advisor/owner/static/island"
mkdir -p "$out"
NODE_PATH="$THREE_DIR/node_modules" "$ESBUILD" "$here/island.js" --bundle --format=esm --minify --target=es2022 \
  --outfile="$out/island.js" --legal-comments=eof
cp "$THREE_DIR/node_modules/three/LICENSE" "$out/THREE-LICENSE.txt"
ls -l "$out"
