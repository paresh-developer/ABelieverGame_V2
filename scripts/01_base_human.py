"""
Step 1: Build the base human body for the Brahman priest character using MPFB.

Run headless:
  blender-launcher.exe --background --python scripts/01_base_human.py

Outputs:
  blend/brahman_base.blend
  renders/base_full.png, renders/base_face.png
"""
import bpy
import os
import sys
import math

PROJECT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BLEND_DIR = os.path.join(PROJECT, "blend")
RENDER_DIR = os.path.join(PROJECT, "renders")
os.makedirs(BLEND_DIR, exist_ok=True)
os.makedirs(RENDER_DIR, exist_ok=True)

from bl_ext.blender_org.mpfb.services.humanservice import HumanService

# --------------------------------------------------------------------------
# Character definition
# Middle-aged South Indian male, slim-average build, a little soft around the
# middle (typical for a temple priest). MakeHuman only has three race sliders,
# so a South Asian look is approximated with a mix and then the skin texture
# is warmed/darkened in the shader.
# --------------------------------------------------------------------------
CHARACTER = {
    "name": "Brahman",
    "phenotype": {
        "gender": 1.0,        # male
        "age": 0.72,          # ~50 years (0.5 = 25y, 1.0 = 90y)
        "muscle": 0.42,
        "weight": 0.64,
        "proportions": 0.55,
        "height": 0.42,       # ~168 cm
        "cupsize": 0.5,
        "firmness": 0.42,
        "race": {"caucasian": 0.36, "asian": 0.24, "african": 0.40},
    },
    "rig": "default",
    "eyes": "high-poly.mhclo",
    "eyebrows": "eyebrow010.mhclo",
    "eyelashes": "eyelashes02.mhclo",
    "teeth": "teeth_base.mhclo",
    "tongue": "tongue01.mhclo",
    "hair": "",
    "proxy": "",
    "targets": [],
    "clothes": [],
    "skin_mhmat": "middleage_asian_male.mhmat",
    "skin_material_type": "ENHANCED_SSS",
    "eyes_material_type": "MAKESKIN",
    "skin_material_settings": {},
    "eyes_material_settings": {},
    "expressions": [],
}


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete()
    for block in (bpy.data.meshes, bpy.data.materials, bpy.data.armatures, bpy.data.cameras, bpy.data.lights):
        for item in list(block):
            if item.users == 0:
                block.remove(item)


def build_human():
    settings = HumanService.get_default_deserialization_settings()
    settings["subdiv_levels"] = 1
    settings["load_clothes"] = False
    basemesh = HumanService.deserialize_from_dict(dict(CHARACTER), settings)
    return basemesh


SKIN_TINT = (0.27, 0.185, 0.135, 1.0)   # multiplied over the light skin texture
BROW_COLOR = (0.035, 0.03, 0.028, 1.0)   # near-black eyebrows / lashes
EYE_TINT = (0.42, 0.36, 0.33, 1.0)       # darker, less red brown iris
SKIN_GROUP_SETTINGS = {"Roughness": 0.52, "SSS strength": 0.6}


def _tint_tree(nt, seen):
    """Recursively find the diffuse skin texture (MPFB hides it in a node group) and multiply a tint over it."""
    if nt is None or nt.name in seen:
        return
    seen.add(nt.name)
    for node in list(nt.nodes):
        if node.type == "GROUP":
            _tint_tree(node.node_tree, seen)
    for node in list(nt.nodes):
        if node.type == "TEX_IMAGE" and node.image and "diffuse" in node.image.name.lower():
            out_links = [l for l in nt.links if l.from_node == node and l.from_socket.name == "Color"]
            if not out_links:
                continue
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 1.0
            mix.inputs[7].default_value = SKIN_TINT
            mix.location = (node.location.x + 250, node.location.y)
            nt.links.new(node.outputs["Color"], mix.inputs[6])
            for l in out_links:
                to_socket = l.to_socket
                nt.links.remove(l)
                nt.links.new(mix.outputs[2], to_socket)
            print("Tinted skin texture", node.image.name, "in", nt.name)


def darken_hair_parts():
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        tint = None
        if "eyebrow" in mat.name or "eyelash" in mat.name:
            tint = BROW_COLOR
        elif "high-poly" in mat.name or "low-poly" in mat.name:
            tint = EYE_TINT
        node = mat.node_tree.nodes.get("diffuseIntensity")
        if tint and node:
            node.blend_type = "MULTIPLY"
            node.inputs["Fac"].default_value = 1.0
            node.inputs["Color1"].default_value = tint


def warm_skin(basemesh):
    """Darken and warm the light skin texture toward a South Indian wheat-brown tone."""
    seen = set()
    for slot in basemesh.material_slots:
        if slot.material and slot.material.use_nodes:
            _tint_tree(slot.material.node_tree, seen)
            for node in slot.material.node_tree.nodes:
                if node.type == "GROUP":
                    for key, value in SKIN_GROUP_SETTINGS.items():
                        if key in node.inputs:
                            node.inputs[key].default_value = value
    darken_hair_parts()


def setup_render_scene():
    scene = bpy.context.scene
    try:
        scene.render.engine = "BLENDER_EEVEE"
    except TypeError:
        scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x = 1080
    scene.render.resolution_y = 1350
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"

    world = bpy.data.worlds.new("World") if scene.world is None else scene.world
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.05, 0.045, 0.04, 1)
    bg.inputs["Strength"].default_value = 0.6

    # Warm key light (like a lamp/diya side), cool-ish fill, rim light
    def area(name, loc, rot, energy, color, size):
        data = bpy.data.lights.new(name, "AREA")
        data.energy = energy
        data.color = color
        data.size = size
        obj = bpy.data.objects.new(name, data)
        obj.location = loc
        obj.rotation_euler = [math.radians(a) for a in rot]
        scene.collection.objects.link(obj)
        return obj

    area("Key", (1.6, -2.0, 2.2), (55, 0, 38), 320, (1.0, 0.93, 0.85), 1.5)
    area("Fill", (-2.2, -1.8, 1.6), (65, 0, -50), 110, (0.88, 0.92, 1.0), 2.5)
    area("Rim", (0.0, 2.2, 2.4), (-55, 0, 180), 260, (1.0, 0.9, 0.8), 1.0)

    # Floor
    bpy.ops.mesh.primitive_plane_add(size=10, location=(0, 0, 0))
    floor = bpy.context.active_object
    floor.name = "Floor"
    fmat = bpy.data.materials.new("FloorMat")
    fmat.use_nodes = True
    fmat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.12, 0.1, 0.08, 1)
    fmat.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.8
    floor.data.materials.append(fmat)


def add_camera(name, loc, target, lens):
    cam_data = bpy.data.cameras.new(name)
    cam_data.lens = lens
    cam = bpy.data.objects.new(name, cam_data)
    cam.location = loc
    bpy.context.scene.collection.objects.link(cam)
    empty = bpy.data.objects.new(name + "_target", None)
    empty.location = target
    bpy.context.scene.collection.objects.link(empty)
    c = cam.constraints.new("TRACK_TO")
    c.target = empty
    c.track_axis = "TRACK_NEGATIVE_Z"
    c.up_axis = "UP_Y"
    return cam


def head_height(basemesh):
    top = max((basemesh.matrix_world @ v.co).z for v in basemesh.data.vertices)
    return top


def render(cam, filename):
    scene = bpy.context.scene
    scene.camera = cam
    scene.render.filepath = os.path.join(RENDER_DIR, filename)
    bpy.ops.render.render(write_still=True)
    print("Rendered", scene.render.filepath)


def main():
    clear_scene()
    basemesh = build_human()
    warm_skin(basemesh)
    setup_render_scene()

    h = head_height(basemesh)
    print("Character height (m):", round(h, 3))
    # MPFB faces -Y
    full = add_camera("Cam_Full", (1.2, -4.2, h * 0.6), (0, 0, h * 0.52), 50)
    face = add_camera("Cam_Face", (0.25, -0.95, h * 0.94), (0, 0, h * 0.93), 85)

    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLEND_DIR, "brahman_base.blend"))
    render(full, "base_full.png")
    render(face, "base_face.png")


main()
