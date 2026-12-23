import type { PersonSpec } from "./PersonModel";
import { skinTone } from "./PersonModel";

/**
 * Who's who on Ratnapur's streets, beyond the townsfolk: schoolchildren on their way home,
 * businessmen between appointments, labourers and the poor, and foreign travellers passing
 * through on their way to Agra or the temples of Bengaluru. Each has a look and something to say.
 */
export type Role = "towns" | "elder" | "kid" | "business" | "labourer" | "poor" | "tourist" | "shopkeeper" | "villager";

type R = () => number;
const pick = <T,>(R: R, a: T[]) => a[Math.floor(R() * a.length)];
const vary = (R: R, amt: number) => 1 + (R() * 2 - 1) * amt;
const face = (R: R) => ({
  w: vary(R, 0.08), jaw: vary(R, 0.12), chin: vary(R, 0.2), nose: vary(R, 0.18), noseTip: vary(R, 0.2), eye: vary(R, 0.12),
  eyeGap: vary(R, 0.08), brow: vary(R, 0.3), ear: vary(R, 0.15), cheek: vary(R, 0.18), lip: vary(R, 0.15), neck: 1,
});
const indianSkin = (R: R) => skinTone(Math.min(1, Math.max(0, (R() + R() + R()) / 3 + (R() - 0.5) * 0.3)), R() - 0.5);
const black = (R: R) => pick(R, ["#141210", "#1c1612", "#231a14"]);

/** School uniform: white shirt, navy (or grey / khaki) below, school bag; girls in plaits with red ribbons. */
export function schoolKid(R: R, i: number): PersonSpec {
  const girl = R() > 0.5;
  const below = pick(R, ["#1b2a4a", "#1b2a4a", "#4d5656", "#8a7550"]);
  const bag = pick(R, ["#1f618d", "#c0392b", "#7d3c98", "#117a65", "#d35400"]);
  const age = R();
  const base: PersonSpec = {
    name: `Kid${i}`,
    glb: girl ? "school_girl" : "school_boy", // Blender bodies in uniform, with their school bags
    skin: indianSkin(R),
    top: "#f4f6f6",
    face: { ...face(R), eye: vary(R, 0.08) * 1.08 },
    build: 0.8 + R() * 0.08,
    lower: below,
    lowerStyle: "pants",
    hair: girl ? "long" : "short",
    hairColour: black(R),
    female: girl,
    topLength: girl ? 0.28 : 0,
    height: 1.12 + age * 0.34,
    accent: bag,
    extras: girl ? ["schoolbag", "plaits"] : R() > 0.5 ? ["schoolbag", "tie"] : ["schoolbag"],
  };
  if (girl) base.extras!.push("bindi");
  return base;
}

/** A businessman: pressed shirt, dark trousers, often a tie, always the briefcase. */
export function businessman(R: R, i: number): PersonSpec {
  const ex: NonNullable<PersonSpec["extras"]> = ["briefcase"];
  if (R() > 0.35) ex.push("tie");
  if (R() > 0.6) ex.push("glasses");
  if (R() > 0.7) ex.push("tilak");
  const b = R();
  return {
    name: `Business${i}`,
    skin: indianSkin(R),
    top: pick(R, ["#d6eaf8", "#f4f6f6", "#fadbd8", "#e8daef", "#d5dbdb"]),
    face: face(R),
    build: 0.98 + R() * 0.16,
    belly: R() > 0.5 ? 0.25 + R() * 0.3 : 0,
    lower: pick(R, ["#1b2631", "#212f3d", "#2c3e50", "#4d5656"]),
    lowerStyle: "pants",
    hair: R() > 0.85 ? "bald" : "short",
    hairColour: R() > 0.75 ? "#6e6a65" : black(R),
    beard: b > 0.45 ? "#16120f" : undefined,
    beardStyle: b > 0.7 ? "moustache" : "stubble",
    height: 1.64 + R() * 0.16,
    accent: pick(R, ["#7b241c", "#1a5276", "#4a235a", "#0e6251"]),
    extras: ex,
  };
}

/** A daily-wage labourer: faded vest or shirt, dhoti or old trousers, gamcha, a sack on the shoulder. */
export function labourer(R: R, i: number): PersonSpec {
  const dhoti = R() > 0.45;
  return {
    name: `Labourer${i}`,
    glb: "labourer",
    skin: skinTone(0.55 + R() * 0.45, R() - 0.5),
    top: pick(R, ["#a9a18f", "#8d8370", "#b8a88a", "#7f8c8d", "#9c8f78"]),
    face: face(R),
    build: 0.82 + R() * 0.08,
    lower: dhoti ? pick(R, ["#d8cfb8", "#c9bfa5"]) : pick(R, ["#5d5547", "#6e6656"]),
    lowerStyle: dhoti ? "dhoti" : "pants",
    hair: "short",
    hairColour: R() > 0.7 ? "#7a746c" : black(R),
    beard: R() > 0.3 ? "#1e1a17" : undefined,
    beardStyle: "stubble",
    height: 1.58 + R() * 0.14,
    accent: pick(R, ["#a04000", "#7b241c", "#b9770e"]),
    extras: R() > 0.4 ? ["gamcha", "sack"] : ["gamcha"],
  };
}

/** An old man who sits by the mandir gate with a steel bowl. */
export function poorElder(R: R, i: number): PersonSpec {
  return {
    name: `Poor${i}`,
    glb: "poor_elder",
    skin: skinTone(0.65 + R() * 0.3, R() - 0.5),
    top: "#9c9282",
    face: face(R),
    build: 0.8,
    lower: "#cfc6ae",
    lowerStyle: "dhoti",
    hair: "short",
    hairColour: "#b8b3ab",
    beard: "#c9c5bd",
    beardStyle: "full",
    height: 1.6,
    stoop: 0.1,
    accent: "#7b5e3b",
    extras: ["gamcha", "tilak"],
  };
}

/** An old man in from his village for the market, resting on his heels (ukdu) by the chai stall with a bidi. */
export function villageElder(R: R, i: number): PersonSpec {
  return {
    name: `Villager${i}`,
    // the old man's body (white beard, dhoti, gamcha): already loaded for the man by the mandir gate, so he costs
    // phones nothing more; he sits far from there, by the chai stall
    glb: "poor_elder",
    skin: skinTone(0.7 + R() * 0.25, R() - 0.5),
    top: "#d8d2c2",
    face: face(R),
    build: 0.8,
    lower: "#d8cfb8",
    lowerStyle: "dhoti",
    hair: "short",
    hairColour: "#b8b3ab",
    beard: "#c9c5bd",
    beardStyle: "stubble",
    height: 1.6,
    stoop: 0.08,
    accent: "#a04000",
    extras: ["gamcha"],
  };
}

/** Foreign travellers: sun hats, backpacks, cameras, shorts or cargo trousers. */
export function tourist(R: R, i: number): PersonSpec {
  const fem = R() > 0.5 || i % 3 === 0; // every third at least: the town's seed drew only men
  // from all over: northern Europe, the Mediterranean, East Asia, Africa
  const skin = pick(R, ["#f1d3bf", "#ecc6a8", "#e8c4a0", "#d9a77f", "#e9c9a0", "#6b4a35"]);
  const hairColour = skin === "#6b4a35" ? "#141210" : skin === "#e9c9a0" ? "#141210" : pick(R, ["#d9b46a", "#a8743a", "#6b4423", "#c46a2f", "#2b1d14"]);
  const ex: NonNullable<PersonSpec["extras"]> = ["backpack"];
  if (R() > 0.35) ex.push("sunhat");
  else ex.push("cap");
  if (R() > 0.45) ex.push("camera");
  if (R() > 0.6) ex.push("glasses");
  return {
    name: `Tourist${i}`,
    // Blender bodies: a European man (sun hat) and woman, a young man from East Asia (camera)
    glb: fem ? "tourist_f" : i % 2 ? "tourist_m2" : "tourist_m",
    skin,
    top: pick(R, ["#f5b041", "#5dade2", "#ec7063", "#f4f6f6", "#58d68d", "#af7ac5"]),
    face: { ...face(R), nose: vary(R, 0.1) * 1.08, noseTip: vary(R, 0.12) * 0.95 },
    build: 0.92 + R() * 0.18,
    lower: pick(R, ["#c2a878", "#8a7f6a", "#2e4053", "#d0c4a8"]),
    lowerStyle: R() > 0.4 ? "shorts" : "pants",
    hair: fem ? "long" : R() > 0.85 ? "bald" : "short",
    hairColour,
    beard: !fem && R() > 0.6 ? hairColour : undefined,
    beardStyle: "stubble",
    female: fem,
    height: (fem ? 1.6 : 1.72) + R() * 0.16,
    accent: pick(R, ["#e8dcc0", "#f0e6d2", "#c0392b", "#1a5276"]),
    extras: ex,
  };
}

// ------------------------------------------------------------------ conversation

export interface TalkOption {
  label: string;
  hint?: string;
  /** What they say back. */
  reply: string;
  /** Costs this much money. */
  cost?: number;
  /** Deed recorded in the karma ledger. */
  deed?: string;
}

export interface Talk {
  lines: string[];
  options: TalkOption[];
}

const any = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/** What someone says when Arjun stops to talk, by who they are. */
export function talkFor(role: Role, female: boolean, flavour = Math.random()): Talk {
  switch (role) {
    case "kid":
      return {
        lines: [
          any([
            "Namaste bhaiya! School chhoot gayi, ab ghar ja rahe hain.",
            "Bhaiya, kal hamari Ganit ki pariksha hai… dua karna!",
            "Aaj school bus late thi, isliye paidal aa gaye. Chowpatty se hokar!",
            "Bhaiya, sham ko chowpatty pe cricket match hai. Aaoge?",
          ]),
        ],
        options: [
          { label: "Padhai mein mann lagao, aur mummy-papa ki baat maanna", reply: "Ji bhaiya! Pakka.", deed: "encourage_kids" },
          { label: "Cross the road carefully, okay?", reply: "Haan bhaiya, zebra crossing se hi jaate hain!" },
          { label: "Bye!", reply: "Bye bhaiya! Jai Shri Krishna!" },
        ],
      };
    case "business":
      return {
        lines: [
          any([
            "Haan haan… consignment kal subah Surat pahunch jayega. …Arre sorry beta, phone pe tha. Bolo?",
            "Kem cho, yuvan? Dhandha mein ek hi mantra hai: imaandari. Baaki sab Bhagwan ke haath.",
            "Aaj market upar gaya! Mahadev ki kripa hai. Sandhya aarti mein prasad chadhaunga.",
          ]),
        ],
        options: [
          { label: "Any advice for a student, sir?", reply: "Padhai poori karo, aur jo bhi karo, poore mann se. Laxmi apne aap aati hai." },
          { label: "Jai Shri Krishna, sir", reply: "Jai Shri Krishna! Khush raho." },
        ],
      };
    case "shopkeeper":
      return {
        lines: [
          any([
            "Aavo aavo! Kem cho? Shu joie che? Sab taaza hai, aaj hi aaya.",
            "Padharo! Ghar ka saman, pooja ka saman, sab milega. Bolo beta?",
            "Arre Arjun! Papa ko kehna, unka udhaar ka khata maine likh liya hai. Ha ha!",
            "Bhaav? Beta, Mahadev ki saugandh, poore bazaar mein isse sasta nahi milega.",
          ]),
        ],
        options: [
          { label: "Kaka, aap sach mein bade imaandar ho", reply: "Imaandari hi toh poonji hai, beta. Teen pidhi se yahi dukaan, yahi naam." },
          { label: "Buy a packet of mishri for the temple", hint: "₹10", cost: 10, reply: "Lo beta, Mahadev ko chadhana. Prasad mujhe bhi dena, haan!" },
          { label: "Jai Shri Krishna, kaka", reply: "Jai Shri Krishna! Aavjo." },
        ],
      };
    case "labourer":
      return {
        lines: [
          any([
            "Ram Ram bhai. Mandi se maal utaar ke aa raha hoon. Kamar toot gayi aaj.",
            "Din bhar ki mazdoori, teen sau rupaye. Bachchon ki school fees bharni hai.",
            "Gaon mein barish nahi hui, isliye shehar aaye hain kaam dhoondhne.",
          ]),
        ],
        options: [
          { label: "Offer him water and ₹20 for tea", hint: "₹20", cost: 20, reply: "Bhagwan aapka bhala kare, bhai. Bahut meherbani.", deed: "help_labourer" },
          { label: "Ram Ram, kaka", reply: "Ram Ram, beta." },
        ],
      };
    case "poor":
      return {
        lines: ["Babu… do din se kuch khaya nahi. Jo ban sake, de do. Bhagwan bhala karega."],
        options: [
          { label: "Give ₹10", hint: "₹10", cost: 10, reply: "Jeete raho beta. Mahadev tumhari har manokamna poori karein.", deed: "daan_poor" },
          { label: "Buy him a plate of food from the stall", hint: "₹30", cost: 30, reply: "Garam khana… beta, tumne aaj ek bhookhe ko bhojan diya.", deed: "anna_daan" },
          { label: "Walk on", reply: "…" },
        ],
      };
    case "tourist":
      return flavour < 0.5
        ? {
            lines: [
              "Namaste! Is this the Ratneshwar Mahadev temple? It's beautiful!",
              "We're taking the night train to Agra, to see the Taj Mahal at sunrise. Which way is the bus stand?",
            ],
            options: [
              { label: "Walk them to the bus stop and wish them a good journey", reply: "Thank you so much! Aabhar! India is so kind.", deed: "atithi_devo" },
              { label: "Teach them to say 'Aabhar' (thank you in Gujarati)", reply: "Aa-bhaar! …Aabhar! Did I say it right?" },
              { label: "Tell them to take off their shoes before the mandir", reply: "Oh, of course! Thank you for telling us.", deed: "guide_guest" },
            ],
          }
        : {
            lines: [
              "Hello! Namaste! We've come from Mumbai, and next we're going to Bengaluru.",
              "Everyone says we must see the ISKCON temple and the Bull Temple there. Have you been?",
            ],
            options: [
              { label: "Tell them about Nandi, and the Basavanagudi groundnut fair", reply: "A groundnut fair at a temple? We have to see that!", deed: "atithi_devo" },
              { label: "Invite them to tonight's Sandhya Aarti here", reply: "An aarti? With bells and lamps? We'd love to come!", deed: "guide_guest" },
              { label: "Bye, have a safe trip!", reply: "Bye! Dhanyavaad!" },
            ],
          };
    case "villager":
      return {
        lines: [
          any([
            "Ram Ram, beta. Gaon se mandi aaya tha, bas zara saans le raha hoon.",
            "Is saal kapas achhi hui hai, Mahadev ki daya se. Ab daam bhi achha mile toh baat bane.",
            "Hamare gaon mein abhi bhi chaupal pe baithte hain. Shehar mein sab bhaag rahe hain, beta.",
          ]),
        ],
        options: [
          { label: "Touch his feet", reply: "Jeete raho, beta. Khush raho.", deed: "elder_feet" },
          { label: "Kaka, the bidi is bad for your chest…", reply: "Haan beta, sab yahi kehte hain. Pachaas saal ki aadat hai… kal se kam karunga. Pakka.", },
          { label: "Ram Ram, kaka", reply: "Ram Ram, beta." },
        ],
      };
    case "elder":
      return {
        lines: [
          any([
            female ? "Jeeti raho beta… arre, tum toh Sharma-ji ke bete ho na?" : "Jeete raho beta. Aaj kal ke bachche bade nahi, smart ho gaye hain!",
            "Hamare zamane mein yahan sirf khet the, aur mandir. Mandir aaj bhi waisa hi hai.",
            "Beta, mata-pita ki seva sabse badi pooja hai. Yaad rakhna.",
          ]),
        ],
        options: [
          { label: "Touch their feet", reply: "Sada sukhi raho, beta!", deed: "elder_feet" },
          { label: "Ji, Jai Shri Krishna", reply: "Jai Shri Krishna." },
        ],
      };
    default:
      return {
        lines: [
          any(
            female
              ? [
                  "Kem cho? Sandhya aarti mein aavjo, aaje Pandit-ji khud gaavanna che.",
                  "Sabzi kitni mehngi ho gayi hai… tamatar toh sone ke bhav!",
                  "Dariya ni hawa aaje kevi saras che, nai?",
                  "Mere bete ki shaadi hai agle mahine. Aana zaroor!",
                ]
              : [
                  "Kem cho, Arjun? Majama?",
                  "Ramesh bhai ki chai pi ke dekho, poore Ratnapur mein aisi chai nahi milegi.",
                  "Aaj India ka match hai, sham ko jaldi ghar jaana hai!",
                  "Chowpatty pe aaj bhel-puri wala aaya hai. Jaroor khana!",
                  "Traffic dekho… pehle yahan sirf cycle chalti thi.",
                ],
          ),
        ],
        options: [
          { label: "Jai Shri Krishna!", reply: "Jai Shri Krishna! Aavjo." },
          { label: "Majama! Aavjo", reply: "Aavjo, aavjo!" },
        ],
      };
  }
}
