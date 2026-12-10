"""
Believer pose sliders: a sidebar tab (N panel -> "Believer") for the game rig (the MakeHuman
game-engine skeleton every character in A Believer shares: Root, pelvis, spine_01..03, neck_01, head,
clavicle/upperarm/lowerarm/hand, five fingers of three bones, thigh/calf/foot/ball, _l and _r).

Two kinds of slider, both reading the pose as it is now (they follow the timeline) and writing it back:

* Quick controls: one slider moves the joints a movement needs, with 0 = the rest pose
  (fingers straight) and 1 = the whole movement (a fist, the elbow fully bent, the head turned
  to the left). Two-way ones run -1..1. Which way each bone has to turn is worked out from the
  skeleton itself when it is first used, so it fits every character.
* Every bone: rotation, location and scale on X, Y and Z for the bone picked in the viewport or
  from the lists by body part.

With Auto Keying on (the record button in the timeline; there is a switch in the panel too) every
change is keyed on the current frame, on the bones it moved.

The game uses each bone's rotation, and location for the pelvis; scale is not used.
"""

import math

import bpy
from mathutils import Matrix, Vector

FWD = Vector((0, -1, 0))  # the characters face -Y
UP = Vector((0, 0, 1))
LEFT = Vector((1, 0, 0))  # the character's own left
D = math.radians

FINGERS = ("index", "middle", "ring", "pinky")

# ---------------------------------------------------------------------------------------------
# Quick controls. Each moves one or more bones; for each bone: how its motion is recognised and the
# angles (degrees) at -1 and at +1 (or 0 and 1).
#   ("swing", target):        the bone's tip moves toward `target`
#   ("turn", probe, target):  a direction fixed to the bone (`probe`) turns toward `target`
#   ("twist", probe, target): the same, turning about the bone's own length only
#   ("axis", k, sign):        a hinge: the bone's own axis k (0 X, 1 Y, 2 Z), as the game bends it
#                             (left side; the right side is its mirror image)
# Targets: FWD, BACK, UP, DOWN, LEFT, OUT (away from the body), PALM, THUMB, PINKY.
# `{s}` in a bone name is l or r.
# ---------------------------------------------------------------------------------------------


def C(key, label, group, sided, two_way, bones, unit=""):
    return dict(key=key, label=label, group=group, sided=sided, two_way=two_way, bones=bones, unit=unit)


def fingers(names, rng=((0, 90), (0, 100), (0, 80))):
    # fingers curl on their X axis, negative (as the game's fists)
    return [(f"{f}_0{i + 1}_{{s}}", ("axis", 0, -1), rng[i]) for f in names for i in range(3)]


CONTROLS = [
    # body
    C("hips_height", "Hips up / down (m)", "Body", False, True, [("pelvis", ("move", "UP"), (-1.0, 0.3))]),
    C("hips_forward", "Hips forward / back (m)", "Body", False, True, [("pelvis", ("move", "FWD"), (-0.8, 0.8))]),
    C("hips_side", "Hips to the left / right (m)", "Body", False, True, [("pelvis", ("move", "LEFT"), (-0.5, 0.5))]),
    C("hips_lean", "Lean the body forward", "Body", False, True, [("pelvis", ("turn", "UP", "FWD"), (-45, 100))]),
    C("hips_turn", "Turn the body left", "Body", False, True, [("pelvis", ("turn", "FWD", "LEFT"), (-90, 90))]),
    C("hips_tilt", "Tilt the body left", "Body", False, True, [("pelvis", ("turn", "UP", "LEFT"), (-30, 30))]),
    C("spine_bend", "Bend forward", "Body", False, True,
      [("spine_01", ("swing", "FWD"), (-15, 30)), ("spine_02", ("swing", "FWD"), (-15, 30)), ("spine_03", ("swing", "FWD"), (-10, 25))]),
    C("spine_side", "Bend to the left", "Body", False, True,
      [(b, ("swing", "LEFT"), (-15, 15)) for b in ("spine_01", "spine_02", "spine_03")]),
    C("spine_twist", "Twist to the left", "Body", False, True,
      [(b, ("turn", "FWD", "LEFT"), (-20, 20)) for b in ("spine_01", "spine_02", "spine_03")]),
    # head
    C("head_nod", "Nod down", "Head", False, True, [("neck_01", ("swing", "FWD"), (-20, 25)), ("head", ("swing", "FWD"), (-30, 35))]),
    C("head_turn", "Turn to the left", "Head", False, True, [("neck_01", ("turn", "FWD", "LEFT"), (-30, 30)), ("head", ("turn", "FWD", "LEFT"), (-50, 50))]),
    C("head_tilt", "Tilt to the left", "Head", False, True, [("neck_01", ("swing", "LEFT"), (-15, 15)), ("head", ("swing", "LEFT"), (-20, 20))]),
    # arms
    C("shoulder_up", "Shrug the shoulder", "Arms", True, True, [("clavicle_{s}", ("swing", "UP"), (-10, 20))]),
    C("shoulder_fwd", "Shoulder forward", "Arms", True, True, [("clavicle_{s}", ("swing", "FWD"), (-20, 20))]),
    C("arm_raise", "Arm: -1 down, 0 out, 1 up", "Arms", True, True, [("upperarm_{s}", ("swing", "UP"), (-85, 90))]),
    C("arm_fwd", "Arm forward", "Arms", True, True, [("upperarm_{s}", ("swing", "FWD"), (-45, 90))]),
    C("arm_twist", "Arm twist", "Arms", True, True, [("upperarm_{s}", ("twist", "FWD", "UP"), (-90, 90))]),
    C("elbow", "Bend the elbow", "Arms", True, False, [("lowerarm_{s}", ("axis", 0, 1), (0, 145))]),
    C("forearm_twist", "Turn the palm up", "Arms", True, True, [("lowerarm_{s}", ("twist", "PALM", "FWD"), (-90, 90))]),
    # hands
    C("wrist_bend", "Bend the wrist to the palm", "Hands", True, True, [("hand_{s}", ("swing", "PALM"), (-70, 80))]),
    C("wrist_side", "Wrist to the thumb side", "Hands", True, True, [("hand_{s}", ("swing", "THUMB"), (-30, 25))]),
    C("fist", "Curl all fingers (fist)", "Hands", True, False, fingers(FINGERS)),
    *[C(f"curl_{f}", f"Curl the {f} finger", "Hands", True, False, fingers((f,))) for f in FINGERS],
    C("spread", "Spread the fingers", "Hands", True, True,
      [("index_01_{s}", ("swing", "THUMB"), (-10, 15)), ("ring_01_{s}", ("swing", "PINKY"), (-8, 8)), ("pinky_01_{s}", ("swing", "PINKY"), (-10, 20))]),
    C("thumb_curl", "Curl the thumb", "Hands", True, False, [("thumb_02_{s}", ("axis", 2, 1), (0, 60)), ("thumb_03_{s}", ("axis", 2, 1), (0, 80))]),
    C("thumb_across", "Thumb across the palm", "Hands", True, True, [("thumb_01_{s}", ("swing", "PINKY"), (-20, 45))]),
    # legs
    C("hip_fwd", "Leg forward (hip)", "Legs", True, True, [("thigh_{s}", ("swing", "FWD"), (-40, 120))]),
    C("hip_out", "Leg out to the side", "Legs", True, True, [("thigh_{s}", ("swing", "OUT"), (-20, 45))]),
    C("hip_twist", "Turn the toes out", "Legs", True, True, [("thigh_{s}", ("twist", "FWD", "OUT"), (-45, 45))]),
    C("knee", "Bend the knee", "Legs", True, False, [("calf_{s}", ("axis", 0, 1), (0, 150))]),
    C("foot_up", "Foot up", "Legs", True, True, [("foot_{s}", ("swing", "UP"), (-50, 30))]),
    C("toes_up", "Toes up", "Legs", True, True, [("ball_{s}", ("swing", "UP"), (-40, 40))]),
]
CONTROL = {c["key"]: c for c in CONTROLS}

BONE_GROUPS = [
    ("BODY", "Body", ["Root", "pelvis", "spine_01", "spine_02", "spine_03"]),
    ("HEAD", "Head", ["neck_01", "head"]),
    ("ARM_L", "Left arm", ["clavicle_l", "upperarm_l", "lowerarm_l", "hand_l"]),
    ("ARM_R", "Right arm", ["clavicle_r", "upperarm_r", "lowerarm_r", "hand_r"]),
    ("HAND_L", "Left fingers", [f"{f}_0{i}_l" for f in ("thumb",) + FINGERS for i in (1, 2, 3)]),
    ("HAND_R", "Right fingers", [f"{f}_0{i}_r" for f in ("thumb",) + FINGERS for i in (1, 2, 3)]),
    ("LEG_L", "Left leg", ["thigh_l", "calf_l", "foot_l", "ball_l"]),
    ("LEG_R", "Right leg", ["thigh_r", "calf_r", "foot_r", "ball_r"]),
]


def is_game_rig(ob):
    return ob is not None and ob.type == "ARMATURE" and ob.pose is not None and "pelvis" in ob.pose.bones and "hand_l" in ob.pose.bones


# ---------------------------------------------------------------------------------------------
# Directions on this skeleton (rest pose, armature space)
# ---------------------------------------------------------------------------------------------

_axis_cache = {}


def hand_dirs(ob, s):
    """Palm normal and the thumb-side direction of one hand, from the bones themselves."""
    bones = ob.data.bones
    hand = bones[f"hand_{s}"]
    along = (hand.tail_local - hand.head_local).normalized()
    thumb_side = (bones[f"index_01_{s}"].head_local - bones[f"pinky_01_{s}"].head_local).normalized()
    # (the side the fingers close to: checked against the game's own fists, which curl on -X)
    palm = along.cross(thumb_side) * (-1 if s == "l" else 1)
    return palm.normalized(), thumb_side


def target_vec(ob, name, s):
    if name == "FWD":
        return FWD
    if name == "BACK":
        return -FWD
    if name == "UP":
        return UP
    if name == "DOWN":
        return -UP
    if name == "LEFT":
        return LEFT
    if name == "OUT":
        return LEFT if s == "l" else -LEFT
    palm, thumb = hand_dirs(ob, s or "l")
    return {"PALM": palm, "THUMB": thumb, "PINKY": -thumb}[name]


def find_axis(ob, pb, motion, s):
    """(axis index 0..2, sign) of the bone's own rotation that makes this motion."""
    if motion[0] == "axis":
        k, sign = motion[1], motion[2]
        return k, sign * (FLIP["rotation_euler"][k] if s == "r" else 1)
    key = (ob.data.name, pb.name, motion)
    if key in _axis_cache:
        return _axis_cache[key]
    R = pb.bone.matrix_local.to_3x3()
    kind = motion[0]
    if kind == "swing":
        probe, target, axes = Vector((0, pb.bone.length, 0)), target_vec(ob, motion[1], s), (0, 2)
    else:
        probe = R.inverted() @ target_vec(ob, motion[1], s)
        target = target_vec(ob, motion[2], s)
        axes = (1,) if kind == "twist" else (0, 1, 2)
    best = (axes[0], 0.0)
    for k in axes:
        moved = R @ (Matrix.Rotation(0.01, 3, "XYZ"[k]) @ probe - probe)
        d = moved.dot(target)
        if abs(d) > abs(best[1]):
            best = (k, d)
    out = (best[0], 1 if best[1] >= 0 else -1)
    _axis_cache[key] = out
    return out


# ---------------------------------------------------------------------------------------------
# Reading and writing
# ---------------------------------------------------------------------------------------------


def read_euler(pb):
    """The bone's rotation as XYZ angles, without changing the bone (safe while drawing)."""
    if pb.rotation_mode == "XYZ":
        return pb.rotation_euler
    return pb.matrix_basis.to_quaternion().to_euler("XYZ")


def euler_of(pb):
    """The bone's XYZ rotation to write to (a bone in another rotation mode is switched to XYZ)."""
    if pb.rotation_mode != "XYZ":
        q = pb.rotation_quaternion if pb.rotation_mode == "QUATERNION" else None
        e = (q or pb.matrix_basis.to_quaternion()).to_euler("XYZ")
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = e
    return pb.rotation_euler


def autokey(pb, path):
    scene = bpy.context.scene
    if scene and scene.tool_settings.use_keyframe_insert_auto:
        pb.keyframe_insert(path, frame=scene.frame_current, group=pb.name)


def to_value(amount, rng):
    lo, hi = rng
    if amount >= 0:
        return amount / hi if hi else 0.0
    return amount / -lo if lo else amount / (hi or 1)


def to_amount(v, rng):
    lo, hi = rng
    return v * hi if v >= 0 else -v * lo


def rest_rot(pb):
    return pb.bone.matrix_local.to_3x3()


def bone_amount(ob, pb, motion, s):
    """The bone's current amount of this motion (radians, or metres for a move)."""
    if motion[0] == "move":
        return (rest_rot(pb) @ pb.location).dot(target_vec(ob, motion[1], s))
    k, sign = find_axis(ob, pb, motion, s)
    return read_euler(pb)[k] * sign


def set_bone_amount(ob, pb, motion, s, amount):
    if motion[0] == "move":
        R = rest_rot(pb)
        d = target_vec(ob, motion[1], s)
        world = R @ pb.location
        world += d * (amount - world.dot(d))
        pb.location = R.inverted() @ world
        autokey(pb, "location")
        return
    k, sign = find_axis(ob, pb, motion, s)
    e = euler_of(pb)
    e[k] = amount * sign
    autokey(pb, "rotation_euler")


def control_bones(ob, c, s):
    for name, motion, rng in c["bones"]:
        pb = ob.pose.bones.get(name.replace("{s}", s))
        if pb is not None:
            yield pb, motion, rng if motion[0] == "move" else (D(rng[0]), D(rng[1]))


def get_control(ob, c, s):
    vals = [to_value(bone_amount(ob, pb, m, s), rng) for pb, m, rng in control_bones(ob, c, s)]
    return sum(vals) / len(vals) if vals else 0.0


def set_control(ob, c, s, v):
    for pb, m, rng in control_bones(ob, c, s):
        set_bone_amount(ob, pb, m, s, to_amount(v, rng))


def make_control_prop(c, s):
    def get(self):
        ob = self.id_data
        return get_control(ob, c, s) if is_game_rig(ob) else 0.0

    def set(self, v):
        ob = self.id_data
        if not is_game_rig(ob):
            return
        set_control(ob, c, s, v)
        if c["sided"] and self.mirror:
            set_control(ob, c, "r" if s == "l" else "l", v)

    lo = -1.0 if c["two_way"] else 0.0
    return bpy.props.FloatProperty(name=c["label"], get=get, set=set, soft_min=lo, soft_max=1.0, min=-3.0, max=3.0, precision=2, step=1)


# the bone the "Every bone" sliders work on: the active bone in Pose Mode, else the one picked


def picked_bone(props):
    ob = props.id_data
    if not is_game_rig(ob):
        return None
    ctx_pb = getattr(bpy.context, "active_pose_bone", None)
    if props.follow_selection and ctx_pb is not None and ctx_pb.id_data == ob:
        return ctx_pb
    return ob.pose.bones.get(props.bone)


def mirror_name(name):
    if name.endswith("_l"):
        return name[:-2] + "_r"
    if name.endswith("_r"):
        return name[:-2] + "_l"
    return None


# mirrored across the body's middle (X): rotation (x, -y, -z), location (-x, y, z), as Blender's own
# Paste Flipped does for a symmetric rig
FLIP = {"rotation_euler": (1, -1, -1), "location": (-1, 1, 1), "scale": (1, 1, 1)}


def make_channel_prop(path, i, name, **kw):
    def get(self):
        pb = picked_bone(self)
        if pb is None:
            return 0.0
        return (read_euler(pb) if path == "rotation_euler" else getattr(pb, path))[i]

    def set(self, v):
        pb = picked_bone(self)
        if pb is None:
            return
        targets = [(pb, 1)]
        if self.mirror and mirror_name(pb.name):
            other = pb.id_data.pose.bones.get(mirror_name(pb.name))
            if other is not None:
                targets.append((other, FLIP[path][i]))
        for b, f in targets:
            vec = euler_of(b) if path == "rotation_euler" else getattr(b, path)
            vec[i] = v * f
            autokey(b, path)

    return bpy.props.FloatProperty(name=name, get=get, set=set, **kw)


def build_props():
    ann = {
        "mirror": bpy.props.BoolProperty(name="Both sides", description="Left and right move together (mirrored)", default=False),
        "follow_selection": bpy.props.BoolProperty(name="Follow the selected bone", description="Work on the bone selected in the viewport (Pose Mode)", default=True),
        "bone": bpy.props.StringProperty(name="Bone", description="The bone the sliders below work on"),
        "group": bpy.props.EnumProperty(name="Body part", items=[(k, n, "") for k, n, _ in BONE_GROUPS], default="BODY"),
    }
    for c in CONTROLS:
        for s in ("l", "r") if c["sided"] else ("",):
            ann[c["key"] + (f"_{s}" if s else "")] = make_control_prop(c, s)
    for i, ax in enumerate("xyz"):
        ann[f"rot_{ax}"] = make_channel_prop("rotation_euler", i, f"Rotation {ax.upper()}", subtype="ANGLE", unit="ROTATION",
                                             soft_min=-math.pi, soft_max=math.pi, min=-4 * math.pi, max=4 * math.pi, step=100, precision=1)
        ann[f"loc_{ax}"] = make_channel_prop("location", i, f"Location {ax.upper()}", subtype="DISTANCE", unit="LENGTH",
                                             soft_min=-1.0, soft_max=1.0, min=-10.0, max=10.0, step=1, precision=3)
        ann[f"scale_{ax}"] = make_channel_prop("scale", i, f"Scale {ax.upper()}", soft_min=0.0, soft_max=2.0, min=-10.0, max=10.0, step=1, precision=3)
    return ann


class BelieverPoseProps(bpy.types.PropertyGroup):
    __annotations__ = build_props()


# ---------------------------------------------------------------------------------------------
# Operators
# ---------------------------------------------------------------------------------------------


class BELIEVER_OT_pick_bone(bpy.types.Operator):
    """Work on this bone (selects it in Pose Mode)"""

    bl_idname = "believer.pick_bone"
    bl_label = "Pick bone"
    bl_options = {"REGISTER", "UNDO"}
    name: bpy.props.StringProperty()

    def execute(self, context):
        ob = context.object
        if not is_game_rig(ob) or self.name not in ob.pose.bones:
            return {"CANCELLED"}
        ob.believer_pose.bone = self.name
        bone = ob.data.bones[self.name]
        if ob.mode == "POSE":
            for pb in ob.pose.bones:
                if hasattr(pb, "select"):
                    pb.select = pb.name == self.name
                elif hasattr(pb.bone, "select"):
                    pb.bone.select = pb.name == self.name
        ob.data.bones.active = bone
        return {"FINISHED"}


class BELIEVER_OT_key_pose(bpy.types.Operator):
    """Key every bone of the body on this frame (rotation; location for the pelvis)"""

    bl_idname = "believer.key_pose"
    bl_label = "Key the whole pose"
    bl_options = {"REGISTER", "UNDO"}

    def execute(self, context):
        ob = context.object
        if not is_game_rig(ob):
            return {"CANCELLED"}
        f = context.scene.frame_current
        for pb in ob.pose.bones:
            if pb.name == "Root":
                continue
            euler_of(pb)
            pb.keyframe_insert("rotation_euler", frame=f, group=pb.name)
            if pb.name == "pelvis":
                pb.keyframe_insert("location", frame=f, group=pb.name)
        self.report({"INFO"}, f"Keyed the pose on frame {f}")
        return {"FINISHED"}


class BELIEVER_OT_reset_bone(bpy.types.Operator):
    """Put this bone back to its rest pose (rotation 0, location 0, scale 1)"""

    bl_idname = "believer.reset_bone"
    bl_label = "Reset bone"
    bl_options = {"REGISTER", "UNDO"}

    def execute(self, context):
        ob = context.object
        pb = picked_bone(ob.believer_pose) if is_game_rig(ob) else None
        if pb is None:
            return {"CANCELLED"}
        euler_of(pb)
        pb.rotation_euler = (0, 0, 0)
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)
        for path in ("rotation_euler", "location", "scale"):
            autokey(pb, path)
        return {"FINISHED"}


# ---------------------------------------------------------------------------------------------
# Panels (3D viewport sidebar, tab "Believer")
# ---------------------------------------------------------------------------------------------


class BelieverPanel:
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "Believer"

    @classmethod
    def poll(cls, context):
        return is_game_rig(context.object)


class BELIEVER_PT_main(BelieverPanel, bpy.types.Panel):
    bl_idname = "BELIEVER_PT_main"
    bl_label = "Believer pose"

    def draw(self, context):
        p = context.object.believer_pose
        col = self.layout.column(align=True)
        row = col.row(align=True)
        row.prop(context.scene.tool_settings, "use_keyframe_insert_auto", text="Auto key", toggle=True, icon="RECORD_OFF")
        row.prop(p, "mirror", toggle=True, icon="MOD_MIRROR")
        col.operator("believer.key_pose", icon="KEYFRAME_HLT")
        if context.object.mode != "POSE":
            col.label(text="Tip: Ctrl+Tab for Pose Mode", icon="INFO")


def draw_controls(layout, p, group):
    col = layout.column(align=True)
    for c in CONTROLS:
        if c["group"] != group:
            continue
        if c["sided"]:
            split = col.split(factor=0.42, align=True)
            split.label(text=c["label"])
            row = split.row(align=True)
            row.prop(p, c["key"] + "_l", text="L", slider=True)
            row.prop(p, c["key"] + "_r", text="R", slider=True)
        else:
            col.prop(p, c["key"], text=c["label"], slider=True)


def make_group_panel(group, label):
    def draw(self, context):
        draw_controls(self.layout, context.object.believer_pose, group)

    return type(f"BELIEVER_PT_quick_{group.lower()}", (BelieverPanel, bpy.types.Panel), {
        "bl_idname": f"BELIEVER_PT_quick_{group.lower()}",
        "bl_label": label,
        "bl_parent_id": "BELIEVER_PT_main",
        "bl_options": {"DEFAULT_CLOSED"} if group not in ("Hands",) else set(),
        "draw": draw,
    })


QUICK_PANELS = [make_group_panel(g, l) for g, l in (("Body", "Body"), ("Head", "Head"), ("Arms", "Arms"), ("Hands", "Hands and fingers"), ("Legs", "Legs"))]


class BELIEVER_PT_bones(BelieverPanel, bpy.types.Panel):
    bl_idname = "BELIEVER_PT_bones"
    bl_label = "Every bone"
    bl_parent_id = "BELIEVER_PT_main"

    def draw(self, context):
        ob = context.object
        p = ob.believer_pose
        layout = self.layout
        layout.prop(p, "group", text="")
        names = next(b for k, _, b in BONE_GROUPS if k == p.group)
        pb = picked_bone(p)
        grid = layout.grid_flow(row_major=True, columns=3, even_columns=True, align=True)
        for n in names:
            if n in ob.pose.bones:
                op = grid.operator("believer.pick_bone", text=n, depress=pb is not None and pb.name == n)
                op.name = n
        layout.prop(p, "follow_selection")
        if not p.follow_selection:
            layout.prop_search(p, "bone", ob.pose, "bones", text="Bone")
        if pb is None:
            layout.label(text="Pick a bone above, or select one", icon="BONE_DATA")
            return
        box = layout.box()
        head = box.row()
        head.label(text=pb.name, icon="BONE_DATA")
        head.operator("believer.reset_bone", text="", icon="LOOP_BACK")
        col = box.column(align=True)
        col.label(text="Rotation")
        for ax in "xyz":
            col.prop(p, f"rot_{ax}", text=ax.upper(), slider=True)
        col = box.column(align=True)
        game_loc = pb.name == "pelvis"
        col.label(text="Location" + ("" if game_loc else "  (the game uses it on the pelvis only)"), icon="NONE" if game_loc else "ERROR")
        for ax in "xyz":
            col.prop(p, f"loc_{ax}", text=ax.upper(), slider=True)
        col = box.column(align=True)
        col.label(text="Scale  (not used by the game)", icon="ERROR")
        for ax in "xyz":
            col.prop(p, f"scale_{ax}", text=ax.upper(), slider=True)


CLASSES = [BelieverPoseProps, BELIEVER_OT_pick_bone, BELIEVER_OT_key_pose, BELIEVER_OT_reset_bone, BELIEVER_PT_main, *QUICK_PANELS, BELIEVER_PT_bones]


def register():
    for cls in CLASSES:
        bpy.utils.register_class(cls)
    bpy.types.Object.believer_pose = bpy.props.PointerProperty(type=BelieverPoseProps)


def unregister():
    del bpy.types.Object.believer_pose
    for cls in reversed(CLASSES):
        bpy.utils.unregister_class(cls)
    _axis_cache.clear()
