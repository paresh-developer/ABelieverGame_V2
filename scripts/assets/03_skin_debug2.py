import bpy, array
body = next(o for o in bpy.data.objects if o.name.endswith(".body"))
g = body.material_slots[0].material.node_tree.nodes["arjun.body"]
for i in g.inputs:
    v = getattr(i, "default_value", None)
    try: v = tuple(v)
    except TypeError: pass
    print("input", i.name, v)
for im in bpy.data.images:
    if "skinned" in im.name:
        px = array.array("f", [0.0]) * (len(im.pixels))
        im.pixels.foreach_get(px)
        n = len(px)//4
        step = 97
        s = [0,0,0]; c=0
        for k in range(0, n, step):
            if px[k*4+3] > 0.5 and px[k*4] > 0.05:
                s[0]+=px[k*4]; s[1]+=px[k*4+1]; s[2]+=px[k*4+2]; c+=1
        print("avg", im.name, im.colorspace_settings.name, [round(x/c,3) for x in s])
