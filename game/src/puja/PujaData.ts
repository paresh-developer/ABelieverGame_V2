/**
 * The puja as data: every step of a Shodashopachara (sixteen-offering) puja to Shri Ratneshwar
 * Mahadev, with its mantra (Devanagari, a readable transliteration, the meaning), Pandit-ji's
 * "why", what Arjun's hands do, and how far the sanctum has opened into Kailash by then.
 *
 * The order follows a common Shaiva practice (achamana, pranayama, Ganesha, sankalpa, kalash, the
 * sixteen upacharas, then pradakshina, pushpanjali and kshama prarthana). Traditions differ; the
 * short forms "… samarpayami" are the usual ones. To be checked with a priest (docs/story-plan.md 5.7).
 */

/** What Arjun's hands (and the camera) do in a step. */
export type PujaAction =
  | "settle" // sit down, hands to the knees
  | "achamana" // three sips of water from the right palm
  | "pranayama" // right hand at the nose, slow breaths
  | "bell" // ring the ghanti
  | "shankh" // blow the conch
  | "ganesha" // a flower and akshat to the Ganesha in the niche
  | "sankalpa" // water, akshat and a flower held in the right palm, released at the end
  | "kalash" // chandan, akshat and a flower to the water pot
  | "dhyana" // eyes closed, hands joined
  | "invite" // flower and akshat offered with joined hands (avahana)
  | "akshat" // a pinch of rice placed (asana)
  | "water" // water poured from the lota (padya, arghya, achamana, shuddha snana)
  | "abhishek" // panchamrit: milk, curd, ghee, honey, sugar, each poured in turn
  | "cloth" // a red cloth offered (vastra)
  | "janeu" // the sacred thread (yajnopavita)
  | "tilak" // chandan: the tripundra drawn on the linga with three fingers
  | "bilva" // three-leaved bilva and white flowers, one by one
  | "dhoop" // incense waved
  | "deepa" // the ghee lamp waved
  | "naivedya" // the prasad plate offered, water sprinkled round it
  | "tambula" // paan, supari and a coin
  | "aarti" // camphor aarti with the bell
  | "pradakshina" // half round the sanctum (for Shiva, not across the jaladhari)
  | "pushpanjali" // cupped hands of flowers raised and released
  | "kshama" // hands joined: forgiveness
  | "blessing"; // Pandit-ji's tilak and kalava, prasad

/** The liquids of the abhishek, in order. */
export const PANCHAMRIT = [
  { id: "milk", name: "Milk", dev: "पयः स्नानं समर्पयामि", lat: "Payah snanam samarpayami", colour: "#fbf8ef", flow: 1.0, thick: 0.012 },
  { id: "curd", name: "Curd", dev: "दधि स्नानं समर्पयामि", lat: "Dadhi snanam samarpayami", colour: "#f4efe0", flow: 0.55, thick: 0.02 },
  { id: "ghee", name: "Ghee", dev: "घृत स्नानं समर्पयामि", lat: "Ghrita snanam samarpayami", colour: "#f2c94c", flow: 0.75, thick: 0.01 },
  { id: "honey", name: "Honey", dev: "मधु स्नानं समर्पयामि", lat: "Madhu snanam samarpayami", colour: "#c98a16", flow: 0.35, thick: 0.016 },
  { id: "sugar", name: "Sugar", dev: "शर्करा स्नानं समर्पयामि", lat: "Sharkara snanam samarpayami", colour: "#fffdf7", flow: 1.4, thick: 0.006 },
] as const;
export type Liquid = (typeof PANCHAMRIT)[number]["id"] | "water";
/** The clean water poured after the panchamrit. */
export const SHUDDHODAKA = { dev: "शुद्धोदक स्नानं समर्पयामि", lat: "Shuddhodaka snanam samarpayami" } as const;

export interface PujaStep {
  id: string;
  /** Short English name shown above the mantra. */
  name: string;
  /** Sanskrit name (Devanagari). */
  dev: string;
  group: "prep" | "upachara" | "close";
  /** 1..16 for the sixteen upacharas. */
  n?: number;
  action: PujaAction;
  /** The mantra, as Pandit-ji says it. */
  mantra: string;
  /** A readable transliteration. */
  lat: string;
  /** The pieces the mantra is recorded in, said one after another (the sankalpa, which is made from today's date). */
  parts?: string[];
  /** What it means, in one line. */
  meaning: string;
  /** Pandit-ji's two-line answer to "Why?". */
  why: string;
  /** How far the sanctum has opened into Kailash once this step is done (0..1). */
  lok: number;
  /** Seconds the action takes when played by itself (Watch mode, or after the key press). */
  dur: number;
  /** For "water": what is poured. */
  liquid?: Liquid;
  /** True when the player holds E to pour or wave (in Guided and Flow modes). */
  hold?: boolean;
}

const DEITY = "श्री रत्नेश्वर महादेवाय नमः";
const DEITY_LAT = "Shri Ratneshvara Mahadevaya namah";

/** "Shri Ratneshvara Mahadevaya namah, <offering>." */
const sm = (dev: string, lat: string) => ({ mantra: `${DEITY}। ${dev}॥`, lat: `${DEITY_LAT}. ${lat}.` });

export const STEPS: PujaStep[] = [
  // ------------------------------------------------------------------ preparation
  {
    id: "settle", name: "Sit on the asana", dev: "आसन", group: "prep", action: "settle",
    mantra: "ॐ पृथ्वि त्वया धृता लोका देवि त्वं विष्णुना धृता।", lat: "Om prithvi tvaya dhrita loka, devi tvam vishnuna dhrita.",
    meaning: "O Earth, you hold up the worlds, and you are held by Vishnu.",
    why: "Before we sit we thank the earth that carries us. Sit straight and still: a steady body helps a steady mind.",
    lok: 0, dur: 4,
  },
  {
    id: "achamana", name: "Achamana", dev: "आचमन", group: "prep", action: "achamana",
    mantra: "ॐ केशवाय नमः। ॐ नारायणाय नमः। ॐ माधवाय नमः॥", lat: "Om Keshavaya namah. Om Narayanaya namah. Om Madhavaya namah.",
    meaning: "Three sips of water, with three names of the Lord.",
    why: "Water in the right palm, sipped three times, makes us pure inside before we offer anything outside. Always the right hand, beta.",
    lok: 0, dur: 6,
  },
  {
    id: "pranayama", name: "Pranayama", dev: "प्राणायाम", group: "prep", action: "pranayama",
    mantra: "ॐ भूर्भुवः स्वः। तत्सवितुर्वरेण्यं भर्गो देवस्य धीमहि। धियो यो नः प्रचोदयात्॥",
    lat: "Om bhur bhuvah svah, tat savitur varenyam, bhargo devasya dhimahi, dhiyo yo nah prachodayat.",
    meaning: "We meditate on the radiance of the divine Sun: may it light up our minds.",
    why: "Three slow breaths with the Gayatri. A calm breath makes a calm mind, and a calm mind can truly offer.",
    lok: 0, dur: 9,
  },
  {
    id: "bell", name: "Ghanta and shankh", dev: "घण्टा-शङ्ख", group: "prep", action: "shankh",
    mantra: "आगमार्थं तु देवानां गमनार्थं तु रक्षसाम्। घण्टारवं करोम्यादौ देवताह्वानलाञ्छनम्॥",
    lat: "Agamartham tu devanam, gamanartham tu rakshasam, ghantaravam karomyadau, devatahvana-lanchhanam.",
    meaning: "I ring the bell first: to welcome the gods and send away all that is dark.",
    why: "The sound of the shankh and the ghanti clears the air and the mind. It tells everyone: puja is beginning.",
    lok: 0.02, dur: 6,
  },
  {
    id: "ganesha", name: "Remember Ganesha", dev: "गणेश स्मरण", group: "prep", action: "ganesha",
    mantra: "वक्रतुण्ड महाकाय सूर्यकोटि समप्रभ। निर्विघ्नं कुरु मे देव सर्वकार्येषु सर्वदा॥",
    lat: "Vakratunda mahakaya, suryakoti samaprabha, nirvighnam kuru me deva, sarva-karyeshu sarvada.",
    meaning: "O Lord with the curved trunk, bright as a million suns: remove every obstacle from all my work.",
    why: "Every puja begins with Ganesha, the remover of obstacles. Even Mahadev's own puja: Ganesha is his son.",
    lok: 0.03, dur: 6,
  },
  {
    id: "sankalpa", name: "Sankalpa (the resolve)", dev: "सङ्कल्प", group: "prep", action: "sankalpa",
    mantra: "", lat: "", meaning: "", // made from today's date (Panchang.ts)
    why: "Sankalpa is the promise: who is doing the puja, where, on which day, and for whom. Water, rice and a flower in the palm, then let them go.",
    lok: 0.05, dur: 12,
  },
  {
    id: "kalash", name: "Kalash puja", dev: "कलश पूजन", group: "prep", action: "kalash",
    mantra: "गङ्गे च यमुने चैव गोदावरि सरस्वति। नर्मदे सिन्धु कावेरि जलेऽस्मिन् सन्निधिं कुरु॥",
    lat: "Gange cha Yamune chaiva, Godavari Sarasvati, Narmade Sindhu Kaveri, jale'smin sannidhim kuru.",
    meaning: "O Ganga, Yamuna, Godavari, Sarasvati, Narmada, Sindhu, Kaveri: be present in this water.",
    why: "We call all the holy rivers into this one pot. Now every drop we offer is as pure as the Ganga.",
    lok: 0.07, dur: 7,
  },

  // ------------------------------------------------------------------ the sixteen upacharas
  {
    id: "dhyana", name: "Dhyana (meditate on his form)", dev: "ध्यान", group: "upachara", n: 1, action: "dhyana",
    mantra: "ध्यायेन्नित्यं महेशं रजतगिरिनिभं चारुचन्द्रावतंसम्।", lat: "Dhyayen nityam mahesham rajatagiri-nibham charuchandravatamsam.",
    meaning: "Meditate always on Mahesha, shining like a silver mountain, the lovely moon in his hair.",
    why: "First we see him in the mind: white as Kailash, the moon in his jata, calm and kind. Then we offer to the One we see.",
    lok: 0.12, dur: 9,
  },
  {
    id: "avahana", name: "Avahana (invite him)", dev: "आवाहन", group: "upachara", n: 2, action: "invite",
    ...sm("आवाहयामि", "Avahayami"),
    meaning: "I invite you, Lord: please be present here.",
    why: "We welcome God the way we welcome an honoured guest at our door: with joined hands and flowers.",
    lok: 0.17, dur: 6,
  },
  {
    id: "asana", name: "Asana (a seat)", dev: "आसन", group: "upachara", n: 3, action: "akshat",
    ...sm("आसनार्थे अक्षतान् समर्पयामि", "Asanarthe akshatan samarpayami"),
    meaning: "I offer unbroken rice as your seat.",
    why: "A guest is first given a seat. Akshat, rice that is never broken, stands for a devotion that never breaks.",
    lok: 0.2, dur: 5,
  },
  {
    id: "padya", name: "Padya (water for the feet)", dev: "पाद्य", group: "upachara", n: 4, action: "water", liquid: "water", hold: true,
    ...sm("पाद्यं समर्पयामि", "Padyam samarpayami"),
    meaning: "I offer water to wash your feet.",
    why: "After a long road a guest's feet are washed. We do for God what we would do for the dearest guest.",
    lok: 0.24, dur: 5,
  },
  {
    id: "arghya", name: "Arghya (water for the hands)", dev: "अर्घ्य", group: "upachara", n: 5, action: "water", liquid: "water", hold: true,
    ...sm("अर्घ्यं समर्पयामि", "Arghyam samarpayami"),
    meaning: "I offer fragrant water for your hands.",
    why: "Arghya is water with chandan and a flower in it: the most respectful welcome there is.",
    lok: 0.28, dur: 5,
  },
  {
    id: "achamaniya", name: "Achamaniya (water to sip)", dev: "आचमनीय", group: "upachara", n: 6, action: "water", liquid: "water", hold: true,
    ...sm("आचमनीयं समर्पयामि", "Achamaniyam samarpayami"),
    meaning: "I offer pure water to sip.",
    why: "Then water to drink, cool and pure. Notice how we treat him: as someone close, not someone far.",
    lok: 0.31, dur: 5,
  },
  {
    id: "snana", name: "Snana: the abhishek", dev: "स्नान · पञ्चामृत अभिषेक", group: "upachara", n: 7, action: "abhishek", hold: true,
    ...sm("पञ्चामृत स्नानं समर्पयामि", "Panchamrita snanam samarpayami"),
    meaning: "I bathe you with the five nectars: milk, curd, ghee, honey and sugar. Then with pure water.",
    why: "Mahadev loves abhishek. When the poison of the ocean burned his throat, the gods cooled him with water. We cool him with love.",
    lok: 0.45, dur: 26,
  },
  {
    id: "vastra", name: "Vastra (cloth)", dev: "वस्त्र", group: "upachara", n: 8, action: "cloth",
    ...sm("वस्त्रं समर्पयामि", "Vastram samarpayami"),
    meaning: "I offer a cloth.",
    why: "After the bath, clothes. We offer a red cloth with love: God needs nothing, but we need to give.",
    lok: 0.48, dur: 5,
  },
  {
    id: "yajnopavita", name: "Yajnopavita (sacred thread)", dev: "यज्ञोपवीत", group: "upachara", n: 9, action: "janeu",
    ...sm("यज्ञोपवीतं समर्पयामि", "Yajnopavitam samarpayami"),
    meaning: "I offer the sacred thread.",
    why: "The janeu is a promise to live by dharma. Offering it, we remember our own promise.",
    lok: 0.51, dur: 5,
  },
  {
    id: "gandha", name: "Gandha (chandan)", dev: "गन्ध", group: "upachara", n: 10, action: "tilak",
    ...sm("गन्धं समर्पयामि", "Gandham samarpayami"),
    meaning: "I offer fragrant sandal paste.",
    why: "Three lines of chandan, the tripundra, with three fingers. Cool chandan for the Lord who holds the fire of the third eye.",
    lok: 0.56, dur: 7,
  },
  {
    id: "pushpa", name: "Pushpa and bilva", dev: "पुष्प · बिल्वपत्र", group: "upachara", n: 11, action: "bilva",
    mantra: "त्रिदलं त्रिगुणाकारं त्रिनेत्रं च त्रियायुधम्। त्रिजन्मपापसंहारं एकबिल्वं शिवार्पणम्॥",
    lat: "Tridalam trigunakaram trinetram cha triyayudham, trijanma-papa-samharam ekabilvam shivarpanam.",
    meaning: "Three leaves for the three gunas, the three eyes, the trident: one bilva leaf to Shiva removes the sins of three lives.",
    why: "Bilva is Shiva's own leaf: three leaves on one stem. Never tulsi for Mahadev, and never a torn leaf. White flowers please him.",
    lok: 0.64, dur: 9,
  },
  {
    id: "dhupa", name: "Dhupa (incense)", dev: "धूप", group: "upachara", n: 12, action: "dhoop", hold: true,
    ...sm("धूपम् आघ्रापयामि", "Dhupam aghrapayami"),
    meaning: "I offer fragrant incense.",
    why: "The smoke rises the way our prayers rise. Wave it slowly, clockwise.",
    lok: 0.72, dur: 7,
  },
  {
    id: "deepa", name: "Deepa (the lamp)", dev: "दीप", group: "upachara", n: 13, action: "deepa", hold: true,
    mantra: "शुभं करोति कल्याणम् आरोग्यं धनसम्पदा। शत्रुबुद्धिविनाशाय दीपज्योतिर्नमोऽस्तु ते॥",
    lat: "Shubham karoti kalyanam, arogyam dhana-sampada, shatru-buddhi-vinashaya, deepa-jyotir namo'stu te.",
    meaning: "Salutations to the lamp's light, which brings goodness, health and plenty, and destroys every thought of enmity.",
    why: "The lamp is knowledge driving away darkness. Pure ghee, a cotton wick, and a steady flame.",
    lok: 0.8, dur: 7,
  },
  {
    id: "naivedya", name: "Naivedya (food)", dev: "नैवेद्य", group: "upachara", n: 14, action: "naivedya",
    ...sm("नैवेद्यं निवेदयामि", "Naivedyam nivedayami"),
    meaning: "I offer this food.",
    why: "Mummy's sheera and fruit. Water is sprinkled round it and it is offered with the five breaths. What he tastes becomes prasad for everyone.",
    lok: 0.85, dur: 8,
  },
  {
    id: "tambula", name: "Tambula and dakshina", dev: "ताम्बूल · दक्षिणा", group: "upachara", n: 15, action: "tambula",
    ...sm("ताम्बूलं दक्षिणां च समर्पयामि", "Tambulam dakshinam cha samarpayami"),
    meaning: "I offer betel leaf, supari and a coin.",
    why: "After a meal, a guest is given paan, and a gift. The coin reminds us: everything we have is his.",
    lok: 0.88, dur: 5,
  },
  {
    id: "nirajana", name: "Nirajana: the aarti", dev: "नीराजन · आरती", group: "upachara", n: 16, action: "aarti", hold: true,
    mantra: "कर्पूरगौरं करुणावतारं संसारसारं भुजगेन्द्रहारम्। सदा वसन्तं हृदयारविन्दे भवं भवानीसहितं नमामि॥",
    lat: "Karpura-gauram karunavataram, samsara-saram bhujagendra-haram, sada vasantam hridayaravinde, bhavam bhavani-sahitam namami.",
    meaning: "White as camphor, compassion itself, the essence of the world, wearing the serpent king: I bow to Shiva and Bhavani, who live always in the lotus of the heart.",
    why: "Four times at his feet, twice at the navel, once at the face, then seven times over his whole form. The camphor burns away and leaves nothing: so should our ego.",
    lok: 1, dur: 22,
  },

  // ------------------------------------------------------------------ closing
  {
    id: "pradakshina", name: "Pradakshina", dev: "प्रदक्षिणा", group: "close", action: "pradakshina",
    mantra: "यानि कानि च पापानि जन्मान्तरकृतानि च। तानि तानि विनश्यन्ति प्रदक्षिण पदे पदे॥",
    lat: "Yani kani cha papani janmantara-kritani cha, tani tani vinashyanti pradakshina pade pade.",
    meaning: "Whatever wrongs were done, in this life or others, fall away with every step around the Lord.",
    why: "For Mahadev we go only half way round and come back: we never step over the jaladhari, where his abhishek flows out.",
    lok: 0.95, dur: 10,
  },
  {
    id: "pushpanjali", name: "Mantra pushpanjali", dev: "मन्त्रपुष्पाञ्जलि", group: "close", action: "pushpanjali",
    ...sm("मन्त्रपुष्पाञ्जलिं समर्पयामि", "Mantra-pushpanjalim samarpayami"),
    meaning: "I offer a handful of flowers with the mantras.",
    why: "Both hands full of flowers, raised to the forehead, then offered all at once: everything we have, with both hands.",
    lok: 0.7, dur: 7,
  },
  {
    id: "kshama", name: "Kshama prarthana", dev: "क्षमा प्रार्थना", group: "close", action: "kshama",
    mantra: "आवाहनं न जानामि न जानामि विसर्जनम्। पूजां चैव न जानामि क्षमस्व परमेश्वर॥",
    lat: "Avahanam na janami, na janami visarjanam, pujam chaiva na janami, kshamasva parameshvara.",
    meaning: "I do not know how to invite you, nor how to bid you farewell, nor how to worship: forgive me, Supreme Lord.",
    why: "At the end we ask forgiveness for anything we did wrong. Bhakti matters more than getting every step right.",
    lok: 0.3, dur: 8,
  },
  {
    id: "blessing", name: "Aashirvad", dev: "आशीर्वाद", group: "close", action: "blessing",
    mantra: "ॐ त्र्यम्बकं यजामहे सुगन्धिं पुष्टिवर्धनम्। उर्वारुकमिव बन्धनान्मृत्योर्मुक्षीय मामृतात्॥",
    lat: "Om tryambakam yajamahe sugandhim pushti-vardhanam, urvarukam-iva bandhanan mrityor mukshiya mamritat.",
    meaning: "We worship the three-eyed Lord, fragrant, who nourishes all: free us from death as a ripe cucumber falls from its vine, and not from immortality.",
    why: "Pandit-ji's tilak and the kalava on your wrist: a raksha sutra, a thread of protection. Keep it on.",
    lok: 0, dur: 16,
  },
];

/** The short puja: the five offerings (Panchopachara) with the essentials around them. */
export const PANCHOPACHARA = ["settle", "achamana", "ganesha", "gandha", "pushpa", "dhupa", "deepa", "naivedya", "nirajana", "kshama", "blessing"];

export type PujaLength = "panch" | "shodash";
export type PujaMode = "guided" | "flow" | "watch";

export function stepsFor(length: PujaLength): PujaStep[] {
  if (length === "shodash") return STEPS;
  return STEPS.filter((s) => PANCHOPACHARA.includes(s.id));
}

/**
 * One common order of the aarti's circles: four at the feet, two at the navel, one at the face, seven over the whole
 * form. Each entry: [height 0 feet .. 1 crown, size of the circle 0..1].
 */
export const AARTI_CIRCLES: [number, number][] = [
  ...Array.from({ length: 4 }, () => [0.12, 0.35] as [number, number]),
  ...Array.from({ length: 2 }, () => [0.45, 0.35] as [number, number]),
  [0.78, 0.3],
  ...Array.from({ length: 7 }, () => [0.5, 1] as [number, number]),
];

/** What is offered to each deity, and what never is (docs/story-plan.md 5.4). */
export const DEITY_RULES = {
  shiva: { offered: ["bilva", "white flowers", "bhasma", "chandan", "water", "milk"], never: ["tulsi", "kumkum on the linga", "haldi on the linga", "ketaki"], halfPradakshina: true },
} as const;
