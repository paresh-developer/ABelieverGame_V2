"""List vertex groups / bones / body-part bounds of an MPFB human with the game_engine rig."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mpfb_boot import boot

boot()
from bl_ext.blender_org.mpfb.services.humanservice import HumanService

info = {
    "name": "Probe",
    "phenotype": {"gender": 1.0, "age": 0.5, "muscle": 0.5, "weight": 0.5, "proportions": 0.5, "height": 0.5,
                  "cupsize": 0.5, "firmness": 0.5, "race": {"caucasian": 0.5, "asian": 0.2, "african": 0.3}},
    "rig": "game_engine",
    "eyes": "high-poly.mhclo", "eyebrows": "eyebrow001.mhclo", "eyelashes": "eyelashes02.mhclo",
    "teeth": "teeth_base.mhclo", "tongue": "tongue01.mhclo", "hair": "short02.mhclo", "proxy": "",
    "targets": [{"target": "nose-flaring-incr", "value": 0.4}], "clothes": [],
    "skin_mhmat": "young_asian_male.mhmat", "skin_material_type": "ENHANCED_SSS", "eyes_material_type": "MAKESKIN",
    "skin_material_settings": {}, "eyes_material_settings": {}, "expressions": [],
}
st = HumanService.get_default_deserialization_settings()
st["load_clothes"] = False
body = HumanService.deserialize_from_dict(info, st)
print("body", body.name, "mods", [(m.name, m.type) for m in body.modifiers])
print("vgroups", [g.name for g in body.vertex_groups])
print("shape keys", [k.name for k in body.data.shape_keys.key_blocks] if body.data.shape_keys else None)
for o in bpy.data.objects:
    bb = [o.matrix_world @ __import__("mathutils").Vector(c) for c in o.bound_box]
    lo = [round(min(v[i] for v in bb), 3) for i in range(3)]
    hi = [round(max(v[i] for v in bb), 3) for i in range(3)]
    print("obj", o.name, o.type, lo, hi, "parent", o.parent.name if o.parent else None,
          [m.type for m in o.modifiers] if o.type == "MESH" else "")
    if o.type == "ARMATURE":
        print("bones", [b.name for b in o.data.bones])
    if o.type == "MESH":
        for slot in o.material_slots:
            if slot.material:
                imgs = []
                def walk(nt, seen=set()):
                    for n in nt.nodes:
                        if n.type == "TEX_IMAGE" and n.image:
                            imgs.append((nt.name, n.name, n.image.name))
                        if n.type == "GROUP" and n.node_tree and n.node_tree.name not in seen:
                            seen.add(n.node_tree.name)
                            walk(n.node_tree)
                if slot.material.node_tree:
                    walk(slot.material.node_tree)
                print("   mat", slot.material.name, imgs)
