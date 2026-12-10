"""Check that MPFB boots in Blender 5.3 and list the assets useful for Indian characters."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy
from mpfb_boot import boot, MPFB_USER_HOME

print("blender", bpy.app.version_string)
mpfb = boot()
from bl_ext.blender_org.mpfb.services.humanservice import HumanService
from bl_ext.blender_org.mpfb.services.locationservice import LocationService
print("mpfb OK", mpfb.__file__)
print("user data", LocationService.get_user_data())
print("mpfb data", LocationService.get_mpfb_data())

data = os.path.join(MPFB_USER_HOME, "data")
for sub in ("skins", "hair", "eyebrows", "clothes", "proxymeshes", "eyes", "packs"):
    p = os.path.join(data, sub)
    items = sorted(os.listdir(p)) if os.path.isdir(p) else []
    print(f"{sub} ({len(items)}):", ", ".join(items[:200]))

tg = os.path.join(LocationService.get_mpfb_data(), "targets")
print("target groups:", sorted(os.listdir(tg)) if os.path.isdir(tg) else "none")
for grp in ("nose", "mouth", "eyes", "cheek", "head", "eyebrows", "chin"):
    p = os.path.join(tg, grp)
    if os.path.isdir(p):
        print(grp, ":", ", ".join(sorted(f.replace(".target.gz", "") for f in os.listdir(p))[:80]))

# smoke test: build a default human
settings = HumanService.get_default_deserialization_settings()
settings["load_clothes"] = False
basemesh = HumanService.create_human()
print("created", basemesh.name, len(basemesh.data.vertices), "verts")
