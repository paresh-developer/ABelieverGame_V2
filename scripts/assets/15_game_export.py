"""
Game export of a reviewed character: light, rigged, one baked texture. Fully local.

  blender-launcher.exe --background blend/characters/<id>.blend --python scripts/run.py -- scripts/assets/15_game_export.py <id> [target_tris]

What it does (the .blend is never saved):
  1. Clears cameras/lights/props; drops teeth, tongue, eyelashes (unseen in game, costly).
  2. Bakes the current pose in as the rest pose (arms down, matching the game's standing pose).
  3. Removes body skin hidden under the clothes (saves triangles, and nothing can poke through).
  4. Decimates body + clothes + shoes to the budget; keeps hair cards and eyes as cut-out detail.
  5. Bakes every material (skin textures, procedural cotton/denim, shoes) from the full-detail
     model onto ONE atlas; stubble, eyebrows and hair are baked over the skin as a coloured layer.
  6. Writes game/public/assets/characters/<id>.glb (mesh + skin, materials: atlas | shoes | detail)
     and <id>_atlas.jpg (1024), <id>_atlas_512.jpg, <id>_detail.png (hair + eyes, RGBA).
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

CID = sys.argv[sys.argv.index("--") + 2] if len(sys.argv) > sys.argv.index("--") + 2 else "arjun"
TARGET = int(sys.argv[sys.argv.index("--") + 3]) if len(sys.argv) > sys.argv.index("--") + 3 else 4600
# a light body for phones (< 4000 tris) is written under its own name: <id>_lo.glb + its own textures
NAME = CID if TARGET >= 4000 else CID + "_lo"
PROJECT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(PROJECT, "game", "public", "assets", "characters")
TMP = os.path.join(PROJECT, "blend", "export_tmp")
os.makedirs(OUT, exist_ok=True)
os.makedirs(TMP, exist_ok=True)
BAKE = 2048  # bake big, downsample: clean edges

scene = bpy.context.scene
vl = bpy.context.view_layer


def log(*a):
    print("[export]", *a, flush=True)


def ctx(active, sel=None):
    sel = sel if sel is not None else [active]
    for o in bpy.data.objects:
        o.select_set(o in sel)
    vl.objects.active = active
    return bpy.context.temp_override(object=active, active_object=active, selected_objects=sel, selected_editable_objects=sel)


def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


# ----------------------------------------------------------------------------------------- 1. clean
rig = next(o for o in bpy.data.objects if o.type == "ARMATURE")
# beveled curves on the rig (glasses rims and arms) become meshes so they bake and skin too
for o in list(bpy.data.objects):
    if o.type == "CURVE" and o.parent == rig:
        with ctx(o):
            bpy.ops.object.convert(target="MESH")
for o in list(bpy.data.objects):
    keep = o.type == "ARMATURE" or (o.type == "MESH" and o.parent == rig)
    low = o.name.lower()
    if not keep or any(k in low for k in ("teeth", "tongue", "eyelash", "glasseslens")):
        bpy.data.objects.remove(o, do_unlink=True)
meshes = [o for o in bpy.data.objects if o.type == "MESH"]
for o in meshes:
    o.hide_set(False)
    o.hide_viewport = False
log("parts", [(o.name, tris(o)) for o in meshes])

for o in meshes:
    if o.data.shape_keys:
        with ctx(o):
            bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
    for m in list(o.modifiers):
        if m.type in ("SUBSURF", "SOLIDIFY") or (m.type == "MASK" and m.name.startswith("Delete.")):
            o.modifiers.remove(m)
    for m in list(o.modifiers):
        if m.type == "MASK":
            with ctx(o):
                bpy.ops.object.modifier_move_to_index(modifier=m.name, index=0)
                bpy.ops.object.modifier_apply(modifier=m.name)
    # rigid parts parented to a bone (kalava) become skinned to that bone
    if o.parent_type == "BONE" and o.parent_bone:
        mw = o.matrix_world.copy()
        vg = o.vertex_groups.new(name=o.parent_bone)
        vg.add(range(len(o.data.vertices)), 1.0, "REPLACE")
        o.parent_type = "OBJECT"
        o.matrix_world = mw
    if not any(m.type == "ARMATURE" for m in o.modifiers):
        if not o.vertex_groups:
            vg = o.vertex_groups.new(name="hand_r")
            vg.add(range(len(o.data.vertices)), 1.0, "REPLACE")
        a = o.modifiers.new("Armature", "ARMATURE")
        a.object = rig

# ----------------------------------------------------------------------------------------- 2. pose → rest
posed = any(pb.rotation_quaternion != pb.rotation_quaternion.__class__((1, 0, 0, 0)) or pb.rotation_euler.to_quaternion().angle > 1e-4 for pb in rig.pose.bones)
log("rig posed:", posed)
for o in meshes:
    arm = next(m for m in o.modifiers if m.type == "ARMATURE")
    with ctx(o):
        bpy.ops.object.modifier_copy(modifier=arm.name)
        bpy.ops.object.modifier_move_to_index(modifier=arm.name, index=0)
        bpy.ops.object.modifier_apply(modifier=arm.name)
with ctx(rig):
    bpy.ops.object.mode_set(mode="POSE")
    bpy.ops.pose.select_all(action="SELECT")
    bpy.ops.pose.armature_apply(selected=False)
    bpy.ops.object.mode_set(mode="OBJECT")

# ----------------------------------------------------------------------------------------- 3. hidden skin
def world_bvh(objs):
    verts, polys = [], []
    for o in objs:
        base = len(verts)
        verts += [o.matrix_world @ v.co for v in o.data.vertices]
        polys += [[base + i for i in p.vertices] for p in o.data.polygons]
    return BVHTree.FromPolygons(verts, polys) if polys else None


def part(key):
    k = key.lower()
    return [o for o in meshes if k in o.name.lower()]


body = next(o for o in meshes if o.name.endswith(".body"))
# every garment that lies on the skin (overlays that hover over other cloth - dupatta, tie, gamcha - are left out)
COVERING = ("Kurta", "Kameez", "Kurti", "Saree", "Robe", "Dhoti", "Blouse", "Petticoat", "Shirt", "Trousers", "Pyjama",
            "Salwar", "Vest", "Jeans", "NehruJacket", "Angavastram")
cloth = [o for o in meshes if o.name.startswith(COVERING)]
log("cloth covering the body:", [o.name for o in cloth])
# drapes (pallu, ghoonghat, angavastram) hang loose beside the arms and chest: they hide only
# skin they actually touch, otherwise the arm under a pallu gets holes you can see past it
DRAPE = ("pallu", "ghoonghat", "angavastram", "dupatta", "shawl")
wrap = [o for o in cloth if not any(d in o.name.lower() for d in DRAPE)]
drape = [o for o in cloth if o not in wrap]
dbvh = world_bvh(drape) if drape else None
bvh = world_bvh(wrap) if wrap else None
if bvh or dbvh:
    bm = bmesh.new()
    bm.from_mesh(body.data)
    bm.verts.ensure_lookup_table()
    mw = body.matrix_world
    nmat = mw.to_3x3().inverted().transposed()
    covered = set()
    for v in bm.verts:
        p = mw @ v.co
        n = (nmat @ v.normal).normalized()
        hit = bvh.ray_cast(p - n * 0.004, n, 0.07) if bvh else (None,)
        near = bvh.find_nearest(p, 0.012) if bvh else (None,)
        dnear = dbvh.find_nearest(p, 0.006) if dbvh else (None,)
        if hit[0] is not None or near[0] is not None or dnear[0] is not None:
            covered.add(v.index)
    gone = [f for f in bm.faces if all(v.index in covered for v in f.verts)]
    bmesh.ops.delete(bm, geom=gone, context="FACES")
    bm.to_mesh(body.data)
    bm.free()
    log("removed hidden body faces:", len(gone), "body tris now", tris(body))

# ----------------------------------------------------------------------------------------- 4. high / low sets
overlay_names = ("beard", "eyebrow", "moustache", "stubble")
def has_image(o):
    return len(o.data.uv_layers) > 0 and any(
        n.type == "TEX_IMAGE" and n.image for sl in o.material_slots if sl.material and sl.material.node_tree for n in sl.material.node_tree.nodes)


# alpha hair cards (MPFB hair with its image) go to the detail texture; scripted hair (shikha,
# hair cap: procedural materials, no UVs) is solid and bakes into the atlas like the clothes
hair = [o for o in meshes if any(k in o.name.lower() for k in ("short", "long0", "hair", "bun", "ponytail", "braid", "shikha")) and has_image(o)]
eyes = [o for o in meshes if o.name.lower().endswith("high-poly") or "eye" in o.name.lower() and "brow" not in o.name.lower()]
overlays = [o for o in meshes if any(k in o.name.lower() for k in overlay_names)]
shoes = [o for o in meshes if "shoe" in o.name.lower() or "chappal" in o.name.lower() or "sandal" in o.name.lower()]
opaque = [o for o in meshes if o not in hair + eyes + overlays + shoes]
log("opaque", [o.name for o in opaque], "shoes", [o.name for o in shoes], "hair", [o.name for o in hair], "eyes", [o.name for o in eyes], "overlays", [o.name for o in overlays])


def dup(objs, name):
    copies = []
    for o in objs:
        c = o.copy()
        c.data = o.data.copy()
        scene.collection.objects.link(c)
        copies.append(c)
    if not copies:
        return None
    with ctx(copies[0], copies):
        bpy.ops.object.join()
    j = copies[0]
    j.name = name
    return j


atlas_mat = bpy.data.materials.new("atlas")
shoes_mat = bpy.data.materials.new("shoes")
detail_mat = bpy.data.materials.new("detail")


def set_only_material(o, m):
    o.data.materials.clear()
    o.data.materials.append(m)
    for p in o.data.polygons:
        p.material_index = 0


# tag every face with the object it came from: the bake then fills each low face only from its
# own source, so a sleeve never picks up the arm under it and a pallu never paints the arm
bake_src = opaque + shoes
for i, o in enumerate(bake_src):
    a = o.data.attributes.get("srcid") or o.data.attributes.new("srcid", "INT", "FACE")
    a.data.foreach_set("value", [i] * len(o.data.polygons))

low = dup(opaque, "LOW")
set_only_material(low, atlas_mat)
low_shoes = dup(shoes, "LOW_SHOES")
if low_shoes:
    set_only_material(low_shoes, shoes_mat)
    with ctx(low, [low, low_shoes]):
        bpy.ops.object.join()

# decimate to the budget (symmetric, weights are interpolated)
cur = tris(low)
ratio = min(1.0, TARGET / max(1, cur))
# hands keep their detail: at ~20% everywhere the gaps between the fingers collapse and the
# fingers fuse in pairs ("stitched"). Decimate in two passes on face selections: the hands
# gently, the rest of the body (broad, flat areas) harder, so the total still meets the budget.
HAND = ("hand_", "thumb_", "index_", "middle_", "ring_", "pinky_")
hand_ids = {g.index for g in low.vertex_groups if g.name.startswith(HAND)}
def hand_w(v):
    return sum(g.weight for g in v.groups if g.group in hand_ids)
# only the body's own skin counts as hand (bangles, rings and cuffs decimate like clothes)
body_id = bake_src.index(body) if body in bake_src else -1
_sid = [0] * len(low.data.polygons)
if low.data.attributes.get("srcid"):
    low.data.attributes["srcid"].data.foreach_get("value", _sid)
def is_hand_face(p):
    return _sid[p.index] == body_id and all(hand_w(low.data.vertices[i]) > 0.5 for i in p.vertices)
is_hand = [is_hand_face(p) for p in low.data.polygons]
H = sum(len(p.vertices) - 2 for p, h in zip(low.data.polygons, is_hand) if h)  # hand triangles
cur_t = tris(low)
# full bodies: hands keep 40%; light (phone) bodies are only seen from afar, decimate evenly
rh = min(1.0, 0.35 if TARGET >= 4000 else ratio)
rest = max(1, cur_t - H)
# never thin the body/clothes below 80% of the even ratio: sleeve and hem edges go ragged
rr = max(0.8 * ratio, min(1.0, (TARGET - H * rh) / rest))
def dec_sel(select_hand, r):
    with ctx(low):
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_mode(type="FACE")
        bpy.ops.mesh.select_all(action="DESELECT")
        bpy.ops.object.mode_set(mode="OBJECT")
        _sid[:] = [0] * len(low.data.polygons)
        low.data.attributes["srcid"].data.foreach_get("value", _sid)
        for p, h in zip(low.data.polygons, [is_hand_face(p) for p in low.data.polygons]):
            p.select = h == select_hand
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.decimate(ratio=r, use_symmetry=True, symmetry_axis="X")
        bpy.ops.object.mode_set(mode="OBJECT")
if H and ratio < 1.0 and TARGET >= 4000:
    dec_sel(False, rr)
    dec_sel(True, rh)
    log("hand faces", H, "kept ratio", rh, "rest ratio", round(rr, 3))
elif ratio < 1.0:
    d = low.modifiers.new("Decimate", "DECIMATE")
    d.ratio = ratio
    d.use_symmetry = True
    d.symmetry_axis = "X"
    d.use_collapse_triangulate = True
    with ctx(low):
        bpy.ops.object.modifier_move_to_index(modifier="Decimate", index=0)
        bpy.ops.object.modifier_apply(modifier="Decimate")
with ctx(low):
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.object.mode_set(mode="OBJECT")
for p in low.data.polygons:
    p.use_smooth = True
log("low opaque tris", cur, "->", tris(low))

# atlas UVs: smart project, with the head (face) given ~2.5x texel density
uv = low.data.uv_layers.new(name="atlas")
low.data.uv_layers.active = uv
head_vg = low.vertex_groups.get("head")
saved = [v.co.copy() for v in low.data.vertices]
if head_vg:
    hi = head_vg.index
    hv = [v for v in low.data.vertices if any(g.group == hi and g.weight > 0.5 for g in v.groups)]
    if hv:
        c = sum((v.co for v in hv), Vector()) / len(hv)
        for v in hv:
            v.co = c + (v.co - c) * 1.6  # area x2.6
with ctx(low):
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.006, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(margin=0.006, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")
for v, co in zip(low.data.vertices, saved):
    v.co = co

# ----------------------------------------------------------------------------------------- 5. bake
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 8
scene.render.bake.margin = 24


def image(name, size, alpha=False, fill=(0, 0, 0, 0)):
    img = bpy.data.images.new(name, size, size, alpha=alpha, float_buffer=False)
    img.generated_color = fill
    return img


def target(mat, img):
    mat.use_nodes = True
    nt = mat.node_tree
    n = nt.nodes.get("BAKE") or nt.nodes.new("ShaderNodeTexImage")
    n.name = "BAKE"
    n.image = img
    nt.nodes.active = n
    for x in nt.nodes:
        x.select = x.name == n.name


def bake(kind, sources, into):
    """Bake `sources` (selected) onto LOW (active), writing only into materials listed in `into`."""
    sink = image("sink", 64)
    for m in (atlas_mat, shoes_mat):
        target(m, into.get(m.name, sink))
    for s in sources:
        s.hide_render = False
    with ctx(low, sources + [low]):
        kw = dict(type=kind, use_selected_to_active=True, cage_extrusion=0.02, max_ray_distance=0.07, margin=24, use_clear=False)
        if kind == "DIFFUSE":
            kw["pass_filter"] = {"COLOR"}
        try:
            r = bpy.ops.object.bake(**kw)
        except RuntimeError as e:
            r = f"ERROR {e}"
    log("bake", kind, [o.name for o in sources], "->", list(into), r, "low uv", [u.name for u in low.data.uv_layers], "active", low.data.uv_layers.active.name)


def px(img):
    a = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(img.size[1], img.size[0], 4)


atlas = image("atlas_bake", BAKE, fill=(0.5, 0.5, 0.5, 1))
sa = low.data.attributes.get("srcid")
if sa is None:  # fallback: one pass over everything (old behaviour)
    bake("DIFFUSE", list(opaque), {"atlas": atlas})
    if shoes:
        bake("DIFFUSE", shoes, {"shoes": atlas})
else:
    ids = [0] * len(low.data.polygons)
    sa.data.foreach_get("value", ids)
    mat_idx = [0] * len(low.data.polygons)
    low.data.polygons.foreach_get("material_index", mat_idx)
    pass_mat = bpy.data.materials.new("bake_pass")
    low.data.materials.append(pass_mat)
    slot = len(low.data.materials) - 1
    sink = image("sink", 64)
    comp = np.zeros((BAKE, BAKE, 4), dtype=np.float32)
    # the DIFFUSE colour pass of a metal is black: bake bangles, buttons and zari as plain colour
    metal_undo = []
    for o in bake_src:
        for sl in o.material_slots:
            m = sl.material
            if m and m.node_tree:
                for n in m.node_tree.nodes:
                    if n.type == "BSDF_PRINCIPLED" and not n.inputs["Metallic"].is_linked and n.inputs["Metallic"].default_value > 0:
                        metal_undo.append((n, n.inputs["Metallic"].default_value))
                        n.inputs["Metallic"].default_value = 0.0
    for i, src in enumerate(bake_src):
        faces = [k for k, v in enumerate(ids) if v == i]
        if not faces:
            continue
        low.data.polygons.foreach_set("material_index", [slot if v == i else m for v, m in zip(ids, mat_idx)])
        img = image(f"pass{i}", BAKE, fill=(0, 0, 0, 0))
        target(atlas_mat, sink)
        target(shoes_mat, sink)
        target(pass_mat, img)
        src.hide_render = False
        with ctx(low, [src, low]):
            try:
                r = bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"}, use_selected_to_active=True,
                                        cage_extrusion=0.02, max_ray_distance=0.1, margin=0, use_clear=False)
            except RuntimeError as e:
                r = f"ERROR {e}"
        P = px(img)
        m = (P[..., 3] > 0.5) & (comp[..., 3] < 0.5)
        comp[m] = P[m]
        log("bake pass", src.name, len(faces), "faces", r, "px", int(m.sum()))
        bpy.data.images.remove(img)
    low.data.polygons.foreach_set("material_index", mat_idx)
    low.data.materials.pop(index=slot)
    for n, v in metal_undo:
        n.inputs["Metallic"].default_value = v
    # gutters: grow each island outwards so mipmaps / bilinear never sample the grey background
    for _ in range(24):
        a = comp[..., 3] > 0.5
        if a.all():
            break
        acc = np.zeros_like(comp[..., :3])
        cnt = np.zeros(comp.shape[:2], dtype=np.float32)
        for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            sh = np.roll(np.roll(comp, dy, 0), dx, 1)
            ok = sh[..., 3] > 0.5
            acc[ok] += sh[ok][:, :3]
            cnt[ok] += 1
        grow = (~a) & (cnt > 0)
        comp[grow, :3] = acc[grow] / cnt[grow][:, None]
        comp[grow, 3] = 1
    rest = comp[..., 3] < 0.5
    comp[rest] = (0.5, 0.5, 0.5, 1)
    atlas.pixels.foreach_set(comp.ravel())
P0 = px(atlas)
log("base colour baked: mean", P0[..., :3].mean(), "std", P0[..., :3].std())


def emission_swap(objs, what):
    """Rewire each overlay material: emission = its base colour, or its alpha (grey)."""
    undo = []
    for o in objs:
        for slot in o.material_slots:
            m = slot.material
            if not m or not m.node_tree:
                continue
            nt = m.node_tree
            out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
            b = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
            em = nt.nodes.new("ShaderNodeEmission")
            sock = b.inputs["Base Color" if what == "colour" else "Alpha"] if b else None
            if sock is not None and sock.is_linked:
                lk = sock.links[0]
                src = lk.from_socket
                # eyebrow/hair images: alpha comes from the texture's Alpha output
                nt.links.new(src, em.inputs["Color"])
            elif sock is not None:
                v = sock.default_value
                em.inputs["Color"].default_value = (v[0], v[1], v[2], 1) if what == "colour" else (v, v, v, 1)
            old = out.inputs["Surface"].links[0].from_socket if out.inputs["Surface"].is_linked else None
            nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
            undo.append((nt, out, old, em))
    return undo


def emission_restore(undo):
    for nt, out, old, em in undo:
        if old:
            nt.links.new(old, out.inputs["Surface"])
        nt.nodes.remove(em)


layer_src = overlays + hair
if layer_src:
    col = image("layer_col", BAKE, fill=(0, 0, 0, 0))
    alp = image("layer_alpha", BAKE, fill=(0, 0, 0, 0))
    u = emission_swap(layer_src, "colour")
    bake("EMIT", layer_src, {"atlas": col})
    emission_restore(u)
    u = emission_swap(layer_src, "alpha")
    bake("EMIT", layer_src, {"atlas": alp})
    emission_restore(u)
    A = px(atlas)
    Cl = px(col)
    Al = px(alp)[..., :1]
    log("layer: colour mean", Cl[..., :3].mean(), "alpha mean", Al.mean())
    a = np.clip(Al * 1.15, 0, 1)
    A[..., :3] = A[..., :3] * (1 - a) + Cl[..., :3] * a
    atlas.pixels.foreach_set(A.ravel())
    log("stubble / brows / hair line baked over the skin")


def save(img, name, size, fmt):
    # copy() of a generated image regenerates it (losing the bake): copy the pixels instead
    c = bpy.data.images.new(name, img.size[0], img.size[1], alpha=fmt == "PNG")
    c.pixels.foreach_set(px(img).ravel())
    c.scale(size, size)
    c.filepath_raw = os.path.join(OUT, name)
    c.file_format = fmt
    if fmt == "JPEG":
        scene.render.image_settings.quality = 88
    c.save()
    log("wrote", name)


save(atlas, f"{NAME}_atlas.jpg", 1024, "JPEG")
save(atlas, f"{NAME}_atlas_512.jpg", 512, "JPEG")

# ----------------------------------------------------------------------------------------- 6. detail (hair cards + eyes)
DET = 512
det = np.zeros((DET, DET, 4), dtype=np.float32)
regions = {}


def tex_of(o):
    for slot in o.material_slots:
        m = slot.material
        if m and m.node_tree:
            for n in m.node_tree.nodes:
                if n.type == "TEX_IMAGE" and n.image and "bump" not in n.name.lower() and "normal" not in n.name.lower():
                    return n.image
    return None


def place(img, x0, y0, w, h):
    c = img.copy()
    c.scale(w, h)
    det[y0:y0 + h, x0:x0 + w] = px(c)


parts = []
if hair:
    im = tex_of(hair[0])
    if im:
        place(im, 0, 0, DET // 2, DET)
    parts.append((hair, (0.0, 0.0, 0.5, 1.0)))
if eyes:
    im = tex_of(eyes[0])
    if im:
        place(im, DET // 2, DET // 2, DET // 2, DET // 2)
    parts.append((eyes, (0.5, 0.5, 0.5, 0.5)))
if parts:
    dimg = bpy.data.images.new("detail", DET, DET, alpha=True)
    dimg.pixels.foreach_set(det.ravel())
    dimg.filepath_raw = os.path.join(OUT, f"{NAME}_detail.png")
    dimg.file_format = "PNG"
    dimg.save()
    save(dimg, f"{NAME}_detail_256.png", DET // 2, "PNG")  # phones
    log("wrote detail")
    joined = []
    for objs, (u0, v0, w, h) in parts:
        dj = dup(objs, "DETAIL_PART")
        is_eyes = dj in eyes or "high-poly" in " ".join(o.name for o in objs)
        # eyes: a third of the tris (a tenth on the light body); hair cards on the light body: ~1800 tris
        r = (0.12 if TARGET < 4000 else 0.3) if is_eyes else (min(1.0, 1800 / max(1, tris(dj))) if TARGET < 4000 else 1.0)
        if r < 1.0:
            dd = dj.modifiers.new("Dec", "DECIMATE")
            dd.ratio = r
            with ctx(dj):
                bpy.ops.object.modifier_move_to_index(modifier="Dec", index=0)
                bpy.ops.object.modifier_apply(modifier="Dec")
        src = dj.data.uv_layers[0]
        for lp in src.data:
            x, y = lp.uv
            lp.uv = (u0 + (x % 1.0) * w, v0 + (y % 1.0) * h)
        src.name = "atlas"
        set_only_material(dj, detail_mat)
        joined.append(dj)
    with ctx(low, [low] + joined):
        bpy.ops.object.join()

# keep only the atlas UV layer
for layer in list(low.data.uv_layers):
    if layer.name != "atlas":
        low.data.uv_layers.remove(layer)
for o in list(bpy.data.objects):
    if o.type == "MESH" and o is not low:
        bpy.data.objects.remove(o, do_unlink=True)
# drop empty vertex groups, so only real bones skin it
used = {g.group for v in low.data.vertices for g in v.groups if g.weight > 0}
for vg in list(low.vertex_groups):
    if vg.index not in used and vg.name not in rig.data.bones:
        low.vertex_groups.remove(vg)
low.name = CID
log("final tris", tris(low), "materials", [m.name for m in low.data.materials])

# only the atlas UVs go to the game (one TEXCOORD), and plain named materials (no images: the
# game builds its own from the atlas/detail files) so it can tell the parts apart
for uv in list(low.data.uv_layers):
    if uv.name != "atlas":
        low.data.uv_layers.remove(uv)
for m in low.data.materials:
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(bsdf.outputs[0], out.inputs[0])
log("export uv", [u.name for u in low.data.uv_layers])
# ----------------------------------------------------------------------------------------- 7. export
props = bpy.ops.export_scene.gltf.get_rna_type().properties.keys()
kw = dict(
    filepath=os.path.join(OUT, f"{NAME}.glb"),
    export_format="GLB",
    use_selection=True,
    export_materials="EXPORT",
    export_animations=False,
    export_skins=True,
    export_morph=False,
    export_yup=True,
    export_apply=False,
    export_texcoords=True,
    export_normals=True,
    export_tangents=False,
)
kw = {k: v for k, v in kw.items() if k in props or k == "filepath"}
if "export_def_bones" in props:
    kw["export_def_bones"] = False
with ctx(low, [low, rig]):
    bpy.ops.export_scene.gltf(**kw)
log("exported", kw["filepath"], os.path.getsize(kw["filepath"]) // 1024, "KB")
