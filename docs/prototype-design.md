# A Believer: prototype design (Ratnapur slice)

A small open-world slice in Babylon.js. There is no combat: every action is a choice, judged by karma and dharma and shown on a **Spiritual Health (SH)** meter.

## Core vision
**The player builds a living connection with God and with the ancient rules (dharma, karma, seva, bhakti), and as that connection grows, his life becomes easier and stress-free.** The game should leave the player feeling lighter and calmer, not more stressed.

Design pillars that follow from this:

| Pillar | What it means in play |
|---|---|
| **Connection** | Darshan of Mahadev, aarti, pranam, offering water at the ghat. These are moments the game slows down for, with music, light and blessing. |
| **Dharma made simple** | Clear choices, and the karma ledger shows exactly what each deed did. No hidden tricks. |
| **Life gets easier with SH** | High SH removes friction: people greet you, prana sprint unlocks, prana saves you from collapse. *Planned:* shop discounts, traffic yielding, NPCs sharing shortcuts. Low SH adds small friction: people step away, colours fade. |
| **Calm play** | No combat, gentle pace, beautiful water, birdsong, bells. Nothing chases the player. |
| **Modern life, ancient values** | A real-feeling modern Indian town where the old rules still work. |

Everything runs on this PC. The only online step was the one-time `npm install`. `npm run check-offline` verifies that the built game makes no external requests.

## Setting
- **Player:** Arjun Laxmichand Sharma, 22, a college student, son of the temple's priest (see Story and people).
- **Town:** Ratnapur, a fictional Gujarat-style town of about 200 × 200 m:
  - a ring road;
  - a bazaar lane to the south;
  - homes, a park and a bus stop;
  - in the centre, a North Indian (Nagara) temple, *Shri Ratneshwar Mahadev Mandir*, with a peepal tree.
- **Time:** golden hour drifting to dusk over 12 minutes, until the evening aarti.
- **Language:** English, keeping Pranam, Aashirvad, Punya, Paap, Dakshina and Aarti. Signs are in Gujarati, Hindi and English.

## Story and people

### Arjun's family
Gujarati naming: own name, father's name, surname.

| Who | About |
|---|---|
| **Arjun Laxmichand Sharma** (22) | The player. A college student home in Ratnapur for the holidays: modern, on his phone, and a little distant from the temple routine he grew up with. His arc is to rebuild that connection through his own choices, which is what Spiritual Health measures. |
| **Laxmichand Sharma** (father) | **Pandit-ji**, priest of Shri Ratneshwar Mahadev. The family's roots are in Gandhinagar; he came to Ratnapur to serve the temple. Strict about the rituals, warm underneath. Townsfolk call him Pandit-ji; Arjun calls him Pappa. In Mission 1, "Beta, bring flowers and ghee before the aarti." |
| **Sundariben Sharma** (mother) | From Bhavnagar (her parents' home, her *piyar*). Runs the home and the temple kitchen for bhog; knows everyone in town. Not yet in the game. |

Open: whether Dadi (now a stranger Arjun helps at the zebra crossing) becomes his own grandmother, which would change that encounter.

### Ratnapur's people
The town has people from every Gujarat community, so it feels like a real Gujarat town. **In the game, community shows through life, not labels:** surnames, work, dress, food, festivals and family deities. No NPC carries a varna tag and nobody is "higher". Many communities reject the varna label they were given, and "Shudra" is an insult today, so the grouping below is for this document only. Pandit-ji teaches Arjun the reading of Gita 4.13 that varna comes from qualities and deeds (guna and karma), not birth. Every character is fictional, and no community becomes a stereotype.

| Group (design only) | Gujarat communities | Surnames | Characters in Ratnapur |
|---|---|---|---|
| Brahmin | Audichya, Nagar, Modh, Shrimali, Anavil, Sompura | Joshi, Trivedi, Dave, Pandya, Vyas, Bhatt, Mehta, Desai, Sharma | the Sharma family; a Sompura stone-carver restoring the shikhar; a Nagar schoolteacher; an Anavil mango farmer from Valsad |
| Kshatriya | Rajput (Jadeja, Jhala, Gohil, Parmar, Solanki, Vaghela), Kathi Darbar | Jadeja, Jhala, Gohil, Khachar | a retired Army havaldar on the colony bench; the police inspector |
| Vaishya | Vania (Modh, Shrimali, Kapol, Porwad, Lad), Jain (Oswal, Visa Shrimali), Lohana, Bhatia | Shah, Parikh, Doshi, Kothari, Sheth, Thakkar | the kirana and sweet-shop owners; Mehta-bhai; a Jain family on the way to the derasar; a Lohana CA in the office tower |
| Farmers and craftspeople | Patidar (Leuva, Kadva), Kachhia Patel, Mali, Prajapati, Panchal/Suthar, Soni, Darji, Valand, Ghanchi, Kansara | Patel, Prajapati, Panchal, Soni, Darji | the sabzi-wala (Kachhia Patel); Kamla-ben's flower shop (Mali); a potter making diyas; the tailor, barber and jeweller |
| Herders and sea people | Rabari, Bharwad, Ahir, Kharwa, Machhi | Rabari, Bharwad, Ahir | Gopal-bhai's Gokul Dairy (Bharwad); a Rabari woman with the cows; a Kharwa boatman at the beach lane |
| Bards | Charan, Barot | Gadhvi, Barot | an old Gadhvi who sings dayro at night; a Barot who keeps family histories |
| Dalit communities | Vankar, Salvi, Rohit | Vankar, Parmar, Solanki | a handloom weaver; a Salvi patola weaver from Patan; a young doctor at the clinic |
| Adivasi | Bhil, Rathwa, Dangi, Vasava, Chaudhari | Rathwa, Vasava, Chaudhari | a Rathwa artist painting a Pithora mural; a Dangi forest guard on the tekri |
| Neighbours | Dawoodi Bohra, Memon, Khoja, Parsi, Siddi | Lokhandwala, Irani, Daruwala | a Bohra hardware shop; a Parsi bakery; a Siddi dhamal troupe at the fair |

How the people feed the play:
- **Same hand for everyone:** at the temple, prasad and blessings go to the weaver and the seth alike; Spiritual Health rewards treating each devotee the same.
- **Standing up for someone:** if anyone in town treats a person as lower, gently standing up for them earns punya; going along with it costs paap.
- **Festivals tie the town together:** the potter's diyas at Diwali, Rabari embroidery at Navratri garba, nankhatai from the Parsi bakery.

### The long story and puja
The story after Sandhya Aarti Seva (seven chapters, each a long mission made of small milestones, answering what is hard about faith today) and the puja system (a full Shodashopachara puja seated beside Pandit-ji) are planned in [`story-plan.md`](story-plan.md).

## Controls

| On foot | | In a car | |
|---|---|---|---|
| W A S D / arrows | move (camera-relative) | W / S | accelerate / brake, then reverse |
| Shift | run | A / D | steer |
| Space | jump | Space | handbrake |
| Mouse / wheel | orbit / zoom camera | H | horn |
| E | interact | F | get out |
| F | get into the car | | |
| Q | prana sprint (after Aashirvad) | | |
| Tab | karma ledger | | |
| Esc / P | pause | | |

Click the game to capture the mouse; Esc releases it and pauses.

## Meters
- **Health** (0–100) drops only from hard landings and crashes.
  - At 0 with SH ≥ 50, prana saves you at 30 health.
  - Otherwise you wake up at the hospital and pay ₹50.
- **Spiritual Health** (0–100) starts at 30.
  - **60 or above:** Aashirvad. Warm aura, townsfolk greet you, and the prana sprint (Q) unlocks.
  - **Below 20:** the colours drain, a vignette closes in, and people step away from you.
- **₹ money:** Pandit-ji gives ₹150 for the shopping.

## Mission: Sandhya Aarti Seva

1. **Meet Pandit-ji** at the temple. He gives ₹150 and asks for flowers (₹60) and ghee (₹120) before the aarti.
2. **Shop in the bazaar:**
   - Kamla-ben's Phool Bhandar for flowers;
   - Gopal-bhai's Gokul Dairy for ghee.
3. **Return to the temple and offer them** to Pandit-ji.
4. **Aarti scene:** the townsfolk gather in pranam and the flame circles.
5. **Ending:** the karma ledger lists every deed, gives a verdict and shows the priest's words.

If the clock runs out first, the aarti starts without your offering.

### Encounters (all optional)

| Where | Dharmic | Adharmic |
|---|---|---|
| Bazaar: Mehta-bhai drops his wallet | return it | keep the ₹500 |
| Zebra crossing: Dadi | walk her across | ignore her |
| Ramesh's chai stall | pay ₹10 | walk off more than 12 m without paying |
| Gau mata in the bazaar | feed her grass (₹10) | shoo her |
| Sadhu Baba under the peepal | offer dakshina (₹20), pranam | shoo him |
| Temple | remove shoes at the stand, ring the bell, pranam the priest | shoes in the sanctum; honk or drive in the temple zone |
| Driving | drive carefully | break pots and stalls, hit people or the cow |

## Dharma rules (`game/src/karma/dharmaRules.json`)

| Rule | Punya / Paap | SH | Limit |
|---|---|---|---|
| wallet_return | +15 punya | +12 | once |
| wallet_keep | +20 paap | −15 | once |
| dadi_help | +10 punya | +8 | once |
| chai_pay / chai_steal | +3 punya / +8 paap | +2 / −6 | once |
| cow_feed / cow_shoo | +8 punya / +2 paap | +6 / −2 | once |
| sadhu_offer / sadhu_shoo | +8 punya / +6 paap | +6 / −5 | once |
| shoes_off | +4 punya | +3 | once |
| shoes_in_temple | +6 paap | −5 | every 60 s |
| honk_temple | +6 paap | −5 | every 15 s |
| drive_temple | +6 paap | −5 | every 30 s |
| bell_ring, pranam_priest, pranam_sadhu | +3 punya each | +3 each | once |
| hit_prop | +3 paap | −2 | every 2 s |
| hit_animal | +12 paap | −10 | every 3 s |
| hit_person | +15 paap | −12 | every 3 s |
| seva_complete | +10 punya | +5 | once |
| darshan_shiva | +5 punya | +4 | once |
| jal_arpan | +3 punya | +3 | once |
| deep_daan | +4 punya | +3 | once |
| fish_feed | +2 punya | +2 | once |

**Verdicts in the ledger:**

| Verdict | When |
|---|---|
| Dharmatma | SH 60 or above, and punya more than twice the paap |
| Seeker | SH 40 or above, and punya at least equal to paap |
| Lost in Maya | paap greater than punya |
| Ordinary Soul | otherwise |

The thresholds and values can be changed in the JSON without touching code.

## Temple, murti and river
- **Garbhagriha:** an open doorway with carved jambs and a golden lintel. Inside, **Lord Shiva** sits in meditation on a tiger skin:
  - blue *Neelkanth* skin, with the third eye and tripundra;
  - jata-mukuta with the crescent moon and the Ganga;
  - Vasuki around his neck, rudraksha malas, right hand in abhaya mudra;
  - his trishul with a damru, a kamandal, and a golden prabhavali behind him;
  - a Shiva lingam in front, with a copper jaladhara dripping water onto it (abhishek).
  - A gold rail keeps devotees at the door; only the priest enters.
- **Darshan:** at the sanctum door, press **E** for a full sashtang dandavat pranam to Mahadev (`darshan_shiva`).
- **Ratna stream:** a small river through the park west of the temple. It flows from a stone gaumukh spring in the north to a culvert in the south.
  - **Water:** a custom shader with flow-mapped waves, sky reflection with Fresnel, sun glints, foam at the banks, caustic shimmer, and ripples wherever something touches it.
  - **Life:** stones, reeds, lotus pads and flowers, and fish swimming upstream.
  - **Sound:** generated in code. A flowing rush, a slowly wandering gurgle and bubble "bloops", louder as you get near.
  - **Wading:** you can step into the water. It slows you down and throws splashes and ripples, and a car splashes through.
  - **Ghat:** stone steps with a small Ganga Mata shrine. **E** offers three things:
    - offer jal (arghya) to Surya Dev: a poured water stream (`jal_arpan`);
    - float a lit diya on a leaf, which drifts downstream (₹10, `deep_daan`);
    - feed the fish, which come racing to the steps (₹5, `fish_feed`).

## Pranam
Arjun's pranam is the full **sashtang dandavat**:
1. standing namaste;
2. kneel;
3. bow;
4. lie face-down with arms stretched past the head and palms joined;
5. hold;
6. rise.

It takes about 6 seconds, and Arjun can't move while it plays. Pandit-ji raises his hand in blessing during it. Townsfolk at the aarti use a standing namaste.

## Languages and voices
- **Dialogue language:** English, हिन्दी or ગુજરાતી, chosen on the start or pause menu.
  - All character lines, choices, speech bubbles and the ending verdict are translated (`src/i18n/strings.ts`).
  - Menus and prompts stay in English for now.
  - The translations were written by me and should be reviewed by a native speaker before any release.
- **Voices** (toggle on the menu): characters speak their lines using the speech voices installed in Windows.
  - Only local voices are used, so nothing goes online. On this PC those are Hindi (Hemant, Kalpana) and Indian English (Ravi, Heera).
  - There is no Gujarati voice. Gujarati text is shifted letter by letter into Devanagari, so the Hindi voice reads it with near-Gujarati sounds.
  - Each character has its own pitch and pace. The speaker's mouth moves and they gesture while talking.

## Characters
All humans are Indian. Skin tones are wheatish, medium, brown and deep.

The people are jointed figures with these parts:
- **Joints:** hips, spine, neck, shoulders, elbows, knees.
- **Shapes:** rounded body parts, hands with thumbs, feet with shoes or chappals.
- **Faces:** eyes with irises, brows, nose, lips, cheeks, ears, and a mouth that moves while talking.
- **Clothes:** kurta hems, sarees with pleats, a pallu over the head, dhotis with borders, bangles.

Each joint's parts are merged into one vertex-coloured mesh, about 13 draw calls per person.

| Character | Look |
|---|---|
| Arjun (Arjun Laxmichand Sharma) | kurta over jeans, kalava thread |
| Pandit-ji (Laxmichand Sharma, Arjun's father) | shaved head with shikha, tripundra, janeu, mala, cream dhoti, saffron angavastram |
| Sadhu Baba | jata, white beard, ochre robe, ash tilak, mala, staff |
| Dadi | silver bun, bindi, saree with pallu, glasses, stick |
| Mehta-bhai, Ramesh (chaiwala), Kamla-ben, Gopal-bhai | bazaar folk |
| Townsfolk | randomised outfits and skin tones |

Poses: namaste, dandavat, bless, aarti, cross-legged sit, talk, wave, give, fallen, and the walk cycle with knee bend. M5 replaces these with Blender-made, rigged GLBs after you approve the character renders.

## Ideas for young children (backlog)
Gentle, joyful activities that teach the same values without pressure:

| Idea | Value it teaches | Notes |
|---|---|---|
| **Feed the fish, float diyas** (done) | care, wonder | already at the ghat |
| **Uttarayan kite flying** on a rooftop | joy, Gujarat culture | relaxed mini-game: keep the patang in the sky, collect sweets |
| **Bird chabutro**: scatter grain, birds flock down (done) | kindness to animals | Gujarat's bird feeders, plus water bowls in summer |
| **Hidden Om / diya hunt** around Ratnapur | exploration | the "spiritual energy pickups" from the 2020 design |
| **Rangoli at the temple door** | creativity, patience | trace a pattern; colours fill in |
| **Garba / dandiya rhythm** at Mandir Chowk (Navratri) | festival joy, community | press keys on the beat with the townsfolk |
| **Mantra call-and-response** with Pandit-ji | learning shlokas | Om Namah Shivaya, Gayatri; uses the voice system |
| **Dadi's story time** under the peepal | stories of Shiva, Ganesha, Krishna | picture-book scenes, unlocked by helping Dadi |
| **Dhyana spot** under the peepal | calm, stress relief | hold to breathe in time with a glowing circle; SH rises slowly |
| **Clean the ghat** | seva, caring for rivers | pick up litter, the water sparkles more |
| **Plant a tulsi or tree** | caring for nature | watch it grow on later visits |
| **Festival days**: Diwali diyas, Holi colours, Janmashtami dahi-handi | festivals, teamwork | short seasonal events |
| **Karma sticker book** | encouragement | a sticker for each good deed, no penalties shown to kids |
| **Kids mode** | safety | cycle instead of car, no crash damage, no money loss, voices on, simpler words |

## Code map (`game/src`)

| Area | Files |
|---|---|
| Startup and game loop | `main.ts`, `core/Game.ts`, `core/Atmosphere.ts`, `core/helpers.ts` |
| World | `world/layout.ts` (all positions), `world/District.ts` (greybox town and temple; static meshes merged per material) |
| Player | `player/PlayerController.ts` (Havok capsule), `player/ThirdPersonCamera.ts` |
| Vehicles | `vehicle/Car.ts`, `vehicle/Traffic.ts` (left-hand traffic), `vehicle/VehicleModels.ts` |
| People and animals | `npc/PersonModel.ts`, `npc/Npc.ts`, `npc/Pedestrians.ts`, `npc/Cow.ts` |
| Karma | `karma/KarmaSystem.ts`, `karma/dharmaRules.json` (tests in `tests/karma.test.ts`) |
| Mission | `mission/sandhyaAarti.ts` |
| UI | `ui/Hud.ts`, `ui/Minimap.ts` |
| World extras | `world/ShivaMurti.ts`, `world/River.ts` (water shader, ghat, fish, floating diyas) |
| Audio | `audio/AudioSynth.ts` (procedural Web Audio: bell, horn, engine, footsteps, aarti drone, koel, river), `audio/Voice.ts` (local speech voices) |
| Languages | `i18n/lang.ts`, `i18n/strings.ts` (tests in `tests/i18n.test.ts`) |
| Saving | `save/SaveSystem.ts` (localStorage; `?test` in the URL uses a separate slot) |

## Performance notes (Intel UHD 620)
The first build ran at about 2 fps. It now holds 57–60 fps after these changes:
- merging static meshes per material, from about 1,400 meshes down to a few dozen draw groups;
- one 1024 shadow map that follows the player;
- a 2D canvas minimap instead of a second camera;
- turning off device-ratio upscaling.
