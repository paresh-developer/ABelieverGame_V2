# QA: fingers on held things, bodies that must not pass through each other, Arjun on foot

2026-12-23. Branch `claude/qa-fingers-collisions-34d541`. Everything below is measured headless (Vitest + Babylon
NullEngine) on the real Blender bodies the game wears: the GLBs are loaded, posed by the game's own code
(`PersonModel`, `PujaRig`, `PujaScene.perform`, `Npc`, `Pedestrians`, `Traffic`), and the skin is skinned on the CPU
exactly as the GPU does it (`tests/handProbe.ts` `skinOf`: the weighted bone matrices, then the mesh's world matrix).
Distances are skin vertex to surface, so there is no finger-thickness allowance to guess. A vertex's skin centroid was
checked against its bone (1–2 cm, as it should be). The tests re-measure everything on each `npm test`, so the
numbers here can be checked again.

No screenshots: everything is numbers from the tests. The bodies were not looked at on a screen in this session.

## What was checked

| Area | Test | How |
|---|---|---|
| Puja samagri in Arjun's and Pandit-ji's hands | `tests/contact.test.ts` "puja" | The whole Shodashopachara is played at 60 fps through `PujaScene.perform` (the game's reaches, hand shapes and tilts; sound, panel and effects stubbed), with the real `PujaProps` following the real hands. Every 3rd frame, each held thing (a signed-distance copy of its PujaProps geometry, `tests/pujaSim.ts`) is measured against every skin vertex of both hands: no skin inside it, and the holding digits on it (fist: index, middle, ring, thumb; pinch: thumb and index; palm or two palms). |
| Hands together: pranam, clap; palms on the floor: dandavat | `contact.test.ts` "hands pressed together" | Arjun, Pandit-ji, Dadi, a saree lady: palms and fingertips meet, neither hand inside the other; the clap meets and opens; Arjun's dandavat palms flat on the floor. |
| Other things in a hand | `contact.test.ts` "other things in the hand" | The old villager's bidi between his fingers (24 s of his smoking habits); Arjun's ladle while stirring the sukhdi (Story's stir loop); Mahadev's prasad on Pandit-ji's and Arjun's palm, and carried back. |
| Walking crowd and traffic | `tests/crowd.test.ts` | The town's 80 pedestrians and 11 vehicles (cars, autos, the bus), wired as Game wires them, plus Arjun walking the outer footpath against the crowd, for 3 minutes at 30 fps (a phone's frame). People must not overlap (trunks 0.42 m), nobody inside a vehicle's footprint, and no vehicle still moving at someone right in front of its bumper. |
| Scripted standing spots | `tests/spots.test.ts` | The temple is built headless and its collider boxes read back. The townsfolk's spots for the aarti Arjun leads (`Story.gatherTown`) and the darshan queue must be clear of them. |
| Arjun's walk, run and idle | `tests/gait.test.ts` | On his skin: a foot on the ground every frame, the planted foot still, the head's vertical motion, hands against the thighs. |

## What was found and fixed

### Puja samagri: 37 findings before, none above the limits now

Before (skin, worst per thing and hand): shankh 3.9 cm into the palms; lota 3.2 cm into the fist (it kept its own
upright angle while the hand turned under it); the five panchamrit katoris with the thumb 3.2 cm off and the index
1.7 cm in; the naivedya plate floating 3.3–3.4 cm above both palms; the flower heap 2.2 cm into the hands; the ghanti
1.8 cm into Arjun's right hand as the aarti hand circled past; dhoop, diya and the small pinched things (akshat, flower,
spoon, prasad) 1.3–1.8 cm off the thumb.

Fixed:
- **Held fast in the hand's frame** (`PropDef.follow`, `SkinnedBody.handBasis`): the lota, dhoop, diya, ghanti and the
  five katoris now turn with the hand (their up along the knuckle line), instead of keeping a yaw-and-tilt of their own.
  The wrist then keeps them upright and does the pouring tilt toward the linga (`PujaRig.steady`: a small wrist
  controller on flex, deviation and twist). Measured: lota pour tilt 64–90° toward the linga, dhoop upright within 6°,
  ghanti within 2–12° while ringing.
- **Offsets found by search** on the skin samples: naivedya, flowers, akshat, flower, spoon, prasad, aarti, cloth,
  shankh. The shankh is held in cupped hands 6.5 cm either side of it.
- The ghanti hand sits 7 cm further left, clear of the aarti hand's circles.

Now: no overlap deeper than 0.9 cm and no holding digit further off than the limits (fist 1.5 cm, its thumb 1.9 cm;
pinch 1.2 cm; palm 1.5 cm). Shallow overlaps still there (0.5–0.8 cm, listed by `CONTACT_STATS=1`): the cloth 0.5, the
katoris 0.6 (base of the middle finger), the diya 0.6, the lota 0.8 at the start of padya. Largest gaps still under the
limits: the aarti thumb 1.6 cm, the flower heap 1.4 cm off the left palm, the akshat index 0.8 cm.

### Clap: the palms never met on three of four bodies

Before: Pandit-ji's palms stopped 3.5 cm apart, Dadi's 4.3 cm, the saree lady's 4.2 cm; Arjun's thumbs crossed 1.8 cm
into each other. There were three causes:
1. The clap used fixed angles. They are now each body's pranam fit (`NAMASTE_FIX`, measured on its skin), with the hands
   keeping that shape while the shoulders swing them about 20 cm apart and back.
2. The target moved faster than `JUMP_ANGLE` a frame at the swing's fastest. That restarted the shoulders' ease-in every
   frame, so the claps fell short.
3. At the usual blend speed the palms never caught a beat that turns every half second. A clap now blends at 24/s, and
   the palms stay together for 30% of each beat.

Now all four bodies meet on the beat (held overlap at most 1.0 cm, like their pranam) and open 8 cm or more. One frame
per swing (16 ms), a knuckle grazes up to 1.7 cm as Dadi's hands pass. The test counts overlaps held three frames.

Pranam was already within the model studio's own fit: palm overlap 0.5–1.0 cm (pressed palms), index tips 1.6–2.2 cm.
The test allows 1.2 cm pressed and 2.5 cm at the tips. Dandavat (only Arjun prostrates): palms on the floor, a
fingertip pad 0.5 cm into it.

### Prasad floated 5 cm under Pandit-ji's palm

It hung on the stand-in palm node, not the worn body's palm. It is now put on the real palm along the palm's normal
(`PersonModel.putOnPalm`): 0.1–0.2 cm into the skin, touching. Carried back with the hand hanging, the fingers curled
2.6 cm into it, so Pandit-ji now carries it on the open palm (0.3 cm). Arjun received it in a pranam, where it sat between
the pressed hands; he now takes it on his open palm.

Fine as they were: the bidi (0.1 cm in, on both fingers) and the ladle (0.45 cm in, index 1.1 cm off).

### Townsfolk standing inside Nandi

`Story.gatherTown` put two of the people who gather for the aarti Arjun leads at x = −0.1 m, z = 9.6 and 8.5, inside
Nandi's stone (x ±0.58, z 8.1–10.1). They now stand either side of him (`gatherSpot`: x ±1.3 and ±2.6), clear of Nandi
and the mandapa seats. The test reads the real collider boxes back and checks itself on the old spot, which it finds
more than 50 cm inside Nandi.

### Arjun's walk floated; the knee bent at the wrong time

At 1.6 m/s (his walk) neither foot ever came within 4.8 cm of where his feet rest standing (4.8–8.4 cm above it, every
frame). The walk's knee bend peaked in mid-stance (`sin(ph + 1.4)`) and the swinging leg was straight, so the swinging
foot hung lower than the planted one. The hips' bob then had to lift the whole body over it.

| Walking at 1.6 m/s | Before | Now |
|---|---|---|
| Lowest foot, over the standing sole | +4.8 to +8.4 cm, always airborne | −0.5 to +3.1 cm (the +3 only at the hand-over between feet) |
| Planted foot sliding | (never planted) | 0.29 m/s (0.27 at 2.2 m/s) |
| Head vertical acceleration, rms | 2.1 m/s² | 1.9 m/s² |
| Head bob | 3.5 cm | 2.7 cm |
| Hand into the thigh as it swings past | 2.6 cm (3.0 at 3 m/s) | 0.25 cm (at most 1.2 cm, running) |

Fixed (`PersonModel.ts`, walking part only; the run is unchanged apart from the arms):
- The knee now bends in the swing (from toe-off, most as the leg passes the standing one) and straightens for the heel
  strike.
- The thigh sweeps back at an even pace while the foot is down (two terms of a triangle wave). The sine sweep outran the
  body in mid-stance and the planted foot slid back 0.6 m/s.
- The hips ride on the stance leg so that its sole sits where the standing sole does. The correction is placed, not
  kept in the joints, with a soft minimum over heel and toe and ~55 ms of smoothing. It applies only within ~14 m of the
  camera. The blend guard against sinking soles now ignores this correction; the two fought each other at first.
- The arms hang 3.4° further out while walking, a little more in the walk-to-run blend.

Every walking NPC near the camera gets the same walk.

### Crowd and traffic: nothing to fix

Over 3 minutes: the closest two people came was 0.60 m (limit 0.42); nobody came within 8.6 cm of a vehicle's
footprint; no vehicle drove on at someone in front of it; nobody needed the leap; Arjun walking against the crowd kept
57 cm from everyone. The sandhya aarti's gathering spots are more than 1 m apart and clear of the pillars (read; that
file belongs to another session's work).

## What is left

- **Standing, Arjun's soles are 2.1 cm into the ground** (Pandit-ji's 0.4 cm). The worn body is bound to the rig at load,
  in whatever stance the rig is in then, so a lift while standing is baked into the binding and never shows. It needs a
  per-body sole offset at bind time and a look on screen; not done.
- **The rig's soles and the worn body's differ by up to 2 cm at the step hand-over**, so for a few frames both feet are up
  to 3 cm off the ground. Following the worn body's foot bones instead of the rig's would fix it.
- **The run's planted foot was not tuned**: it still slides several m/s at toe-off by the old measure, which was not
  re-checked with the planted-only measure.
- **The idle** checks clean on contact over 40 s (nothing passes into anything; the head stays still). Whether it looks
  alive enough cannot be judged headless.
- **Shallow overlaps in the puja** (0.5–0.8 cm, above): the katori's middle finger, lota, diya, cloth.
- **Not held by any hand in the code, so not tested:** the chai glasses (on the counter), Mehta-bhai's wallet (dropped on
  the road), the phone (Pandit-ji is only a voice on it), shoes (the "shoes" pose has no shoe mesh in hand), a bell rope
  (none; the sanctum's ghanti and the aarti thali belong to another session's work and were not touched).
- **Traffic only brakes for what is in `traffic.obstacles`**: the car, the player, the pedestrians, the mission's people
  and the animals. Temple and story NPCs are not in it. None of them walks the ring road today; one that does in future
  should be added.

## Tests added

`tests/contact.test.ts`, `tests/crowd.test.ts`, `tests/spots.test.ts`, `tests/gait.test.ts`, with helpers
`tests/handProbe.ts` (CPU skinning, signed-distance shapes) and `tests/pujaSim.ts` (the puja played headless).
`CONTACT_STATS=1` prints the measured values; `CONTACT_STEPS=snana,deepa` plays only those puja steps.

---

# Second pass (2026-12-24): the car, the camera, the spotlight, knock-downs, Dadi's bench, the school bus, the children, the beach

Played in the browser as Arjun (a `?test` save; the real save backed up first and put back exactly afterwards), from
main at 2ab1a03.

## A. Checked and finished

### Getting out of the red car
- **Arjun fell through the beach about one time in two.** His body was carried with collisions off while seated; when
  he got out, Havok kept the old (empty) pairs from when the mask was 0, so he dropped through the sand. Changing the
  mask back is not enough: `PlayerController.setCollide` now takes the body out of the world and puts it back when a
  collision group is added. Before: 2 of 2 fell (6 of 6 with the shape reassigned, worse). After: 8 of 8 stood.
- **Getting out in the shallows** used to put him 0.3 m under the car's middle. `Game.exitSpot` now keeps the
  shallowest wet spot when nothing is dry: he stands on the sand at the water's edge.
- Stood on the surface (7 cm settle) at: the beach berm and slope, the jetty's steps, both sides of the ghat wall, the
  bazaar on both sides, the shallows. Not driven to: Ratna Tekri's slopes.

### Health draining in the car
- The drain was the invisible wall out in the surf (x = 133): driving into the sea at 12–15 m/s counted as a crash
  (100 → 60–74). The world's edges are now `bound()` colliders: they stop the car but do no damage and don't knock
  the camera in. Wet sand and shallows slow the car (17 m/s down to 1.5 m/s at the waterline), so it does not hit the
  edge at speed anyway. Rechecked: a lap of the ring, the beach, the sand and the surf: health stays 100.

### Camera
- A 0.19 m lamp post pulled the camera from 5 m to 1.66 m and the view stayed blocked for 9 frames. Thin posts and
  the world's edges are now looked past (`clearTo`, up to 4 casts), and the camera comes in at once when something is
  in the way (it still goes back out smoothly).
- After: inner footpath walk 0 blocked frames of 800; a car lap at 12 m/s 0 blocked, 0 pops; the tree-lined outer
  footpath 0 blocked; round the temple 0 blocked.
- Left: a mesh with no collider (the stone finial on the stair rail) can still cover the view for a moment; a speech
  bubble right by the camera draws very large.

### Mission spotlight
- At Pandit-ji's marker and at Phool Bhandar the beam fades from full at 9 m to nothing by about 5.6 m, and is off in
  dialogue. Conversations read clearly.

### Knocked-down people
- **A sitter who was hit never fell** (the crowd reset them to sitting every frame, cancelling the fall; from
  6bc8504). Fixed in `Pedestrians`.
- **Arguers stepped to and fro** between 2.15 and 2.25 m: now they walk on only once he is past 3 m.
- The last of the five lines now gets its time before they go; someone frozen at a story post argues where they stand
  and lets it go past 12 m; afterwards a walker goes on to where they were going (its arrival still to come), others
  walk back to their place.
- When Arjun is in the car, they come to the driver's door, not the car's middle.
- Measured in the game: rise without the body under the ground (lowest bone +4 to +7.5 cm), argued from 1.94–2.22 m,
  all five lines 3 s apart, a seated villager walked back and squatted again 0.23 m from her place.

## B. Built

### Dadi's bench
Measured on her own body, as she was put on it: her root was 10 cm under the footpath and 5 cm forward of the
bench's middle, so her **feet went 7 cm into the footpath, her back stood 14 cm off the backrest, and her bottom was
off the back of the seat** (only her thighs were on it); and from where she walked to she was put on the seat in one
frame (70 cm). Now (`mission/dadiBench.ts`): she walks to the front of the bench, turns round, and lowers onto it while
she is eased back onto the seat over 0.9 s; her legs fit the seat's height over the footpath. Measured: bottom
−0.3 cm on the seat, back 4 cm from the backrest, feet 0.8 cm over the footpath, hips never more than 3 cm in a frame.
Arjun on a bench was off the same way (bottom 3 cm up, back 17 cm off, feet in the footpath): now 0.5 cm, 4.6 cm,
−0.4 cm. (The skin over Dadi's thighs reads 9 cm over the seat: that is her saree's lap.)

### Children off the school bus
The school bus (not on phones) now pulls up on the north road at x 6, door to the footpath. A brother and sister
(Raju and Kavya, in uniform with their school bags) get up from their double seat, she first, come down the aisle and
the steps ("Aavjo, driver uncle!"), and walk home to the flats behind the shops. Once nobody is within 22 m they have
gone in; while the bus is far round the ring they are back in their seat for the next lap. In `riders.test`: both
home on every lap, nobody inside the bus, no step bigger than a tread (22.9 cm).

### The children's bodies
The school bodies are 12-year-olds (MPFB age 0.2), but the crowd gives children 1.12–1.46 m, so the shorter ones
were small teenagers, a head too small for the body. Their heads are now drawn larger the shorter they are
(`childHead`: +14 % at 1.12 m, +10 % at 1.22, +5 % at 1.34, none at 1.46+). The change is real but small at a
player's distance. What would make them look right needs the Blender pipeline (not run here: the worktree has no
`blend/characters` sources): a younger body (age ~0.1) for the small ones, a girls' uniform (a pinafore or a salwar
with a dupatta in place of the boys' trousers and tie), and softer, younger faces.

### The beach
Arriving by the lane, the sand from the lane's mouth to the water was empty and flat except for the bhel cart. Added
(one merged mesh, no extra draws): fourteen coconut palms along the back of the beach, leaning out to sea, with a dry
frond and a bunch of coconuts each (solid; walkers go round them), and a coconut-water seller's barrow with its heap
and a sack of coconuts, a blue-and-white shade and a Gujarati board, across the lane's mouth from the bhel cart.
Seen and left: the long evening shadows of the flats show a jagged edge across the sand (the shadow map's resolution).

## Tests added (second pass)
- `benchSit.test.ts`: Dadi's and Arjun's skin on the bench (bottom, back, feet) and her sit-down without a jump.
- `knockdown.test.ts`: a walker's whole knock-down (lie, rise clear of the ground, argue from ~2 m, five lines, walk
  on and arrive), a frozen one staying at their post, a driver gone past 30 m.
- `riders.test.ts`: the school bus's stop in the same run (both children home each lap).
