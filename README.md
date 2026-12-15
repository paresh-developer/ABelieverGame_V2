# A Believer — Project Index

A third-person, open-world 3D game set in India, built around **spiritual health**: good deeds and temple visits raise it, it unlocks powers, and the journey ends when the player reaches God.

This file is the single index for the project: what exists, where it lives, and what comes next.
Update the **Change log** and **Roadmap** sections whenever something changes.

| | |
|---|---|
| **Status** | Playable browser prototype (Babylon.js, greybox art). Next: Blender art pass with Indian characters (M5). |
| **Last updated** | 2026-12-14 |
| **Origin** | MCA Semester 6 project, 2019–20 (Unity 2019, reached Mission 1) |

---

## 1. Folder index (this folder)

```
BelieverGame/
├── README.md                  ← this file
├── docs/
│   └── prototype-design.md    rules, controls, mission, characters, code map
├── game/                      Babylon.js + Havok prototype (Vite, TypeScript)
│   ├── src/                   game code (see docs/prototype-design.md)
│   ├── tests/                 Vitest tests for the karma system
│   └── scripts/check-offline.mjs  fails if the build calls any outside URL
│   (public/ktx2/: the KTX2 texture decoder, served locally; see its README.txt)
│   (public/voice/: every NPC line recorded as MP3 by scripts/voice/make_voices.py; who speaks with which voice: src/audio/voiceCast.json)
├── scripts/                   Blender Python scripts (run headless)
│   ├── run.py                 wrapper: runs a script and writes logs/<script>.log
│   ├── 01_base_human.py       step 1: base body via MPFB (MakeHuman)
│   ├── 02_dress_brahman.py    step 2: costume fitted to the body
│   ├── render_back.py         back views (full body + shikha)
│   ├── debug_materials.py     dumps all materials/nodes to a text file
│   ├── debug_skin_group.py    dumps the MPFB skin node group
│   ├── assets/00_probe.py     checks the Blender version and whether MPFB loads
│   ├── assets/make_ktx2.mjs   compressed GPU copies (.ktx2) of the character textures (Node)
│   ├── build_cast.sh          builds/exports the whole cast, then runs make_ktx2.mjs
│   ├── assets/16_anims_to_blend.py  a Model studio recording -> blend/anims/<clip>.blend (keyed action)
│   ├── anims_to_blend.sh      runs it for every recording
│   ├── voice/make_voices.py   records every NPC line (Hindi, Gujarati, street Hinglish) with local Piper voices -> game/public/voice/ (readings.json: Devanagari for Latin-letter lines)
│   ├── blender_addon/         Believer pose sliders: named sliders for every bone of the game rig (install believer_pose.zip from disk)
│   └── tools/basis/           the Basis Universal encoder (WASM) make_ktx2.mjs uses
├── blend/
│   ├── brahman_base.blend     output of step 1 (body + rig, no costume)
│   ├── brahman_character.blend output of step 2 (dressed priest)
│   └── anims/<clip>.blend     the game's animations as Blender actions, to adjust by hand
│                              (anims/recorded/: the studio's recordings they are built from, not in git)
├── renders/                   preview PNGs (1080×1350, EEVEE)
│   ├── base_full.png, base_face.png
│   ├── brahman_full.png, brahman_face.png
│   └── brahman_back.png, brahman_back_head.png
└── logs/                      output of each run (all end in "== DONE OK ==")
```

`*.blend1` files are Blender's automatic backups and can be ignored.

## 2. Related material outside this folder

| What | Where |
|---|---|
| Original project report (full design, diagrams, screens) | `W:\Documents\Projects\Showcase for Caliber\A Believer (Unity CSharp) 3rd Player Game.pdf` |
| Gameplay video (showcase) | `W:\Documents\Projects\Showcase for Caliber\A Believer Unity 3rd Player Game.mp4` |
| 2020 project root | `W:\Documents\Projects\Game\MCA_SEM_6_PROJECT\` |
| Synopsis + game description | `...\MCA_SEM_6_PROJECT\PDFs\Documentation.pdf` |
| Slide deck | `...\MCA_SEM_6_PROJECT\A Believer.pptx`, `...\PDFs\PPT A Believer.pdf` |
| UML / DFD diagrams | `...\MCA_SEM_6_PROJECT\Diagram\` |
| Unity build (archived) | `...\MCA_SEM_6_PROJECT\Build.rar` (365 MB) |
| Save-data viewer (WinForms) | `...\MCA_SEM_6_PROJECT\DataFile\DataFile.sln` |
| Temple wall models | `...\MCA_SEM_6_PROJECT\Development\Blender Models\Temple Wals.blend` |
| Demo videos | `...\MCA_SEM_6_PROJECT\Demo Video\` |
| Piper neural voices (Hindi: pratham, rohan men; priyamvada woman) used by `scripts/voice/make_voices.py` | `W:\Documents\Projects\piper-voices\` (pratham and priyamvada are CC BY-NC-SA 4.0: non-commercial use, with credit; check rohan's model card before any commercial release) |
| ffmpeg used to encode the voice MP3s | `%LOCALAPPDATA%\Softdeluxe\Free Download Managerfmpeg.exe` (or set `FFMPEG`) |

---

## 3. Game concept (from the 2020 design)

- **Genre:** third-person, 3D open world, story missions in sequence.
- **World:** Indian city: player's home, temple, mountain, river, bridge, sea, streets; a drivable car.
- **Two health bars**
  - *Normal health* drops from collisions and falls.
  - *Spiritual health* rises with good deeds and finding/visiting temples. With enough of it the player cannot die at 0 normal health; they only show injury.
- **Progression:** spiritual health levels the player up and unlocks powers (e.g. flying, extra strength, changing body size). Powers must be used rightly to earn more.
- **Spiritual energy pickups:** hidden in each area, earned by completing missions; misused energy is lost; it is kept after death.
- **Ending:** the player reaches God. The story in between was never written.

### What the 2020 build had
- Mission 1: find the blue light, press **M**, talk to Mr. Yash, fetch gold; either sell it at the golden light or return it at the blue light; reward on completion.
- Start menu, pause menu, player home (with interior), car with keyboard controls.
- File-based save/load, checked through a WinForms admin viewer.

---

## 4. Work done so far (Nov 2026): Brahman priest character

A South Indian Brahman priest built entirely from scripts, so the body can be changed and the costume re-fits automatically.

**Body** (`01_base_human.py`): male, about 50 years, about 1.67 m, slim-average build, default MPFB rig; skin warmed toward wheat-brown; near-black brows.

**Costume** (`02_dress_brahman.py`), all fitted by ray casting against the body:

| Item | Notes |
|---|---|
| Veshti (dhoti) | cream cotton, gold kasavu border, rolled waist fold |
| Janeu | sacred thread, left shoulder to right hip |
| Tripundra + kumkum | three ash lines and a red dot on the forehead |
| Rudraksha mala | 70 beads resting on the chest |
| Shikha | knot at the back of a shaved head, plus scalp stubble shading |

### How to run

Blender 4.2 or later (the scripts import MPFB through the extensions system, `bl_ext.blender_org.mpfb`) with the **MPFB** extension installed. Run from this folder:

```powershell
blender-launcher.exe --background --python scripts/run.py -- scripts/01_base_human.py
```

```powershell
blender-launcher.exe --background blend/brahman_base.blend --python scripts/run.py -- scripts/02_dress_brahman.py
```

```powershell
blender-launcher.exe --background blend/brahman_character.blend --python scripts/run.py -- scripts/render_back.py
```

Check `logs/<script>.log` for the result.

### Known issues
- The veshti is a stiff tube rather than draped cloth.
- The shikha is a smooth black blob, not hair.
- The face reads as generic rather than South Indian.
- The character is still in A-pose; no animations.
- Not game-ready: no LOD, no export to FBX/glTF, high-poly eyes.
- Blender warns that `use_nodes` will be removed in Blender 6.0.
- Old logs point to `W:\Documents\Projects\expert_p1\` (the scripts were copied from there).

---

## 5. Prototype: Ratnapur (Dec 2026)

**Core vision:** the player builds a connection with God and the ancient rules, and as it grows his life becomes easier and stress-free.

A small open-world slice: Arjun, a college student, runs an errand for Pandit-ji before the evening aarti. There is no combat. Every choice changes **Spiritual Health**, and a karma ledger judges the day at the end.

The slice also includes:
- Lord Shiva seated in the open sanctum;
- the full sashtang dandavat pranam;
- a small river with a ghat;
- dialogue in English, Hindi or Gujarati, spoken aloud by local Windows voices.

Full details are in [docs/prototype-design.md](docs/prototype-design.md), including ideas for young children.

**Runs fully offline.** Babylon.js 9, Havok physics (WASM served locally), procedural Web Audio and a localStorage save. The only online step was `npm install`.

### How to run
```powershell
npm --prefix game run dev
```
Then open http://localhost:5173. Add `?test` to the URL to use a separate save slot.

```powershell
npm --prefix game test
```

```powershell
npm --prefix game run build; npm --prefix game run check-offline
```

Controls: WASD move, Shift run, Space jump, E interact, F car, H horn, Q prana sprint, M meditate, C desi squats, N night on/off, Tab ledger (Tab, Esc or Back to game to close), Esc pause. Admin page: http://localhost:5173/admin.html has two tabs. **Model studio** (`admin.html#studio`) shows one character at a time in a small scene of its own, without running the game: every story character and townsperson (all Blender bodies now), every animation (stand, walk and run, prayer and greeting, everyday moves, seated habits, holding hands, the warm-ups) with loop, freeze, slow motion and frame steps, camera spots (full body, ¾, back, sides, face, hands, each hand, feet) that follow the part, expressions and face sliders, everyone's hands and grip (saved as game defaults), studio/golden-hour/night light, the breeze, a phone-body switch, the model's triangles, bones and texture, and a slider for every joint the animation drives (hold, grab the pose, copy the values); `window.studio` drives it from the console. **Live game** is a panel of live settings for the game open in another tab of the same browser (they talk over a local BroadcastChannel): everyone's relaxed hands, Arjun holding a pose (standing, walking or running on the spot, holding Dadi's hand, the warm-ups) with a close-up camera on him or on Pandit-ji, Dadi, the sadhu, the poor man or the chaiwala, the hand-hold grip, Arjun's skin tone and warmth, day/night, music volume and the playlist (each track on/off, play now, next), and the sound effects (birds, horns, dogs, auto radio, town rumble, river/sea/wind: a volume each and ▶ to hear one), and the face of whoever the camera looks at (smile, brows, brow middle, eyes, mouth sliders that hold it; Happy/Sad/Surprised/Angry/Pain buttons that play one). **Save as game defaults** keeps them in this browser and the game starts with them; closing the panel hands the game back. The same panel over the game: `?hands`. Music: every MP3/OGG/M4A/WAV in `BelieverGame/music` is in the game (add or remove files there and reload).

### Status
- Playable end to end. All encounters, the aarti ending and the ledger were checked in an automated playtest.
- About 57–60 fps on the Intel UHD 620.
- Art is greybox: primitive people, cars and buildings.
- **Blocked:** MPFB is installed only in the Blender 5.2 profile, not in 5.3, so the Indian character scripts can't run yet.

---

## 6. Roadmap (future changes)

### Phase 0: Design
- [ ] Write a Game Design Document: story beyond Mission 1, levels, ending.
- [ ] Define spiritual-health rules: values, which deeds raise or lower it, power tree, cost of misuse.
- [x] Decide the priest's role: guide NPC (Pandit-ji) in the prototype.
- [x] Choose engine and platform: Babylon.js in the browser, PC first.

### Phase 1: Character pipeline
- [ ] Fix veshti (cloth sim or hand-sculpted folds), shikha (hair cards), facial features.
- [ ] Low-poly game version + LOD, texture baking.
- [ ] Export script (FBX/glTF) and test the MPFB rig in the chosen engine.
- [ ] Animations: idle, walk, run, namaste, puja actions.
- [ ] Remove `use_nodes` usage before Blender 6.0.

### Phase 2: Prototype (Babylon.js, see section 5)
- [x] M0 Setup: Vite + TypeScript + Babylon.js + Havok, all local.
- [x] M1 Greybox: Ratnapur district, North Indian temple, controller, camera, physics.
- [x] M2 Karma core: KarmaSystem, dharmaRules.json, HUD, SH effects, tests.
- [x] M3 Mission: Sandhya Aarti Seva, six encounters, aarti scene, ledger.
- [x] M4 City life: car, traffic, pedestrians, cow, minimap.
- [ ] M5 Art pass: Indian characters in Blender (**render review by you first**), rig and keyframed animations, city kit, temple and vehicle GLBs.
- [ ] M6 Polish: lighting and audio pass beyond the current procedural set; test offline preview with Wi-Fi off.
- [x] Extras: Shiva murti and darshan, Ratna stream and ghat, Hindi/Gujarati dialogue with local voices, jointed characters.
- [x] Dhyana spot under the peepal: sit with E, breathe with the glowing circle (hold E or Space), +1 Spiritual Health per calm breath, at most +12 per game.
- [x] Bird chabutro on the plaza: scatter jowar, the pigeons flock down to eat.
- [ ] More kids features from the design doc (kite flying, story time, kids mode).

### Phase 3: Content
- [ ] Missions 2+ and spiritual powers.
- [ ] Sound, music, UI, menus.
- [ ] Playtesting and builds.

---

## 7. Change log

| Date | Change |
|---|---|
| 2020-03 to 2020-05 | MCA Sem 6 project: Unity 2019 prototype up to Mission 1, report and demo videos. |
| 2026-11-04 | Scripted Brahman priest character in Blender (body, costume, renders). |
| 2026-12-08 | Reviewed the old and new material; added this README index. |
| 2026-12-08 | Babylon.js prototype M0–M4: Ratnapur, karma/SH system, Sandhya Aarti mission, car, traffic, pedestrians, procedural audio, save. Optimised to about 60 fps. Added docs/prototype-design.md. |
| 2026-12-08 | Characters rebuilt as jointed figures with faces and talking mouths; full sashtang dandavat pranam; Lord Shiva murti in an open sanctum with darshan; Ratna stream with water shader, ghat (jal arpan, floating diya, fish feeding) and procedural water sound; Hindi/Gujarati dialogue with local voices; mirrored sign text fixed; core vision and kids' ideas added to the design doc. |
| 2026-12-09 | Finger, thumb, wrist and toe animation on Blender bodies (per pose: namaste, talk, run fist, chin mudra, grips); Arjun in shirt and pant with idle antics (humming an improvised tune, desi squat, meditation, warm-ups, garba); people and animals no longer push the player; stone gaumukh spring with a real pour, foam and moss; weathered asphalt, paving, earth and plaster textures plus gutter litter; seated, animated drivers in all traffic (idle behaviour when stopped) with see-through car glass; procedural FM radio blaring from some autos; door-to-door vegetable laari with a calling sabzi-wala. |
| 2026-12-09 | Character export: hands keep their detail when bodies are simplified (fingers no longer fuse in pairs); the texture bake reads each face only from its own garment or skin (no sleeve or pallu colour smeared onto arms, metal bangles no longer bake black); loose drapes no longer punch holes in the skin under them. |
| 2026-12-09 | Phone controls: the page can no longer be zoomed or scrolled by the browser (which cancelled the joystick and camera touches); fingers keep being tracked anywhere on screen; a stuck joystick frees itself on the next touch; two-finger pinch zooms the camera; joystick hidden on menus. |
| 2026-12-09 | Phone controls rebuilt on native touch events (joystick sat at the screen corner and nothing moved on a real phone); portrait HUD scales by the narrow side so the minimap and panels fit; game/tools/touchtest.mjs runs 21 real-touch checks through Chrome's own input pipeline (portrait and landscape: 21/21). |
| 2026-12-09 | Dialogue box: options and the "Press E / 1 or 2" line were pushed right and cut off (PC and phone); the box now fits narrow screens. During a decision, round 1 / 2 / 3 / 4 touch buttons replace E (bottom-right in landscape, above the box in portrait), and the hint says "Tap". In portrait the objective moves below the stats and minimap, and the E prompt sits above the thumb buttons. touchtest: 23/23. |
| 2026-12-09 | Kids feature: a Gujarati **bird chabutro** on the plaza (painted pillar, red dome and kalash, clay water bowl, dana box). E there buys a handful of jowar for ₹5: the grain lands by the plinth and the pigeons from the plaza and the mandir forecourt hop and fly over to peck it up, cooing; walking among them is fine, running scares them. First feeding: +2 Spiritual Health ("Fed the pigeons at the chabutro"). touchtest: 24/24. |
| 2026-12-09 | Vehicles: the school bus body was built with its parts placed by their bottom edge instead of their centre, so the lower panel buried the wheels and the roof floated over a see-through gap; rebuilt with visible wheels in dark arches, a closed window band, corner pillars and a back wall. Car glass was being left behind at the world origin when the car was merged (no windows, a roof on one post, stray glass in the mandir courtyard); it now stays on each car. The player's car rode 5 cm too low and ignored the drawn road (tyres sank 8 cm, 15 cm on footpaths); it now rides on the visible surface, easing over kerbs; traffic does the same. |
| 2026-12-09 | Car interiors: dark linings, front seats with headrests, rear bench and dashboard behind slightly darker tinted glass (the glass used to show an empty shell). Arjun no longer has two bodies after leaving the car or the hospital (showing him again also showed the hidden stand-in body; hide/show now restores exactly what was visible). Fingers: spread (fanned for a wave or open-palm talk, together for namaste, abhaya and a fist; the thumb swings out as the hand opens), a slow out-of-step drift so relaxed hands are never frozen, and a re-tuned namaste with palms pressed flat (the hands used to pass through each other). `model.tune` lets joint values be tried live from the console. |
| 2026-12-09 | Hands at rest: standing, walking and running hands now hang palms to the thighs, thumbs forward (they faced backward and out like flippers); the pranam case no longer undoes the tuned namaste wrists. Vegetable laari: its wheels are centred on their axles (they swung down through the road and back up as it rolled), with spokes and iron axles hung from the chassis. Hindi/Gujarati voice slowed to 85%. New background score (`audio/Score.ts`): a light, uplifting, generated piece in Bhupali: santoor arpeggios and an improvising bansuri over a rising chord sequence, with soft chord swells that die away within each bar, a plucked bass and a gentle dholak in the fuller sections (no drone or held notes: a first version with a tanpura bed and sustained strings droned); it dips under dialogue and in menus, stays out of the aarti and meditation, fades as a blaring auto radio comes near, and has a Music: On/Off switch in the menus. Sarees and other skirts now follow the legs (the Blender skirts are weighted rigidly to the pelvis; below the hips their weight is shared out to the thighs and shins at load), so walking legs no longer show through and seated laps are covered. Bench sitting: upright, hands folded in the lap (Dadi sat hunched with her hands up, palms open, her saree through the seat). |
| 2026-12-09 | Meditation and desi squats only on request: **M** / **C** (🧘 / 🧎 on phones), moving ends them; standing still no longer starts them (the meditation's tanpura drone was the low "pooo" heard while idle; it is also half as loud now). Driving: bumps on the ground no longer count as crashes (they took health at speed), and nudging someone at walking pace is a warning, not a sin. Resting hands: palms to the thighs, wrists in line, fingers together and only lightly curled (on these Blender bodies a + turn brings the palm in, and each finger curls about its own axis, so a deeper curl parted them into a claw at a distance); finger spread range widened. The sabzi-wala's calls fade with distance (silent past 20 m) and the river is softer and heard only within 15 m. Speech on phones: Android voice tags (hi_IN) and unflagged built-in voices are accepted, iOS is unlocked on the first tap, and a line still speaks while the voice list is loading. |
| 2026-12-09 | Street lights and night mode. Lamp posts (steel pole, arm and flat LED head) all round the inner ring and down the market street; at night their glass glows (blooms on medium/high), each throws a soft pool of light (one thin-instanced draw call for the town) and one real light follows the lamp nearest Arjun, fading out half-way to the next so it never pops. Night: **N** or the menus' Night button (remembered): moonlight from the east, a deep blue sky with point stars, darker blue haze, kept bright enough to play; the lamps also come on by themselves through the aarti dusk. Fingers: resting spread -0.5 (fingertips as far apart as the knuckles; -1 pinched them together, which looked strained from the front) and the warm-ups use a relaxed, slightly open hand instead of straight, bent-back fingers. New hand-tuning panel (`?hands`): sliders for curl, spread, thumb, index, wrist bend/side/turn on both hands, every warm-up on a loop, front/back/side close-ups, and Copy values to send back. |
| 2026-12-10 | Arjun's skin is a deeper wheatish brown: `13_characters.py` blends 80% of MPFB's dark skin texture (was 64%, the fairest in the cast, which read as white in the golden sunlight) with a touch more warmth; rebuilt and re-exported (`arjun.glb` and the phone `arjun_lo.glb` with their atlases). |
| 2026-12-10 | Background music: your tracks (`music/`, copied to `game/public/assets/music/`) replace the made-up score: a shuffled playlist streamed through an `<audio>` element (never decoded whole, so phones stay light), fading between tracks, softer in menus and dialogue, paused for the aarti, meditation and a nearby radio, and with Music: Off. Hands: the standing hands now match a reference photo, tuned together in the `?hands` panel (fingers together and long, `fs -0.98`, `c -0.05`, hand turned `wt -0.47`); walking starts from the same hand. Finger spread now aims each finger at a natural angle from the middle finger (measured from the body's own rest hand and self-calibrated when it loads), instead of nudging Blender's splayed rest hand; the spread swings about the knuckle line. The panel gained a ↻ Rotate hand slider and one-hand close-ups. |
| 2026-12-10 | Admin page (`admin.html`): the game in a frame beside a settings panel whose code runs inside the game's page (same Babylon scene). Hands for everyone, Arjun's skin (a live re-colour of only the skin in his baked texture, picked out by hue and saturation), day/night and music volume; saved settings (`aBeliever.admin` in localStorage) are read by the game as it starts, and Copy values gives the numbers to make them built-in. The hand config is now one shared `REST_HAND` used by every relaxed hand: standing, walking, the talking and humming idles, the warm-ups and the shoe bend. The panel's sliders shape only the pose being tuned, so holding Dadi's hand and gestures keep their own fingers. Temple area textures (drawn locally, like the street grime): worn marble slabs in the courtyard with marigold petals, diya-oil and kumkum, irregular sandstone flags with dust and leaves round the compound, and weathered ashlar blocks on the compound walls, the jagati, the shikhara, gate and roofs and the peepal's chabutro (box-projected world UVs, one texture tinted per stone colour). Seated idles: the sadhu under the peepal tells his mala, blesses passers-by, strokes his beard, breathes deeply, looks about and rolls his shoulders; the poor man by the gate holds out his hands, does namaste, scratches his head, rubs his knees, straightens his bowl, coughs, looks about and wipes his brow. One move every 4-10 s, blended in and out, stopping when spoken to. First git commit of the whole project. |
| 2026-12-10 | Karma ledger fix: Tab opened it but could not close it (the same key press closed it and the play code read it again and reopened it in the same frame); it now closes with Tab, Esc or a Back to game button (phones too). The admin page no longer shows the game: it is the panel alone, and drives the game open in another tab over a BroadcastChannel (the game's end, `admin/AdminLink.ts`, does nothing until a panel speaks and hands everything back when it closes). New on it: a Holding Dadi's hand pose with its own grip sliders (curl, thumb, spread, turn; `HOLD_HAND`, saved with the rest), a camera picker for Pandit-ji, Dadi, the sadhu, the poor man and the chaiwala, and the music playlist: tracks now come straight from `BelieverGame/music` (the copy in `game/public/assets/music` is gone), each can be left out, played now or skipped. |
| 2026-12-10 | Kalava and bangles: parts pinned to a hand bone in Blender were posed twice by the export (once by the relaxed arms, again by the armature it bakes), so Arjun's red kalava hung by his hip and showed when his arm moved; the export now starts them from the bone's rest place. Re-exported Arjun, Dadi, Kamla and the four saree/salwar women (both bodies). Admin page: Walking and Running poses (Arjun walks or runs on the spot, `PersonModel.forceSpeed`), and a Sound effects section: every kind of town sound has its own volume (`AudioSynth.setSfx`, one gain bus each) and a ▶ to hear one. |
| 2026-12-10 | Admin page and game side by side. Leaving the game (another tab, another app, the admin page) no longer pauses it; only Esc does. While an admin page is connected, a hidden game tab keeps running (a small worker's timer drives the frames, about 30 a second, one at a time; `AdminLink.keepAlive`), so music, people and the panel's changes carry on; with no panel it rests as before. The panel says when the game is on its start screen, paused or showing the ledger (changes wait until it plays). Holding Dadi's hand: the Grip sliders (which shape that hand) now sit right under the poses and show with that pose, and picking it zooms the camera onto Arjun's holding hand; the plain Finger curl slider shapes his free hand. The dev server also accepts cloudflared quick-tunnel addresses. |
| 2026-12-10 | Faces and hair move. The export (`15_game_export.py`, step 2b) adds small bones under the head from MakeHuman's own face markers (eye centres, eyelash rims, teeth, jaw hinge and chin): jaw, upper eyelids, brows, mouth corners and a hair bone at the crown, weights the skin round each (and hair strands by how far they stand off the scalp), adds a dark mouth inside behind the lips, and keeps more triangles round the eyes and mouth. In the game (`SkinnedBody.bindFace`, axes checked by turning each bone and seeing where a point moves) every person blinks every few seconds, moves the jaw while talking with the brows lifting on stressed words, shuts the eyes in pranam and meditation, smiles blessing or clapping, and shows passing feelings (`PersonModel.express`: happy, sad, surprised, angry, pain): Arjun smiles at a good deed and looks down at a bad one. The sadhu sits serene with lowered lids, the poor man looks tired and worried. Hair swings on a spring as people start, stop and turn, and stirs in the breeze. All characters re-exported (both bodies). |
| 2026-12-10 | Model studio on the admin page (`src/studio`): a second tab that loads Babylon only when opened and draws only while shown. One person at a time (the story cast, the ten townsfolk bodies and the four stand-ins built in code) in their own scene with shadows, an orbit camera and three lights; 31 animations in groups, each looping; freeze, ×0.1 to ×2 and single frames; camera spots that track a hand, the face or the feet as they move; face, hands and every joint (`PersonModel.joints`, `JOINT_KEYS`, held through `tune`) as sliders. Shows each model's file, triangles, vertices, bones, texture size and load time, full or phone body. Switching models frees the last one, even if its body is still loading. |
| 2026-12-10 | Running hand: the loose fist on a run was fixed numbers in the code, so no hand slider reached it. It is now a shared setting like the grip (`RUN_HAND`, saved as `run` in the admin settings: curl, thumb, spread, wrist bend, turn), blended in as a walk speeds into a run, with its own sliders in the Model studio's Hands section (now split into relaxed, running and holding hands). |
| 2026-12-10 | Compressed character textures (KTX2). Every character atlas and detail texture (both bodies, 144 files) now has a `.ktx2` copy made on this PC by `scripts/assets/make_ktx2.mjs` (Basis Universal ETC1S with mipmaps; the encoder is in `scripts/tools/basis/`, and `build_cast.sh` runs it after exports). The GPU keeps them compressed (BC1/BC3 on PCs, ETC2 on phones): character texture memory went from 120 MB to 18 MB, and all texture memory from about 160 MB to 59 MB, with no visible change. The decoder is served from `game/public/ktx2/` (its CDN addresses changed to local); `src/core/ktx2.ts` loads the `.ktx2` and falls back to the JPG/PNG, which the admin skin re-tint still reads. `localStorage["aBeliever.ktx2"] = "0"` turns it off to compare. Also fixed: the second and later copies of a body (any repeated townsperson, or a model reloaded in the studio) lost their hair, eye and shoe materials, because the first copy disposed the shared placeholder material whose name picks them. |
| 2026-12-10 | The game's animations in Blender: all 35 Model studio animations (walk, run, pranam, dandavat, aarti, the seated habits, holding hands, the warm-ups...) are now `.blend` files in `blend/anims/`, each an action keyed on its own character's rig (Pandit-ji's bless and aarti, Dadi's slow walk, the sadhu's habits, the rest on Arjun), 30 fps, with keys only where the motion needs them; loops close and are marked Cyclic, held poses go in, hold and come back. Made by recording in the studio (`Studio.recordClip`; **⤓ Record for Blender** button, saved by a dev-server-only endpoint to `blend/anims/recorded/`) and `scripts/anims_to_blend.sh` (`16_anims_to_blend.py`: Blender pose = C⁻¹·G from the glTF bone matrices, checked exact on the bind pose; every clip played back in Blender within 3.3° of the game). The game does not play Blender clips yet. |
| 2026-12-10 | Blender clips open ready to edit: the armature selected and active in Pose Mode with every bone selected, and Only Show Selected off in the animation editors (the files opened with the backdrop selected, so the Dope Sheet looked empty though the keys were there). `anims_to_blend.sh` now skips a clip saved in Blender since it was built (a `.built` stamp beside its recording), so hand fixes are never overwritten; `FORCE=1` rebuilds anyway. |
| 2026-12-10 | Believer pose sliders, a Blender add-on for the game rig (`scripts/blender_addon/`, installed from `believer_pose.zip`; no download): a Believer tab in the sidebar with quick controls (hips, lean and turn, spine, head, shoulders, arm raise/forward/twist, elbow, palm, wrist, fist and each finger, spread, thumb, hip, knee, foot, toes; 0 = rest, 1 = the whole movement, left and right side by side, Both sides to mirror) and, for every bone, rotation, location and scale on X, Y and Z. The sliders read the pose on the current frame and key what they move with Auto Keying on. Bend directions are found from each skeleton; the elbow, knee, finger and thumb hinges are the axes the game's own clips bend on (fists and thumb checked in renders). Tested on Arjun: every slider reads back what it set. |
| 2026-12-10 | Pose sliders 1.1: every bone gets named sliders for its natural movements instead of X/Y/Z (97 sliders on 52 bones: finger curl open-closed and spread, thumb across/to palm/roll, wrist bend and side, elbow straight-bent, palm up-down, arm raise at side-overhead, forward, roll, shoulder shrug, back and neck bend/side/twist, head nod/tilt/turn, hips move/lean/tilt/turn, leg forward/out/turn, knee, ankle up/point/roll, toes), with each end's look written beside the slider; panels Selected bone and Every bone (by body part), quick controls kept, raw X/Y/Z moved to a closed panel. Elbow now -1 straight, 0 rest (the rig rests bent 47 deg), 1 fully bent; arm raise -1 is at the side. Tested on Arjun: every slider reads back what it set and leaves the bone's other sliders alone; directions checked and rendered. |
| 2026-12-13 | Recorded voices for every NPC: all 114 spoken lines (mission dialogue, speech bubbles, greetings, neighbours' chats, bumps, street talk, the sabzi-wala's calls) are recorded in Hindi and Gujarati with local Piper neural voices (811 MP3s, 9.4 MB in `game/public/voice/`, fetched only when spoken) and played instead of the robotic device voices; anything not recorded (English sentences, tourists) still uses the device's voice, and a recording that cannot play falls back to it. 18 original voices (`game/src/audio/voiceCast.json`; none imitates a real person): Arjun young, Pandit-ji deep and slow, Sadhu Baba low and gravelly with a little echo, Dadi trembling, Kamla-ben, Gopal-bhai, Mehta-bhai, Ramesh, the sabzi-wala, three townsmen, two townswomen, an old man and old woman, a schoolboy and a schoolgirl; men from the pratham and rohan voices, women and children from priyamvada, varied by pitch, pace and light effects. Street talk written in Latin letters ("Kem cho? Shu joie che?") is read from Devanagari readings (`scripts/voice/readings.json`) in every language. Street talk now plays in the voice of whoever Arjun is talking to (a woman's voice for a woman) and moves their mouth; before, the role label ("Ba") could match another person's name ("Business3"). `python scripts/voice/make_voices.py` records new or changed lines (`--force` after changing a voice). |
| 2026-12-13 | A green town, after Gandhinagar (`world/Greenery.ts`): the bare earth round the town is rough grass and the park a mown lawn; four gardens on the temple plaza (north of the compound, between it and the colony houses, and the two corners south of it) with lawns in whitewashed edging, clipped hedges with gaps, amaltas, neem and gulmohar, bougainvillea and kaner, all clear of the spawn, the car, the chabutro, the temple gate and the house doors; an avenue of trees in whitewashed tree pits along the outer footpath of the ring road (not at the arch, bus stop, market mouth or beach lane); belts of cheap far trees (coarse clumps, no colliders, no shadows) between the outer buildings and the hills, so the skyline is green over the rooftops; greener lower hill slopes. New plants in `world/Foliage.ts`: amaltas (hanging yellow flowers), bougainvillea, kaner, grove trees; shrubs and avenue trees use coarse leaf clumps. Cost: about +290k vertices in normal graphics (trees 131k to 400k) and a few % frame rate in street views; low graphics keep half the shrubs and only the nearest belt. |
| 2026-12-14 | A bigger, busier Ratnapur (`world/NewTown.ts`, `world/Terrain.ts`). **Crowd:** walkers on the footpaths and in the bazaar scale with the graphics level (low 15 as before, normal 23, high 31), plus people who stay put: tea drinkers on the chai-stall benches and round its counter, four street-corner huddles who talk now and then with the recorded street lines, a family picnicking on the hill; people further off or behind the camera are re-posed less often. **ST bus stand** on the south ring road: red-and-cream shelter, stone benches, a route board in Gujarati, Hindi and English (Ahmedabad, Rajkot, Junagadh–Somnath, Dwarka, Vadodara–Surat), a depot office with ticket windows and a clock, a kiosk, a piyau and a parked ST bus; a red ST bus runs on the outer lane of the ring road, stops at the stand for 18 s and people waiting get on, ride and get off at a later stop. **Tall buildings:** 17 blocks of 5–12 floors round the edge of town (flats with balconies, AC units, stilt parking, lift rooms and black water tanks; a glass office tower; a mall), one merged vertex-coloured mesh per side, west side kept low. **Tekri:** a hill west of town reached by a lane from the west gate, with a 190 m trail spiralling up past a Hanuman deri to a paved top with benches you can sit on, a chhatri, a picnic durrie and a view over the town and the far hills; the fog thins as you climb. **Laari** now stands on the paved walk, not the lawn. **Birds** roost from dusk: pigeons stay perched or on the ground (they step away instead of flying), kites go, crows stop cawing. Cost on normal graphics: new buildings, stand and hill about 0.5 ms a frame; the bigger crowd about 4 ms more than before (measured in a hidden browser pane, so real FPS was not checked). |
| 2026-12-14 | Pandit-ji and Dadi fixes. **Aarti hands:** Pandit-ji holds the thali by its rim (thumb on top, fingers under; `SkinnedBody.pinch`) and the ghanti through a closed fist (`SkinnedBody.grip`; `AartiThali.follow` places both from the finger bones), and his left hand stays clear of the plate; checked in the studio from the front, ¾ and close up. **No angavastram:** the two skin-tight saffron strips on his chest looked like odd panels, so he is bare-chested with janeu, mala and tripundra (`13_characters.py`; removed from `pandit.blend`, re-exported; the review renders still show the old cloth). **Dadi on the bench:** her stick leans against the bench beside her when she sits, both hands rest on it, and the saree no longer shows legs through the lap: the export now also removes body faces under long skirts (`15_game_export.py`, rays along the normal within 0.35 m), and runtime skirt loosening falls back to the leg bones when few thigh vertices are left (Dadi, Kamla and both saree ladies re-exported, normal and phone bodies). **Dadi's request** (help crossing the road) is no longer offered inside the temple or during the aarti. |
| 2026-12-14 | Free after the aarti and a better run. When the aarti ends, the mission is complete: a banner and the priest's word are shown, Arjun is free to walk (no ledger screen, the save is kept, reloading stays complete), Pandit-ji walks back to his place at the door and the townsfolk walk out of the mandir to where they were. **Running:** the stride now has knee drive in front and the heel kicking up behind after push-off (the knee timing was the wrong way round), relaxed fists with the thumb along the index (`settings.ts` run hands), and the trunk works: pelvis turns and rolls with each stride, the chest twists the other way, the head stays steady; the neck nods a little as each foot lands and the hair bounces with the stride (`swingHair` takes the vertical jolt). |
| 2026-12-14 | Street sense, car radios, calmer idles. **Footpath sense** (`npc/StreetSense.ts`): a walker blocked by a parked car or people stops, looks, says something (recorded Hindi/Gujarati lines, kids and tourists have their own), squeezes past on the footpath or steps onto the road once it is clear, then carries on; they jump out of the way of moving cars with a shout. **Radios:** autos and some cars each carry a station of 5–10 original procedural songs (party, DJ with builds and air horn, romantic, hip-hop, classic), autos through a tinny speaker, cars through a fuller stereo; no real songs. **Animation:** the garba antic is out of the idle pool for now; katha listeners do pranam instead of clapping; idle gestures (hand to the neck, hands clasped) rise and fall over about 1.8 s and are held, instead of a quick 3.6 s up-and-down; Arjun's hand-to-the-neck gesture (which ended over the top of his head like a salute, the rig having no upper-arm twist to reach the nape) is now a thoughtful stroke of the chin, elbow leading; the running fist is tighter (curl 0.95, thumb 0.45) because at 0.8 the forward hand read as open. |
| 2026-12-14 | Real fists (`SkinnedBody.ts`, `settings.ts`). Close up, Arjun's running hand opened into a claw from the front: even at full curl the knuckles bent only ~50° and the middle joints ~70°, and the index curled sideways about its own rest axis (30° off the hand's, the MPFB index being nearly straight at rest), leaving a gap. Fingers whose rest axis is more than ~18° off now curl about the hand's own flex axis (every Blender body), the curl cap goes from 1.05 to 1.5 so a hand can close fully (nothing else used more than 1), and the run hand is curl 1.3 with the thumb resting along the index (0.1). |
| 2026-12-14 | Thumbs bent the wrong way. Every thumb curl swung the thumb up and away from the palm instead of across it (the axis was chosen for a quaternion's turn, but `pose()` turns the other way), so the running "fist" had its thumb sticking straight out like a finger gun. The thumb axis is flipped (all Blender bodies): a curled thumb now folds across the palm; checked on the relaxed standing hand, pranam and the aarti bell grip. A full fist (curl past 1) also curls the index as far as the other fingers, so it doesn't stand up beside the thumb. Run hand: curl 1.3, thumb 0.95, and the wrist turned (0.6, was -0.32) so the fist is held thumb-up with the palm facing in, as a runner holds it: at -0.32 the forward fist faced forward showing its fingers, the same flipper problem the standing and walking hands had on 2026-12-09. |
| 2026-12-14 | Running hand follows the swing (`PersonModel.ts`, from the user's run-cycle breakdown, frames 07–12). One fixed fist for the whole cycle looked wrong in every version (a claw from the front, fingers merging, a palm-up hand), so the hand now changes with each arm's swing: closing into a loose fist knuckles-forward as the arm comes up in front (`RUN_HAND`, the studio's running-hand sliders: curl 1, thumb 0.6, turn −0.6), dropping from the wrist on the downswing past the hip, and open, gently curled with fingers together behind (`RUN_LOOSE`). Checked at each phase from the right front three-quarter, and at full speed from both front three-quarters. Not done: the arm itself keeps its elbow bent all the way round, where the reference straightens it passing the hip. |
| 2026-12-14 | Fingers: no more claws or merged fingers (`SkinnedBody.ts`, measured joint by joint on Arjun). Each finger now curls about its own hinge, square to its own direction (a shared, tilted axis swung the index out toward the thumb as it curled, its tip gap to the middle finger doubling to 5 cm, while the middle, ring and little fingers swung in on top of each other); the hinges are then tilted slightly so curling fingers draw in together (these fingers are slimmer than the knuckle spacing, so parallel ones showed gaps). The big knuckle takes more of the bend as a hand closes (the MPFB fingers rest bent ~20° back there, so a full curl hooked at the middle joints round a hole). Spread reaches "together" in a curled hand (it stopped at 60%), and "together" angles the fingers slightly toward the middle one. Running fist: curl 1.15, thumb 0.95 (wrapped over the fingers). Close-ups were rendered by the studio and saved through its clip endpoint, since the pane drew at 1 fps; before/after: `renders/hands/run_hands_before_after.png`. Pandit-ji's thali, bell, pranam and talk hands re-checked. |
| 2026-12-14 | Running hand matched to the user's hand breakdown (frames 13–22), phase by phase from the side. The fist was long (fingers straight out from the back of the hand, only the ends curled: the index knuckle bent ~48°) and the hand was nearly flat from the downswing to behind. Now: a compact fist at the front (`RUN_HAND` curl 1.45, so all four knuckles fold square and even), and a softly curled hand otherwise (`RUN_LOOSE` curl 0.6, thumb 0.6 resting along the index, never stretched open), turned so the back of the hand shows behind the body (turn +0.3; at −0.35 the palm faced out). The standing hand's sideways wrist bend (−0.45, lets it hang along the thigh) is no longer kept on a run: off the bent arm it cupped the hand palm-up. Comparison: `renders/hands/run_cycle_vs_reference.png`. |
| 2026-12-15 | **Shirt collars fixed on every shirt body** (the user: rebuild the older shirt bodies). Rebuilt Arjun, Mehta-bhai, the tie businessman, Kantilal-bhai and the young man with the narrower collar, then found what the old flaps had been hiding: a hole in the shirt on top of each shoulder. The ridge of the shoulder up to the neck is weighted mostly to `neck_01`, which the shirt's keep rule left out, so the neckline opened out to about three quarters of the way to the shoulder point. `shirt()` now keeps that skin too, up to just under the collar (`neck_reach()`, the same neck width the collar uses); the neck itself stays bare. All eleven shirt bodies rebuilt (the five above, the labourer, both schoolchildren and the three travellers); Blender rays straight down over the shoulders now hit shirt or collar everywhere. The bag straps had been lying in those holes: over the shoulder `strap_path` dropped any hit above the neck's base (meant to miss the ears), so on the filled-in shirt the strap cut underneath it; the limit is now 3 cm above the base, and the five bodies with bags were rebuilt. Pranam palms unchanged (Arjun's fingertips about 4 mm further apart than before, palms the same). Images: `renders/characters/collars_before_after.png`. |
| 2026-12-15 | **Street folk get real bodies** (the user: the poor man, kids and travellers were too low-poly). Seven new Blender bodies with full finger and face bones, built by `13_characters.py` and exported like the rest (6500 and 2500-tri phone bodies): the old man at the mandir gate (`poor_elder`: faded kurta over a dhoti, grey hair and stubble, tilak), a daily-wage labourer (`labourer`: old half-sleeve shirt over a short dhoti), a schoolboy and a schoolgirl in uniform (white shirt, navy trousers and tie, school bags), and three foreign travellers (`tourist_m` with a sun hat, `tourist_f`, `tourist_m2` from East Asia with a camera; their own faces and MPFB skin, no Indian face targets). New in the builder: `outfit="vest_dhoti"` (with `top=` kurta/shirt/vest), `"tourist"` (shirt, trousers or `shorts`), `foreign`/`skin_race`, `hair_col=("col", rgb)`, `beard_col`, and carried things made on the body and riding a bone (`backpack`/`bag` with straps cast over the shoulders onto the cloth, `sunhat`, `camera`). `Folk.ts` gives each role its body (every third traveller a woman; phones load two traveller bodies), the studio lists them, and each has its pranam correction in `NAMASTE_FIX` (palms within ~1 cm, like Arjun). Fixes found on the way: shirt collars no longer spread into flaps at the shoulders (`collar()` keeps each row within a little of the neck; on the new bodies, the older shirt bodies need a rebuild for it), and grey and coloured hair is coloured in the game at last (the export copied the raw hair image, so grey and blonde hair came out the asset's dark brown: `hair_tint` applies the Blender tint; re-exported Kantilal-bhai, the bundi trader and Sadhu Baba). Images: `renders/characters/street_folk.png`. |
| 2026-12-15 | **Pallu rests on the head; Arjun fairer** (`13_characters.py`, rebuilt and re-exported, normal and phone bodies). The ghoonghat (the pallu over the head) was built 3 cm off the scalp at the crown and up to 6.5 cm lower down, kept at least 2.4 cm away while draping, so a gap showed between the head and the cloth (the user). It now sits ~1.5 cm off the scalp, just clear of a hair cap, and `rest_on_hair` pushes it out only where hair is (rays from the centre of the head to the farthest hair surface). Kamla-ben's ponytail under the cloth made it lumpy or poked through, so she has close black hair parted in the middle like Dadi's grey (her pallu covers her head). Dadi and Kamla-ben rebuilt. Arjun: fair Indian skin (MPFB dark-skin blend 0.5, was 0.8, no extra warmth; the user: "whiter… as Indian white people"). Images: `renders/characters/pallu_before_after.png`, `renders/characters/arjun_skin_before_after.png`. |
| 2026-12-15 | **Dandavat: room first, joined palms** (`PlayerController.ts`, `sandhyaAarti.ts`, `Game.ts`, `PersonModel.ts`). Before lying down Arjun checks the ground his body will cover (~1.3 m behind his feet to ~1.1 m in front, measured in the studio): it must be level (no step, no drop), free of walls, stalls and vehicles, and nobody (people, animals, including the one he bows to) may be inside it, so he never lies against or pushes anyone. He tries where he stands, then a few spots a step back or aside (walking there); with no room he does a standing pranam and says he will do dandavat at their feet when he gets the chance (the user's request). Tested in the game: open street → lies where he stands; 1 m from Pandit-ji → steps 0.6 m back; on the temple side → standing pranam. The hands: the standing and kneeling parts use the new pranam hands; the bow and lying parts now stretch the arms out with the palms pressed together (they crossed at the wrists), solved by measuring the skin, with a per-body inward angle (`oz` in `NAMASTE_FIX`); all 18 bodies: palms pressed, fingers within 5 mm, heels ~1 cm. Image: `renders/hands/dandavat_hands.png`. Not changed: Dadi keeps her stick in hand, the college girl's hair falls over her hands while lying. |
| 2026-12-15 | **Pranam hands meet** (`PersonModel.ts`, `SkinnedBody.ts`). Measured on the skin itself: the old pranam touched only at the thumbs, with the fingers ~7 cm apart in an A shape. New pose solved in the model studio by measuring each part's skin (heel of the palm, palm, each finger, thumb) against the other hand, with the hands held at heart height (wrists ~24 cm below the neck, fingertips ~8 cm below it). Fingers and thumbs straight with a slight ~5° forward bend (fully straight leaves a 4 cm V at the tips on these hands); finger spread may now go past "together" (down to -1.6) to press them closed. The hands rise apart and the palms close slowly over ~1 s. Each of the 18 Blender bodies has its own small correction (`NAMASTE_FIX`, solved the same way): heels within ±4 mm, palms within ~1 cm, thumbs and little fingers pressed, index tips 1–2 cm. Also used by dandavat and the poor man's namaste. Comparison: `renders/hands/pranam_before_after.png`. |
| 2026-12-14 | **Fingers bent backward** (`SkinnedBody.ts`; the user spotted it: "fingers should go inside of wrist", a ghost's hand). Measured against the thumb's (palm) side, every finger curl moved the fingertips toward the back of the hand (at curl 1, 21–48 mm behind the knuckle plane): `pose()` turns opposite to a quaternion about the same axis, which the thumb had been corrected for but the fingers never were. Each finger's hinge is now flipped, so all fists, grips and mudras close into the palm. The thumb curled toward the middle of the hand bones (behind it) and an axis flip had hidden that; it now curls toward a point in front of the index and middle knuckles on the palm side, so in a fist it lies across the index's middle joint. Undone: the knuckle-bend boost (it was compensating for the backward bend); the fingers-together tilt re-signed. Running hand: fist curl 1.15 (1.45 pushed fingertips through the back of the hand), in between 0.4. Re-checked: Arjun's run strip against the reference, the fist from three angles, Pandit-ji's thali and bell (the bell hand now wraps the handle), blessing, Sadhu Baba's japa, Dadi. Comparison: `renders/hands/run_cycle_vs_reference.png`. |
| 2026-12-14 | Temple life (`activity/TempleLife.ts`). **Havan:** a yagnashala in the east courtyard (stepped brick kund on a vedi, saffron mandap with marigold strings, kusha mats, lota and samagri), lit about 3½ minutes in every 5: an acharya chants (Om Agnaye Svaha...) and at each Svaha the yajman couple offer into a flaring fire with rising smoke (a fire light on normal graphics). Arjun can sit and offer an ahuti. **Katha:** a shamiana in the west courtyard with a vyas-peeth, pothi and banner; the Shiv Mahapuran katha runs about 4½ minutes in every 7 (a story is always finished): Shastri-ji tells Arjun and the Kirata or Markandeya a line at a time to townsfolk seated on a durrie, ending in a Har Har Mahadev; Arjun can sit and listen to the end. **Pandit-ji's devotees:** now and then a townsperson comes up the steps, bows, tells Pandit-ji a trouble (a son who doesn't call, a slow shop, a delayed marriage, sleepless worry, a land quarrel), hears his word, takes prasad with a pranam and leaves. **Prasad:** after the mission Arjun can ask Pandit-ji about a worry (exams, anger, money, loss, or only a blessing); he answers, goes in to the murti, brings a bilva leaf and a marigold from Mahadev's feet and gives them into Arjun's hand. Four new deeds (havan ahuti, katha heard, guidance, prasad); a board at the gate lists the day's programme; nobody is about during the aarti. All new lines are in Hindi and Gujarati (not yet recorded as voices: the device voice reads them). Low graphics: 2 listeners, no yajman couple, no fire light. Tested by stepping the game in a hidden browser pane: every flow ran end to end and gave its deed; the havan and katha were seen on screen, the prasad walk only checked by positions. |
