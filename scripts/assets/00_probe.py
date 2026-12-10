import bpy, sys, os
print("blender", bpy.app.version_string)
try:
    from bl_ext.blender_org.mpfb.services.humanservice import HumanService
    from bl_ext.blender_org.mpfb.services.locationservice import LocationService
    print("mpfb OK")
    for name in ("get_user_data", "get_mpfb_data", "get_system_data"):
        f = getattr(LocationService, name, None)
        if f:
            try: print(name, f())
            except Exception as e: print(name, "err", e)
except Exception as e:
    print("mpfb import failed", repr(e))
