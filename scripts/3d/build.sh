#!/bin/sh
# Bundle the root-zone explorer. Needs node; installs nothing into the repo.
#   ESBUILD=<path to esbuild> THREE_DIR=<folder containing node_modules/three> sh scripts/3d/build.sh
set -e
here="$(cd "$(dirname "$0")" && pwd)"; out="$here/../../site/assets/rz"
mkdir -p "$out"
cp "$here/model.js" "$here/ui.js" "$out/"
NODE_PATH="$THREE_DIR/node_modules" "$ESBUILD" "$here/scene.js" --bundle --format=esm --minify \
  --target=es2020 --outfile="$out/scene.js" --legal-comments=eof
cp "$THREE_DIR/node_modules/three/LICENSE" "$out/THREE-LICENSE.txt"
ls -l "$out"
