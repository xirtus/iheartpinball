#!/bin/sh
# Copies models and textures from Andreas's private game repos into web/assets.
# They are licensed for use in our games but not for redistribution, so they stay out of git.
set -e
HERE=$(cd "$(dirname "$0")/.." && pwd)
P=${PROJECTS:-$HOME/Projects}
cp "$P/j3games/narayana3js/public/creatures/dolphin.glb" "$HERE/web/assets/"
F="$P/suprasurfer/assets/yacht/finishes"
cp "$F/padded-leather-color.png" "$F/padded-leather-normal.png" "$HERE/web/assets/"
# the swimwear cast standing round the table (Meshy bodies prepared for Suprasurfer)
mkdir -p "$HERE/web/assets/cast"
for k in freckled-bikini retro-beach swimmer-floral swimmer-black; do
  cp "$P/j3games/surfmechanics/game/public/models/cast-$k.glb" "$HERE/web/assets/cast/"
done
echo "assets copied to $HERE/web/assets"
