#!/bin/sh
# Bundle the 3D journey (proof page). Needs node; installs nothing into the repo.
#   ESBUILD=<path to esbuild> THREE_DIR=<folder containing node_modules/three> sh scripts/3d/build.sh
# Out: site/assets/journey/journey.js (small loader, no three.js) and scene.js (three.js + the scene, loaded on demand).
#      site/assets/rz/model.js, ui.js and fork2d.js (root-zone controls and the 2D fork, work without 3D).
set -e
here="$(cd "$(dirname "$0")" && pwd)"; site="$here/../../site/assets"
mkdir -p "$site/journey" "$site/rz"
cp "$here/model.js" "$here/ui.js" "$here/fork2d.js" "$site/rz/"
"$ESBUILD" "$here/journey.js" --format=esm --minify --target=es2020 --outfile="$site/journey/journey.js"
for f in earth ground; do "$ESBUILD" "$here/$f.js" --format=esm --minify --target=es2020 --outfile="$site/journey/$f.js"; done
NODE_PATH="$THREE_DIR/node_modules" "$ESBUILD" "$here/journey-scene.js" --bundle --format=esm --minify \
  --target=es2020 --outfile="$site/journey/scene.js" --legal-comments=eof
cp "$THREE_DIR/node_modules/three/LICENSE" "$site/journey/THREE-LICENSE.txt"
ls -l "$site/journey"
