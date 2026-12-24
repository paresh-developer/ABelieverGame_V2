/**
 * The Hindu calendar date for the sankalpa, worked out on this PC from the date (no internet):
 * tithi and paksha from the angle between the Moon and the Sun, the lunar month (amanta, as in
 * Gujarat: it ends on amavasya) from the Sun's sidereal sign at the new moon that began it, the
 * weekday, and the Vikram Samvat year (Kartikadi: the Gujarati new year begins the day after Diwali).
 *
 * Low-precision formulas (Sun to ~0.01°, Moon to ~0.3°; a tithi is 12°), the Lahiri ayanamsa, and
 * the date taken at about sunrise in India, as panchangs do. Adhik (extra) months are not marked.
 */

const RAD = Math.PI / 180;
const norm = (a: number) => ((a % 360) + 360) % 360;

/** Days since J2000.0 (2000-01-01 12:00 UTC). */
function daysJ2000(d: Date) {
  return d.getTime() / 86400000 - 10957.5;
}

/** The Sun's tropical (apparent) longitude, degrees. */
export function sunLongitude(d: Date) {
  const n = daysJ2000(d);
  const g = norm(357.529 + 0.98560028 * n) * RAD;
  const q = 280.459 + 0.98564736 * n;
  return norm(q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g));
}

/** The Moon's tropical longitude, degrees (the main periodic terms). */
export function moonLongitude(d: Date) {
  const n = daysJ2000(d);
  const L = 218.316 + 13.176396 * n;
  const Mm = norm(134.963 + 13.064993 * n) * RAD;
  const Ms = norm(357.529 + 0.98560028 * n) * RAD;
  const D = norm(297.85 + 12.190749 * n) * RAD;
  const F = norm(93.272 + 13.22935 * n) * RAD;
  return norm(
    L +
      6.289 * Math.sin(Mm) +
      1.274 * Math.sin(2 * D - Mm) +
      0.658 * Math.sin(2 * D) +
      0.214 * Math.sin(2 * Mm) -
      0.186 * Math.sin(Ms) -
      0.114 * Math.sin(2 * F),
  );
}

/** Lahiri ayanamsa, degrees (about 24.2° in 2026). */
export function ayanamsa(d: Date) {
  const years = daysJ2000(d) / 365.25;
  return 23.853 + years * 0.013969;
}

/** Moon minus Sun, 0..360 degrees. */
export function elongation(d: Date) {
  return norm(moonLongitude(d) - sunLongitude(d));
}

export const TITHI = [
  ["Pratipada", "प्रतिपदा"], ["Dwitiya", "द्वितीया"], ["Tritiya", "तृतीया"], ["Chaturthi", "चतुर्थी"], ["Panchami", "पञ्चमी"],
  ["Shashthi", "षष्ठी"], ["Saptami", "सप्तमी"], ["Ashtami", "अष्टमी"], ["Navami", "नवमी"], ["Dashami", "दशमी"],
  ["Ekadashi", "एकादशी"], ["Dwadashi", "द्वादशी"], ["Trayodashi", "त्रयोदशी"], ["Chaturdashi", "चतुर्दशी"],
] as const;
export const PURNIMA = ["Purnima", "पूर्णिमा"] as const;
export const AMAVASYA = ["Amavasya", "अमावस्या"] as const;

/** Lunar months by the Sun's sidereal sign at the new moon that begins them (Mesha → Vaishakha …). */
export const MONTHS = [
  ["Vaishakha", "वैशाख"], ["Jyeshtha", "ज्येष्ठ"], ["Ashadha", "आषाढ"], ["Shravana", "श्रावण"], ["Bhadrapada", "भाद्रपद"],
  ["Ashvin", "आश्विन"], ["Kartika", "कार्तिक"], ["Margashirsha", "मार्गशीर्ष"], ["Pausha", "पौष"], ["Magha", "माघ"],
  ["Phalguna", "फाल्गुन"], ["Chaitra", "चैत्र"],
] as const;

export const VARA = [
  ["Ravivar", "रविवासरे"], ["Somvar", "सोमवासरे"], ["Mangalvar", "मङ्गलवासरे"], ["Budhvar", "बुधवासरे"],
  ["Guruvar", "गुरुवासरे"], ["Shukravar", "शुक्रवासरे"], ["Shanivar", "शनिवासरे"],
] as const;

export interface Panchang {
  /** 1..30 (1–15 shukla, 16–30 krishna; 15 = purnima, 30 = amavasya). */
  tithi: number;
  paksha: "Shukla" | "Krishna";
  pakshaDev: string;
  tithiName: string;
  tithiDev: string;
  month: string;
  monthDev: string;
  vara: string;
  varaDev: string;
  /** Vikram Samvat year (Gujarati reckoning). */
  samvat: number;
}

/** The moment of the new moon before `d` (bisection on the Moon–Sun angle). */
export function previousNewMoon(d: Date): Date {
  let t = d.getTime();
  const day = 86400000;
  // step back until the angle wraps from small to large (a new moon lies between)
  let prev = elongation(new Date(t));
  for (let i = 0; i < 32; i++) {
    const e = elongation(new Date(t - day));
    if (e > prev + 180) break; // crossed 0° going back
    prev = e;
    t -= day;
  }
  let a = t - day;
  let b = t;
  for (let i = 0; i < 30; i++) {
    const m = (a + b) / 2;
    if (elongation(new Date(m)) > 180) a = m;
    else b = m;
  }
  return new Date(b);
}

/** The panchang for a calendar day (taken at sunrise in India, ~06:45 IST = 01:15 UTC). */
export function panchang(date: Date): Panchang {
  const at = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 1, 15));
  const tithi = Math.floor(elongation(at) / 12) + 1;
  const krishna = tithi > 15;
  const k = tithi - (krishna ? 15 : 0);
  const [tn, td] = k === 15 ? (krishna ? AMAVASYA : PURNIMA) : TITHI[k - 1];
  const nm = previousNewMoon(at);
  const sign = Math.floor(norm(sunLongitude(nm) - ayanamsa(nm)) / 30);
  const [mn, md] = MONTHS[sign];
  const [vn, vd] = VARA[at.getUTCDay()];
  // the Gujarati year turns at Kartika shukla pratipada (October or November)
  const newYearDone = date.getMonth() >= 9 && (mn === "Kartika" || mn === "Margashirsha" || mn === "Pausha");
  return {
    tithi,
    paksha: krishna ? "Krishna" : "Shukla",
    pakshaDev: krishna ? "कृष्ण" : "शुक्ल",
    tithiName: tn,
    tithiDev: td,
    month: mn,
    monthDev: md,
    vara: vn,
    varaDev: vd,
    samvat: date.getFullYear() + 56 + (newYearDone ? 1 : 0),
  };
}

const DEV_DIGITS = "०१२३४५६७८९";
export const devNumber = (n: number) => String(n).replace(/\d/g, (c) => DEV_DIGITS[+c]);

/** Who does Arjun's puja: his name and the family's gotra, as the sankalpa says them. */
export const ARJUN = { name: "Arjun", nameDev: "अर्जुन", gotra: "Bharadvaja", gotraDev: "भारद्वाज" } as const;

/** The sankalpa's opening: the time since creation, and the place (the same every day). */
export const SANKALPA_OPEN =
  "ॐ विष्णुर्विष्णुर्विष्णुः। अद्य ब्रह्मणोऽह्नि द्वितीयपरार्धे श्रीश्वेतवाराहकल्पे वैवस्वतमन्वन्तरे अष्टाविंशतितमे कलियुगे कलिप्रथमचरणे " +
  "जम्बूद्वीपे भरतखण्डे भारतवर्षे गुर्जरदेशे रत्नपुरनगरे";

/** "<name>, I": अर्जुनः + अहं is अर्जुनोऽहं (a name ending in -a), शर्मा + अहं is शर्माहं (-ā); any other stays apart. */
const iAm = (n: string) => (/[\u0915-\u0939]$/.test(n) ? `${n}ोऽहं` : n.endsWith("ा") ? `${n}हं` : `${n} अहं`);

/**
 * The sankalpa Pandit-ji speaks, with today's date, Arjun's name and gotra. `parts`: the pieces his voice is recorded
 * in (scripts/voice/make_voices.py records every year, month, paksha, tithi and day), said one after another.
 */
export function sankalpa(p: Panchang, opts: { name: string; nameDev: string; gotra: string; gotraDev: string; full: boolean }) {
  const kind = opts.full ? "षोडशोपचार" : "पञ्चोपचार";
  const parts = [
    SANKALPA_OPEN,
    `विक्रमसंवत् ${devNumber(p.samvat)}`,
    `${p.monthDev}मासे ${p.pakshaDev}पक्षे`,
    `${p.tithiDev}तिथौ`,
    p.varaDev,
    `${opts.gotraDev}गोत्रः ${iAm(opts.nameDev)} श्रीरत्नेश्वरमहादेवप्रीत्यर्थं ${kind}पूजनं करिष्ये॥`,
  ];
  const mantra = parts.join(" ");
  const lat =
    `Om Vishnur Vishnur Vishnuh. Today, in Jambudvipa, Bharatavarsha, the land of Gujarat, in the town of Ratnapur, ` +
    `Vikram Samvat ${p.samvat}, ${p.month} month, ${p.paksha} paksha, ${p.tithiName}, ${p.vara}: ` +
    `I, ${opts.name} of the ${opts.gotra} gotra, will perform the ${opts.full ? "sixteen-offering" : "five-offering"} puja for the joy of Shri Ratneshwar Mahadev.`;
  return { mantra, lat, parts, meaning: `Today is ${p.month} ${p.paksha} ${p.tithiName}, ${p.vara}, Vikram Samvat ${p.samvat}.` };
}
