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
from mathutils import Matrix, Vector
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

# MakeHuman's helper geometry marks the face (eye centres, eyelash rims, teeth, jaw and mouth
# joints); it goes with the masks below, so read it first: (centre, lowest z, highest z) of each,
# where the head bone's pose puts it (that pose becomes the rest pose in step 2)
MARKS = ("joint-jaw", "joint-mouth", "joint-l-eye", "joint-r-eye", "joint-head-2", "helper-upper-teeth",
         "helper-lower-teeth", "helper-l-eyelashes-1", "helper-l-eyelashes-2", "helper-r-eyelashes-1", "helper-r-eyelashes-2")
FACE = {}


def face_marks(o):
    gi = {g.name: g.index for g in o.vertex_groups}
    pb = rig.pose.bones.get("head")
    deform = rig.matrix_world @ pb.matrix @ pb.bone.matrix_local.inverted() @ rig.matrix_world.inverted() if pb else Matrix.Identity(4)
    for name in MARKS:
        if name not in gi:
            continue
        idx = gi[name]
        ps = [deform @ (o.matrix_world @ v.co) for v in o.data.vertices if any(g.group == idx for g in v.groups)]
        if ps:
            FACE[name] = (sum(ps, Vector()) / len(ps), min(p.z for p in ps), max(p.z for p in ps))


for o in meshes:
    if o.data.shape_keys:
        with ctx(o):
            bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
    if o.name.endswith(".body"):
        face_marks(o)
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
        # mw already carries the bone's pose (the relaxed arms); the armature modifier applied in
        # step 2 poses it again. Start it from the bone's rest place, so it is posed once: before
        # this the kalava and bangles were posed twice and hung by the hip instead of the wrist.
        pb = rig.pose.bones[o.parent_bone]
        deform = rig.matrix_world @ pb.matrix @ pb.bone.matrix_local.inverted() @ rig.matrix_world.inverted()
        o.matrix_world = deform.inverted() @ mw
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

# ----------------------------------------------------------------------------------------- 2b. face and hair bones
# Small bones under the head, so the game can blink, talk, smile, raise the brows and let the hair
# sway: jaw (hinge inside the head, tail at the chin), lid_l/r (upper eyelids, about the eye
# centres), brow_l/r and mouth_l/r (pivots set back inside the head, so a turn lifts the brow or the
# mouth's corner), hair (at the crown). The skin round each is weighted to it, taken from the head.
FEAT = []  # (centre, radius): the eyes and mouth keep more triangles in the decimation


def ramp(x, a, b):
    t = max(0.0, min(1.0, (x - a) / (b - a)))
    return t * t * (3 - 2 * t)


def add_face_rig():
    need = ("joint-jaw", "joint-mouth", "joint-l-eye", "joint-r-eye", "helper-upper-teeth", "helper-lower-teeth")
    if not all(k in FACE for k in need) or "head" not in rig.data.bones:
        log("face rig: no face marks, skipped")
        return
    body = next(o for o in meshes if o.name.endswith(".body"))
    bw = [body.matrix_world @ v.co for v in body.data.vertices]
    eyes = {"l": FACE["joint-l-eye"][0], "r": FACE["joint-r-eye"][0]}
    up_rim = {sd: FACE.get(f"helper-{sd}-eyelashes-2", (eyes[sd] + Vector((0, 0, 0.0005)),))[0].z for sd in "lr"}
    lip_z = (FACE["helper-upper-teeth"][0].z + FACE["helper-lower-teeth"][0].z) / 2 - 0.002
    hinge, chin = FACE["joint-mouth"][0], FACE["joint-jaw"][0]
    front = lambda x, z, r: min((p.y for p in bw if abs(p.x - x) < r and abs(p.z - z) < r), default=hinge.y - 0.1)
    lip_y = front(0.0, lip_z, 0.004)
    cw = 0.8 * abs(eyes["l"].x)  # the mouth's corners: under the pupils' inner edge
    corner_y = {sd: front(cw * (1 if sd == "l" else -1), lip_z, 0.004) for sd in "lr"}
    crown = FACE.get("joint-head-2", (hinge + Vector((0, 0.02, 0.15)),))[0]
    log("face marks: lip z", round(lip_z, 4), "lip y", round(lip_y, 4), "mouth half width", round(cw, 4), "eyes", [tuple(round(c, 4) for c in eyes[s]) for s in "lr"])
    FEAT.extend([(eyes["l"], 0.032), (eyes["r"], 0.032), (Vector((0, lip_y + 0.01, lip_z)), 0.04)])

    # a dark mouth inside behind the lips (teeth and tongue are dropped): the jaw may part the lips
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=1, location=(0, lip_y + 0.028, lip_z))
    mouth = bpy.context.active_object
    mouth.name = "MouthInside"
    mouth.scale = (cw * 1.05, 0.012, 0.011)
    with ctx(mouth):
        bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    mm = bpy.data.materials.new("MouthInside")
    mm.use_nodes = True
    bsdf = mm.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.09, 0.025, 0.025, 1)
    bsdf.inputs["Roughness"].default_value = 0.9
    mouth.data.materials.append(mm)
    mouth.vertex_groups.new(name="head").add(range(len(mouth.data.vertices)), 1.0, "REPLACE")
    mouth.parent = rig
    mouth.matrix_parent_inverse = rig.matrix_world.inverted()
    mouth.modifiers.new("Armature", "ARMATURE").object = rig
    meshes.append(mouth)

    # teeth (MakeHuman's are dropped as too costly): two curved bands just behind the lips, in front of the dark
    # mouth; the upper ones on the head, the lower ones on the jaw. They show when the lips part in a laugh, a
    # grin or a snarl (the user's expression sheet); the mouth was a dark hole.
    tw = cw * 0.86

    def teeth_mat(name, gum_z, gum_up):
        """Ivory teeth, the gum's pink past gum_z (above it for the upper row, below for the lower), and darker
        toward the sides as the row curves back into the mouth (baked with the rest: plain nodes on position)."""
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        b = nt.nodes.get("Principled BSDF")
        b.inputs["Roughness"].default_value = 0.45
        pos = nt.nodes.new("ShaderNodeNewGeometry")
        xyz = nt.nodes.new("ShaderNodeSeparateXYZ")
        nt.links.new(pos.outputs["Position"], xyz.inputs[0])

        def op(kind, a, b=None, clamp=False):
            n = nt.nodes.new("ShaderNodeMath")
            n.operation = kind
            n.use_clamp = clamp
            for i, v in enumerate((a, b)):
                if v is None:
                    continue
                if isinstance(v, (int, float)):
                    n.inputs[i].default_value = v
                else:
                    nt.links.new(v, n.inputs[i])
            return n.outputs[0]

        # gum: 0 on the teeth, 1 past the gum line (1.5 mm blend)
        dz = op("SUBTRACT", xyz.outputs["Z"], gum_z) if gum_up else op("SUBTRACT", gum_z, xyz.outputs["Z"])
        gum = op("DIVIDE", dz, 0.0015, clamp=True)
        # sides: 1 in the middle half, down to 0.45 at the corners
        sx = op("DIVIDE", op("SUBTRACT", op("ABSOLUTE", xyz.outputs["X"]), tw * 0.45), tw * 0.55, clamp=True)
        shade = op("SUBTRACT", 1.0, op("MULTIPLY", sx, 0.55))
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        nt.links.new(gum, mix.inputs[0])
        mix.inputs[6].default_value = (0.74, 0.7, 0.6, 1)
        mix.inputs[7].default_value = (0.5, 0.2, 0.2, 1)
        tint = nt.nodes.new("ShaderNodeMix")
        tint.data_type = "RGBA"
        tint.blend_type = "MULTIPLY"
        tint.inputs[0].default_value = 1.0
        nt.links.new(mix.outputs[2], tint.inputs[6])
        comb = nt.nodes.new("ShaderNodeCombineXYZ")
        for k in "XYZ":
            nt.links.new(shade, comb.inputs[k])
        nt.links.new(comb.outputs[0], tint.inputs[7])
        nt.links.new(tint.outputs[2], b.inputs["Base Color"])
        return m

    # (the upper ones reach below the parting, with the lower ones just behind them: a bite, so they show past
    # the thick lips once these part)
    for name, z0, z1, dy, grp in (("MouthTeethUp", lip_z - 0.0035, lip_z + 0.009, 0, "head"), ("MouthTeethLow", lip_z - 0.009, lip_z - 0.002, 0.0018, "jaw")):
        N = 12
        vs, fs = [], []
        for i in range(N + 1):
            a = -1 + 2 * i / N
            x, y = a * tw, lip_y + 0.0052 + dy + 0.014 * a * a  # (inside the lips, which close over them; in front of the dark mouth)
            vs += [(x, y, z0), (x, y, z1)]
        for i in range(N):
            fs.append((2 * i, 2 * i + 2, 2 * i + 3, 2 * i + 1))
        me = bpy.data.meshes.new(name)
        me.from_pydata(vs, [], fs)
        me.update()
        # facing out of the mouth (-y), or they're lit from behind and read as dark
        if me.polygons[N // 2].normal.y > 0:
            me.flip_normals()
        log("teeth", name, "normal", tuple(round(c, 2) for c in me.polygons[N // 2].normal))
        t = bpy.data.objects.new(name, me)
        scene.collection.objects.link(t)
        t.data.materials.append(teeth_mat(name, lip_z + 0.0055, True) if grp == "head" else teeth_mat(name, lip_z - 0.0068, False))
        t.vertex_groups.new(name=grp).add(range(len(vs)), 1.0, "REPLACE")
        t.parent = rig
        t.matrix_parent_inverse = rig.matrix_world.inverted()
        t.modifiers.new("Armature", "ARMATURE").object = rig
        meshes.append(t)

    # the bones
    inv = rig.matrix_world.inverted()
    bones = {
        "jaw": (hinge, chin),
        "hair": (crown + Vector((0, 0.03, -0.03)), crown + Vector((0, 0.03, 0.03))),
    }
    for sd, sg in (("l", 1), ("r", -1)):
        e = eyes[sd]
        bones[f"lid_{sd}"] = (e, e + Vector((0, -0.02, 0)))
        bones[f"brow_{sd}"] = (e + Vector((0, 0.06, 0.02)), e + Vector((0, 0.04, 0.02)))
        bones[f"mouth_{sd}"] = (Vector((sg * cw * 0.8, corner_y[sd] + 0.05, lip_z + 0.004)), Vector((sg * cw * 0.8, corner_y[sd] + 0.03, lip_z + 0.004)))
        # the cheek, pivoting far back so a turn lifts it (and the lower lid with it: a laughing squint)
        bones[f"cheek_{sd}"] = (e + Vector((sg * 0.006, 0.06, -0.022)), e + Vector((sg * 0.006, 0.04, -0.022)))
    # the upper lip's middle, lifting off the teeth (a grin, a snarl)
    bones["lip_up"] = (Vector((0, lip_y + 0.05, lip_z + 0.006)), Vector((0, lip_y + 0.03, lip_z + 0.006)))
    with ctx(rig):
        bpy.ops.object.mode_set(mode="EDIT")
        eb = rig.data.edit_bones
        for name, (h, t) in bones.items():
            b = eb.new(name)
            b.head = inv @ h
            b.tail = inv @ t
            b.roll = 0
            b.parent = eb["head"]
            b.use_deform = True
        bpy.ops.object.mode_set(mode="OBJECT")

    # weights, in the rest pose (world space)
    def face_w(p, n=None):
        w = {}
        # the lips' inner seam: its surfaces face down (the upper lip's underside) or up (the lower lip's top);
        # place each firmly on its own side of the parting, or the seam stretches into a dark curtain over the
        # teeth as the jaw opens
        if n is not None and abs(p.z - lip_z) < 0.003 and abs(p.x) < cw * 1.1 and p.y < lip_y + 0.02 and abs(n.z) > 0.3:
            p = Vector((p.x, p.y, lip_z + (0.002 if n.z < 0 else -0.002)))
        # jaw: everything below the lips, in front of the hinge, fading out down the throat
        w["jaw"] = (1 - ramp(p.z, lip_z - 0.0015, lip_z + 0.0005)) * ramp(p.y, hinge.y + 0.01, hinge.y - 0.03) * ramp(p.z, chin.z - 0.035, chin.z - 0.005)
        for sd, sg in (("l", 1), ("r", -1)):
            e = eyes[sd]
            d = (p - e).length
            lid = ramp(p.z, up_rim[sd] - 0.0012, up_rim[sd] + 0.0015) * (1 - ramp(p.z, e.z + 0.011, e.z + 0.017)) \
                * (1 - ramp(d, 0.019, 0.025)) * (1 - ramp(p.y, e.y - 0.002, e.y + 0.004))
            w[f"lid_{sd}"] = lid
            c = Vector((e.x + sg * 0.004, e.y - 0.012, e.z + 0.021))
            g = math.exp(-1.5 * (((p.x - c.x) / 0.024) ** 2 + ((p.z - c.z) / 0.014) ** 2)) * (1 - ramp(p.y, e.y - 0.004, e.y + 0.006))
            w[f"brow_{sd}"] = 0.9 * g * (1 - lid)
            mc = Vector((sg * cw, corner_y[sd], lip_z))
            w[f"mouth_{sd}"] = 0.85 * math.exp(-((p - mc).length ** 2) / (2 * 0.011 ** 2)) * (1 - ramp(p.y, mc.y + 0.01, mc.y + 0.025))
            # the cheek under the eye, the lower lid included (not the upper lid, nor below the mouth's corner)
            cc = Vector((e.x + sg * 0.006, e.y, e.z - 0.024))
            ch = math.exp(-1.5 * (((p.x - cc.x) / 0.021) ** 2 + ((p.z - cc.z) / 0.016) ** 2)) * (1 - ramp(p.y, e.y + 0.004, e.y + 0.014))
            w[f"cheek_{sd}"] = 0.8 * ch * (1 - lid) * ramp(p.z, lip_z + 0.004, lip_z + 0.014)
        # the upper lip between the corners, from the parting up to under the nose
        w["lip_up"] = 0.9 * ramp(p.z, lip_z - 0.001, lip_z + 0.001) * (1 - ramp(p.z, lip_z + 0.008, lip_z + 0.016))             * (1 - ramp(abs(p.x), cw * 0.5, cw * 0.95)) * (1 - ramp(p.y, lip_y + 0.006, lip_y + 0.016))
        return w

    def reweight(o, fn):
        hg = o.vertex_groups.get("head")
        if not hg:
            return
        groups = {}
        wants_n = fn.__code__.co_argcount > 1
        nm = o.matrix_world.to_3x3()
        for v in o.data.vertices:
            hw = next((g.weight for g in v.groups if g.group == hg.index), 0.0)
            if hw <= 0:
                continue
            w = {k: x for k, x in (fn(o.matrix_world @ v.co, nm @ v.normal) if wants_n else fn(o.matrix_world @ v.co)).items() if x > 0.01}
            tot = sum(w.values())
            if tot <= 0:
                continue
            if tot > 1:
                w = {k: x / tot for k, x in w.items()}
                tot = 1.0
            for k, x in w.items():
                if k not in groups:
                    groups[k] = o.vertex_groups.get(k) or o.vertex_groups.new(name=k)
                groups[k].add([v.index], hw * x, "REPLACE")
            hg.add([v.index], hw * (1 - tot), "REPLACE")

    reweight(body, face_w)
    reweight(mouth, lambda p: {"jaw": 1.0 - ramp(p.z, lip_z - 0.003, lip_z + 0.002)})
    # hair: the further a strand stands off the scalp, the more it follows the hair bone
    skull = world_bvh([body])
    # by the part's own name (after "<id>."): "bun" must not match biz_bundi's body
    part_name = lambda o: o.name.lower().split(".", 1)[-1]
    hair_objs = [o for o in meshes if not o.name.endswith(".body")
                 and any(part_name(o).startswith(k) or k in part_name(o) for k in ("short", "long0", "hair", "bun0", "bob", "ponytail", "braid", "jata", "shikha"))]
    for o in hair_objs:
        def hair_w(p):
            hit = skull.find_nearest(p)
            dist = hit[3] if hit[0] is not None else 0
            return {"hair": 0.85 * ramp(dist, 0.01, 0.07)}
        reweight(o, hair_w)
    log("face rig: bones", list(bones), "hair on", [o.name for o in hair_objs])


# ----------------------------------------------------------------------------------------- 3. hidden skin
def world_bvh(objs):
    verts, polys = [], []
    for o in objs:
        base = len(verts)
        verts += [o.matrix_world @ v.co for v in o.data.vertices]
        polys += [[base + i for i in p.vertices] for p in o.data.polygons]
    return BVHTree.FromPolygons(verts, polys) if polys else None


add_face_rig()


# ----------------------------------------------------------------------------------------- 2c. muscle and drape bones
# (the user's physics list) Helper bones the game moves from the pose, each taking a share of its parent's skin:
# bicep_l/r swell forward as the elbow bends, delt_l/r round the shoulder's cap as the arm lifts, knee_l/r keep the
# kneecap in front as the knee folds (skinning alone thins all three), and drape_l/r carry what hangs loose down the
# back from each shoulder (a pallu, a dupatta's ends, a gamcha), so the game can let it swing.
def add_body_helpers():
    B = rig.data.bones
    need = ("upperarm_l", "upperarm_r", "lowerarm_l", "lowerarm_r", "thigh_l", "thigh_r", "calf_l", "calf_r", "spine_03")
    if not all(k in B for k in need):
        log("body helpers: bones missing, skipped")
        return
    mw = rig.matrix_world
    inv = mw.inverted()
    H = lambda n: mw @ B[n].head_local
    T = lambda n: mw @ B[n].tail_local
    fwd = Vector((0, -1, 0))

    def drape_obj(o):
        n = o.name.lower()
        return ("palluback" in n) or (n.startswith("dupatta") and "front" not in n) or n.startswith("gamcha")

    bones = {}  # name: (head, tail, parent)
    for sd, sg in (("l", 1), ("r", -1)):
        S, E = H(f"upperarm_{sd}"), H(f"lowerarm_{sd}")
        c = S.lerp(E, 0.55)
        bones[f"bicep_{sd}"] = (c, c + fwd * 0.03, f"upperarm_{sd}")
        c = S.lerp(E, 0.1)
        bones[f"delt_{sd}"] = (c, c + Vector((0, 0, 0.03)), f"upperarm_{sd}")
        K = H(f"calf_{sd}")
        bones[f"knee_{sd}"] = (K, K + fwd * 0.03, f"thigh_{sd}")
        if any(drape_obj(o) for o in meshes):  # (only for someone wearing a drape)
            top = S + Vector((-sg * 0.02, 0.05, 0.06))
            bones[f"drape_{sd}"] = (top, top + Vector((0, 0, -0.1)), "spine_03")
    with ctx(rig):
        bpy.ops.object.mode_set(mode="EDIT")
        eb = rig.data.edit_bones
        for name, (h, t, par) in bones.items():
            b = eb.new(name)
            b.head = inv @ h
            b.tail = inv @ t
            b.roll = 0
            b.parent = eb[par]
            b.use_deform = True
        bpy.ops.object.mode_set(mode="OBJECT")

    def bell(x, c, w):
        return math.exp(-((x - c) / w) ** 2)

    def axis_t(p, a, b):
        ab = b - a
        t = max(-0.5, min(1.5, (p - a).dot(ab) / max(1e-9, ab.length_squared)))
        return t, p - (a + ab * t)

    moved = {}
    for o in meshes:
        vg = {g.name: g for g in o.vertex_groups}
        src = {g.index: g.name for g in o.vertex_groups}
        is_drape = drape_obj(o)
        mwo = o.matrix_world
        adds = {}  # helper: [(vertex, weight)]
        takes = {}  # group: [(vertex, new weight)]
        for v in o.data.vertices:
            gw = {src[g.group]: g.weight for g in v.groups if g.group in src and g.weight > 0}
            if not gw:
                continue
            p = mwo @ v.co
            share = {}  # helper: (fraction, from which groups)
            for sd, sg in (("l", 1), ("r", -1)):
                ua = gw.get(f"upperarm_{sd}", 0)
                if ua > 0:
                    t, r = axis_t(p, H(f"upperarm_{sd}"), H(f"lowerarm_{sd}"))
                    rn = r.normalized() if r.length > 1e-6 else fwd
                    f = 0.75 * ramp(rn.dot(fwd), 0.0, 0.75) * bell(t, 0.55, 0.22)
                    if f > 0.01:
                        share[f"bicep_{sd}"] = (f, (f"upperarm_{sd}",))
                    out = Vector((sg, 0, 1)).normalized()
                    f = 0.6 * ramp(rn.dot(out), 0.1, 0.7) * bell(t, 0.08, 0.18)
                    if f > 0.01:
                        share[f"delt_{sd}"] = (f, (f"upperarm_{sd}",))
                lg = gw.get(f"thigh_{sd}", 0) + gw.get(f"calf_{sd}", 0)
                if lg > 0:
                    K = H(f"calf_{sd}")
                    t, r = axis_t(p, H(f"thigh_{sd}"), T(f"calf_{sd}"))
                    rn = r.normalized() if r.length > 1e-6 else fwd
                    f = 0.8 * ramp(rn.dot(fwd), 0.2, 0.8) * bell(p.z - K.z, 0, 0.045)
                    if f > 0.01:
                        share[f"knee_{sd}"] = (f, (f"thigh_{sd}", f"calf_{sd}"))
            if is_drape and f"drape_l" in B:
                sd = "l" if p.x > 0 else "r"
                S = H(f"upperarm_{sd}")
                # what hangs behind the shoulder, more of it the lower it falls
                f = 0.85 * ramp(S.z + 0.05 - p.z, 0.05, 0.4) * ramp(p.y, S.y - 0.02, S.y + 0.06)
                if f > 0.01:
                    share[f"drape_{sd}"] = (f, tuple(gw))
            for helper, (f, frm) in share.items():
                amt = 0.0
                for g in frm:
                    w = gw.get(g, 0)
                    if w <= 0:
                        continue
                    d = w * f
                    gw[g] = w - d
                    amt += d
                    takes.setdefault(g, []).append((v.index, gw[g]))
                if amt > 0:
                    adds.setdefault(helper, []).append((v.index, amt))
        for g, lst in takes.items():
            for vi, w in lst:
                vg[g].add([vi], w, "REPLACE")
        for helper, lst in adds.items():
            g = vg.get(helper) or o.vertex_groups.new(name=helper)
            vg[helper] = g
            for vi, w in lst:
                g.add([vi], w, "ADD")
            moved[helper] = moved.get(helper, 0) + len(lst)
    log("body helpers:", {k: moved[k] for k in sorted(moved)})


add_body_helpers()


# ----------------------------------------------------------------------------------------- 2d. dhoti drape weights
# The dhoti (and the sadhu's lower robe, the same lofted cloth: 13_characters.py loft()) comes from Blender wholly
# on the pelvis. The game used to share it out to the legs at load time (SkinnedBody.loosenSkirts), and in the old
# villager's deep ukdu squat it tore open between the thighs (the user): the middle front stayed with the hips while
# the lap rose with the thighs, so it sank into a pit with its inside showing, long spikes ran across the hem where
# the shin it followed switched from one leg to the other, and the thighs came through by the knees. Weighted here
# instead, smoothly everywhere (no switch, never more than 4 bones), so it drapes as one cloth:
#  - the waistband stays on the hips; below the hip crease the thighs take over, by the knee at the back and sides
#    (where some stays with the hips, so it hangs loose behind a squat) and by the middle of the thigh over the lap
#    (all of it, so the thigh never comes through);
#  - the middle front, the tuck between the legs, follows both thighs evenly and starts higher: it spans the knees
#    like a hammock in a squat and drapes over the lap seated, instead of dipping to the crotch between them;
#  - below the knee the shins carry it, blended across the middle as the thighs are;
#  - the front pleats hang from the waist as one panel (no split down the middle) and lie on the cloth below.
# The game then leaves it alone (loosenSkirts only touches cloth still wholly on the pelvis below the hips: here no
# vertex is). The same weights are given again to the decimated vertices (after "decimate to the budget"), and phone
# bodies decimate the dhoti in a pass of its own, or the long dhotis of Pandit-ji and the sadhu vanished.
# Tested headless by game/tests/dhoti.test.ts (every edge's stretch in walk, sit, ukdu, the bidi habits...).
DHOTI = ("Dhoti", "Robe_Lower")


def gl(p):  # Blender (z up, -y ahead) -> the game's bind space (y up, +z ahead)
    return (p.x, p.z, -p.y)


def dhoti_weigher():
    """The drape's weights for one point of the cloth (game bind space), or None without leg bones."""
    B = rig.data.bones
    if not all(k in B for k in ("pelvis", "thigh_l", "thigh_r", "calf_l", "calf_r")):
        return None
    mw = rig.matrix_world

    hL, hR = gl(mw @ B["thigh_l"].head_local), gl(mw @ B["thigh_r"].head_local)
    kL, kR = gl(mw @ B["calf_l"].head_local), gl(mw @ B["calf_r"].head_local)
    half = (hL[0] - hR[0]) / 2
    hip_y, knee_y, hip_z = (hL[1] + hR[1]) / 2, (kL[1] + kR[1]) / 2, (hL[2] + hR[2]) / 2

    def sstep(a, b, x):
        t = max(0.0, min(1.0, (x - a) / (b - a)))
        return t * t * (3 - 2 * t)

    def weigh(p, pleats):
        x, y, z = (0.0 if pleats else p[0]), p[1], p[2]
        span = hip_y - knee_y
        # from one leg to the other across the middle: below the knee over a wider band, twice as wide another
        # thigh's length down (walking and running, the shins part far more than the knees; Pandit-ji's and the
        # sadhu's long dhotis stretched 3.8x between the ankles, 2.5x like this)
        k = 1 + max(0.0, (hip_y - y) / span - 1)
        sL = sstep(-half * k, half * k, x)  # 1 = all the left leg, 0 = all the right
        side = abs(2 * sL - 1)  # 0 in the middle .. 1 over a leg
        fr = sstep(-0.03, 0.08, z - hip_z)  # 0 at the back and sides .. 1 at the front
        # 0 at the crease below the hip joints .. 1 at the knee; the middle front starts 10 cm higher
        h = (hip_y - (0.02 - 0.1 * fr * (1 - side) ** 2) - y) / span
        mid = 1 - 0.15 * fr * (1 - side) ** 2  # the middle front sags a little between the knees
        most = (0.8 + 0.2 * fr) * mid
        if pleats:
            follow = most * sstep(0.2, 1.3, (hip_y - 0.02 - y) / span)
        else:
            follow = most * sstep(0.0, 1.0 - 0.4 * fr, h)
        # below the knee the shins take it over, so it hangs from the knees like a curtain in a squat and lies over
        # the crossed shins seated (with the thighs still carrying it, it stuck out past the knees and curled under,
        # inside out to the eye)
        shin = sstep(0.85, 1.3, h)
        pel = (1 - follow) * (1 - sstep(0.25, 0.85, h))  # gone before the shins start: at most 4 bones
        # never wholly the pelvis: the game loosens cloth that is (SkinnedBody.loosenSkirts, for sarees and robes)
        # and would re-weigh the waist rows and the tops of the pleats its own way
        pel = min(pel, 0.98)
        th, ca = (1 - pel) * (1 - shin), (1 - pel) * shin
        w = {"pelvis": pel, "thigh_l": th * sL, "thigh_r": th * (1 - sL), "calf_l": ca * sL, "calf_r": ca * (1 - sL)}
        return {k: v for k, v in w.items() if v > 1e-4}

    return weigh


def set_weights(o, verts, weights):
    """verts: vertex indices of o; weights: {group: weight} each. Wholly on those groups from here."""
    vg = {g.name: g for g in o.vertex_groups}
    for n in ("pelvis", "thigh_l", "thigh_r", "calf_l", "calf_r"):
        if n not in vg:
            vg[n] = o.vertex_groups.new(name=n)
    for g in list(o.vertex_groups):
        g.remove(verts)
    for i, w in zip(verts, weights):
        for n, wt in w.items():
            vg[n].add([i], wt, "REPLACE")


def dhoti_weights():
    weigh = dhoti_weigher()
    if not weigh:
        return
    done = {}
    for o in meshes:
        if not o.name.startswith(DHOTI):
            continue
        pleats = o.name.endswith("_Pleats")
        mwo = o.matrix_world
        allv = list(range(len(o.data.vertices)))
        set_weights(o, allv, [weigh(gl(mwo @ v.co), pleats) for v in o.data.vertices])
        done[o.name] = len(allv)
    log("dhoti drape weights:", done)


dhoti_weights()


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
# a full-length skirt (saree, petticoat) hangs loose round the legs, too far off the skin for the
# checks below: the thighs stayed, and sitting they came up through the lap. Every leg between the
# waist and the hem is inside it: a ray out of the skin that meets the skirt within LEG_REACH means hidden.
# A dhoti and the sadhu's robe are the same loose tube: sitting cross-legged the shins came out through
# the lap as brown patches (Pandit-ji at the havan, the sadhu under the peepal).
LONG_SKIRT = ("Saree_Skirt", "Petticoat", "Dhoti", "Robe_Lower")
LEG_REACH = 0.35
skirts = [o for o in wrap if o.name.startswith(LONG_SKIRT)]
sbvh = world_bvh(skirts) if skirts else None
if skirts:
    zs = [(o.matrix_world @ v.co).z for o in skirts for v in o.data.vertices]
    hem, waist = min(zs) + 0.03, max(zs) - 0.06
    log("long skirt: legs hidden from", round(hem, 3), "to", round(waist, 3))
# only leg skin goes by the skirt: the hands and forearms hang at the sides inside the same height band, and
# their rays met the skirt too (holes through the forearms and inner elbows, the sadhu and the saree ladies)
# (only the rig's own bones count: MakeHuman's mask groups - "body", "head", "helper-tights" - carry full weight
# everywhere and outweighed them, so most of the legs and arms went unrecognised)
bone_groups = {g.index for g in body.vertex_groups if g.name in rig.data.bones}


def strongest_bone(v):
    ws = [(g.weight, g.group) for g in v.groups if g.weight > 0 and g.group in bone_groups]
    return max(ws)[1] if ws else None


LEG_BONES = ("thigh", "calf", "upperleg", "lowerleg", "shin", "foot", "ball", "pelvis")
leg_groups = {g.index for g in body.vertex_groups if g.index in bone_groups and any(k in g.name.lower() for k in LEG_BONES)}
leg_verts = {v.index for v in body.data.vertices if strongest_bone(v) in leg_groups}
# arm skin hangs beside the torso cloth (robe, saree, kurta body): its inner side met that cloth and was cut away
# (holes through the forearms and inner elbows). A sleeve wraps the arm, so a ray back in through the arm meets
# cloth on the far side too; cloth that is only beside the arm leaves that side open. Arms need both.
ARM_BONES = ("upperarm", "lowerarm", "hand", "thumb", "index", "middle", "ring", "pinky")
arm_groups = {g.index for g in body.vertex_groups if g.index in bone_groups and any(k in g.name.lower() for k in ARM_BONES)}
arm_verts = {}  # vertex index -> its bone's head and tail, world space
gname = {g.index: g.name for g in body.vertex_groups}
for v in body.data.vertices:
    gi = strongest_bone(v)
    if gi in arm_groups:
        bone = rig.data.bones.get(gname[gi])
        if bone:
            arm_verts[v.index] = (rig.matrix_world @ bone.head_local, rig.matrix_world @ bone.tail_local)


def wrapped(q, head, tail):
    """Cloth all round the arm at q: rays out from the bone in six directions all meet it close by. A sleeve
    does; cloth that is only beside the arm (the torso, the pleats in front and the saree behind) doesn't."""
    ax = tail - head
    if ax.length < 1e-6:
        return False
    ax.normalize()
    t = max(0.0, min((tail - head).length, (q - head).dot(ax)))
    c = head + ax * t
    reach = (q - c).length + 0.05
    u = ax.orthogonal().normalized()
    w = ax.cross(u).normalized()
    for k in range(6):
        a = k * math.pi / 3
        d = u * math.cos(a) + w * math.sin(a)
        if bvh.ray_cast(c, d, reach)[0] is None:
            return False
    return True
log("arm skin vertices", len(arm_verts), "(hidden only inside a sleeve)")
if skirts:
    log("long skirt: leg skin vertices", len(leg_verts), "of", len(body.data.vertices), "groups", sorted(g.name for g in body.vertex_groups if g.index in leg_groups))
if bvh or dbvh or sbvh:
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
        leg = sbvh.ray_cast(p - n * 0.004, n, LEG_REACH) if sbvh and hem < p.z < waist and v.index in leg_verts else (None,)
        if v.index in arm_verts and (hit[0] is not None or near[0] is not None):
            # inside a sleeve, and still 5 cm further down the arm: skin near a sleeve's end slides out
            # from under it when the elbow bends (holes at the inner elbow, seen seated)
            head, tail = arm_verts[v.index]
            down = (tail - head).normalized()
            if not (wrapped(p, head, tail) and wrapped(p + down * 0.05, head, tail)):
                hit = near = (None,)
        if hit[0] is not None or near[0] is not None or dnear[0] is not None or leg[0] is not None:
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
# the eyelids and lips move (face rig): keep their rims, or a blink folds a ragged triangle
teeth_ids = {i for i, o in enumerate(bake_src) if o.name.startswith("MouthTeeth")}
def is_feature_face(p):
    if _sid[p.index] in teeth_ids:
        return True
    if _sid[p.index] != body_id or not FEAT:
        return False
    mw = low.matrix_world
    return all(any((mw @ low.data.vertices[i].co - c).length < r for c, r in FEAT) for i in p.vertices)
# phone bodies: the dhoti decimates in a pass of its own, at the same ratio as the rest. In one
# pass with the body, a long dhoti (Pandit-ji, the sadhu) is broad and flat, so every one of its
# edges is cheaper to collapse than the body's, and at ~5% it went entirely: phones drew those
# two with no legs and no dhoti at all.
cloth_ids = {i for i, o in enumerate(bake_src) if o.name.startswith(DHOTI)} if TARGET < 4000 else set()
def face_class(p):
    if _sid[p.index] in cloth_ids:
        return 3
    return 1 if is_hand_face(p) else 2 if is_feature_face(p) else 0
is_hand = [is_hand_face(p) for p in low.data.polygons]
H = sum(len(p.vertices) - 2 for p, h in zip(low.data.polygons, is_hand) if h)  # hand triangles
F = sum(len(p.vertices) - 2 for p in low.data.polygons if is_feature_face(p))  # eye and mouth triangles
cur_t = tris(low)
# full bodies: hands keep 40%; light (phone) bodies are only seen from afar, decimate evenly
rh = min(1.0, 0.35 if TARGET >= 4000 else ratio)
rf = min(1.0, 0.5 if TARGET >= 4000 else ratio * 2.5)  # eyes and mouth
rest = max(1, cur_t - H - F)
# never thin the body/clothes below 80% of the even ratio: sleeve and hem edges go ragged
rr = max(0.8 * ratio, min(1.0, (TARGET - H * rh - F * rf) / rest))
def dec_sel(cls, r):
    with ctx(low):
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_mode(type="FACE")
        bpy.ops.mesh.select_all(action="DESELECT")
        bpy.ops.object.mode_set(mode="OBJECT")
        _sid[:] = [0] * len(low.data.polygons)
        low.data.attributes["srcid"].data.foreach_get("value", _sid)
        for p, c in zip(low.data.polygons, [face_class(p) for p in low.data.polygons]):
            p.select = c == cls
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.decimate(ratio=r, use_symmetry=True, symmetry_axis="X")
        bpy.ops.object.mode_set(mode="OBJECT")
if (H or F) and ratio < 1.0 and (TARGET >= 4000 or F):
    dec_sel(0, rr)
    if H:
        dec_sel(1, rh if TARGET >= 4000 else rr)
    if F:
        dec_sel(2, rf)
    if cloth_ids:
        dec_sel(3, rr)
    log("hand faces", H, "kept ratio", rh, "eye/mouth faces", F, "kept", rf, "rest ratio", round(rr, 3))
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

# the dhoti weighed again on the decimated vertices: the decimation interpolates weights, and a merged vertex carries
# the blend of the ones it swallowed, off the drape's own at its new place. Around the knee, where the shins take over,
# that made the hand-off steeper: the squatting dhoti stretched 4.3x there instead of 3x.
_dw = dhoti_weigher()
if _dw:
    _dsid = [0] * len(low.data.polygons)
    low.data.attributes["srcid"].data.foreach_get("value", _dsid)
    _cloth = {}  # vertex -> pleats?
    for p in low.data.polygons:
        o = bake_src[_dsid[p.index]]
        if o.name.startswith(DHOTI):
            for i in p.vertices:
                _cloth[i] = o.name.endswith("_Pleats")
    if _cloth:
        _vs = sorted(_cloth)
        set_weights(low, _vs, [_dw(gl(low.matrix_world @ low.data.vertices[i].co), _cloth[i]) for i in _vs])
        log("dhoti weighed again after decimation:", len(_vs), "vertices")

# atlas UVs: smart project, with the head given ~2.5x texel density; the face itself one island of its own
uv = low.data.uv_layers.new(name="atlas")
low.data.uv_layers.active = uv
head_vg = low.vertex_groups.get("head")
mw = low.matrix_world
_sid = [0] * len(low.data.polygons)
if low.data.attributes.get("srcid"):
    low.data.attributes["srcid"].data.foreach_get("value", _sid)
# The face: projected round the head like a mask onto ONE island. Smart project cut it into dozens of
# scraps, and their seams showed in the game as blotches through the beard and dark rims round the eyes.
# Only the body's own skin not turned away from the head's centre: the insides of the lips and the back
# of the head and the scalp (under the hair) stay with smart project.
FACE_K = 2.3  # its texel density against the rest of the body (linear)
face_faces = []
hc = None
if head_vg and body_id >= 0 and "head" in rig.data.bones:
    hb = rig.data.bones["head"]
    hc = (rig.matrix_world @ hb.head_local).lerp(rig.matrix_world @ hb.tail_local, 0.35)
    hi = head_vg.index
    nmat = mw.to_3x3().inverted().transposed()
    wco = [mw @ v.co for v in low.data.vertices]
    hw = [next((g.weight for g in v.groups if g.group == hi), 0.0) for v in low.data.vertices]
    why = [0, 0, 0, 0, 0]
    for p in low.data.polygons:
        if _sid[p.index] != body_id:
            continue
        why[0] += 1
        if not all(hw[i] > 0.5 for i in p.vertices):
            continue
        why[1] += 1
        r = mw @ p.center - hc
        # (only skin turned well away: the eye sockets and under the chin as scraps of their own went dark wedges)
        if r.length < 1e-4 or (nmat @ p.normal).normalized().dot(r.normalized()) < -0.25:
            continue
        # the face and the sides of the head: the scalp and the back are under the hair
        if abs(math.atan2(r.x, -r.y)) > math.radians(115) or math.asin(max(-1.0, min(1.0, r.z / r.length))) > math.radians(40):
            continue
        ang = [math.atan2((wco[i] - hc).x, -(wco[i] - hc).y) for i in p.vertices]
        if max(ang) - min(ang) > math.pi:
            continue
        face_faces.append(p.index)
    log("face island candidates: body faces", why[0], "head", why[1], "kept", len(face_faces), "head centre", tuple(round(x, 3) for x in hc))
face_set = set(face_faces)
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
    bpy.ops.mesh.select_mode(type="FACE")
    bpy.ops.mesh.select_all(action="DESELECT")
    bpy.ops.object.mode_set(mode="OBJECT")
    for p in low.data.polygons:
        p.select = p.index not in face_set
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.006, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode="OBJECT")
for v, co in zip(low.data.vertices, saved):
    v.co = co
# (edit mode rebuilt the mesh data: a handle taken before it can point at freed memory)
uv = low.data.uv_layers["atlas"]
if face_faces:
    # smart project's scale (UV area per m2, measured on the body away from the head)
    def uv_area(p):
        q = [uv.data[li].uv for li in p.loop_indices]
        return abs(sum(q[i].x * q[i - 1].y - q[i - 1].x * q[i].y for i in range(len(q)))) / 2
    ua = wa = 0.0
    for p in low.data.polygons:
        if p.index not in face_set and not any(hw[i] > 0.1 for i in p.vertices):
            ua += uv_area(p)
            wa += p.area
    k = math.sqrt(ua / wa) * FACE_K if wa > 0 else 1.0
    rad = sum((wco[i] - hc).length for p in face_faces for i in low.data.polygons[p].vertices) / sum(
        len(low.data.polygons[p].vertices) for p in face_faces)
    for pi in face_faces:
        p = low.data.polygons[pi]
        for li, vi in zip(p.loop_indices, p.vertices):
            q = wco[vi] - hc
            th = math.atan2(q.x, -q.y)
            ph = math.asin(max(-1.0, min(1.0, q.z / max(1e-6, q.length))))
            uv.data[li].uv = (th * rad * k, ph * rad * k)
    log("face island:", len(face_faces), "faces, density x", FACE_K)
with ctx(low):
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=0.006, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")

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
    # the skin takes part too, as a black blocker: without it a ray from the simplified face went through the
    # eyelid or the chin and found the brow or the beard behind, painting whole triangles dark (wedges round
    # the eyes, a stepped beard)
    blocker = bpy.data.materials.new("bake_blocker")
    blocker.use_nodes = True
    _bn = blocker.node_tree.nodes
    _em = _bn.new("ShaderNodeEmission")
    _em.inputs["Color"].default_value = (0, 0, 0, 1)
    blocker.node_tree.links.new(_em.outputs["Emission"], next(n for n in _bn if n.type == "OUTPUT_MATERIAL").inputs["Surface"])
    occl = [body] if body in opaque else []
    occl_mats = [[sl.material for sl in o.material_slots] for o in occl]
    for o in occl:
        for sl in o.material_slots:
            sl.material = blocker
    # ...and the overlays stand 2 mm off it for the bake, or the brows (fitted right on the skin) were hidden too
    lifts = []
    for o in layer_src:
        d = o.modifiers.new("bake_lift", "DISPLACE")
        d.direction = "NORMAL"
        d.mid_level = 0.0
        d.strength = 0.002
        lifts.append((o, d))
    u = emission_swap(layer_src, "colour")
    bake("EMIT", layer_src + occl, {"atlas": col})
    emission_restore(u)
    u = emission_swap(layer_src, "alpha")
    bake("EMIT", layer_src + occl, {"atlas": alp})
    emission_restore(u)
    for o, ms in zip(occl, occl_mats):
        for sl, m in zip(o.material_slots, ms):
            sl.material = m
    for o, d in lifts:
        o.modifiers.remove(d)
    A = px(atlas)
    Cl = px(col)
    Al = px(alp)[..., :1]
    log("layer: colour mean", Cl[..., :3].mean(), "alpha mean", Al.mean())
    # soften: the strands are far finer than a texel, so the stubble and brows baked to flat paint whose edge
    # followed the shell's triangles (blocky brows, a stepped beard line down the neck). Blurred ~4 texels,
    # they fade into the skin as real stubble does.
    def box(a, r):
        c = np.cumsum(np.pad(a, ((r + 1, r), (0, 0), (0, 0)), mode="edge"), axis=0)
        a = (c[2 * r + 1:] - c[: -2 * r - 1]) / (2 * r + 1)
        c = np.cumsum(np.pad(a, ((0, 0), (r + 1, r), (0, 0)), mode="edge"), axis=1)
        return (c[:, 2 * r + 1:] - c[:, : -2 * r - 1]) / (2 * r + 1)
    for _ in range(3):
        Al = box(Al, 3)
    a = np.clip(Al * 1.05, 0, 0.92)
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


def hair_tint(o, block):
    """The Blender hair colour (13_characters tint(): desaturate, brighten, multiply a colour) applied
    to the hair image's pixels. The detail texture used to take the raw image, so grey, blonde and
    black hair all came out the asset's own dark brown in the game."""
    for slot in o.material_slots:
        m = slot.material
        if not (m and m.node_tree):
            continue
        nodes = list(m.node_tree.nodes)
        for g in [n.node_tree for n in nodes if n.type == "GROUP" and n.node_tree]:
            nodes += list(g.nodes)
        hsv = next((n for n in nodes if n.type == "HUE_SAT"), None)
        mul = next((n for n in nodes if n.type == "MIX" and getattr(n, "blend_type", "") == "MULTIPLY" and n.data_type == "RGBA"), None)
        if not (hsv and mul):
            continue
        sat = hsv.inputs["Saturation"].default_value
        val = hsv.inputs["Value"].default_value
        col = np.array(mul.inputs[7].default_value[:3], dtype=np.float32)
        if sat > 0.99 and col.max() < 0.15:
            return  # "black": the image's own near-black strands read better in game than a flat black
        rgb = np.clip(block[..., :3], 0, 1) ** 2.2  # the shader works in linear light
        lum = (rgb * np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)).sum(-1, keepdims=True)
        rgb = (lum + (rgb - lum) * sat) * val * col
        block[..., :3] = np.clip(rgb, 0, 1) ** (1 / 2.2)
        log("hair tinted: saturation", round(sat, 2), "value", round(val, 2), "colour", [round(float(x), 2) for x in col])
        return


parts = []
if hair:
    im = tex_of(hair[0])
    if im:
        place(im, 0, 0, DET // 2, DET)
        hair_tint(hair[0], det[:, : DET // 2])
    parts.append((hair, (0.0, 0.0, 0.5, 1.0)))
if eyes:
    im = tex_of(eyes[0])
    if im:
        place(im, DET // 2, DET // 2, DET // 2, DET // 2)
        # the iris tint set in Blender is a node on the material, not in the image: put it in here (the
        # game showed MPFB's reddish-brown irises). The white stays white; the iris goes dark brown.
        e = det[DET // 2:, DET // 2:]
        lum = e[..., :3].mean(axis=2, keepdims=True)
        k = np.clip((0.8 - lum) / 0.3, 0, 1)
        brown = lum * np.array([0.78, 0.56, 0.4]) * 0.95  # its own light and dark, in brown (not red)
        e[..., :3] = e[..., :3] * (1 - k) + brown * k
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
