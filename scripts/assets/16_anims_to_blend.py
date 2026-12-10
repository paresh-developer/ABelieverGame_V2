"""
Turn an animation recorded in the Model studio into a Blender action on the character's own rig,
saved as blend/anims/<clip>.blend, ready to adjust by hand.

Run with the character's file open (scripts/anims_to_blend.sh does this for every recording):
  blender --background blend/characters/<id>.blend --python scripts/run.py -- scripts/assets/16_anims_to_blend.py <clip>

Input: blend/anims/recorded/<clip>.json (Studio.recordClip): for each frame and bone, the bone's
glTF matrix relative to the armature (rotation x,y,z,w and position), 30 fps.

Space: the game's GLB is exported with +Y up and keeps Blender's bone axes, so a bone's pose in
Blender's armature space is P = C^-1 * G, with C turning Blender's Z-up into glTF's Y-up
(checked: the GLB's bind pose comes back as the .blend's standing pose to 0.0 degrees).

Keys: each bone gets keys only where its motion needs them (a curve-fit tolerance of about a
quarter of a degree, 2 mm for the pelvis), aligned across its three angles, smooth (auto-clamped
Bezier). A bone that never moves gets one key. Face and hair bones are not in the .blend (the
game adds them on export), so they are skipped.
"""
import json
import math
import os
import sys

import bpy
from mathutils import Matrix, Quaternion, Vector

CLIP = sys.argv[sys.argv.index("--") + 2]
HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.dirname(os.path.dirname(HERE))
SRC = os.path.join(PROJECT, "blend", "anims", "recorded", CLIP + ".json")
OUT = os.path.join(PROJECT, "blend", "anims", CLIP + ".blend")
ROT_TOL = 0.004  # rad
LOC_TOL = 0.002  # m

rec = json.load(open(SRC, encoding="utf-8"))
fps = rec["fps"]
frames = rec["frames"]
names = rec["bones"]
N = len(frames)

arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
print(f"clip {CLIP}: {N} frames at {fps} fps on '{arm.name}' ({rec['note']})")

C_INV = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1))).inverted()


def pose_matrix(f, i):
    v = frames[f][i * 7:i * 7 + 7]
    q = Quaternion((v[3], v[0], v[1], v[2]))
    return C_INV @ Matrix.LocRotScale(Vector(v[4:7]), q, None)


bones = [pb for pb in arm.pose.bones if pb.name in names]
missing = [pb.name for pb in arm.pose.bones if pb.name not in names]
if missing:
    print("not in the recording (left as they are):", missing)
idx = {n: i for i, n in enumerate(names)}

# armature-space pose of every bone, every frame, then each bone's own (basis) transform
P = {pb.name: [pose_matrix(f, idx[pb.name]) for f in range(N)] for pb in bones}
values = {}  # bone -> list of (euler xyz, location) per frame
for pb in bones:
    rest = pb.bone.matrix_local
    par = pb.parent if pb.parent and pb.parent.name in P else None
    rel = (par.bone.matrix_local.inverted() @ rest) if par else rest
    rel_inv = rel.inverted()
    prev = None
    out = []
    for f in range(N):
        local = (P[par.name][f].inverted() @ P[pb.name][f]) if par else P[pb.name][f]
        basis = rel_inv @ local
        loc, rot, _ = basis.decompose()
        e = rot.to_euler("XYZ", prev) if prev else rot.to_euler("XYZ")
        prev = e
        out.append((Vector(e), loc))
    values[pb.name] = out


def keep_frames(series, tol):
    """Frames to key so that straight lines between keys stay within tol of every value (all
    channels together): Douglas-Peucker on the curve."""
    n = len(series)
    keep = {0, n - 1}

    def split(a, b):
        if b - a < 2:
            return
        worst, at = 0.0, -1
        for k in range(a + 1, b):
            t = (k - a) / (b - a)
            for c in range(len(series[k])):
                d = abs(series[a][c] + (series[b][c] - series[a][c]) * t - series[k][c])
                if d > worst:
                    worst, at = d, k
        if worst > tol:
            keep.add(at)
            split(a, at)
            split(at, b)

    split(0, n - 1)
    return sorted(keep)


scene = bpy.context.scene
scene.render.fps = fps
scene.render.fps_base = 1
scene.frame_start = 1
scene.frame_end = N
scene.frame_current = 1

for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)
act = bpy.data.actions.new(CLIP)
act.use_fake_user = True
act["recorded_on"] = rec["model"]
act["note"] = rec["note"]
act.use_frame_range = True
act.frame_start = 1
act.frame_end = N
act.use_cyclic = bool(rec["loop"])
arm.animation_data_create()
arm.animation_data.action = act

keys = 0
for pb in bones:
    pb.rotation_mode = "XYZ"
    vals = values[pb.name]
    rots = [tuple(v[0]) for v in vals]
    locs = [tuple(v[1]) for v in vals]
    moves_loc = max(max(abs(c) for c in l) for l in locs) > 0.001
    series = [r + (tuple(x * (ROT_TOL / LOC_TOL) for x in l) if moves_loc else ()) for r, l in zip(rots, locs)]
    still = all(max(abs(series[f][c] - series[0][c]) for c in range(len(series[0]))) < ROT_TOL for f in range(N))
    if still and pb.name == "Root":
        continue  # the game places the character: Root stays unkeyed
    chosen = [0] if still else keep_frames(series, ROT_TOL)
    for f in chosen:
        pb.rotation_euler = rots[f]
        pb.keyframe_insert("rotation_euler", frame=f + 1, group=pb.name)
        if moves_loc:
            pb.location = locs[f]
            pb.keyframe_insert("location", frame=f + 1, group=pb.name)
        keys += 1
    pb.location = (0, 0, 0) if not moves_loc else pb.location
print(f"{len(bones)} bones, {keys} bone keys ({keys / max(1, len(bones)):.0f} a bone)")

# check: play it back in Blender and compare with the recording
worst_a, worst_p, where = 0.0, 0.0, ""
for f in range(0, N, max(1, N // 60)):
    scene.frame_set(f + 1)
    for pb in bones:
        want = P[pb.name][f]
        da = pb.matrix.to_quaternion().rotation_difference(want.to_quaternion()).angle
        da = min(da, 2 * math.pi - da)  # q and -q are the same turn
        dp = (pb.matrix.to_translation() - want.to_translation()).length
        if da > worst_a:
            worst_a, where = da, f"{pb.name} @ {f + 1}"
        worst_p = max(worst_p, dp)
print(f"played back against the recording: worst {math.degrees(worst_a):.2f} deg ({where}), {worst_p * 1000:.1f} mm")
scene.frame_set(1)

# open ready to work on: the armature selected and active in Pose Mode with every bone selected,
# and the animation editors showing every channel (by default they show only what is selected,
# and the character files open with the backdrop selected, so the keys looked missing)
vl = bpy.context.view_layer
for o in vl.objects:
    o.select_set(False)
arm.hide_set(False)
arm.select_set(True)
vl.objects.active = arm
for pb in arm.pose.bones:
    target = pb if hasattr(pb, "select") else pb.bone
    target.select = True
try:
    bpy.ops.object.mode_set(mode="POSE")
except RuntimeError as e:
    print("pose mode not set:", e)
for sc in bpy.data.screens:
    for area in sc.areas:
        for sp in area.spaces:
            ds = getattr(sp, "dopesheet", None)
            if ds is not None:
                ds.show_only_selected = False
print("opens with", vl.objects.active.name, "active in", arm.mode, "mode")

os.makedirs(os.path.dirname(OUT), exist_ok=True)
bpy.ops.wm.save_as_mainfile(filepath=OUT, check_existing=False, compress=True, relative_remap=True)
print("saved", OUT)
