"""Render the character from behind (full body + back of head to show the shikha).

  blender-launcher.exe --background blend/brahman_character.blend --python scripts/run.py -- scripts/render_back.py
"""
import bpy
import os

PROJECT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
scene = bpy.context.scene
body = bpy.data.objects["Brahman.body"]
h = max((body.matrix_world @ v.co).z for v in body.data.vertices)


def shot(name, loc, target, lens, filename):
    cam_data = bpy.data.cameras.new(name)
    cam_data.lens = lens
    cam = bpy.data.objects.new(name, cam_data)
    cam.location = loc
    scene.collection.objects.link(cam)
    tgt = bpy.data.objects.new(name + "_target", None)
    tgt.location = target
    scene.collection.objects.link(tgt)
    c = cam.constraints.new("TRACK_TO")
    c.target = tgt
    c.track_axis = "TRACK_NEGATIVE_Z"
    c.up_axis = "UP_Y"
    scene.camera = cam
    scene.render.filepath = os.path.join(PROJECT, "renders", filename)
    bpy.ops.render.render(write_still=True)


# the character faces -Y, so the back is on +Y
shot("Cam_Back", (-1.0, 4.3, h * 0.6), (0, 0, h * 0.52), 50, "brahman_back.png")
shot("Cam_BackHead", (-0.3, 0.95, h * 0.97), (0, 0.03, h * 0.93), 85, "brahman_back_head.png")
