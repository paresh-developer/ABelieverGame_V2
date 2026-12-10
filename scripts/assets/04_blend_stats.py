"""Print what a character .blend holds: objects, polys, modifiers, materials, bones."""
import bpy
deps = bpy.context.evaluated_depsgraph_get()
tot = 0
for o in bpy.data.objects:
    line = f"{o.name:28s} {o.type:9s} vis={not o.hide_render} parent={o.parent.name if o.parent else None}"
    if o.type == "MESH":
        ev = o.evaluated_get(deps)
        n = sum(len(p.vertices) - 2 for p in ev.data.polygons)
        base = sum(len(p.vertices) - 2 for p in o.data.polygons)
        if not o.hide_render:
            tot += n
        line += f" tris(base/eval)={base}/{n} mods={[m.type + ':' + m.name for m in o.modifiers]} mats={[s.material.name for s in o.material_slots if s.material]} uvs={[u.name for u in o.data.uv_layers]} vgroups={len(o.vertex_groups)} shapekeys={bool(o.data.shape_keys)}"
    if o.type == "ARMATURE":
        line += f" bones={len(o.data.bones)}: " + ",".join(b.name for b in o.data.bones)
    print(line)
print("TOTAL evaluated tris", tot)
