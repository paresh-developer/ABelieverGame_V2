import { CAST, randomTownsperson, type PersonSpec, type SitIdle } from "../npc/PersonModel";
import type { FacePose } from "../npc/SkinnedBody";
import { businessman, labourer, poorElder, schoolKid, tourist } from "../npc/Folk";
import { rng } from "../core/helpers";

/** One person the model studio can show on their own. */
export interface StudioModel {
  id: string;
  label: string;
  group: "Story" | "Townsfolk" | "Stand-ins";
  /** Where they appear in the game. */
  note: string;
  spec: () => PersonSpec;
  /** Their resting face and seated habit in the game. */
  mood?: Partial<FacePose>;
  sitIdle?: SitIdle;
}

/** A townsperson in the game's own way (random face, build, colours), on a given Blender body. */
function townsfolk(glb: string, seed: number, female: boolean, old: boolean, lower: PersonSpec["lowerStyle"]): () => PersonSpec {
  return () => {
    const R = rng(seed);
    // the game's townsperson maker, re-rolled until the sex and age match the body
    let spec = randomTownsperson(R, old ? 3 : 1);
    for (let k = 0; k < 40 && !!spec.female !== female; k++) spec = randomTownsperson(R, old ? 3 : 1);
    return { ...spec, glb, female, lowerStyle: lower, stoop: old ? 0.06 : 0, name: glb };
  };
}

const F = (seed: number) => rng(seed);

export const MODELS: StudioModel[] = [
  { id: "arjun", label: "Arjun", group: "Story", note: "The player", spec: () => ({ ...CAST.arjun }) },
  { id: "priest", label: "Pandit-ji", group: "Story", note: "At the mandir door", spec: () => ({ ...CAST.priest }) },
  { id: "sadhu", label: "Sadhu Baba", group: "Story", note: "Under the peepal tree", spec: () => ({ ...CAST.sadhu }), sitIdle: "sadhu", mood: { smile: 0.25, lidL: 0.35, lidR: 0.35 } },
  { id: "dadi", label: "Dadi", group: "Story", note: "At the crossing", spec: () => ({ ...CAST.dadi }) },
  { id: "chaiwala", label: "Ramesh Chaiwala", group: "Story", note: "The chai stall", spec: () => ({ ...CAST.chaiwala }) },
  { id: "walletMan", label: CAST.walletMan.name, group: "Story", note: "Drops his wallet", spec: () => ({ ...CAST.walletMan }) },
  { id: "flowerSeller", label: CAST.flowerSeller.name, group: "Story", note: "Sells flowers for the aarti", spec: () => ({ ...CAST.flowerSeller }) },
  { id: "dairyman", label: CAST.dairyman.name, group: "Story", note: "Sells ghee", spec: () => ({ ...CAST.dairyman }) },
  { id: "lady_saree1", label: "Lady in saree", group: "Townsfolk", note: "Walks the sidewalks", spec: townsfolk("lady_saree1", 11, true, false, "saree") },
  { id: "lady_saree2", label: "Older lady in saree", group: "Townsfolk", note: "Walks the sidewalks", spec: townsfolk("lady_saree2", 12, true, true, "saree") },
  { id: "lady_salwar1", label: "Lady in salwar", group: "Townsfolk", note: "Walks the sidewalks", spec: townsfolk("lady_salwar1", 13, true, false, "pants") },
  { id: "lady_salwar2", label: "Older lady in salwar", group: "Townsfolk", note: "Walks the sidewalks", spec: townsfolk("lady_salwar2", 14, true, true, "pants") },
  { id: "student_girl", label: "College girl", group: "Townsfolk", note: "Walks the sidewalks", spec: townsfolk("student_girl", 15, true, false, "pants") },
  { id: "young_man", label: "Young man", group: "Townsfolk", note: "Walks the sidewalks", spec: townsfolk("young_man", 16, false, false, "pants") },
  { id: "biz_tie", label: "Businessman (tie)", group: "Townsfolk", note: "Hurries round the ring road", spec: () => ({ ...businessman(F(17), 0), glb: "biz_tie", name: "biz_tie" }) },
  { id: "biz_bundi", label: "Businessman (bundi)", group: "Townsfolk", note: "Hurries round the ring road", spec: () => ({ ...businessman(F(18), 0), glb: "biz_bundi", name: "biz_bundi" }) },
  { id: "shop_halfshirt", label: "Kantilal-bhai (shop)", group: "Townsfolk", note: "Jay Ambe Kirana counter", spec: () => ({ ...businessman(F(19), 0), glb: "shop_halfshirt", name: "shop_halfshirt", extras: [] }) },
  { id: "shop_kurta", label: "Haridas-bhai (shop)", group: "Townsfolk", note: "Shree Ganesh Sweets counter", spec: () => ({ ...businessman(F(20), 0), glb: "shop_kurta", name: "shop_kurta", extras: [] }) },
  { id: "poor_elder", label: "Poor man", group: "Townsfolk", note: "By the mandir gate", spec: () => ({ ...poorElder(F(21), 0), name: "poor_elder" }), sitIdle: "poor", mood: { smile: -0.2, browIn: -0.45, brow: 0.1, lidL: 0.15, lidR: 0.15 } },
  { id: "labourer", label: "Labourer", group: "Townsfolk", note: "Market street", spec: () => ({ ...labourer(F(24), 0), name: "labourer" }) },
  { id: "school_boy", label: "Schoolboy", group: "Townsfolk", note: "Home from school", spec: () => ({ ...schoolKid(F(22), 0), female: false, hair: "short", extras: ["schoolbag"], glb: "school_boy", name: "school_boy" }) },
  { id: "school_girl", label: "Schoolgirl", group: "Townsfolk", note: "Home from school", spec: () => ({ ...schoolKid(F(22), 0), female: true, hair: "long", extras: ["schoolbag", "plaits"], glb: "school_girl", name: "school_girl" }) },
  { id: "tourist_m", label: "Traveller (Europe, man)", group: "Townsfolk", note: "Sightseeing", spec: () => ({ ...tourist(F(23), 0), female: false, glb: "tourist_m", name: "tourist_m" }) },
  { id: "tourist_f", label: "Traveller (Europe, woman)", group: "Townsfolk", note: "Sightseeing", spec: () => ({ ...tourist(F(23), 0), female: true, glb: "tourist_f", name: "tourist_f" }) },
  { id: "tourist_m2", label: "Traveller (East Asia)", group: "Townsfolk", note: "Sightseeing", spec: () => ({ ...tourist(F(23), 0), female: false, glb: "tourist_m2", name: "tourist_m2" }) },
];
