import { Vector3 } from "@babylonjs/core";
import type { ChapterDef } from "./Quests";
import type { Story } from "./Story";

/**
 * Chapter 2: In Father's Place (docs/story-plan.md, chapter 2). Pappa has a fever; for two days
 * Arjun does his father's seva: the dawn aarti alone, the abhishek with Pappa on the phone, the
 * morning queue, the bhog with Mummy and its prasad for the whole town, and the evening aarti with
 * Pappa watching from the doorway. Challenges: rituals with no "why" (2) and caste (6).
 */
export const CHAPTER2: ChapterDef = {
  id: "ch2",
  n: 2,
  title: "In Father's Place",
  tagline: "Pappa has a fever. Mahadev does not take a holiday.",
  milestones: [
    {
      id: "ch2_mangla",
      title: "The dawn aarti, alone",
      diary:
        "Pappa had a fever, so I opened the mandir at five. I rang the bell first, to wake Mahadev, the way Pappa does. The town was asleep; only the pigeons and me. I never knew the mandir was so quiet before anyone comes.",
      steps: [
        { id: "home", text: "Go home to Sharma Niwas: Mummy has kept dinner warm", at: "mummy", radius: 2.2, scene: "homecoming" },
        { id: "sleep", text: "Sleep early: the mangla aarti is at five", at: "bed", radius: 1.6, prompt: "[E] Sleep", scene: "sleep" },
        { id: "mangla", text: "Open the mandir and do the mangla aarti (shoes off at the stand)", at: "sanctum", radius: 1.7, prompt: "[E] Begin the mangla aarti", scene: "mangla" },
        { id: "report", text: "Go home and tell Pappa", at: "pappa", radius: 1.9, prompt: "[E] Sit with Pappa", scene: "report" },
      ],
    },
    {
      id: "ch2_abhishek",
      title: "Abhishek, with Pappa on the phone",
      diary:
        "Milk, curd, ghee, honey, sugar, and Pappa's voice from the phone beside me, telling me why each one. Milk for purity, honey for sweet speech. I poured too fast once and he laughed: \"Slowly, beta, Mahadev is not in a hurry.\"",
      steps: [{ id: "abhishek", text: "Do the abhishek at 7:30, with Pappa guiding on the phone", at: "sanctum", radius: 1.7, prompt: "[E] Call Pappa and begin", scene: "abhishek", fromHour: 7.5 }],
    },
    {
      id: "ch2_queue",
      title: "The queue",
      diary:
        "A builder from the hoardings wanted to go in first, with a note in his hand. Ba had been standing since nine. Mahadev's line is one line. Now there is a board at the gate that says so.",
      change: "darshan_for_all",
      steps: [
        { id: "queue", text: "Help with the morning darshan queue at the temple gate", at: "gate", radius: 4.5, scene: "queue", fromHour: 10 },
        { id: "board", text: "Hang the \"Darshan for all\" board at the gate", at: "gate", radius: 3.5, prompt: "[E] Hang the board", scene: "board" },
      ],
    },
    {
      id: "ch2_bhog",
      title: "Bhog, and prasad for everyone",
      diary:
        "Mummy taught me sukhdi, the way her mother made it in Bhavnagar: ghee, wheat flour roasted till it smells like home, then gol. I took the prasad to Dadi, to Ramji-bhai at his loom, and to the sabzi-wala. The same sukhdi, from the same hand.",
      change: "prasad_for_all",
      steps: [
        { id: "cook", text: "Go home: Mummy is making sukhdi for Mahadev's bhog", at: "kitchen", radius: 1.4, prompt: "[E] Sit and cook with Mummy", scene: "cook", fromHour: 11.5 },
        { id: "dadi", text: "Take prasad to Dadi (her bench by the chai stall)", at: "dadi", radius: 2.3, prompt: "[E] Give Dadi the prasad", scene: "prasadDadi" },
        { id: "weaver", text: "Take prasad to Ramji-bhai, the weaver (his loom on the green by the colony lane)", at: "weaver", radius: 2.3, prompt: "[E] Give Ramji-bhai the prasad", scene: "prasadWeaver" },
        { id: "sabzi", text: "Take prasad to the sabzi-wala (his laari in the colony lane)", at: "sabzi", radius: 2.8, prompt: "[E] Give the sabzi-wala the prasad", scene: "prasadSabzi" },
      ],
    },
    {
      id: "ch2_aarti",
      title: "The evening aarti, led by Arjun",
      diary:
        "I did the sandhya aarti and Pappa stood at the door in his shawl, watching. I didn't look at him till the end. Then everyone started calling me \"Arjun Maharaj\". Half joking. Only half.",
      change: "arjun_maharaj",
      steps: [
        { id: "pappa", text: "Go home and see how Pappa is", at: "pappa", radius: 1.9, prompt: "[E] Sit with Pappa", scene: "pappaBetter", fromHour: 16.5 },
        { id: "lead", text: "Lead the sandhya aarti; Pappa will watch from the door", at: "sanctum", radius: 1.7, prompt: "[E] Begin the sandhya aarti", scene: "leadAarti", fromHour: 18.2 },
      ],
    },
  ],
};

type Scene = (S: Story) => Promise<boolean>;

/** The sanctum is entered barefoot: the shoe stand first. */
function barefoot(S: Story) {
  if (S.g.flags.shoesOff) return true;
  S.g.hud.toast("Shoes off first: leave them at the stand by the gate.", false);
  return false;
}

export const SCENES: Record<string, Scene> = {
  async homecoming(S) {
    S.pappaAt("home");
    await S.face(S.mummy, S.g.player.feet());
    await S.say([
      ["Mummy", "Aavi gayo, beta? Come, sit. I kept your thepla and kadhi warm."],
      ["Arjun", "Mummy, Pappa let me help at the aarti today. I rang the bell."],
      ["Mummy", "He told me. He was smiling, Arjun. He doesn't smile so easily."],
    ]);
    S.pappa.say("Khu... khu-khu...", 2);
    await S.say([
      ["Pappa", "It's nothing. A little cold from the river wind."],
      ["Mummy", "A little cold, and his forehead is hot like a tava. Tomorrow you rest, Pappa."],
      ["Pappa", "And the mangla aarti? Mahadev doesn't take a holiday, Sundari."],
    ]);
    const c = await S.say([["Arjun", "…"]], [{ label: "\"I'll do the mangla aarti, Pappa.\"" }, { label: "\"Can't someone else do it?\"" }]);
    if (c === 1) {
      await S.say([
        ["Pappa", "Who? Shastri-ji is in Dwarka for the whole month. The trust will send someone… next week."],
        ["Pappa", "Beta. Will you do it?"],
        ["Arjun", "…Okay, Pappa. I'll do it."],
      ]);
    } else {
      S.pappa.model.express("happy", 3);
      await S.say([["Pappa", "You? At five in the morning?"]]);
    }
    await S.say([
      ["Pappa", "All right. Then remember: the bell first, softly, to wake him. Then water, then flowers, the lamp, and the aarti. And beta: if you don't know why, ask. Never do it just because I do it."],
      ["Mummy", "Now eat, and sleep early. Your bed is made."],
    ]);
    return true;
  },

  async sleep(S) {
    const h = S.clock.hour;
    if (h > 4 && h < 19) {
      S.g.hud.toast("It's too early to sleep.", false);
      return false;
    }
    await S.sleepTo(4 + 50 / 60, "Day 2 · 4:50 am");
    S.mummy.place(S.home.bed.add(new Vector3(0.95, 0, -0.6)), -Math.PI / 2);
    S.mummy.model.setPose("none");
    await S.say([
      ["Mummy", "Arjun… Arjun, beta. It is ten to five."],
      ["Arjun", "Hmm… five more minutes…"],
    ]);
    const c = await S.say([["Mummy", "Arjun!"]], [{ label: "Get up at once" }, { label: "Check the phone, just for a minute…" }]);
    if (c === 1) {
      S.g.audio.chime(false);
      S.clock.min += 15;
      S.g.hud.toast("📱 \"Just a minute\"… it was fifteen.", false);
      S.g.deed("phone_morning");
      await S.say([["Mummy", "Mahadev is waiting, and you are watching dancing cats?"]]);
    }
    await S.say([
      ["Mummy", "Pappa's fever is higher this morning. The mandir keys are on the hook, and there's fresh water in the lota."],
      ["Mummy", "Go, beta. Jai Mahadev."],
    ]);
    S.mummy.place(S.home.mummyKitchen, -Math.PI / 2);
    return true;
  },

  async mangla(S) {
    if (!barefoot(S)) return false;
    S.g.hud.showBanner("Mangla aarti · the first light", 3);
    const ok = await S.g.puja.runCustom({
      ids: ["settle", "bell", "ganesha", "padya", "pushpa", "deepa", "nirajana", "kshama"],
      mode: "guided",
      solo: true,
      speaker: "Arjun",
      title: "Mangla aarti",
      lokMax: 0.75,
      why: {
        bell: "Pappa always says: the bell first, softly. We wake him the way we would wake an elder at home, not with a bang on the door.",
        padya: "Water for his feet, as for a guest come from far. Pappa says the first thing a tired guest wants is to wash.",
        pushpa: "Bilva for Mahadev, three leaves on one stem, the smooth side down. One by one, never thrown.",
        deepa: "The lamp is the first light of the day, before the sun. In his light we see; Pappa says that is all a diya means.",
        nirajana: "The aarti goes round him so that every part of him is seen in the light. Feet four times, navel twice, face once, all of him seven.",
        kshama: "Forgive any mistake I made. I did my best, Mahadev; Pappa does it better.",
      },
      farewell: [{ speaker: "Arjun", text: "Jai Mahadev. …It's so quiet. I never came this early." }],
    });
    if (!ok) return false;
    S.g.deed("mangla_aarti");
    return true;
  },

  async report(S) {
    await S.say([
      ["Pappa", "So? You did the mangla aarti?"],
      ["Pappa", "Tell me: did you ring the bell before you opened the doors?"],
    ]);
    const c = await S.say([["Arjun", "…"]], [{ label: "\"Yes, softly, to wake him.\"" }, { label: "\"Er… the doors were already open.\"" }]);
    if (c === 0) {
      S.pappa.model.express("happy", 3);
      await S.say([["Pappa", "Good. Then he knew it was you, and not a thief."]]);
    } else {
      await S.say([["Pappa", "Never mind. He was awake already: he always is. The bell wakes us, not him."]]);
    }
    await S.say([
      ["Pappa", "Now listen. At half past seven comes the abhishek. I can't climb the steps today."],
      ["Pappa", "You sit at the linga, and keep your phone beside you. I will be there on the phone, and I'll tell you each step, and why."],
      ["Arjun", "The phone… in the sanctum?"],
      ["Pappa", "Today it carries my voice. Only today, and only for that."],
    ]);
    return true;
  },

  async abhishek(S) {
    if (!barefoot(S)) return false;
    S.g.audio.chime(true);
    await S.say([
      ["Pappa (phone)", "Hallo? Beta, can you hear me? Put me on the speaker. …Good."],
      ["Pappa (phone)", "Sit on the asana facing him. I'll say the mantras; you make the offerings. Slowly: Mahadev is not in a hurry."],
    ]);
    const ok = await S.g.puja.runCustom({
      ids: ["settle", "ganesha", "sankalpa", "padya", "snana", "gandha", "pushpa", "dhupa", "naivedya", "kshama"],
      mode: "guided",
      solo: true,
      speaker: "Pandit-ji",
      title: "Pappa, on the phone",
      lokMax: 0.6,
      why: {
        ganesha: "First Ganesha, always. Even in his father's own house, the son is remembered first. Funny, no?",
        sankalpa: "Say your name, our gotra Bharadvaja, today's tithi. You are telling him who has come, and why.",
        snana: "Milk for purity, curd for strength, ghee for the light in us, honey for sweet speech, sugar for a sweet life. Each one, slowly, then clean water.",
        gandha: "Three lines of chandan, the tripundra, with three fingers. Cool chandan for the one who drank the poison for the world.",
        naivedya: "Sprinkle water round the plate. We offer it, he tastes it, and then it is prasad, for everyone. Remember that word, everyone.",
      },
      farewell: [
        { speaker: "Pappa (phone)", text: "I could hear the bell from here. …Shabash, beta. Your Dada would be proud." },
        { speaker: "Pappa (phone)", text: "Now go and help at the gate around ten: the Monday queue gets long." },
      ],
    });
    if (!ok) return false;
    S.g.deed("abhishek_seva");
    return true;
  },

  async queue(S) {
    const seth = await S.queueScene();
    await S.face(seth, S.g.player.feet());
    await S.say([
      ["Kothari Sheth", "Arre, you are Pandit-ji's boy? Good, good. Navinchandra Kothari: Kothari Builders. You've seen the hoardings."],
      ["Kothari Sheth", "I have a meeting at eleven. Take me in straight to the front, na? Here: keep this for the temple."],
    ]);
    S.queueBa.say("We have been standing since nine, Sheth…", 3);
    const c = await S.say(
      [["Arjun", "(The queue is watching. He is holding out a ₹2000 note.)"]],
      [
        { label: "\"Shethji, Mahadev's line is one line. Stand with us; I'll bring you water.\"", hint: "kindly" },
        { label: "Take the note and walk him to the front" },
        { label: "\"Money can't buy darshan!\" (loudly, so everyone hears)" },
      ],
    );
    if (c === 0) {
      await S.say([
        ["Kothari Sheth", "Hm. You know who I am, and still…"],
        ["Arjun", "I know, Shethji. And Ba here has been standing since nine. Mahadev knows both of you."],
      ]);
      await S.sethJoinsQueue();
      await S.say([
        ["Kothari Sheth", "…My mother used to stand in this same line, with me on her hip. I had forgotten."],
        ["Ba", "Jeeto raho, beta. This is Pandit-ji's son, all right."],
      ]);
      S.g.deed("vip_refuse_kind");
    } else if (c === 1) {
      S.g.money += 500;
      S.g.hud.toast("Kothari Sheth presses ₹500 \"for you\" into your hand", false);
      S.g.deed("vip_bribe");
      await S.sethGoesFirst();
      S.queueBa.say("Even here…", 3);
      await S.say([
        ["Pappa (phone)", "Arjun. Kamla-ben just called me. …Beta, we do not sell darshan. Not for two thousand, not for two lakh."],
        ["Pappa (phone)", "Put his money in the hundi, all of it, and yours too. Then put up the board I keep behind the door: \"Darshan for all\"."],
      ]);
      S.g.money = Math.max(0, S.g.money - 500);
      S.g.hud.toast("₹500 into the hundi", true);
    } else {
      await S.say([
        ["Kothari Sheth", "Is this how Pandit-ji teaches you to talk to elders? Fine. I'll go to the big temple in the city."],
      ]);
      await S.sethLeaves();
      await S.say([["Ba", "You were right, beta. But he went away hurt. Bholenath would have wanted him in the line, not out of the gate."]]);
      S.g.deed("vip_refuse_harsh");
    }
    return true;
  },

  async board(S) {
    await S.hangBoard();
    await S.say([["Ba", "Sau mate darshan. Darshan for all. Good. Now my knees can stop worrying."]]);
    return true;
  },

  async cook(S) {
    await S.cookSukhdi();
    S.g.deed("sukhdi_seva");
    await S.say([
      ["Mummy", "Now the first piece goes to Mahadev. Pappa offered it from his bed, with a prayer; the rest is prasad."],
      ["Mummy", "Take some to Dadi on her bench, to Ramji-bhai at his loom, and to the sabzi-wala. Everyone who helps this town eat."],
    ]);
    return true;
  },

  async prasadDadi(S) {
    const d = S.g.mission.dadi;
    await S.face(d, S.g.player.feet());
    S.give();
    await S.say([
      ["Dadi", "Sukhdi! Like my mother made. Who made this, you?"],
      ["Arjun", "Mummy and I, Dadi. It's Mahadev's prasad: Pappa offered it this morning."],
      ["Dadi", "Your hands smell of ghee and your forehead of chandan. Jeeto raho, beta. Tell Pandit-ji to get well soon."],
    ]);
    d.model.setPose("bless");
    setTimeout(() => d.model.pose === "bless" && d.model.setPose("bench"), 1800);
    return true;
  },

  async prasadWeaver(S) {
    const w = S.weaver;
    const neighbour = S.neighbour;
    neighbour.say("Pandit-ji's boy, going to the Vankar's loom?", 3);
    await S.face(w, S.g.player.feet());
    await S.say([
      ["Ramji-bhai", "Arjun? Pandit-ji's son, here at my loom? Come, come. Mind the threads."],
      ["Mrs. Desai (neighbour)", "Beta, give it to him from a little distance, na. People talk."],
    ]);
    const c = await S.say(
      [["Arjun", "(Ramji-bhai's hands stop on the loom. He is looking at the ground.)"]],
      [
        { label: "\"Prasad is Mahadev's, Masi, and Mahadev belongs to everyone.\" (give it into his hands)" },
        { label: "Hand it over quickly from where you stand, and say nothing" },
      ],
    );
    S.give();
    if (c === 0) {
      await S.say([
        ["Mrs. Desai (neighbour)", "…Hm. Your father says the same thing in his katha. I thought it was only for the katha."],
        ["Ramji-bhai", "Forty years I have woven the shawl your father wears for Mahashivratri. Forty years. Nobody ever brought me prasad to my door."],
        ["Arjun", "Then I'm forty years late, Ramji-bhai. Mummy's sukhdi. Eat it while it's warm."],
      ]);
      S.g.deed("stood_up");
    } else {
      await S.say([["Ramji-bhai", "…Thank you, beta. Thank Pandit-ji."]]);
      S.g.deed("went_along");
    }
    return true;
  },

  async prasadSabzi(S) {
    S.give();
    await S.say([
      ["Sabzi-wala", "For me? Mahadev's prasad, at my laari? Arre wah. Jai Bholenath!"],
      ["Sabzi-wala", "Here: fresh methi for Sundari-ben. No, no money. Prasad for prasad."],
    ]);
    S.g.deed("prasad_share");
    return true;
  },

  async pappaBetter(S) {
    S.pappaAt("home");
    S.pappa.model.express("happy", 3);
    await S.say([
      ["Pappa", "The fever has gone down. Sundari's kadha, or Mahadev, or both."],
      ["Pappa", "Ramji-bhai came by. He brought this shawl he had kept for me, for Mahashivratri. He said my son brought him prasad with his own hands."],
      ["Pappa", "Arjun… today you will lead the sandhya aarti. I will stand at the door and watch."],
      ["Arjun", "Me? In front of everyone?"],
      ["Pappa", "In front of Him. The others are just there to sing. Go. I'll be there before the bell."],
    ]);
    return true;
  },

  async leadAarti(S) {
    if (!barefoot(S)) return false;
    S.pappaAt("door");
    S.gatherTown(true);
    const ok = await S.g.puja.runCustom({
      ids: ["settle", "bell", "deepa", "nirajana", "pushpanjali", "kshama"],
      mode: "guided",
      solo: true,
      speaker: "Arjun",
      title: "Sandhya aarti, led by Arjun",
      lokMax: 1,
      why: {
        bell: "The town hears the bell and knows: the aarti is beginning. Everyone, all at once, turns to him.",
        nirajana: "Om Jai Shiv Omkara. The whole mandap sings, and the flame goes round: feet, navel, face, all of him.",
        pushpanjali: "Flowers in both hands, raised and let go. Whatever I have is his.",
      },
      farewell: [],
    });
    S.gatherTown(false);
    if (!ok) {
      S.pappaAt("home");
      return false;
    }
    S.g.deed("lead_aarti");
    await S.face(S.pappa, S.g.player.feet());
    await S.say([
      ["Pappa", "…"],
      ["Pappa", "You didn't look at me even once. Good. That is how it should be."],
      ["Pappa", "Arjun Maharaj."],
      ["Arjun", "Pappa! Not you also."],
    ]);
    S.pappaAt("temple");
    return true;
  },
};
