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
