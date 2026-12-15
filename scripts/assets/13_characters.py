"""
Realistic Indian characters for "A Believer", built with MPFB (MakeHuman) in Blender, fully local.

Run one character per Blender process (keeps memory low and every run clean):
  blender-launcher.exe --background --factory-startup --python scripts/run.py -- scripts/assets/13_characters.py arjun
Characters: arjun, pandit, sadhu, dadi

Outputs (review gate: nothing is rigged for the game or exported until these are approved):
  renders/characters/<id>_face.png, <id>_three_quarter.png, <id>_front.png, <id>_sheet.png
  blend/characters/<id>.blend

Look decisions (why the old priest render looked European):
  * Skin: MPFB only ships "light" (asian) and "dark" (african) skin textures. Multiplying an orange
    tint over the light one gave flat, sunburnt skin. Here both textures are blended per character
    (wheatish -> deep brown), so pores, lips and shading keep natural melanin-rich variation.
  * Face: macro mix plus face targets (fuller lips, softer nose tip with wider alae, larger almond
    eyes, lower and thicker brows, rounder cheeks), with near-black hair and dark-brown irises.
  * Clothes are made from the body itself (MakeHuman's helper-tights / helper-skirt geometry and
    bone-weight regions), so they carry the game_engine rig weights and deform with it later.
"""
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from mpfb_boot import boot, MPFB_USER_HOME  # noqa: E402

boot()
from bl_ext.blender_org.mpfb.services.humanservice import HumanService  # noqa: E402

PROJECT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RENDER_DIR = os.path.join(PROJECT, "renders", "characters")
BLEND_DIR = os.path.join(PROJECT, "blend", "characters")
os.makedirs(RENDER_DIR, exist_ok=True)
os.makedirs(BLEND_DIR, exist_ok=True)
SKINS = os.path.join(MPFB_USER_HOME, "data", "skins")

FACE_INDIAN = [
    ("nose-flaring-incr", 0.35), ("nose-point-width-incr", 0.3), ("nose-volume-incr", 0.15),
    ("nose-hump-decr", 0.15), ("nose-point-up", 0.1),
    ("mouth-lowerlip-volume-incr", 0.35), ("mouth-upperlip-volume-incr", 0.25), ("mouth-scale-horiz-incr", 0.1),
    ("l-eye-scale-incr", 0.15), ("r-eye-scale-incr", 0.15),
    ("l-eye-height2-incr", 0.2), ("r-eye-height2-incr", 0.2),
    ("l-eye-corner1-down", 0.15), ("r-eye-corner1-down", 0.15),
    ("eyebrows-trans-down", 0.25),
    ("l-cheek-volume-incr", 0.2), ("r-cheek-volume-incr", 0.2),
    ("chin-prominent-decr", 0.2), ("chin-width-incr", 0.15), ("head-round", 0.2),
]

# --------------------------------------------------------------------------- cast
CAST = {
    "arjun": dict(
        title="Arjun (player, 22)", gender=1.0, age=0.47, muscle=0.56, weight=0.45, height=0.52,
        race=dict(caucasian=0.45, asian=0.2, african=0.35), age_skin="young", dark=0.5, warm=0.0,  # fair Indian (the user, 2026-12-15)
        hair="short02.mhclo", hair_col=("black",), brows="eyebrow001.mhclo",
        extra_targets=[("chin-jaw-drop-incr", 0.1)],
        facial_hair="short", outfit="casual", shirt=(0.32, 0.07, 0.04), pants=(0.06, 0.06, 0.07), kalava=True, shoes="shoes02.mhclo",
    ),
    "pandit": dict(
        title="Pandit-ji (priest, ~55)", gender=1.0, age=0.74, muscle=0.4, weight=0.64, height=0.42,
        race=dict(caucasian=0.4, asian=0.2, african=0.4), age_skin="middleage", dark=0.74, warm=0.0,
        hair="", brows="eyebrow001.mhclo", brow_grey=0.35,
        extra_targets=[("head-fat-incr", 0.25)],
        facial_hair="none", outfit="priest", shaved=True, shikha=True, tripundra=True, mala=True, janeu=True,
    ),
    "sadhu": dict(
        title="Sadhu Baba (~72)", gender=1.0, age=0.9, muscle=0.3, weight=0.32, height=0.45,
        race=dict(caucasian=0.35, asian=0.15, african=0.5), age_skin="old", dark=0.9, warm=0.0,
        hair="long01.mhclo", hair_col=("grey", 0.55), brows="eyebrow001.mhclo", brow_grey=0.8,
        extra_targets=[("l-cheek-volume-decr", 0.4), ("r-cheek-volume-decr", 0.4)],
        facial_hair="long", beard_grey=0.85, outfit="sadhu", tripundra=True, ash=True, mala=True,
    ),
    "dadi": dict(
        title="Dadi (~75)", gender=0.0, age=0.92, muscle=0.3, weight=0.58, height=0.28,
        race=dict(caucasian=0.4, asian=0.2, african=0.4), age_skin="old", dark=0.64, warm=0.01,
        hair="", hair_cap=True, brows="eyebrow010.mhclo", brow_grey=0.7,
        extra_targets=[], cupsize=0.45, firmness=0.25,
        facial_hair="none", outfit="saree", saree=(0.16, 0.008, 0.018), bindi=True, glasses=True,
    ),
    # ---- townsfolk of the mission
    "mehta": dict(
        title="Mehta-bhai (dropped wallet, ~40)", gender=1.0, age=0.6, muscle=0.45, weight=0.66, height=0.5,
        race=dict(caucasian=0.4, asian=0.2, african=0.4), age_skin="middleage", dark=0.66, warm=0.01,
        hair="short01.mhclo", hair_col=("black",), brows="eyebrow003.mhclo",
        extra_targets=[("head-fat-incr", 0.2)],
        facial_hair="short", outfit="shirt_pants", shirt=(0.36, 0.52, 0.72), pants=(0.03, 0.04, 0.06),
        shoes="shoes03.mhclo", glasses=True, tilak=True,
    ),
    "ramesh": dict(
        title="Ramesh (chaiwala, ~35)", gender=1.0, age=0.55, muscle=0.5, weight=0.38, height=0.46,
        race=dict(caucasian=0.35, asian=0.15, african=0.5), age_skin="middleage", dark=0.82, warm=0.0,
        hair="short04.mhclo", hair_col=("black",), brows="eyebrow001.mhclo",
        extra_targets=[], facial_hair="short", outfit="vest_pants", vest=(0.78, 0.78, 0.74),
        pants=(0.22, 0.23, 0.24), gamcha=(0.55, 0.04, 0.03), shoes="shoes02.mhclo",
    ),
    "kamla": dict(
        title="Kamla-ben (flower seller, ~45)", gender=0.0, age=0.64, muscle=0.35, weight=0.5, height=0.32,
        race=dict(caucasian=0.35, asian=0.15, african=0.5), age_skin="middleage", dark=0.82, warm=0.0,
        # her pallu covers her head (ghoonghat): close black hair parted in the middle shows under it (a ponytail
        # under the cloth pushed it into a lumpy shell standing off the head, or poked through it)
        hair="", hair_cap=True, cap_col=(0.05, 0.04, 0.035), brows="eyebrow010.mhclo",
        extra_targets=[], cupsize=0.5, firmness=0.4,
        # neutral proportions: the female-young proportion target's path is too long for Windows
        # under the Store build of Blender (MAX_PATH), so it must not be loaded
        proportions=0.5,
        facial_hair="none", outfit="saree", saree=(0.085, 0.012, 0.1), blouse=(0.6, 0.38, 0.015), bindi=True,
    ),
    "gopal": dict(
        title="Gopal-bhai (dairyman, ~42)", gender=1.0, age=0.62, muscle=0.6, weight=0.7, height=0.55,
        race=dict(caucasian=0.4, asian=0.2, african=0.4), age_skin="middleage", dark=0.72, warm=0.01,
        hair="short02.mhclo", hair_col=("black",), brows="eyebrow001.mhclo",
        extra_targets=[], facial_hair="short", outfit="kurta_pyjama", kurta=(0.8, 0.8, 0.76),
        pants=(0.82, 0.82, 0.79), shoes="shoes02.mhclo", tilak=True,
    ),
    # ---- the crowd of Ratnapur: each a person of their own (face_seed draws a distinct face)
    "lady_saree1": dict(
        title="Young wife in a green saree (~26)", gender=0.0, age=0.52, muscle=0.35, weight=0.42, height=0.38,
        race=dict(caucasian=0.45, asian=0.2, african=0.35), age_skin="young", dark=0.6, warm=0.01, proportions=0.5,
        hair="braid01.mhclo", hair_col=("black",), brows="eyebrow012.mhclo", extra_targets=[], face_seed=101,
        cupsize=0.5, firmness=0.5, facial_hair="none", outfit="saree", saree=(0.03, 0.26, 0.1), border=(0.7, 0.05, 0.05),
        blouse=(0.5, 0.03, 0.05), ghoonghat=False, bindi=True,
    ),
    "lady_saree2": dict(
        title="Mother in a maroon saree (~42)", gender=0.0, age=0.63, muscle=0.3, weight=0.68, height=0.3,
        race=dict(caucasian=0.35, asian=0.15, african=0.5), age_skin="middleage", dark=0.78, warm=0.0, proportions=0.5,
        hair="ponytail01.mhclo", hair_col=("black",), brows="eyebrow006.mhclo", extra_targets=[], face_seed=102,
        cupsize=0.55, firmness=0.35, facial_hair="none", outfit="saree", saree=(0.32, 0.02, 0.04), border=(0.8, 0.6, 0.15),
        blouse=(0.05, 0.25, 0.1), ghoonghat=False, bindi=True,
    ),
    "lady_salwar1": dict(
        title="Young woman in salwar-kameez (~24)", gender=0.0, age=0.5, muscle=0.35, weight=0.38, height=0.45,
        race=dict(caucasian=0.45, asian=0.2, african=0.35), age_skin="young", dark=0.64, warm=0.01, proportions=0.5,
        hair="long01.mhclo", hair_col=("black",), brows="eyebrow011.mhclo", extra_targets=[], face_seed=103,
        cupsize=0.45, firmness=0.5, facial_hair="none", outfit="salwar", kameez=(0.75, 0.25, 0.38), kameez_border=(0.85, 0.7, 0.3),
        salwar=(0.85, 0.82, 0.76), dupatta=(0.85, 0.65, 0.15), bindi=True,
    ),
    "lady_salwar2": dict(
        title="Teacher in salwar-kameez (~50)", gender=0.0, age=0.7, muscle=0.3, weight=0.6, height=0.36,
        race=dict(caucasian=0.4, asian=0.2, african=0.4), age_skin="middleage", dark=0.68, warm=0.01, proportions=0.5,
        hair="bob02.mhclo", hair_col=("black",), brows="eyebrow004.mhclo", extra_targets=[], face_seed=104,
        cupsize=0.5, firmness=0.35, facial_hair="none", outfit="salwar", kameez=(0.12, 0.22, 0.45),
        salwar=(0.12, 0.22, 0.45), dupatta=(0.9, 0.88, 0.82), bindi=True, glasses=True,
    ),
    "student_girl": dict(
        title="College student in kurti and jeans (~20)", gender=0.0, age=0.44, muscle=0.4, weight=0.35, height=0.5,
        race=dict(caucasian=0.4, asian=0.25, african=0.35), age_skin="young", dark=0.7, warm=0.02, proportions=0.5,
        hair="ponytail01.mhclo", hair_col=("black",), brows="eyebrow009.mhclo", extra_targets=[], face_seed=105,
        cupsize=0.4, firmness=0.55, facial_hair="none", outfit="kurti_jeans", kameez=(0.9, 0.7, 0.1), shoes="shoes04.mhclo",
    ),
    "biz_tie": dict(
        title="Businessman with a tie (~40)", gender=1.0, age=0.62, muscle=0.45, weight=0.62, height=0.55,
        race=dict(caucasian=0.45, asian=0.2, african=0.35), age_skin="middleage", dark=0.6, warm=0.01,
        hair="short02.mhclo", hair_col=("black",), brows="eyebrow002.mhclo", extra_targets=[], face_seed=201,
        facial_hair="moustache", outfit="shirt_pants", shirt=(0.88, 0.9, 0.92), pants=(0.14, 0.15, 0.17), tie=(0.4, 0.04, 0.06),
        shoes="shoes01.mhclo",
    ),
    "biz_bundi": dict(
        title="Trader in kurta and Nehru jacket (~55)", gender=1.0, age=0.73, muscle=0.4, weight=0.72, height=0.48,
        race=dict(caucasian=0.4, asian=0.2, african=0.4), age_skin="old", dark=0.7, warm=0.0,
        hair="short01.mhclo", hair_col=("grey", 0.35), brows="eyebrow005.mhclo", brow_grey=0.4, extra_targets=[], face_seed=202,
        facial_hair="short", beard_grey=0.6, outfit="kurta_jacket", kurta=(0.85, 0.82, 0.72), pants=(0.85, 0.83, 0.78),
        jacket=(0.025, 0.035, 0.085), shoes="shoes02.mhclo", glasses=True, tilak=True,
    ),
    "shop_halfshirt": dict(
        title="Kirana shopkeeper (~58)", gender=1.0, age=0.76, muscle=0.35, weight=0.85, height=0.4,
        race=dict(caucasian=0.35, asian=0.15, african=0.5), age_skin="old", dark=0.74, warm=0.0,
        hair="short04.mhclo", hair_col=("grey", 0.5), brows="eyebrow007.mhclo", brow_grey=0.5, extra_targets=[], face_seed=301,
        facial_hair="moustache", beard_grey=0.7, outfit="shirt_pants", shirt=(0.55, 0.68, 0.78), sleeve=0.45,
        pants=(0.25, 0.22, 0.2), shoes="shoes02.mhclo", tilak=True,
    ),
    "shop_kurta": dict(
        title="Cloth merchant in kurta-pyjama (~45)", gender=1.0, age=0.66, muscle=0.5, weight=0.75, height=0.5,
        race=dict(caucasian=0.4, asian=0.15, african=0.45), age_skin="middleage", dark=0.7, warm=0.01,
        hair="short02.mhclo", hair_col=("black",), brows="eyebrow008.mhclo", extra_targets=[], face_seed=302,
        facial_hair="full", outfit="kurta_pyjama", kurta=(0.92, 0.85, 0.55), pants=(0.92, 0.9, 0.85), shoes="shoes02.mhclo",
    ),
    "young_man": dict(
        title="Young man in shirt and jeans (~27)", gender=1.0, age=0.53, muscle=0.6, weight=0.45, height=0.6,
        race=dict(caucasian=0.4, asian=0.25, african=0.35), age_skin="young", dark=0.68, warm=0.01,
        hair="short04.mhclo", hair_col=("black",), brows="eyebrow003.mhclo", extra_targets=[], face_seed=401,
        facial_hair="short", outfit="shirt_jeans", shirt=(0.15, 0.4, 0.3), shoes="shoes05.mhclo",
    ),
    # ---- the rest of Ratnapur's street life (built in code until 2026-12-15): the old man at the
    # mandir gate, a daily-wage labourer, children home from school and foreign travellers
    "poor_elder": dict(
        title="Old man at the mandir gate (~75)", gender=1.0, age=0.88, muscle=0.25, weight=0.3, height=0.4,
        race=dict(caucasian=0.35, asian=0.15, african=0.5), age_skin="old", dark=0.8, warm=0.0,
        hair="short01.mhclo", hair_col=("grey", 1.6), brows="eyebrow005.mhclo", brow_grey=0.85, extra_targets=[],
        face_seed=501, facial_hair="short", beard_grey=0.9, beard_col=(0.2, 0.19, 0.18), outfit="vest_dhoti", top="kurta", vest=(0.42, 0.38, 0.3),
        dhoti=(0.5, 0.46, 0.38), dhoti_border=(0.3, 0.25, 0.18), dhoti_length=0.16, tilak=True,
    ),
    "labourer": dict(
        title="Daily-wage labourer (~38)", gender=1.0, age=0.6, muscle=0.8, weight=0.38, height=0.45,
        race=dict(caucasian=0.3, asian=0.15, african=0.55), age_skin="middleage", dark=0.86, warm=0.0,
        hair="short02.mhclo", hair_col=("black",), brows="eyebrow001.mhclo", extra_targets=[], face_seed=502,
        facial_hair="short", outfit="vest_dhoti", top="shirt", vest=(0.2, 0.26, 0.3), dhoti=(0.55, 0.5, 0.4),
        dhoti_border=(0.45, 0.1, 0.05), dhoti_length=0.24,
    ),
    "school_boy": dict(
        title="Schoolboy in uniform (~12)", gender=1.0, age=0.2, muscle=0.4, weight=0.42, height=0.45,
        race=dict(caucasian=0.4, asian=0.2, african=0.4), age_skin="young", dark=0.62, warm=0.01, proportions=0.5,
        hair="short02.mhclo", hair_col=("black",), brows="eyebrow001.mhclo", extra_targets=[], face_seed=601,
        facial_hair="none", outfit="shirt_pants", shirt=(0.9, 0.91, 0.92), sleeve=0.45, pants=(0.02, 0.03, 0.085),
        tie=(0.02, 0.03, 0.085), shoes="shoes01.mhclo", bag=(0.75, 0.12, 0.08),
    ),
    "school_girl": dict(
        title="Schoolgirl in uniform (~12)", gender=0.0, age=0.2, muscle=0.35, weight=0.4, height=0.45,
        race=dict(caucasian=0.4, asian=0.2, african=0.4), age_skin="young", dark=0.66, warm=0.01, proportions=0.5,
        hair="ponytail01.mhclo", hair_col=("black",), brows="eyebrow011.mhclo", extra_targets=[], face_seed=602,
        cupsize=0.0, firmness=0.5, facial_hair="none", outfit="shirt_pants", shirt=(0.9, 0.91, 0.92), sleeve=0.45,
        pants=(0.02, 0.03, 0.085), tie=(0.02, 0.03, 0.085), bindi=True, shoes="shoes01.mhclo", bag=(0.12, 0.36, 0.55),
    ),
    # foreign travellers: their own faces and skin (no Indian face targets, MPFB's caucasian / asian skin)
    "tourist_m": dict(
        title="Traveller from Europe (~35)", gender=1.0, age=0.58, muscle=0.5, weight=0.5, height=0.42,
        race=dict(caucasian=1.0, asian=0.0, african=0.0), foreign=True, skin_race="caucasian", age_skin="middleage",
        dark=0.0, warm=0.0, hair="short04.mhclo", hair_col=("col", (0.32, 0.2, 0.1)), brows="eyebrow002.mhclo",
        extra_targets=[], face_seed=701, facial_hair="short", beard_col=(0.25, 0.16, 0.08), outfit="tourist",
        shirt=(0.36, 0.6, 0.78), sleeve=0.45, pants=(0.72, 0.62, 0.45), shorts=True, shoes="shoes05.mhclo",
        backpack=(0.2, 0.3, 0.38), sunhat=(0.85, 0.79, 0.64),
    ),
    "tourist_f": dict(
        title="Traveller from Europe (~30)", gender=0.0, age=0.54, muscle=0.4, weight=0.4, height=0.4,
        race=dict(caucasian=1.0, asian=0.0, african=0.0), foreign=True, skin_race="caucasian", age_skin="young", proportions=0.5,
        dark=0.0, warm=0.0, hair="ponytail01.mhclo", hair_col=("col", (0.75, 0.58, 0.3)), brows="eyebrow009.mhclo",
        extra_targets=[], face_seed=702, cupsize=0.45, firmness=0.5, facial_hair="none", outfit="tourist",
        shirt=(0.88, 0.42, 0.36), sleeve=0.45, pants=(0.55, 0.52, 0.42), shoes="shoes04.mhclo",
        backpack=(0.28, 0.35, 0.2),
    ),
    "tourist_m2": dict(
        title="Traveller from East Asia (~28)", gender=1.0, age=0.52, muscle=0.45, weight=0.4, height=0.5,
        race=dict(caucasian=0.0, asian=1.0, african=0.0), foreign=True, skin_race="asian", age_skin="young",
        dark=0.1, warm=0.0, hair="short02.mhclo", hair_col=("black",), brows="eyebrow003.mhclo",
        extra_targets=[], face_seed=703, facial_hair="none", outfit="tourist", shirt=(0.92, 0.92, 0.9), sleeve=0.45,
        pants=(0.3, 0.33, 0.25), shoes="shoes05.mhclo", backpack=(0.12, 0.12, 0.14), camera=True,
    ),
}


# --------------------------------------------------------------------------- scene / human
def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)


def skin_texture(age, gender, race):
    folder = os.path.join(SKINS, f"{age}_{race}_{gender}")
    for f in os.listdir(folder):
        if f.endswith(".png") and "diffuse" in f:
            return os.path.join(folder, f)
    raise FileNotFoundError(folder)


def random_face(seed, female):
    """A face of its own: head shape, nose, jaw, chin, eyes, lips, brows, cheeks and ears are drawn
    from MPFB's targets (left/right pairs kept symmetric), on top of the shared Indian base."""
    import random
    R = random.Random(seed)
    out = []
    head = R.choice(["head-oval", "head-round", "head-square", "head-diamond", "head-rectangular", "head-invertedtriangular", "head-triangular"])
    out.append((head, R.uniform(0.25, 0.6)))
    if R.random() < 0.5:
        out.append(("head-fat-incr" if R.random() < 0.6 else "head-fat-decr", R.uniform(0.1, 0.35)))
    def pm(name, lo, hi):  # signed: "-incr" / "-decr" variants
        v = R.uniform(lo, hi) * (1 if R.random() < 0.5 else -1)
        out.append((name + ("-incr" if v > 0 else "-decr"), abs(v)))
    pm("nose-scale-vert", 0.05, 0.4)
    pm("nose-scale-horiz", 0.05, 0.35)
    pm("nose-hump", 0.0, 0.45 if not female else 0.2)
    pm("nose-greek", 0.0, 0.3)
    out.append((R.choice(["nose-point-up", "nose-point-down"]), R.uniform(0.0, 0.35)))
    pm("chin-width", 0.0, 0.4)
    pm("chin-height", 0.0, 0.35)
    pm("chin-prominent", 0.0, 0.3)
    pm("chin-bones", 0.0, 0.4 if not female else 0.15)
    pm("mouth-scale-horiz", 0.0, 0.3)
    pm("mouth-upperlip-height", 0.0, 0.3)
    out.append((R.choice(["mouth-angles-up", "mouth-angles-down"]), R.uniform(0.0, 0.3)))
    out.append((R.choice(["eyebrows-angle-up", "eyebrows-angle-down"]), R.uniform(0.0, 0.4)))
    out.append((R.choice(["forehead-trans-backward", "forehead-trans-forward"]), R.uniform(0.0, 0.3)))
    out.append(("forehead-scale-vert-" + R.choice(["incr", "decr"]), R.uniform(0.0, 0.35)))
    out.append(("neck-scale-horiz-" + ("incr" if not female else R.choice(["incr", "decr"])), R.uniform(0.0, 0.3)))
    eye_s = R.uniform(-0.3, 0.3)
    eye_h = R.uniform(-0.3, 0.3)
    eye_t = R.choice(["up", "down"])
    eye_tv = R.uniform(0, 0.25)
    cheek = R.uniform(-0.35, 0.35)
    cheek_b = R.uniform(0, 0.4)
    ear = R.uniform(-0.3, 0.4)
    for side in ("l", "r"):
        out.append((f"{side}-eye-scale-" + ("incr" if eye_s > 0 else "decr"), abs(eye_s)))
        out.append((f"{side}-eye-height2-" + ("incr" if eye_h > 0 else "decr"), abs(eye_h)))
        out.append((f"{side}-eye-trans-{eye_t}", eye_tv * 0.5))
        out.append((f"{side}-cheek-volume-" + ("incr" if cheek > 0 else "decr"), abs(cheek)))
        out.append((f"{side}-cheek-bones-incr", cheek_b))
        out.append((f"{side}-ear-scale-" + ("incr" if ear > 0 else "decr"), abs(ear)))
    return out


def build_human(cid, c):
    g = "male" if c["gender"] > 0.5 else "female"
    face = ([] if c.get("foreign") else FACE_INDIAN) + c.get("extra_targets", [])
    if "face_seed" in c:
        face = face + random_face(c["face_seed"], c["gender"] < 0.5)
    if c["gender"] < 0.5:
        # always clothed: a rounded bust under the blouse, no points for the fabric to tent over
        face = face + [("nipple-point-decr", 1.0), ("nipple-size-decr", 0.8), ("breast-point-decr", 0.5)]
    targets = [{"target": t, "value": v} for t, v in face]
    info = {
        "name": cid,
        "phenotype": {
            "gender": c["gender"], "age": c["age"], "muscle": c["muscle"], "weight": c["weight"],
            "proportions": c.get("proportions", 0.55), "height": c["height"], "cupsize": c.get("cupsize", 0.5),
            "firmness": c.get("firmness", 0.5), "race": c["race"],
        },
        "rig": "game_engine",
        "eyes": "high-poly.mhclo", "eyebrows": c["brows"], "eyelashes": "eyelashes02.mhclo",
        "teeth": "teeth_base.mhclo", "tongue": "tongue01.mhclo", "hair": c.get("hair", ""), "proxy": "",
        "targets": targets,
        "clothes": [c["shoes"]] if c.get("shoes") else [],
        "skin_mhmat": f"{c['age_skin']}_{c.get('skin_race', 'asian')}_{g}.mhmat",
        "skin_material_type": "ENHANCED_SSS", "eyes_material_type": "MAKESKIN",
        "skin_material_settings": {}, "eyes_material_settings": {}, "expressions": [],
    }
    st = HumanService.get_default_deserialization_settings()
    st["load_clothes"] = True
    body = HumanService.deserialize_from_dict(info, st)
    rig = body.parent
    return body, rig


def part(cid, key):
    for o in bpy.data.objects:
        if o.name.startswith(cid + ".") and key in o.name:
            return o
    return None


# --------------------------------------------------------------------------- materials
def find_image_node(nt, key, seen=None):
    seen = seen or set()
    for n in nt.nodes:
        if n.type == "TEX_IMAGE" and n.image and key in n.name.lower():
            return nt, n
    for n in nt.nodes:
        if n.type == "GROUP" and n.node_tree and n.node_tree.name not in seen:
            seen.add(n.node_tree.name)
            r = find_image_node(n.node_tree, key, seen)
            if r:
                return r
    return None


def reroute_color(nt, node, new_socket):
    links = [l for l in nt.links if l.from_node == node and l.from_socket.name == "Color"]
    for l in links:
        to = l.to_socket
        nt.links.remove(l)
        nt.links.new(new_socket, to)


def blend_skin(body, c):
    """Blend the light and dark MPFB skin textures into an Indian tone (keeps natural detail)."""
    g = "male" if c["gender"] > 0.5 else "female"
    mat = body.material_slots[0].material
    nt, light = find_image_node(mat.node_tree, "diffuse")
    dark = nt.nodes.new("ShaderNodeTexImage")
    dark.image = bpy.data.images.load(skin_texture(c["age_skin"], g, "african"), check_existing=True)
    dark.location = (light.location.x, light.location.y - 300)
    vec = [l for l in nt.links if l.to_node == light and l.to_socket.name == "Vector"]
    if vec:
        nt.links.new(vec[0].from_socket, dark.inputs["Vector"])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs["Factor"].default_value = c["dark"]
    hsv = nt.nodes.new("ShaderNodeHueSaturation")
    hsv.inputs["Hue"].default_value = 0.5 + c.get("warm", 0.0)
    hsv.inputs["Saturation"].default_value = 1.05
    hsv.inputs["Value"].default_value = 1.0
    reroute_color(nt, light, hsv.outputs["Color"])
    nt.links.new(light.outputs["Color"], mix.inputs[6])
    nt.links.new(dark.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], hsv.inputs["Color"])
    for n in mat.node_tree.nodes:  # softer, less plastic skin
        if n.type == "GROUP":
            for k, v in (("Roughness", 0.46), ("SSS strength", 0.22), ("colorMixInStrength", 0.0)):
                if k in n.inputs:
                    n.inputs[k].default_value = v


def tint(obj, color, grey=0.0, value=1.0):
    """Recolour a textured MPFB part: optional desaturate/brighten (grey hair) then multiply a colour."""
    if obj is None:
        return
    for slot in obj.material_slots:
        if not slot.material or not slot.material.node_tree:
            continue
        r = find_image_node(slot.material.node_tree, "diffuse")
        if not r:
            continue
        nt, img = r
        hsv = nt.nodes.new("ShaderNodeHueSaturation")
        hsv.inputs["Saturation"].default_value = 1.0 - grey
        hsv.inputs["Value"].default_value = value
        mul = nt.nodes.new("ShaderNodeMix")
        mul.data_type = "RGBA"
        mul.blend_type = "MULTIPLY"
        mul.inputs["Factor"].default_value = 1.0
        mul.inputs[7].default_value = (*color, 1.0)
        reroute_color(nt, img, mul.outputs[2])
        nt.links.new(img.outputs["Color"], hsv.inputs["Color"])
        nt.links.new(hsv.outputs["Color"], mul.inputs[6])


def principled(name, color, rough=0.7, sheen=0.0, metal=0.0, bump=0.0, bump_scale=300.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if sheen:
        b.inputs["Sheen Weight"].default_value = sheen
    if bump:
        tex = nt.nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = bump_scale
        tex.inputs["Detail"].default_value = 8.0
        bn = nt.nodes.new("ShaderNodeBump")
        bn.inputs["Strength"].default_value = bump
        nt.links.new(tex.outputs["Fac"], bn.inputs["Height"])
        nt.links.new(bn.outputs["Normal"], b.inputs["Normal"])
    return m


def fabric(name, base, border=None, border_at=(0.0, 0.06), motif=None, weave=500.0, axis="Z", rough=0.82, sheen=0.5):
    """Woven cotton/silk: base colour, optional zari border band along a generated axis, small motifs."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = rough
    b.inputs["Sheen Weight"].default_value = sheen
    b.inputs["Sheen Roughness"].default_value = 0.45
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Generated"], sep.inputs[0])
    col_out = None
    if border:
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        cr = ramp.color_ramp
        cr.interpolation = "CONSTANT"
        cr.elements[0].position = 0.0
        cr.elements[0].color = (*border, 1)
        cr.elements[1].position = border_at[1]
        cr.elements[1].color = (*base, 1)
        e = cr.elements.new(border_at[1] * 0.45)
        e.color = (*[min(1, x * 1.6) for x in border], 1)
        nt.links.new(sep.outputs[axis], ramp.inputs["Fac"])
        col_out = ramp.outputs["Color"]
        metal = nt.nodes.new("ShaderNodeMath")
        metal.operation = "LESS_THAN"
        metal.inputs[1].default_value = border_at[1]
        nt.links.new(sep.outputs[axis], metal.inputs[0])
        mm = nt.nodes.new("ShaderNodeMath")
        mm.operation = "MULTIPLY"
        mm.inputs[1].default_value = 0.55
        nt.links.new(metal.outputs[0], mm.inputs[0])
        nt.links.new(mm.outputs[0], b.inputs["Metallic"])
    else:
        rgb = nt.nodes.new("ShaderNodeRGB")
        rgb.outputs[0].default_value = (*base, 1)
        col_out = rgb.outputs[0]
    if motif:
        vor = nt.nodes.new("ShaderNodeTexVoronoi")
        vor.inputs["Scale"].default_value = 60.0
        nt.links.new(coord.outputs["Object"], vor.inputs["Vector"])
        dots = nt.nodes.new("ShaderNodeMath")
        dots.operation = "LESS_THAN"
        dots.inputs[1].default_value = 0.07
        nt.links.new(vor.outputs["Distance"], dots.inputs[0])
        mx = nt.nodes.new("ShaderNodeMix")
        mx.data_type = "RGBA"
        nt.links.new(dots.outputs[0], mx.inputs["Factor"])
        nt.links.new(col_out, mx.inputs[6])
        mx.inputs[7].default_value = (*motif, 1)
        col_out = mx.outputs[2]
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.inputs["Scale"].default_value = weave
    wave.inputs["Distortion"].default_value = 2.0
    nt.links.new(coord.outputs["Object"], wave.inputs["Vector"])
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 0.1
    nt.links.new(col_out, mul.inputs[6])
    nt.links.new(wave.outputs["Color"], mul.inputs[7])
    nt.links.new(mul.outputs[2], b.inputs["Base Color"])
    bn = nt.nodes.new("ShaderNodeBump")
    bn.inputs["Strength"].default_value = 0.12
    nt.links.new(wave.outputs["Fac"], bn.inputs["Height"])
    nt.links.new(bn.outputs["Normal"], b.inputs["Normal"])
    return m


def hair_material(name, color, density=0.75, scale=900.0, rough=0.45):
    """Short hair / stubble / beard: strand-like streak noise drives alpha, so the skin shows through."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    for attr, val in (("surface_render_method", "DITHERED"), ("blend_method", "HASHED")):
        try:
            setattr(m, attr, val)
            break
        except (AttributeError, TypeError):
            pass
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    coord = nt.nodes.new("ShaderNodeTexCoord")
    mapn = nt.nodes.new("ShaderNodeMapping")
    mapn.inputs["Scale"].default_value = (1.0, 1.0, 0.18)  # streaks run vertically
    nt.links.new(coord.outputs["Object"], mapn.inputs["Vector"])
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = scale
    nz.inputs["Detail"].default_value = 4.0
    nt.links.new(mapn.outputs["Vector"], nz.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 1.0 - density - 0.05
    ramp.color_ramp.elements[1].position = 1.0 - density + 0.12
    nt.links.new(nz.outputs["Fac"], ramp.inputs["Fac"])
    att = nt.nodes.new("ShaderNodeAttribute")
    att.attribute_name = "fade"
    amul = nt.nodes.new("ShaderNodeMath")
    amul.operation = "MULTIPLY"
    nt.links.new(ramp.outputs["Color"], amul.inputs[0])
    nt.links.new(att.outputs["Fac"], amul.inputs[1])
    nt.links.new(amul.outputs[0], b.inputs["Alpha"])
    bn = nt.nodes.new("ShaderNodeBump")
    bn.inputs["Strength"].default_value = 0.4
    nt.links.new(nz.outputs["Fac"], bn.inputs["Height"])
    nt.links.new(bn.outputs["Normal"], b.inputs["Normal"])
    return m


# --------------------------------------------------------------------------- body measurements
class Body:
    def __init__(self, body, rig):
        self.obj, self.rig = body, rig
        mods = [(m, m.show_viewport) for m in body.modifiers]
        for m, _ in mods:
            m.show_viewport = False
        dg = bpy.context.evaluated_depsgraph_get()
        dg.update()
        ev = body.evaluated_get(dg)
        self.mesh = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=dg)
        for m, s in mods:
            m.show_viewport = s
        mw = body.matrix_world
        self.mw = mw
        self.co = [mw @ v.co for v in self.mesh.vertices]
        self.names = [g.name for g in body.vertex_groups]
        self.gidx = {n: i for i, n in enumerate(self.names)}
        self.w = []
        for v in self.mesh.vertices:
            self.w.append({self.names[g.group]: g.weight for g in v.groups if g.group < len(self.names)})
        bodyv = [i for i, w in enumerate(self.w) if w.get("body", 0) > 0.5]
        self.body_idx = set(bodyv)
        polys = [tuple(p.vertices) for p in self.mesh.polygons if all(i in self.body_idx for i in p.vertices)]
        self.bvh = BVHTree.FromPolygons(self.co, polys)
        self.height = max(self.co[i].z for i in bodyv)
        bones = {b.name: rig.matrix_world @ b.head_local for b in rig.data.bones}
        self.bone = bones
        self.waist_z = (bones["spine_01"].z + bones["spine_02"].z) / 2
        self.hip_z = bones["pelvis"].z
        self.knee_z = bones["calf_l"].z
        self.ankle_z = bones["foot_l"].z
        self.neck_z = bones["neck_01"].z
        self.shoulder_z = bones["upperarm_l"].z
        self.elbow_z = bones["lowerarm_l"].z
        eyes = part_obj("high-poly")
        ev = [eyes.matrix_world @ v.co for v in eyes.data.vertices]
        self.eye_l = sum((v for v in ev if v.x > 0), Vector()) / max(1, len([v for v in ev if v.x > 0]))
        self.eye_r = sum((v for v in ev if v.x < 0), Vector()) / max(1, len([v for v in ev if v.x < 0]))
        self.eye_front = min(v.y for v in ev)
        teeth = part_obj("teeth")
        tv = [teeth.matrix_world @ v.co for v in teeth.data.vertices]
        self.mouth_z = (max(v.z for v in tv) + min(v.z for v in tv)) / 2
        self.mouth_front = min(v.y for v in tv)
        brow = part_obj("eyebrow")
        self.brow_top = max((brow.matrix_world @ v.co).z for v in brow.data.vertices)
        chin = [self.co[i] for i in bodyv if abs(self.co[i].x) < 0.015 and self.co[i].y < self.mouth_front + 0.03
                and self.mouth_z - 0.09 < self.co[i].z < self.mouth_z]
        self.chin_z = min(v.z for v in chin) if chin else self.mouth_z - 0.05
        print("measure H %.3f waist %.3f knee %.3f ankle %.3f neck %.3f mouth %.3f chin %.3f brow %.3f" % (
            self.height, self.waist_z, self.knee_z, self.ankle_z, self.neck_z, self.mouth_z, self.chin_z, self.brow_top))

    def drape_chest(self, iters=90):
        """Garments drape over the chest instead of shrink-wrapping it: the reference surface the
        clothes are built from (and kept off) becomes a smooth envelope that rests on top of the
        bust, bridges the cleavage and hides nipples and ribs. The visible body is untouched; the
        export removes the skin hidden under the cloth."""
        sp = self.bone["spine_03"]
        lo, hi = self.waist_z - 0.02, self.shoulder_z + 0.02
        chest = {"spine_01", "spine_02", "spine_03", "clavicle_l", "clavicle_r"}
        move = {}
        for i in self.body_idx:
            co = self.co[i]
            if co.y < sp.y + 0.02 and lo < co.z < hi and self.dominant(i) in chest:
                # fade in from the edges of the region so there is no crease
                f = min(1.0, (co.z - lo) / 0.05, (hi - co.z) / 0.06, (sp.y + 0.02 - co.y) / 0.04)
                move[i] = max(0.0, f)
        if not move:
            return
        nb = {i: [] for i in move}
        for e in self.mesh.edges:
            a, b = e.vertices
            if a in nb:
                nb[a].append(b)
            if b in nb:
                nb[b].append(a)
        orig = BVHTree.FromPolygons(self.co, [tuple(p.vertices) for p in self.mesh.polygons if all(i in self.body_idx for i in p.vertices)])
        co = list(self.co)
        for _ in range(iters):
            new = {}
            for i, f in move.items():
                if not nb[i]:
                    continue
                avg = sum((co[j] for j in nb[i]), Vector()) / len(nb[i])
                new[i] = co[i].lerp(avg, 0.7 * f)
            for i, p in new.items():
                # never inside the real body: the envelope rests on the highest points
                # (it may pass up to 7 mm under small bumps, so fabric bridges them instead of
                # tenting over every point; the export removes the skin hidden under the cloth)
                loc, n, _, _ = orig.find_nearest(p)
                if loc is not None and (p - loc).dot(n) < -0.007:
                    p = loc - n * 0.007
                co[i] = p
        self.co = co
        mwi = self.mw.inverted()
        for i in move:
            self.mesh.vertices[i].co = mwi @ co[i]
        self.mesh.update()
        polys = [tuple(p.vertices) for p in self.mesh.polygons if all(i in self.body_idx for i in p.vertices)]
        self.bvh = BVHTree.FromPolygons(self.co, polys)
        print("drape_chest: %d verts" % len(move))

    def dominant(self, i):
        best, bw = None, 0.0
        for k, v in self.w[i].items():
            if k in self.bone and v > bw:
                best, bw = k, v
        return best

    def nearest(self, p):
        loc, n, _, _ = self.bvh.find_nearest(p)
        return loc, n

    def band(self, z, dz, max_abs_x):
        return [self.co[i] for i in self.body_idx if abs(self.co[i].z - z) < dz and abs(self.co[i].x) < max_abs_x]


def part_obj(key):
    for o in bpy.data.objects:
        if o.type == "MESH" and key in o.name:
            return o
    return None


def finish(obj, rig, solid=0.0, subsurf=1, arm=True, smooth=True):
    if smooth:
        for p in obj.data.polygons:
            p.use_smooth = True
    if solid:
        s = obj.modifiers.new("Solidify", "SOLIDIFY")
        s.thickness = solid
        s.offset = 1.0
    if subsurf:
        sb = obj.modifiers.new("Subsurf", "SUBSURF")
        sb.levels = 0
        sb.render_levels = subsurf
    if arm:
        obj.parent = rig
        a = obj.modifiers.new("Armature", "ARMATURE")
        a.object = rig
        obj.modifiers.move(len(obj.modifiers) - 1, 0)
    return obj


def link_obj(name, me):
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def fair_edges(bm, B, mw, iters=24):
    """A garment cut from the body's faces has a staircase edge (the body's polygon grid). Trim the
    teeth, smooth every hem loop along itself (Taubin: no shrinking), lay it back on the skin and
    relax the faces next to it, so hems, necklines and cuffs run in clean curves like a tailor's."""
    mwi = mw.inverted()
    for _ in range(3):  # faces hanging on by two boundary edges are the staircase's teeth
        teeth = [f for f in bm.faces if sum(1 for e in f.edges if e.is_boundary) >= 2]
        if not teeth:
            break
        bmesh.ops.delete(bm, geom=teeth, context="FACES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    edge = [v for v in bm.verts if v.is_boundary]
    loop = {v: [e.other_vert(v) for e in v.link_edges if e.is_boundary] for v in edge}
    loop = {v: ns for v, ns in loop.items() if len(ns) == 2}
    for it in range(iters * 2):
        k = 0.5 if it % 2 == 0 else -0.53
        new = {v: v.co + ((ns[0].co + ns[1].co) * 0.5 - v.co) * k for v, ns in loop.items()}
        for v, c in new.items():
            v.co = c

    def onto_skin(vs):
        for v in vs:
            loc, _n = B.nearest(mw @ v.co)
            if loc is not None:
                v.co = mwi @ loc

    onto_skin(edge)
    ring = list({e.other_vert(v) for v in edge for e in v.link_edges if not e.other_vert(v).is_boundary})
    for _ in range(4):
        bmesh.ops.smooth_vert(bm, verts=ring, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        onto_skin(ring)


def shell(B, name, keep, offset, material, solid=0.0, subsurf=1, shape=None, smooth=0, gap=0.006):
    """Garment made from the body's own faces: keep(i, co, weights) picks vertices; pushed out by offset."""
    me = B.mesh.copy()
    me.name = name
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    mw = B.mw
    keepv = [keep(i, B.co[i], B.w[i]) for i in range(len(B.co))]
    dead = [f for f in bm.faces if not all(keepv[v.index] for v in f.verts)]
    bmesh.ops.delete(bm, geom=dead, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    fair_edges(bm, B, B.mw)
    bm.normal_update()
    fade = {v.index: (0.0 if any(e.is_boundary for e in v.link_edges) else 1.0) for v in bm.verts}
    for _ in range(3):
        fade = {v.index: (fade[v.index] + sum(fade[e.other_vert(v).index] for e in v.link_edges)) / (1 + len(v.link_edges)) for v in bm.verts}
    lay = bm.verts.layers.float.new("fade")
    for v in bm.verts:
        v[lay] = min(1.0, fade[v.index] * 1.6)
    for v in bm.verts:
        off = offset(mw @ v.co) if callable(offset) else offset
        v.co += v.normal * off
        if shape:
            v.co = mw.inverted() @ shape(mw @ v.co, v.normal)
    mwi = mw.inverted()
    for _ in range(smooth):  # cloth drapes: smooth away anatomy, but never sink into the body
        inner = [v for v in bm.verts if not v.is_boundary]  # edges stay put; only the inside drapes
        bmesh.ops.smooth_vert(bm, verts=inner, factor=0.6, use_axis_x=True, use_axis_y=True, use_axis_z=True)
        for v in bm.verts:
            wp = mw @ v.co
            loc, n = B.nearest(wp)
            if loc is not None and (wp - loc).dot(n) < gap:
                v.co = mwi @ (loc + n * gap)
    bm.to_mesh(me)
    bm.free()
    me.materials.clear()
    me.materials.append(material)
    o = link_obj(name, me)
    o.matrix_world = mw
    for g in B.obj.vertex_groups:
        if g.name not in o.vertex_groups:
            o.vertex_groups.new(name=g.name)
    return finish(o, B.rig, solid=solid, subsurf=subsurf)


def mesh_from(name, verts, faces, material, rig, solid=0.0, subsurf=1, groups=None):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    me.materials.append(material)
    fa = me.attributes.new("fade", "FLOAT", "POINT")
    fa.data.foreach_set("value", [1.0] * len(me.vertices))
    o = link_obj(name, me)
    if groups:  # rigid weights: {group: weight} for all verts
        for gname, wt in groups.items():
            vg = o.vertex_groups.new(name=gname)
            vg.add(list(range(len(verts))), wt, "REPLACE")
    return finish(o, rig, solid=solid, subsurf=subsurf, arm=bool(groups))


# --------------------------------------------------------------------------- garments
TORSO = {"pelvis", "spine_01", "spine_02", "spine_03", "clavicle_l", "clavicle_r"}
ARMS_UP = {"upperarm_l", "upperarm_r"}
ARMS_LO = {"lowerarm_l", "lowerarm_r"}


def arm_t(B, co, side):
    """0 at the shoulder joint, 1 at the wrist, measured along the arm."""
    a, h = B.bone["upperarm_" + side], B.bone["hand_" + side]
    ah = h - a
    return (co - a).dot(ah) / ah.length_squared


def kurta(B, col, hem=0.0, sleeve=0.8, name="Kurta", border=None, flare_out=0.03):
    """hem: how far below the knee (m) the kurta / kameez reaches; sleeve: 0 shoulder .. 1 wrist."""
    m = fabric(name + "_Cotton", col, border=border, border_at=(0, 0.03), weave=650.0)
    elbow_cut = B.elbow_z - 0.09  # three-quarter sleeves

    def keep_top(i, co, w):
        if w.get("body", 0) < 0.5:
            return False
        d = B.dominant(i)
        if d in TORSO:
            return co.z > B.waist_z + 0.005 and co.z < B.neck_z + 0.005 and not (co.z > B.neck_z - 0.04 and co.y < B.bone["neck_01"].y - 0.035 and abs(co.x) < 0.045)
        if d in ARMS_UP | ARMS_LO:
            return arm_t(B, co, d[-1]) < sleeve  # cut straight across the arm
        return False

    def loose(p):
        t = max(0.0, min(1.0, (B.shoulder_z - 0.05 - p.z) / (B.shoulder_z - B.waist_z)))
        return 0.012 + 0.016 * t + noise.noise(p * 16) * 0.003

    shell(B, name + "_Top", keep_top, loose, m, solid=0.003, smooth=8, gap=0.008)

    def keep_skirt(i, co, w):
        return w.get("helper-skirt", 0) > 0.5 and co.z > B.knee_z - 0.02 - hem

    def flare(p):
        t = max(0.0, min(1.0, (B.waist_z - p.z) / (B.waist_z - B.knee_z)))
        return 0.018 + 0.008 * t + noise.noise(p * 10) * 0.006 * t

    if True:
        # a kurta / kameez falls straight from the hips (the skirt helper curls in below the knee)
        loft(B, name + "_Hem", B.waist_z + 0.03, B.knee_z - hem, m, ease=0.032, flare=flare_out, rings=24, segs=56, slit=0.55)
    else:
        shell(B, name + "_Hem", keep_skirt, flare, m, solid=0.003, subsurf=2)


def jeans(B):
    m = fabric("Denim", (0.025, 0.04, 0.085), weave=900.0, rough=0.75, sheen=0.2)

    def keep(i, co, w):
        return w.get("helper-tights", 0) > 0.5 and co.z < B.waist_z + 0.01 and co.z > B.ankle_z + 0.035

    shell(B, "Jeans", keep, lambda p: 0.009 + 0.012 * max(0.0, (B.knee_z - p.z) / B.knee_z) + noise.noise(p * 20) * 0.003, m, solid=0.003)


def trousers(B, col, name="Trousers", shorts=False):
    m = fabric(name + "_Cloth", col, weave=700.0, rough=0.8, sheen=0.3)
    hem = B.knee_z + 0.05 if shorts else B.ankle_z + 0.02  # shorts end just above the knee

    def keep(i, co, w):
        return w.get("helper-tights", 0) > 0.5 and co.z < B.waist_z + 0.01 and co.z > hem

    shell(B, name, keep, lambda p: 0.011 + 0.01 * max(0.0, (B.knee_z - p.z) / B.knee_z) + noise.noise(p * 20) * 0.003, m, solid=0.003)


def neck_reach(B, n=24):
    """How far out the neck is from its axis (m), sampled round it just above the shoulders; the
    collar sits at this plus a little. Returns f(co): the neck's radius in co's direction."""
    ny = B.bone["neck_01"].y
    rs = []
    for k in range(n):
        a = 2 * math.pi * k / n
        h = B.bvh.ray_cast(Vector((0.0, ny, B.neck_z + 0.012)), Vector((math.sin(a), -math.cos(a), 0.0)), 0.3)
        rs.append(h[3] if h[0] is not None else 0.06)

    def at(co):
        a = math.atan2(co.x, -(co.y - ny)) % (2 * math.pi)
        return rs[int(round(a / (2 * math.pi) * n)) % n]
    return at


def shirt(B, col, sleeve=0.93, tie=None):
    m = fabric("Shirt_Cotton", col, weave=900.0, rough=0.7, sheen=0.35)
    reach = neck_reach(B)
    ny = B.bone["neck_01"].y

    def keep(i, co, w):
        if w.get("body", 0) < 0.5:
            return False
        d = B.dominant(i)
        if d == "neck_01":
            # the ridge of each shoulder up to the neck is weighted mostly to the neck: without it the
            # neckline opened out over the shoulders (the old wide collar hid the holes). Cover it up
            # to just under the collar; the neck itself stays bare.
            out = math.hypot(co.x, co.y - ny)
            return co.z < B.neck_z + 0.01 and out > reach(co) + 0.012 and not (co.y < ny - 0.03 and abs(co.x) < 0.035)
        if d in TORSO:
            return co.z > B.waist_z - 0.1 and co.z < B.neck_z + 0.01 and not (co.z > B.neck_z - 0.035 and co.y < B.bone["neck_01"].y - 0.03 and abs(co.x) < 0.035)
        if d in ARMS_UP | ARMS_LO:
            return arm_t(B, co, d[-1]) < sleeve  # full sleeves to the wrist (0.45: half sleeves)
        return False

    def ease(p):
        # a shirt hangs from the shoulders: snug there, easy over the chest and belly
        t = max(0.0, min(1.0, (B.shoulder_z - 0.04 - p.z) / (B.shoulder_z - B.waist_z)))
        return 0.01 + 0.012 * t + noise.noise(p * 14) * 0.003

    shell(B, "Shirt", keep, ease, m, solid=0.003, smooth=16, gap=0.011)
    neck_y = B.bone["neck_01"].y

    collar(B, m, neck_y)
    sp_y = B.bone["spine_03"].y

    def keep_placket(i, co, w):
        return w.get("body", 0) > 0.5 and B.dominant(i) in TORSO and abs(co.x) < 0.014 and co.y < sp_y - 0.02             and B.waist_z - 0.09 < co.z < B.neck_z - 0.05

    shell(B, "Shirt_Placket", keep_placket, 0.03, m, solid=0.002, smooth=3, gap=0.028)
    if tie:
        tie_ribbon(B, tie)
    btn = principled("ShirtButton", (0.85, 0.83, 0.78), rough=0.35)
    for k in range(5):
        z = B.neck_z - 0.075 - k * (B.neck_z - 0.075 - B.waist_z + 0.05) / 4
        d = disc(B, f"ShirtButton{k}", 0.0, z, 0.0055, btn, offset=0.034, segs=10)
        if d:
            d.vertex_groups.clear()
            vg = d.vertex_groups.new(name="spine_03" if z > B.bone["spine_03"].z else "spine_02")
            vg.add(list(range(len(d.data.vertices))), 1.0, "REPLACE")


def tie_ribbon(B, col):
    """A necktie: a ribbon laid down the shirt front from the knot under the collar to a pointed blade
    at the belt, found by casting at the chest from the front and standing clear of the shirt."""
    tm = fabric("Tie_Silk", col, weave=1400.0, rough=0.45, sheen=0.7)
    top_z = B.neck_z - 0.035
    bot_z = B.waist_z - 0.03
    rows, verts = 22, []
    for r in range(rows):
        t = r / (rows - 1)
        z = top_z + (bot_z - top_z) * t
        hw = 0.014 + 0.026 * min(1.0, t * 1.15)  # narrow at the knot, the blade widens
        for xs in (-1.0, 0.0, 1.0):
            x = xs * hw
            if r == rows - 1 and xs == 0.0:
                z2 = z - 0.035  # the blade's point
            else:
                z2 = z
            hit = B.bvh.ray_cast(Vector((x, -1.0, z2)), Vector((0, 1, 0)), 2.0)
            y = (hit[0].y if hit[0] is not None else B.bone["spine_03"].y - 0.12) - 0.04
            verts.append(Vector((x, y, z2)))
    faces = []
    for r in range(rows - 1):
        a = r * 3
        faces += [(a, a + 1, a + 4, a + 3), (a + 1, a + 2, a + 5, a + 4)]
    o = mesh_from("Tie", verts, faces, tm, B.rig, solid=0.004, subsurf=1, groups={"spine_03": 0.6, "spine_02": 0.4})
    # the knot: a small wedge under the collar
    k = []
    for dz, hw, dy in ((0.012, 0.017, 0.0), (-0.022, 0.011, -0.004)):
        z = top_z + dz
        hit = B.bvh.ray_cast(Vector((0, -1.0, z)), Vector((0, 1, 0)), 2.0)
        y = (hit[0].y if hit[0] is not None else B.bone["neck_01"].y - 0.08) - 0.045 + dy
        k += [Vector((-hw, y, z)), Vector((hw, y, z))]
    mesh_from("TieKnot", k, [(0, 1, 3, 2)], tm, B.rig, solid=0.012, subsurf=1, groups={"spine_03": 0.5, "neck_01": 0.5})
    return o


def collar(B, m, neck_y, segs=36, gap_deg=22):
    """A shirt collar: a band standing up round the neck and a fall turned down over it,
    open at the throat. Found by casting outward from the neck's axis to the skin."""
    rows = [  # (height, offset from the skin, extra outward lean)
        (B.neck_z - 0.03, 0.013, 0.0),
        (B.neck_z + 0.014, 0.016, 0.002),   # stand, top edge (the fold)
        (B.neck_z - 0.012, 0.024, 0.012),   # fall, turned down
        (B.neck_z - 0.04, 0.03, 0.022),     # fall edge / collar points
    ]
    gap = math.radians(gap_deg)
    angs = [gap + (2 * math.pi - 2 * gap) * k / (segs - 1) for k in range(segs)]
    verts = []
    reach = {}  # how far out the neck itself is, per angle (measured up on the neck, above the shoulders)
    for k, a in enumerate(angs):
        d = Vector((math.sin(a), -math.cos(a), 0.0))
        h = B.bvh.ray_cast(Vector((0.0, neck_y, B.neck_z + 0.012)), d, 0.3)
        reach[k] = h[3] if h[0] is not None else 0.06
    for z, off, lean in rows:
        for k, a in enumerate(angs):
            # a = 0 at the front of the throat (-y)
            d = Vector((math.sin(a), -math.cos(a), 0.0))
            o = Vector((0.0, neck_y, z))
            hit = B.bvh.ray_cast(o, d, 0.3)
            dist = hit[3] if hit[0] is not None else 0.06
            # below the neck's base a ray out to the side runs on down the slope of the shoulder: the
            # collar's points spread out to the arms as flaps (worst on narrow shoulders). Keep each
            # row within a little of the neck itself.
            dist = min(dist, reach[k] + 0.012)
            base = o + d * dist
            # the points of the collar reach down further at the front
            front = max(0.0, math.cos(a)) ** 3
            dz = -0.02 * front if z < B.neck_z - 0.035 else 0.0
            verts.append(base + d * (off + lean) + Vector((0, 0, dz)))
    faces = []
    for r in range(len(rows) - 1):
        for k in range(segs - 1):
            a0 = r * segs + k
            faces.append((a0, a0 + 1, a0 + segs + 1, a0 + segs))
    return mesh_from("Shirt_Collar", verts, faces, m, B.rig, solid=0.002, subsurf=1, groups={"neck_01": 0.4, "spine_03": 0.6})


def vest(B, col):
    m = fabric("Vest_Cotton", col, weave=1100.0, rough=0.85, sheen=0.2)

    def keep(i, co, w):
        if w.get("body", 0) < 0.5:
            return False
        d = B.dominant(i)
        if d not in TORSO:
            return False
        # a baniyan: straps over the shoulders between a scooped neck and deep arm holes
        ux = abs(B.bone["upperarm_l"].x)
        front = co.y < B.bone["neck_01"].y
        neck = abs(co.x) < 0.36 * ux and co.z > B.neck_z - (0.1 if front else 0.035)
        arm_hole = abs(co.x) > 0.62 * ux and co.z > B.shoulder_z - 0.14
        return B.waist_z - 0.1 < co.z < B.neck_z - 0.005 and not neck and not arm_hole

    # 12 mm off the skin like a shirt: at 6 mm the posed, smoothed body came through it above the chest
    shell(B, "Vest", keep, 0.012, m, solid=0.002, smooth=8, gap=0.012)


def gamcha(B, col):
    m = fabric("Gamcha", col, border=(0.8, 0.78, 0.7), border_at=(0.0, 0.08), weave=420.0, rough=0.9, sheen=0.3)

    def keep(i, co, w):  # a cotton towel slung round the neck, ends down the chest
        if w.get("body", 0) < 0.5:
            return False
        d = B.dominant(i)
        if d == "neck_01":
            return co.z < B.neck_z + 0.01
        if d in {"spine_03", "clavicle_l", "clavicle_r"}:
            return co.z > B.shoulder_z - 0.04 and abs(co.x) < 0.14
        return False

    shell(B, "Gamcha", keep, 0.02, m, solid=0.004, subsurf=2, smooth=20, gap=0.016)


def tilak(B):
    m = principled("Tilak", (0.75, 0.08, 0.02), rough=0.8)
    z = B.brow_top + 0.008
    for k in range(7):  # overlapping drops: one upward streak, widest at the brow
        disc(B, f"Tilak{k}", 0, z + k * 0.0042, 0.0034 - k * 0.00025, m, offset=0.0014)


def loft(B, name, z_top, z_bot, material, ease=0.016, flare=0.05, pleats=0.0, tuck=0.0, rings=40, segs=80, slit=0.0):
    """Cloth wrapped round the lower body: never narrower than the hips below them; `tuck` pulls the
    front and back centre in between the legs (dhoti), `pleats` adds the front pleat bunch (saree)."""
    radii, centers = [], []
    for i in range(rings):
        z = z_top + (z_bot - z_top) * i / (rings - 1)
        pts = B.band(z, 0.02, 0.3) or B.band(z, 0.05, 0.3)
        cy = sum(p.y for p in pts) / len(pts)
        c = Vector((0.0, cy, z))
        r = []
        for k in range(segs):
            a = 2 * math.pi * k / segs
            d = Vector((math.cos(a), math.sin(a), 0))
            r.append(max(max((p - c).dot(d) for p in pts), 0.05))
        radii.append(r)
        centers.append(c)
    widest = max(range(rings // 2), key=lambda i: sum(radii[i]))
    for i in range(widest + 1, rings):
        for k in range(segs):
            radii[i][k] = max(radii[i][k], radii[i - 1][k] * 0.997)
        centers[i].y = centers[i - 1].y * 0.9 + centers[i].y * 0.1
    crotch = B.bone["thigh_l"].z - 0.07
    verts, faces = [], []
    front_r = []
    for i in range(rings):
        t = i / (rings - 1)
        hang = max(0.0, (t - 0.2) / 0.8)
        c = centers[i]
        below = max(0.0, min(1.0, (crotch - c.z) / 0.12))
        for k in range(segs):
            a = 2 * math.pi * k / segs
            front = max(0.0, -math.sin(a))
            fold = noise.noise(Vector((math.cos(a) * 3, math.sin(a) * 3, t * 1.5))) * 0.02 * hang
            pl = pleats * front ** 8 * (1 + math.sin(a * 40)) * hang
            r = radii[i][k] + ease + flare * hang ** 1.5 + fold + pl
            if tuck:
                da = min(abs(a - 1.5 * math.pi), abs(a - 0.5 * math.pi))  # distance to front / back centre
                r *= 1.0 - tuck * below * math.exp(-(da * da) / (2 * 0.22 ** 2))
            if k == segs * 3 // 4:
                front_r.append((c, radii[i][k] + ease + flare * hang ** 1.5))
            verts.append((c.x + r * math.cos(a), c.y + r * math.sin(a), c.z))
    # side slits (kurta, kameez): open at both hips over the lower `slit` of the length, so the
    # front and back panels part as the legs stride
    slit_from = (rings - 1) * (1.0 - slit) if slit > 0 else rings
    side = {segs - 1, 0, segs // 2 - 1, segs // 2}  # the faces straddling a = 0 and a = pi
    for i in range(rings - 1):
        for k in range(segs):
            if i >= slit_from and k in side:
                continue
            a0, a1 = i * segs + k, i * segs + (k + 1) % segs
            b0, b1 = (i + 1) * segs + k, (i + 1) * segs + (k + 1) % segs
            faces.append((a0, a1, b1, b0))
    obj = mesh_from(name, verts, faces, material, B.rig, solid=0.003, subsurf=2, groups={"pelvis": 1.0})
    if tuck:  # the dhoti's front pleats hang over the tuck
        pv, pf = [], []
        n = 9
        for i, (c, r) in enumerate(front_r):
            if i == 0:
                continue
            for j in range(n):
                x = -0.055 + 0.11 * j / (n - 1)
                y = c.y - r * 0.92 + (0.008 if j % 2 else -0.004)
                pv.append((x, y, c.z))
        rows = len(pv) // n
        for i in range(rows - 1):
            for j in range(n - 1):
                pf.append((i * n + j, i * n + j + 1, (i + 1) * n + j + 1, (i + 1) * n + j))
        mesh_from(name + "_Pleats", pv, pf, material, B.rig, solid=0.002, subsurf=2, groups={"pelvis": 1.0})
    return obj


def dhoti(B, base, border, name="Dhoti", length=0.0):
    """North Indian dhoti: one wrapped cloth tucked between the legs, front pleats, coloured border."""
    m = fabric(name + "_Cotton", base, border=border, border_at=(0, 0.035), weave=520.0)
    loft(B, name, B.waist_z + 0.005, B.ankle_z + 0.05 + length, m, ease=0.02, flare=0.035, tuck=0.55)
    return m


def blouse(B, col):
    m = fabric("Blouse_Silk", col, weave=800.0, rough=0.55, sheen=0.6)
    under = B.bone["spine_02"].z + 0.03

    def keep(i, co, w):
        if w.get("body", 0) < 0.5:
            return False
        d = B.dominant(i)
        if d in {"spine_02", "spine_03", "clavicle_l", "clavicle_r"}:
            return under < co.z < B.neck_z - 0.01 and not (co.z > B.neck_z - 0.06 and co.y < B.bone["neck_01"].y - 0.03 and abs(co.x) < 0.06)
        if d in ARMS_UP | ARMS_LO:
            return arm_t(B, co, d[-1]) < 0.3
        return False

    shell(B, "Blouse", keep, 0.01, m, solid=0.002, smooth=30, gap=0.009)


def saree(B, col, ghoonghat=True, border=(0.75, 0.52, 0.12)):
    m = fabric("Saree_Cotton", col, border=border, border_at=(0, 0.045), motif=(0.55, 0.36, 0.08), weave=600.0)
    loft(B, "Saree_Skirt", B.waist_z - 0.01, B.ankle_z - 0.035, m, ease=0.016, flare=0.05, pleats=0.02)
    # pallu: a wide band from the right hip, across the chest, over the left shoulder and head (ghoonghat)
    hipR = Vector((-0.16, 0, B.waist_z))
    shL = B.bone["upperarm_l"].copy()

    def keep_band(i, co, w):
        if w.get("body", 0) < 0.5:
            return False
        d = B.dominant(i)
        if d not in TORSO | {"neck_01"} and not (d == "upperarm_l" and co.z > B.shoulder_z - 0.06):
            return False
        if co.z < B.waist_z - 0.04 or co.z > B.neck_z + 0.02:
            return False
        # signed distance to the line hipR -> left shoulder in the x-z plane
        lx, lz = shL.x - hipR.x, shL.z - hipR.z
        L = math.hypot(lx, lz)
        dist = ((co.x - hipR.x) * lz - (co.z - hipR.z) * lx) / L
        # the pallu fans out below the bust and is tucked in at the waist: it covers the midriff
        low = max(0.0, min(1.0, (B.bone["spine_03"].z - co.z) / (B.bone["spine_03"].z - B.waist_z)))
        return -0.09 - 0.1 * low < dist < 0.11 + 0.12 * low

    shell(B, "Saree_Pallu", keep_band, 0.02, m, solid=0.003, subsurf=2, smooth=40, gap=0.016)

    neck_y = B.bone["neck_01"].y
    if not ghoonghat:
        # worn the young way: the pallu over the left shoulder, falling down the back
        def keep_back(i, co, w):
            if w.get("body", 0) < 0.5 or B.dominant(i) not in TORSO:
                return False
            return co.y > B.bone["spine_03"].y and co.x > -0.02 and co.x < 0.2 and B.waist_z - 0.25 < co.z < B.shoulder_z + 0.03

        shell(B, "Saree_PalluBack", keep_back, lambda p: 0.022 + noise.noise(p * 12) * 0.006, m, solid=0.003, subsurf=2, smooth=20, gap=0.018)
        return

    def keep_head(i, co, w):
        if w.get("body", 0) < 0.5:
            return False
        d = B.dominant(i)
        if d == "head":  # frames the face: from the hairline back
            return co.z > B.brow_top + 0.028 or (co.y > B.eye_front + 0.075 and co.z > B.chin_z - 0.02)
        if d == "neck_01":
            return co.y > neck_y - 0.01
        if d in {"spine_03", "clavicle_l", "clavicle_r"}:
            return co.y > neck_y and co.z > B.shoulder_z - 0.07
        return False

    def folds(p):
        below = max(0.0, (B.brow_top - p.z) / 0.25)
        # vertical folds hanging from the crown, deeper as the cloth falls
        fold = math.sin(math.atan2(p.x, p.y - neck_y) * 9.0 + noise.noise(p * 8) * 2.0) * 0.004 * (0.3 + below)
        return 0.016 + 0.016 * below + fold + noise.noise(p * 18) * 0.003

    # it rests on the head: just clear of the scalp (and of a grey hair cap), then pushed out only where hair
    # is (the user: a gap between the head and the pallu; it used to stand 3-6.5 cm off the scalp everywhere)
    g = shell(B, "Saree_Ghoonghat", keep_head, folds, m, solid=0.003, subsurf=2, smooth=6, gap=0.015)
    rest_on_hair(B, g)


def rest_on_hair(B, cloth, clear=0.005):
    """Push a head cloth out from the centre of the head until it lies just outside any hair (cards or
    solid: the farthest hair surface along each ray counts), so it rests on the hair, never inside it."""
    from mathutils.bvhtree import BVHTree
    hairs = [o for o in bpy.data.objects if o.type == "MESH" and o is not cloth and o.name != "HairCap"
             and ("hair" in o.name.lower() or "ponytail" in o.name.lower() or "bob" in o.name.lower())]
    if not hairs:
        return
    dg = bpy.context.evaluated_depsgraph_get()
    trees = [(BVHTree.FromObject(h, dg), h.matrix_world, h.matrix_world.inverted()) for h in hairs]
    centre = Vector((0.0, B.bone["head"].y, B.brow_top - 0.06))
    mw, mwi = cloth.matrix_world, cloth.matrix_world.inverted()
    moved = 0
    for v in cloth.data.vertices:
        wp = mw @ v.co
        d = wp - centre
        dist = d.length
        if dist < 1e-6:
            continue
        d /= dist
        far = 0.0
        for tree, hw, hwi in trees:
            o = hwi @ centre
            dl = (hwi.to_3x3() @ d).normalized()
            start = o
            for _ in range(8):  # walk out through every layer of hair
                loc, _n, _i, t = tree.ray_cast(start, dl, 0.5)
                if loc is None:
                    break
                far = max(far, ((hw @ loc) - centre).length)
                start = loc + dl * 0.0005
        if far + clear > dist:
            v.co = mwi @ (centre + d * (far + clear))
            moved += 1
    cloth.data.update()
    print(f"rest_on_hair: {cloth.name}: {moved} of {len(cloth.data.vertices)} vertices moved out over the hair")


def dupatta(B, col):
    """Dupatta round the neck: a U across the chest, over both shoulders, two ends down the back."""
    m = fabric("Dupatta_Chiffon", col, border=(0.8, 0.62, 0.2), border_at=(0, 0.02), weave=1200.0, rough=0.6, sheen=0.7)
    sp_y = B.bone["spine_03"].y
    zt = B.shoulder_z - 0.05

    def keep(i, co, w):
        d = B.dominant(i) or ""
        # by position, not by bone: the bust belongs to its own bones but the dupatta lies over it
        if w.get("body", 0) < 0.5 or d.startswith(("upperarm", "lowerarm", "hand", "head", "thigh", "calf", "foot")):
            return False
        ax = abs(co.x)
        if co.y < sp_y - 0.01:  # front: the outer ends of the U (the middle is the ribbon below)
            zu = zt - 0.17 * max(0.0, 1.0 - ax / 0.2)
            return abs(co.z - zu) < 0.045 and 0.15 < ax < 0.2
        if co.z > B.shoulder_z - 0.05:  # over the shoulders
            return 0.05 < ax < 0.17
        return abs(ax - 0.1) < 0.05 and co.z > B.waist_z - 0.15  # the ends down the back

    # it lies over the kameez, so it sits well clear of the skin
    shell(B, "Dupatta", keep, lambda p: 0.05 + noise.noise(p * 14) * 0.007, m, solid=0.002, subsurf=2, smooth=24, gap=0.046)

    # the U across the chest: a ribbon cast onto the bust from the front, bridging the hollow between
    cols, verts = 25, []
    xs = [-0.19 + 0.38 * k / (cols - 1) for k in range(cols)]
    hits = {}

    def front_y(x, z):
        key = (round(x, 3), round(z, 3))
        if key not in hits:
            h = B.bvh.ray_cast(Vector((x, -1.0, z)), Vector((0, 1, 0)), 2.0)
            hits[key] = h[0].y if h[0] is not None else sp_y - 0.1
        return hits[key]

    for x in xs:
        zc = zt - 0.14 * max(0.0, math.cos(math.pi / 2 * min(1.0, abs(x) / 0.2))) - 0.004 * noise.noise(Vector((x * 9, 0, 0)))
        lift = 0.035 - 0.015 * min(1.0, abs(x) / 0.19)  # clear of the kameez; closer where it meets the shoulders
        for dz in (0.034, 0.0, -0.034):
            z = zc + dz
            # the most forward chest point nearby (never the arms), so it bridges the hollow between the breasts
            near = [x + o for o in (-0.06, -0.03, 0.0, 0.03, 0.06) if abs(x + o) < 0.15] or [x]
            y = min(front_y(xx, z) for xx in near) - lift
            verts.append(Vector((x, y, z)))
    faces = []
    for c in range(cols - 1):
        a = c * 3
        faces += [(a, a + 3, a + 4, a + 1), (a + 1, a + 4, a + 5, a + 2)]
    mesh_from("Dupatta_Front", verts, faces, m, B.rig, solid=0.002, subsurf=2, groups={"spine_03": 0.8, "spine_02": 0.2})


def nehru_jacket(B, col):
    """Sleeveless band-collar jacket worn over a kurta (bundi): buttons down the front."""
    m = fabric("Jacket_Khadi", col, weave=500.0, rough=0.75, sheen=0.25)
    sp_y = B.bone["spine_03"].y

    def keep(i, co, w):
        if w.get("body", 0) < 0.5:
            return False
        d = B.dominant(i)
        if d not in TORSO:
            return False
        # shoulders stay covered up to the band collar; only a thin seam where the fronts meet
        arm_hole = abs(co.x) > 0.185
        opening = co.y < sp_y - 0.02 and abs(co.x) < 0.005 + 0.012 * max(0.0, (co.z - (B.neck_z - 0.05)) / 0.05)
        return B.hip_z - 0.02 < co.z < B.neck_z + 0.01 and not arm_hole and not opening

    def ease(p):
        t = max(0.0, min(1.0, (B.shoulder_z - p.z) / (B.shoulder_z - B.hip_z)))
        return 0.03 + 0.016 * t

    shell(B, "NehruJacket", keep, ease, m, solid=0.004, smooth=10, gap=0.028)
    btn = principled("JacketButton", (0.75, 0.6, 0.3), rough=0.3, metal=0.6)
    for k in range(5):
        z = B.neck_z - 0.1 - k * (B.neck_z - 0.1 - B.waist_z) / 4
        dd = disc(B, f"JacketButton{k}", 0.012, z, 0.006, btn, offset=0.05, segs=10)
        if dd:
            dd.vertex_groups.clear()
            vg = dd.vertex_groups.new(name="spine_03" if z > B.bone["spine_03"].z else "spine_02")
            vg.add(list(range(len(dd.data.vertices))), 1.0, "REPLACE")


def sadhu_robe(B, col):
    m = fabric("Robe_Ochre", col, weave=420.0, rough=0.9, sheen=0.35)
    hipR = Vector((-0.18, 0, B.waist_z - 0.02))
    shL = B.bone["upperarm_l"].copy()

    def keep(i, co, w):
        if w.get("body", 0) < 0.5:
            return False
        d = B.dominant(i)
        if d not in TORSO and not (d == "upperarm_l" and arm_t(B, co, "l") < 0.45):
            return False
        if co.z < B.waist_z - 0.06 or co.z > B.neck_z - 0.005:
            return False
        lx, lz = shL.x - hipR.x, shL.z - hipR.z
        L = math.hypot(lx, lz)
        dist = ((co.x - hipR.x) * lz - (co.z - hipR.z) * lx) / L
        return dist > -0.1  # everything left-up of the diagonal: bare right shoulder

    shell(B, "Robe_Upper", keep, 0.014, m, solid=0.003, subsurf=2, smooth=14, gap=0.012)
    dhoti(B, col, tuple(x * 0.7 for x in col), name="Robe_Lower", length=-0.03)


def angavastram(B):
    m = fabric("Angavastram", (0.55, 0.12, 0.008), border=(0.6, 0.38, 0.06), border_at=(0, 0.05), axis="Z", weave=700.0,
               rough=0.6, sheen=0.7)
    # two ends hang down the front from over the shoulders; a band crosses the upper back
    def keep(i, co, w):
        if w.get("body", 0) < 0.5:
            return False
        d = B.dominant(i)
        if d not in TORSO | {"neck_01", "upperarm_l", "upperarm_r"}:
            return False
        ax = abs(co.x)
        if co.y > B.bone["spine_03"].y:  # back: a band across the shoulders
            return B.shoulder_z - 0.16 < co.z < B.neck_z - 0.01 and ax < 0.2
        # front: two strips beside the chest, from the shoulder down to the waist
        return 0.08 < ax < 0.17 and B.waist_z - 0.02 < co.z < B.neck_z - 0.015

    shell(B, "Angavastram", keep, 0.014, m, solid=0.002, subsurf=2, smooth=14, gap=0.012)


# --------------------------------------------------------------------------- face / head details
def facial_hair(B, style, color, over=0.0):
    """`over`: how far a long beard must stand off the chest to lie on the clothes there (the sadhu's robe: it hung
    under the robe, and only its tip showed through, a white patch on his chest)."""
    if style == "none":
        return
    mz, mf, cz = B.mouth_z, B.mouth_front, B.chin_z
    head_y = B.bone["head"].y

    def lips(co):
        return abs(co.x) < 0.03 and abs(co.z - mz) < 0.011 and co.y < mf + 0.02

    def keep(i, co, w):
        if w.get("body", 0) < 0.5 or B.dominant(i) not in {"head", "neck_01"}:
            return False
        if lips(co) or co.y > head_y + 0.012:
            return False
        ax = abs(co.x)
        # a full Indian moustache: across the upper lip, its ends turning down past the mouth corners
        moustache = co.y < mf + 0.02 and ((ax < 0.04 and mz + 0.007 < co.z < mz + 0.025) or (0.03 <= ax < 0.047 and mz - 0.006 < co.z < mz + 0.018))
        if style == "moustache":
            return moustache
        if style == "short":
            cheeks = co.z < mz + 0.012 and abs(co.x) > 0.03 and co.y < head_y - 0.01
            lowface = co.z < mz + 0.01 and co.z > cz - 0.012
            return moustache or (lowface and (cheeks or abs(co.x) <= 0.03))
        cheeks = co.z < B.eye_l.z - 0.035 and abs(co.x) > 0.03
        lowface = co.z < mz + 0.01 and co.z > cz - 0.06
        return moustache or (lowface and (cheeks or abs(co.x) <= 0.03))

    density = {"short": 0.5, "full": 0.8, "long": 0.82, "moustache": 0.85}[style]
    hm = hair_material("Beard", color, density=density, scale=1300 if style == "short" else 520, rough=0.6)
    thin = style in ("short",)
    shell(B, "Beard", keep, 0.0012 if thin else 0.003, hm, solid=0.0 if thin else 0.004)
    if style == "long":  # long beard hanging onto the chest
        rings, segs = 14, 24
        verts, faces = [], []
        top = cz + 0.012
        y0 = B.mouth_front + 0.035
        for i in range(rings):
            t = i / (rings - 1)
            z = top - 0.17 * t
            w = 0.042 * (1 - t) ** 0.9 + 0.008
            d = 0.016 * (1 - t) + 0.005
            hit = B.bvh.ray_cast(Vector((0, -1.0, z)), Vector((0, 1, 0)), 2.0)
            chest_y = hit[0].y if hit[0] is not None else y0
            on_chest = max(0.0, min(1.0, (B.neck_z - 0.005 - z) / 0.04))
            yc = min(B.mouth_front + 0.01, chest_y - d - 0.008 - over * on_chest)
            for s in range(segs):
                a = 2 * math.pi * s / segs
                wav = noise.noise(Vector((math.cos(a) * 4, math.sin(a) * 4, t * 3))) * 0.008
                verts.append((math.cos(a) * (w + wav), yc + math.sin(a) * d, z))
        for i in range(rings - 1):
            for s in range(segs):
                a0, a1 = i * segs + s, i * segs + (s + 1) % segs
                b0, b1 = a0 + segs, a1 + segs
                faces.append((a0, a1, b1, b0))
        lm = hair_material("BeardLong", color, density=0.8, scale=380, rough=0.6)
        mesh_from("BeardLong", verts, faces, lm, B.rig, subsurf=2, groups={"head": 1.0})


def surface_strip(B, name, x0, x1, z, width, material, offset=0.0008, steps=36):
    verts, faces = [], []
    for k in range(steps + 1):
        x = x0 + (x1 - x0) * k / steps
        taper = math.sin(math.pi * k / steps) ** 0.35
        for dz in (-width / 2 * taper, width / 2 * taper):
            hit = B.bvh.ray_cast(Vector((x, -1.0, z + dz)), Vector((0, 1, 0)), 2.0)
            if hit[0] is None:
                return None
            loc, n = hit[0], hit[1]
            if n.y > 0:
                n = -n
            verts.append(loc + n * offset)
    for k in range(steps):
        a = k * 2
        faces.append((a, a + 2, a + 3, a + 1))
    return mesh_from(name, verts, faces, material, B.rig, subsurf=0, groups={"head": 1.0})


def disc(B, name, x, z, r, material, offset=0.001, segs=20):
    hit = B.bvh.ray_cast(Vector((x, -1.0, z)), Vector((0, 1, 0)), 2.0)
    if hit[0] is None:
        return None
    c, n = hit[0], hit[1]
    if n.y > 0:
        n = -n
    verts = [c + n * offset]
    for s in range(segs):
        a = 2 * math.pi * s / segs
        p = Vector((x + r * math.cos(a), -1.0, z + r * math.sin(a)))
        h = B.bvh.ray_cast(p, Vector((0, 1, 0)), 2.0)
        verts.append((h[0] if h[0] else c) + n * offset)
    faces = [(0, 1 + s, 1 + (s + 1) % segs) for s in range(segs)]
    return mesh_from(name, verts, faces, material, B.rig, subsurf=0, groups={"head": 1.0})


def tripundra(B, ash=False):
    m = principled("Vibhuti", (0.86, 0.85, 0.8), rough=0.95, bump=0.4, bump_scale=600)
    zc = B.brow_top + 0.022
    for k in range(3):
        surface_strip(B, f"Tripundra{k}", -0.05, 0.05, zc + (k - 1) * 0.0105, 0.0056, m)
    disc(B, "Kumkum", 0, zc + 0.0005, 0.0042, principled("Kumkum", (0.75, 0.04, 0.03), rough=0.7), offset=0.0016)
    if ash:  # ash smeared on the upper arms too (sadhu)
        pass


def bindi(B):
    disc(B, "Bindi", 0, B.eye_l.z + 0.026, 0.0048, principled("BindiRed", (0.7, 0.02, 0.04), rough=0.4), offset=0.0012)


def scalp_stubble(B, color):
    m = hair_material("ScalpStubble", color, density=0.5, scale=2200, rough=0.6)

    def keep(i, co, w):
        return w.get("body", 0) > 0.5 and B.dominant(i) == "head" and co.z > B.brow_top + 0.03 and co.y > B.eye_front + 0.03 - 0.06 \
            and not (co.y < B.eye_front + 0.04 and co.z < B.brow_top + 0.055)

    shell(B, "ScalpStubble", keep, 0.0008, m, solid=0.0, subsurf=1)


def shikha(B, color):
    top = max((B.co[i] for i in B.body_idx if B.dominant(i) == "head"), key=lambda v: v.z)
    crown = Vector((0, top.y + 0.045, top.z - 0.012))
    loc, n = B.nearest(crown)
    verts, faces = [], []
    rings, segs = 12, 10
    for i in range(rings):
        t = i / (rings - 1)
        r = 0.011 * (1 - t) + 0.0025
        p = loc + n * (0.004 + 0.02 * math.sin(t * 1.6)) + Vector((0, 0.05 * t * t, -0.06 * t * t))
        for s in range(segs):
            a = 2 * math.pi * s / segs
            verts.append((p.x + r * math.cos(a), p.y + r * math.sin(a) * 0.8, p.z))
    for i in range(rings - 1):
        for s in range(segs):
            a0, a1 = i * segs + s, i * segs + (s + 1) % segs
            faces.append((a0, a1, a1 + segs, a0 + segs))
    mesh_from("Shikha", verts, faces, hair_material("ShikhaHair", color, density=0.95, scale=500), B.rig, subsurf=2,
              groups={"head": 1.0})


def mala(B, name="Rudraksha", bead_r=0.0058, drop=0.2):
    z_neck = B.neck_z - 0.01
    pts = B.band(z_neck, 0.01, 0.07)
    cy = sum(p.y for p in pts) / len(pts)
    raw = []
    for k in range(220):
        a = 2 * math.pi * k / 220
        front = max(0.0, -math.sin(a))
        r = 0.07 + 0.03 * front
        raw.append(Vector((r * math.cos(a), cy + r * math.sin(a), z_neck - drop * front ** 2.2 - 0.025)))
    path = raw
    for _ in range(3):
        snapped = []
        for p in path:
            loc, normal = B.nearest(p)
            out = p - loc
            nn = out.normalized() if out.length > 1e-5 else normal
            if nn.dot(normal) < 0:
                nn = normal
            snapped.append(loc + nn * (bead_r * 1.15))
        path = [(snapped[i - 1] + snapped[i] * 2 + snapped[(i + 1) % len(snapped)]) / 4 for i in range(len(snapped))]
    beads, acc = [path[0]], 0.0
    spacing = bead_r * 2.1
    for i in range(1, len(path) + 1):
        a, b = path[i - 1], path[i % len(path)]
        seg = (b - a).length
        while acc + seg >= spacing:
            t = (spacing - acc) / seg
            a = a.lerp(b, t)
            seg = (b - a).length
            beads.append(a.copy())
            acc = 0.0
        acc += seg
    bm = bmesh.new()
    for p in beads:
        res = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=bead_r)
        bmesh.ops.translate(bm, verts=res["verts"], vec=p)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(principled(name + "_Bead", (0.17, 0.065, 0.03), rough=0.5, bump=1.0, bump_scale=900))
    o = link_obj(name, me)
    vg = o.vertex_groups.new(name="spine_03")
    vg.add(list(range(len(me.vertices))), 1.0, "REPLACE")
    finish(o, B.rig, subsurf=0)


def janeu(B):
    top = B.bone["upperarm_l"] + Vector((-0.03, 0, 0.03))
    bottom = Vector((-0.17, 0.0, B.waist_z - 0.02))
    center = (top + bottom) / 2
    pts = B.band(center.z, 0.02, 0.2)
    center.y = sum(p.y for p in pts) / len(pts)
    u = (top - bottom).normalized()
    yv = Vector((0, 1, 0))
    yv = (yv - u * yv.dot(u)).normalized()
    path = []
    for k in range(160):
        a = 2 * math.pi * k / 160
        d = u * math.cos(a) + yv * math.sin(a)
        hit = B.bvh.ray_cast(center + d * 0.6, -d, 1.0)
        if hit[0] is None:
            continue
        path.append(hit[0] + (hit[1] if hit[1].dot(d) > 0 else -hit[1]) * 0.0025)
    for _ in range(4):
        path = [(path[i - 1] + path[i] * 2 + path[(i + 1) % len(path)]) / 4 for i in range(len(path))]
    cu = bpy.data.curves.new("Janeu", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 0.0012
    sp = cu.splines.new("POLY")
    sp.points.add(len(path) - 1)
    for p, co in zip(sp.points, path):
        p.co = (co.x, co.y, co.z, 1)
    sp.use_cyclic_u = True
    cu.materials.append(principled("JaneuCotton", (0.86, 0.82, 0.66), rough=0.9, sheen=0.4))
    o = bpy.data.objects.new("Janeu", cu)
    bpy.context.scene.collection.objects.link(o)
    o.parent = B.rig
    o.parent_type = "BONE"
    o.parent_bone = "spine_03"
    o.matrix_world = Matrix.Identity(4)


def glasses(B):
    m = principled("GlassesFrame", (0.05, 0.035, 0.03), rough=0.35)
    lens = principled("GlassesLens", (0.9, 0.9, 0.9), rough=0.05)
    lens.node_tree.nodes["Principled BSDF"].inputs["Transmission Weight"].default_value = 1.0
    lens.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = 0.15
    bm = bmesh.new()
    y = B.eye_front - 0.014
    lens_bm = bmesh.new()
    for e in (B.eye_l, B.eye_r):
        c = Vector((e.x, y, e.z - 0.002))
        res = bmesh.ops.create_circle(bm, cap_ends=False, segments=28, radius=0.022)
        ring = res["verts"]
        for v in ring:
            v.co = Vector((c.x + v.co.x * 1.1, c.y, c.z + v.co.y * 0.82))
        lres = bmesh.ops.create_circle(lens_bm, cap_ends=True, segments=28, radius=0.0215)
        for v in lres["verts"]:
            v.co = Vector((c.x + v.co.x * 1.1, c.y + 0.001, c.z + v.co.y * 0.82))
    me = bpy.data.meshes.new("GlassesRims")
    bm.to_mesh(me)
    bm.free()
    o = link_obj("GlassesRims", me)
    me.materials.append(m)
    # rims as curves: convert the edge rings into a beveled curve
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    bpy.ops.object.convert(target="CURVE")
    o.data.bevel_depth = 0.0016
    o.data.materials.clear()
    o.data.materials.append(m)
    # bridge + temples
    cu = bpy.data.curves.new("GlassesArms", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 0.0013
    for pts in (
        [(B.eye_r.x + 0.022, y, B.eye_r.z + 0.004), (0, y - 0.004, B.eye_r.z + 0.008), (B.eye_l.x - 0.022, y, B.eye_l.z + 0.004)],
        [(B.eye_l.x + 0.024, y, B.eye_l.z + 0.006), (0.072, y + 0.03, B.eye_l.z + 0.008), (0.074, y + 0.1, B.eye_l.z - 0.008)],
        [(B.eye_r.x - 0.024, y, B.eye_r.z + 0.006), (-0.072, y + 0.03, B.eye_r.z + 0.008), (-0.074, y + 0.1, B.eye_r.z - 0.008)],
    ):
        sp = cu.splines.new("POLY")
        sp.points.add(len(pts) - 1)
        for p, co in zip(sp.points, pts):
            p.co = (*co, 1)
    cu.materials.append(m)
    arms = bpy.data.objects.new("GlassesArms", cu)
    bpy.context.scene.collection.objects.link(arms)
    lme = bpy.data.meshes.new("GlassesLens")
    lens_bm.to_mesh(lme)
    lens_bm.free()
    lme.materials.append(lens)
    lo = link_obj("GlassesLens", lme)
    for ob in (o, arms, lo):
        ob.parent = B.rig
        ob.parent_type = "BONE"
        ob.parent_bone = "head"
        ob.matrix_world = Matrix.Identity(4)


def bangles(B, color=(0.8, 0.55, 0.12)):
    m = principled("Bangle", color, rough=0.25, metal=1.0)
    for side in ("l", "r"):
        h = B.bone["hand_" + side]
        e = B.bone["lowerarm_" + side]
        d = (h - e).normalized()
        c = h - d * 0.03
        for k in range(2):
            bpy.ops.mesh.primitive_torus_add(major_radius=0.034, minor_radius=0.0025, location=c - d * k * 0.008)
            t = bpy.context.active_object
            t.rotation_mode = "QUATERNION"
            t.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(d)
            t.data.materials.append(m)
            t.name = f"Bangle_{side}{k}"
            t.parent = B.rig
            t.parent_type = "BONE"
            t.parent_bone = "hand_" + side
            t.matrix_world = Matrix.Translation(t.location) @ t.rotation_quaternion.to_matrix().to_4x4()


# --------------------------------------------------------------------------- pose / render
def relaxed_pose(rig, arm_down=0.9, twist=0.9):
    """A-pose -> arms relaxed at the sides (rotations about the front/back axis in armature space)."""
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="POSE")

    def rot(name, angle, axis="Y"):
        pb = rig.pose.bones[name]
        bpy.context.view_layer.update()
        M = pb.matrix.copy()
        head = M.translation.copy()
        R = Matrix.Translation(head) @ Matrix.Rotation(angle, 4, axis) @ Matrix.Translation(-head)
        pb.matrix = R @ M
        bpy.context.view_layer.update()

    rot("upperarm_l", arm_down)
    rot("upperarm_r", -arm_down)
    for side, sgn in (("l", 1), ("r", -1)):
        pb = rig.pose.bones["lowerarm_" + side]
        bpy.context.view_layer.update()
        M = pb.matrix.copy()
        axis = M.col[1].xyz.normalized()
        head = M.translation.copy()
        pb.matrix = Matrix.Translation(head) @ Matrix.Rotation(sgn * twist, 4, axis) @ Matrix.Translation(-head) @ M
        bpy.context.view_layer.update()
    bpy.ops.object.mode_set(mode="OBJECT")


def setup_render():
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = 900
    sc.render.resolution_y = 1200
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Medium High Contrast"
    try:
        sc.eevee.taa_render_samples = 96
        sc.eevee.use_raytracing = True
        sc.eevee.use_shadows = True
    except AttributeError:
        pass
    w = bpy.data.worlds.new("Studio")
    sc.world = w
    w.use_nodes = True
    bg = w.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (0.21, 0.19, 0.17, 1)
    bg.inputs["Strength"].default_value = 0.22

    def area(name, loc, target, energy, color, size):
        d = bpy.data.lights.new(name, "AREA")
        d.energy, d.color, d.size = energy, color, size
        o = bpy.data.objects.new(name, d)
        o.location = loc
        sc.collection.objects.link(o)
        c = o.constraints.new("TRACK_TO")
        e = bpy.data.objects.new(name + "_t", None)
        e.location = target
        sc.collection.objects.link(e)
        c.target = e
        c.track_axis = "TRACK_NEGATIVE_Z"
        c.up_axis = "UP_Y"

    # golden-hour key (warm, high left), soft sky fill, warm rim from behind
    area("Key", (-1.8, -2.4, 2.6), (0, 0, 1.3), 230, (1.0, 0.86, 0.7), 1.6)
    area("Fill", (2.4, -2.2, 1.5), (0, 0, 1.2), 55, (0.78, 0.86, 1.0), 3.0)
    area("Rim", (0.8, 2.4, 2.4), (0, 0, 1.4), 260, (1.0, 0.8, 0.6), 1.2)
    bpy.ops.mesh.primitive_plane_add(size=20)
    fl = bpy.context.active_object
    fl.name = "Floor"
    fl.data.materials.append(principled("FloorStone", (0.34, 0.29, 0.24), rough=0.85, bump=0.15, bump_scale=40))
    bpy.ops.mesh.primitive_plane_add(size=20, location=(0, 6, 0), rotation=(math.radians(90), 0, 0))
    wall = bpy.context.active_object
    wall.name = "Backdrop"
    wall.data.materials.append(principled("Backdrop", (0.25, 0.22, 0.2), rough=0.95))


def camera(name, loc, target, lens):
    d = bpy.data.cameras.new(name)
    d.lens = lens
    d.dof.use_dof = True
    o = bpy.data.objects.new(name, d)
    o.location = loc
    bpy.context.scene.collection.objects.link(o)
    e = bpy.data.objects.new(name + "_t", None)
    e.location = target
    bpy.context.scene.collection.objects.link(e)
    c = o.constraints.new("TRACK_TO")
    c.target = e
    c.track_axis = "TRACK_NEGATIVE_Z"
    c.up_axis = "UP_Y"
    d.dof.focus_object = e
    d.dof.aperture_fstop = 2.8 if lens > 70 else 5.6
    return o


def render(cam, path):
    sc = bpy.context.scene
    sc.camera = cam
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("rendered", path)


def sheet(paths, out, title_h=0):
    imgs = [bpy.data.images.load(p) for p in paths]
    w, h = imgs[0].size
    import array
    big = array.array("f", [0.0]) * (w * len(imgs) * h * 4)
    W = w * len(imgs)
    for k, im in enumerate(imgs):
        px = array.array("f", [0.0]) * (w * h * 4)
        im.pixels.foreach_get(px)
        for y in range(h):
            s = y * w * 4
            d = (y * W + k * w) * 4
            big[d:d + w * 4] = px[s:s + w * 4]
    res = bpy.data.images.new("sheet", W, h, alpha=True)
    res.pixels.foreach_set(big)
    res.filepath_raw = out
    res.file_format = "PNG"
    res.save()
    print("sheet", out)


# --------------------------------------------------------------------------- main
# --------------------------------------------------------------------------- carried things
def on_bone(o, bone):
    """Ride rigidly on a bone (the export weights it to that bone)."""
    rig = bpy.data.objects[[r.name for r in bpy.data.objects if r.type == "ARMATURE"][0]]
    mw = o.matrix_world.copy()
    o.parent = rig
    o.parent_type = "BONE"
    o.parent_bone = bone
    o.matrix_world = mw


def rounded_box(name, centre, size, mat, bevel=0.02, rot=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=centre)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    if rot:
        o.rotation_euler = rot
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    bv = o.modifiers.new("Bevel", "BEVEL")
    bv.width = bevel
    bv.segments = 2
    ctx_apply(o, bv)
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def ctx_apply(o, mod):
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier=mod.name)


_SURF = {}


def surfaces():
    """BVHs of the body and the clothes that lie on it (what carried things rest on)."""
    if "list" not in _SURF:
        dg = bpy.context.evaluated_depsgraph_get()
        out = []
        for o in bpy.data.objects:
            if o.type != "MESH" or o.parent_type == "BONE":
                continue
            if not (o.name.endswith(".body") or o.name.startswith(("Shirt", "Vest", "Kameez", "Kurta", "Kurti", "Gamcha", "Dupatta", "Collar"))):
                continue
            out.append((o.matrix_world.copy(), BVHTree.FromObject(o.evaluated_get(dg), dg)))
        _SURF["list"] = out
    return _SURF["list"]


def outermost(org, d):
    """The first surface a ray from outside meets (body or clothes), or None."""
    best = None
    for mw, bvh in surfaces():
        inv = mw.inverted()
        hit = bvh.ray_cast(inv @ org, (inv.to_3x3() @ d).normalized())
        if hit[0] is not None:
            p = mw @ hit[0]
            if best is None or (p - org).length < (best - org).length:
                best = p
    return best


def surface_y(B, x, z, back=True):
    """Where the body (or its clothes) is at height z: the back (+y) or the front (-y)."""
    p = outermost(Vector((x, 1.0 if back else -1.0, z)), Vector((0, -1.0 if back else 1.0, 0)))
    return p.y if p else None


def ribbon(name, pts, width, thick, mat):
    """A flat strap through the points, its width across x."""
    verts, faces = [], []
    for p in pts:
        verts += [(p.x - width / 2, p.y, p.z), (p.x + width / 2, p.y, p.z)]
    for k in range(len(pts) - 1):
        i = 2 * k
        faces.append((i, i + 1, i + 3, i + 2))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    o = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(o)
    so = o.modifiers.new("Solid", "SOLIDIFY")
    so.thickness = thick
    so.offset = 1.0
    ctx_apply(o, so)
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def strap_path(B, x, z_front, z_back, mid_y):
    """Down the front from z_front up over the shoulder and down the back to z_back, on the cloth."""
    import math
    zs = B.shoulder_z - 0.1
    pts = []
    for k in range(8):  # the front, from below up to the shoulder's height
        z = z_front + (zs - z_front) * k / 8
        p = outermost(Vector((x, -1.0, z)), Vector((0, 1.0, 0)))
        if p:
            pts.append(p + Vector((0, -0.004, 0)))
    c = Vector((x, mid_y, zs))
    for k in range(17):  # over the shoulder: front (-y) through the top (+z) to the back (+y)
        t = math.radians(-90 + 180 * k / 16)
        d = Vector((0, math.sin(t), math.cos(t)))
        p = outermost(c + d * 0.5, -d)
        # never up on the head (an ear beside the ray, well above the neck's base). Not lower: the
        # shirt over the shoulder ridge reaches just above the neck's base, and the strap went under it
        if p and p.z < B.neck_z + 0.03:
            pts.append(p + d * 0.004)
    for k in range(1, 6):  # the back, down into the bag
        z = zs - (zs - z_back) * k / 5
        p = outermost(Vector((x, 1.0, z)), Vector((0, -1.0, 0)))
        if p:
            pts.append(p + Vector((0, 0.004, 0)))
    return pts


def join(parts, name):
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    return o


def backpack(B, col, school=False):
    """A backpack (or a school bag) on the back, its straps over the shoulders and under the arms."""
    _SURF.clear()
    m = fabric("Bag_Canvas", col, weave=600.0, rough=0.85, sheen=0.2)
    strap = principled("Bag_Strap", tuple(v * 0.55 for v in col), rough=0.8)
    w, h, d = (0.26, 0.3, 0.11) if school else (0.3, 0.44, 0.17)
    top = B.shoulder_z - 0.05
    zc = top - h / 2
    yb = surface_y(B, 0.0, zc, back=True)
    parts = [rounded_box("BagBody", (0, yb + d / 2 + 0.006, zc), (w, d, h), m, bevel=0.035)]
    parts.append(rounded_box("BagPocket", (0, yb + d + 0.018, zc - h * 0.2), (w * 0.75, 0.05, h * 0.38), m, bevel=0.018))
    mid_y = (surface_y(B, 0.0, B.shoulder_z - 0.1, back=True) + surface_y(B, 0.0, B.shoulder_z - 0.1, back=False)) / 2
    for sx in (-1, 1):
        pts = strap_path(B, sx * 0.6 * abs(B.bone["upperarm_l"].x), B.shoulder_z - 0.24, top - 0.06, mid_y)
        parts.append(ribbon(f"Strap{sx}", pts, 0.038, 0.005, strap))
    on_bone(join(parts, "SchoolBag" if school else "Backpack"), "spine_03")


def sunhat(B, col):
    """A traveller's soft cotton bucket hat: a crown over the hair, a brim sloping down all round."""
    import math
    m = fabric("Hat_Cotton", col, weave=700.0, rough=0.9, sheen=0.2)
    eye = (B.eye_l + B.eye_r) / 2
    cy = eye.y + 0.08
    z0 = B.brow_top + 0.045
    top = B.height + 0.03
    N = 32
    rings = [  # (radius x, radius y, z) from the brim's edge in, up the crown, to the top
        (0.172, 0.187, z0 - 0.025), (0.14, 0.155, z0 - 0.009), (0.112, 0.126, z0 + 0.004),
        (0.108, 0.122, (z0 + top) / 2), (0.1, 0.112, top - 0.012), (0.075, 0.084, top), (0.0, 0.0, top + 0.004),
    ]
    verts, faces = [], []
    for rx, ry, z in rings:
        for k in range(N):
            a = 2 * math.pi * k / N
            verts.append((rx * math.cos(a), cy + ry * math.sin(a), z))
    for r in range(len(rings) - 1):
        for k in range(N):
            i, j = r * N + k, r * N + (k + 1) % N
            faces.append((i, j, j + N, i + N))
    me = bpy.data.meshes.new("SunHat")
    me.from_pydata(verts, [], faces)
    hat = bpy.data.objects.new("SunHat", me)
    bpy.context.collection.objects.link(hat)
    so = hat.modifiers.new("Solid", "SOLIDIFY")
    so.thickness = 0.005
    so.offset = 1.0
    ctx_apply(hat, so)
    hat.data.materials.append(m)
    for p in hat.data.polygons:
        p.use_smooth = True
    on_bone(hat, "head")


def camera_strap(B):
    """A camera on the chest."""
    m = principled("Camera_Body", (0.03, 0.03, 0.03), rough=0.4)
    z = B.shoulder_z - 0.2
    yf = surface_y(B, 0.02, z, back=False)
    cam = rounded_box("Camera", (0.02, yf - 0.035, z), (0.12, 0.06, 0.08), m, bevel=0.01)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.026, depth=0.05, location=(0.02, yf - 0.085, z), rotation=(1.5708, 0, 0))
    lens = bpy.context.active_object
    lens.data.materials.append(m)
    _SURF.clear()
    mid_y = (surface_y(B, 0.0, B.shoulder_z - 0.1, back=True) + surface_y(B, 0.0, B.shoulder_z - 0.1, back=False)) / 2
    strap = principled("Camera_Strap", (0.05, 0.05, 0.05), rough=0.8)
    parts = [cam, lens] + [ribbon(f"CamStrap{sx}", strap_path(B, sx * 0.058, z + 0.03, B.shoulder_z - 0.06, mid_y), 0.016, 0.003, strap) for sx in (-1, 1)]
    on_bone(join(parts, "Camera"), "spine_03")


def make(cid):
    c = CAST[cid]
    clear_scene()
    body, rig = build_human(cid, c)
    blend_skin(body, c)
    tint(part_obj("high-poly"), (0.2, 0.13, 0.1))  # dark-brown irises
    tint(part_obj("eyelashes"), (0.05, 0.04, 0.035))
    bg = c.get("brow_grey", 0.0)
    tint(part_obj("eyebrow"), (0.06, 0.05, 0.045) if bg < 0.3 else (0.55, 0.53, 0.5), grey=bg, value=1.0 + bg * 1.6)
    if c.get("hair"):
        hobj = part_obj(c["hair"].replace(".mhclo", ""))
        if c["hair_col"][0] == "black":
            tint(hobj, (0.07, 0.055, 0.05))
        elif c["hair_col"][0] == "col":
            tint(hobj, c["hair_col"][1])
        else:
            g = c["hair_col"][1]
            tint(hobj, (0.75, 0.72, 0.68), grey=1.0, value=1.0 + g * 2.2)

    B = Body(body, rig)
    if c["outfit"] not in ("priest", "sadhu"):  # bare chests stay as they are
        B.drape_chest()
    outfit = c["outfit"]
    beard_col = c.get("beard_col") or ((0.04, 0.035, 0.03) if c.get("beard_grey", 0) < 0.3 else (0.5, 0.48, 0.45))
    facial_hair(B, c.get("facial_hair", "none"), beard_col, over=0.03 if outfit == "sadhu" else 0.0)
    if outfit == "casual":
        # a college boy: casual shirt, sleeves rolled up below the elbow, over jeans
        shirt(B, c["shirt"], sleeve=c.get("sleeve", 0.62))
        if c.get("pants"):
            trousers(B, c["pants"])  # formal-ish pant
        else:
            jeans(B)
    elif outfit == "kurta_jeans":
        kurta(B, c["kurta"], hem=-0.1)  # a modern kurta over jeans: mid-thigh
        jeans(B)
    if c.get("kalava"):
        # red kalava thread on the right wrist
        h = B.bone["hand_r"]
        bpy.ops.mesh.primitive_torus_add(major_radius=0.031, minor_radius=0.0018, location=h + (B.bone["lowerarm_r"] - h).normalized() * 0.025)
        k = bpy.context.active_object
        k.name = "Kalava"
        k.rotation_mode = "QUATERNION"
        k.rotation_quaternion = Vector((0, 0, 1)).rotation_difference((h - B.bone["lowerarm_r"]).normalized())
        k.data.materials.append(principled("KalavaRed", (0.6, 0.03, 0.02), rough=0.8))
        k.parent = rig
        k.parent_type = "BONE"
        k.parent_bone = "hand_r"
        k.matrix_world = Matrix.Translation(k.location) @ k.rotation_quaternion.to_matrix().to_4x4()
    if outfit in ("casual", "kurta_jeans"):
        pass
    elif outfit == "shirt_pants":
        shirt(B, c["shirt"], sleeve=c.get("sleeve", 0.93), tie=c.get("tie"))
        trousers(B, c["pants"])
    elif outfit == "shirt_jeans":
        shirt(B, c["shirt"], sleeve=c.get("sleeve", 0.93))
        jeans(B)
    elif outfit == "salwar":
        kurta(B, c["kameez"], hem=0.12, sleeve=0.75, name="Kameez", border=c.get("kameez_border"), flare_out=0.06)
        trousers(B, c["salwar"], name="Salwar")
        dupatta(B, c["dupatta"])
        if c.get("bangles", True):
            bangles(B)
    elif outfit == "kurti_jeans":
        kurta(B, c["kameez"], hem=-0.12, sleeve=0.6, name="Kurti", flare_out=0.045)
        jeans(B)
    elif outfit == "kurta_jacket":
        kurta(B, c["kurta"], sleeve=0.93)
        trousers(B, c["pants"], name="Pyjama")
        nehru_jacket(B, c["jacket"])
    elif outfit == "vest_pants":
        vest(B, c["vest"])
        trousers(B, c["pants"])
        gamcha(B, c["gamcha"])
    elif outfit == "vest_dhoti":
        # what a poor or working man wears over his dhoti: an old half-sleeve kurta or shirt (the
        # body-vertex vest came out as a ragged strapless tube on these thin bodies), or a vest
        top = c.get("top", "vest")
        if top == "kurta":
            kurta(B, c["vest"], hem=-0.12, sleeve=0.45)
        elif top == "shirt":
            shirt(B, c["vest"], sleeve=0.45)
        else:
            vest(B, c["vest"])
        dhoti(B, c["dhoti"], c["dhoti_border"], length=c.get("dhoti_length", 0.0))
        if c.get("gamcha"):
            gamcha(B, c["gamcha"])
    elif outfit == "tourist":
        shirt(B, c["shirt"], sleeve=c.get("sleeve", 0.45))
        trousers(B, c["pants"], shorts=c.get("shorts", False))
    elif outfit == "kurta_pyjama":
        kurta(B, c["kurta"])
        trousers(B, c["pants"], name="Pyjama")
    elif outfit == "priest":
        # bare-chested with janeu and mala, as a pujari performs the aarti (the skin-tight
        # angavastram strips read as odd panels on the chest: angavastram() is kept for later)
        dhoti(B, (0.7, 0.64, 0.5), (0.6, 0.18, 0.01), length=-0.02)
    elif outfit == "sadhu":
        sadhu_robe(B, (0.42, 0.1, 0.008))
    elif outfit == "saree":
        blouse(B, c.get("blouse", (0.012, 0.06, 0.03)))
        saree(B, c["saree"], ghoonghat=c.get("ghoonghat", True), border=c.get("border", (0.75, 0.52, 0.12)))
        bangles(B)
    if c.get("hair_cap"):  # grey hair parted in the middle, visible under the ghoonghat
        hm = hair_material("HairCap", c.get("cap_col", (0.42, 0.4, 0.38)), density=0.97, scale=380, rough=0.5)

        def keep_cap(i, co, w):
            return w.get("body", 0) > 0.5 and B.dominant(i) == "head" and co.z > B.brow_top + 0.012 \
                and not (co.y > B.eye_front + 0.11 and co.z < B.brow_top + 0.04)

        shell(B, "HairCap", keep_cap, 0.006, hm, solid=0.006, subsurf=1, smooth=4, gap=0.005)
    if c.get("shaved"):
        scalp_stubble(B, (0.05, 0.045, 0.04))
    if c.get("shikha"):
        shikha(B, (0.05, 0.045, 0.04))
    if c.get("tripundra"):
        tripundra(B, ash=c.get("ash", False))
    if c.get("bindi"):
        bindi(B)
    if c.get("tilak"):
        tilak(B)
    if c.get("mala"):
        mala(B)
    if c.get("janeu"):
        janeu(B)
    if c.get("glasses"):
        glasses(B)
    if c.get("bag"):
        backpack(B, c["bag"], school=True)
    if c.get("backpack"):
        backpack(B, c["backpack"])
    if c.get("sunhat"):
        sunhat(B, c["sunhat"])
    if c.get("camera"):
        camera_strap(B)

    relaxed_pose(rig)
    setup_render()
    H = B.height
    eye = (B.eye_l + B.eye_r) / 2
    face_t = Vector((0, eye.y + 0.02, eye.z - 0.035))
    cams = [
        ("face", camera("CamFace", face_t + Vector((-0.22, -0.62, 0.03)), face_t, 85)),
        ("three_quarter", camera("Cam34", Vector((-1.75, -2.6, H * 0.62)), Vector((0, 0, H * 0.53)), 50)),
        ("front", camera("CamFront", Vector((0, -3.4, H * 0.56)), Vector((0, 0, H * 0.52)), 50)),
    ]
    paths = []
    for tag, cam in cams:
        p = os.path.join(RENDER_DIR, f"{cid}_{tag}.png")
        render(cam, p)
        paths.append(p)
    sheet(paths, os.path.join(RENDER_DIR, f"{cid}_sheet.png"))
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLEND_DIR, f"{cid}.blend"))


args = sys.argv[sys.argv.index("--") + 2:] if "--" in sys.argv else []
for cid in (args or list(CAST)):
    make(cid)
