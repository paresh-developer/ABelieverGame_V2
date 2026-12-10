"""
Load MPFB inside the headless Blender 5.3 run without installing or enabling it there.

MPFB 2.0.17 is installed only in the Blender 5.2 profile. This module adds that folder to the
`bl_ext.blender_org` package path at runtime, points MPFB's per-user data folder (the asset packs:
skins, hair, clothes, targets) at the 5.2 one, and calls MPFB's own register(). Nothing is written to
Blender's preferences, and no .pyc files are written into the 5.2 profile.

Usage inside a script run by scripts/run.py:
    from mpfb_boot import boot
    mpfb = boot()          # returns the mpfb package module
    from bl_ext.blender_org.mpfb.services.humanservice import HumanService
"""
import os
import sys
import types
import importlib

import bpy

_PROFILE = os.path.join(
    os.environ["LOCALAPPDATA"],
    r"Packages\BlenderFoundation.Blender_ppwjx1n5r4v9t\LocalCache\Roaming\Blender Foundation\Blender\5.2",
)
MPFB_CODE_PARENT = os.path.join(_PROFILE, r"extensions\blender_org")
MPFB_USER_HOME = os.path.join(_PROFILE, r"extensions\.user\blender_org\mpfb")
PKG = "bl_ext.blender_org.mpfb"

_booted = None


def boot():
    global _booted
    if _booted is not None:
        return _booted
    sys.dont_write_bytecode = True

    try:  # already available (e.g. MPFB installed in this Blender) -> just use it
        mod = importlib.import_module(PKG)
        if hasattr(mod, "MPFB_CONTEXTUAL_INFORMATION"):
            _booted = mod
            return mod
    except ImportError:
        pass

    if not os.path.isdir(os.path.join(MPFB_CODE_PARENT, "mpfb")):
        raise RuntimeError("MPFB not found in the Blender 5.2 profile: " + MPFB_CODE_PARENT)

    import bl_ext  # namespace package Blender sets up for extension repositories
    repo = sys.modules.get("bl_ext.blender_org")
    if repo is None:
        try:
            repo = importlib.import_module("bl_ext.blender_org")
        except ImportError:
            repo = types.ModuleType("bl_ext.blender_org")
            repo.__path__ = []
            sys.modules["bl_ext.blender_org"] = repo
            setattr(bl_ext, "blender_org", repo)
    if MPFB_CODE_PARENT not in repo.__path__:
        repo.__path__.append(MPFB_CODE_PARENT)

    # MPFB asks Blender for its per-user folder; answer with the 5.2 one that holds the asset packs.
    original = bpy.utils.extension_path_user

    def extension_path_user(package, path="", create=False):
        if package == PKG:
            full = os.path.join(MPFB_USER_HOME, path) if path else MPFB_USER_HOME
            return full
        return original(package, path=path, create=create)

    bpy.utils.extension_path_user = extension_path_user

    mod = importlib.import_module(PKG)

    # MPFB's preferences panel is not registered in 5.3 (the add-on is not enabled there), so its
    # get_preference() would raise. Answer with the panel's defaults instead, and point its user-data
    # folder (logs, config, asset packs) at the 5.2 one so nothing is written into the 5.3 profile.
    from importlib import import_module
    prefs_cls = import_module(PKG + "._preferences").MpfbPreferences
    defaults = {}
    for name, prop in getattr(prefs_cls, "__annotations__", {}).items():
        kw = getattr(prop, "keywords", None)
        if kw is not None:
            defaults[name] = kw.get("default")
    defaults["mpfb_user_data"] = MPFB_USER_HOME

    def get_preference(name):
        return defaults.get(name)

    mod.get_preference = get_preference
    mod.register()
    _booted = mod
    return mod
