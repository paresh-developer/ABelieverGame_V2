#!/bin/bash
# Animations recorded in the Model studio -> blend/anims/<clip>.blend, each keyed on its character's rig.
# Record first: in the studio (npm run dev, admin.html#studio) pick a body and an animation and press
# "Record for Blender" (or, in the page's console, all of them:
#   (await import('/src/studio/blenderClips.ts')).saveAllForBlender(studio, console.log) ).
# Usage: scripts/anims_to_blend.sh [clips...]   (no clips: every recording in blend/anims/recorded)
cd "$(dirname "$0")/.." || exit 1
B="/c/Users/pares/AppData/Local/Microsoft/WindowsApps/blender-launcher.exe"
CLIPS="$*"
[ -z "$CLIPS" ] && CLIPS=$(ls blend/anims/recorded/*.json | xargs -n1 basename | sed 's/\.json$//')
for c in $CLIPS; do
  id=$(python -c "import json,sys;print(json.load(open(sys.argv[1]))['glb'])" "blend/anims/recorded/$c.json")
  timeout 900 "$B" --background "blend/characters/$id.blend" --python scripts/run.py -- scripts/assets/16_anims_to_blend.py "$c" >/dev/null 2>&1
  echo "$c ($id): $(grep -h 'Traceback\|Error:' "logs/16_anims_to_blend_$c.log" | head -2)$(grep -h 'bone keys\|played back' "logs/16_anims_to_blend_$c.log" | tr '\n' ' ') $(tail -n 1 "logs/16_anims_to_blend_$c.log")"
done
