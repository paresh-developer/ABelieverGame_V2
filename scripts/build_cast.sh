#!/usr/bin/env bash
# Build (13_characters.py) and export (15_game_export.py) characters, one Blender process each.
# Usage: scripts/build_cast.sh [ids...]   (no ids: the whole cast)
#        EXPORT_ONLY=1 scripts/build_cast.sh ids...  (skip the build, re-export saved .blend files)
#        TRIS=2500 EXPORT_ONLY=1 scripts/build_cast.sh   (the light phone bodies, <id>_lo.glb)
cd "$(dirname "$0")/.." || exit 1
B="/c/Users/pares/AppData/Local/Microsoft/WindowsApps/blender-launcher.exe"
IDS="$*"
[ -z "$IDS" ] && IDS="arjun pandit sadhu dadi mehta ramesh kamla gopal lady_saree1 lady_saree2 lady_salwar1 lady_salwar2 student_girl biz_tie biz_bundi shop_halfshirt shop_kurta young_man poor_elder labourer school_boy school_girl tourist_m tourist_f tourist_m2"
for c in $IDS; do
  if [ -z "$EXPORT_ONLY" ]; then
    timeout 1500 "$B" --background --python scripts/run.py -- scripts/assets/13_characters.py "$c" >/dev/null 2>&1
    echo "build  $c: $(grep -h 'Traceback\|Error:' "logs/13_characters_$c.log" | head -2) $(tail -n 1 "logs/13_characters_$c.log")"
  fi
  timeout 1500 "$B" --background "blend/characters/$c.blend" --python scripts/run.py -- scripts/assets/15_game_export.py "$c" "${TRIS:-6500}" >/dev/null 2>&1
  echo "export $c: $(grep -h 'Traceback\|Error:' "logs/15_game_export_${c}_${TRIS:-6500}.log" | head -2) $(grep -h 'removed hidden' "logs/15_game_export_${c}_${TRIS:-6500}.log" | tail -1) $(tail -n 1 "logs/15_game_export_${c}_${TRIS:-6500}.log")"
done
# the compressed GPU copies of any atlas the exports just changed (KTX2; see make_ktx2.mjs)
node scripts/assets/make_ktx2.mjs | tail -n 1
