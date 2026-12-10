"""
Step 2: Dress the base human as a South Indian Brahman priest.

Opens blend/brahman_base.blend (made by 01_base_human.py) and adds:
  - Veshti (dhoti) : cream cotton wrap from waist to ankles with gold kasavu border
  - Janeu          : sacred thread over the left shoulder to the right hip
  - Tripundra      : three ash lines on the forehead + red kumkum dot
  - Rudraksha mala : bead necklace
  - Shikha         : tuft knot at the back of the shaved head

Everything is fitted to the body by ray casting / sampling the body mesh, so
it adapts if the body shape in step 1 is changed.

Run headless:
  blender-launcher.exe --background blend/brahman_base.blend --python scripts/02_dress_brahman.py

Outputs:
  blend/brahman_character.blend
  renders/brahman_full.png, renders/brahman_face.png
"""
import bpy
import bmesh
import math
import os
from mathutils import Vector, noise
from mathutils.bvhtree import BVHTree

PROJECT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BLEND_DIR = os.path.join(PROJECT, "blend")
RENDER_DIR = os.path.join(PROJECT, "renders")

COSTUME = "Costume"


# ---------------------------------------------------------------- helpers ---

def get_collection():
    col = bpy.data.collections.get(COSTUME)
    if col is None:
        col = bpy.data.collections.new(COSTUME)
        bpy.context.scene.collection.children.link(col)
    return col


def link(obj):
    get_collection().objects.link(obj)
    return obj


def body_object():
    return bpy.data.objects["Brahman.body"]


def body_world_data():
    """Evaluated (helpers masked, no subdiv in viewport) body verts/faces in world space + BVH."""
    body = body_object()
    dg = bpy.context.evaluated_depsgraph_get()
    ev = body.evaluated_get(dg)
    mesh = ev.to_mesh()
    mw = body.matrix_world
    verts = [mw @ v.co for v in mesh.vertices]
    polys = [tuple(p.vertices) for p in mesh.polygons]
    ev.to_mesh_clear()
    return verts, polys, BVHTree.FromPolygons(verts, polys)


def make_material(name, color, roughness=0.6, metallic=0.0, sheen=0.0, bump=0.0):
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if sheen:
        bsdf.inputs["Sheen Weight"].default_value = sheen
    if bump:
        tex = nt.nodes.new("ShaderNodeTexNoise")
        tex.inputs["Scale"].default_value = 180.0
        tex.inputs["Detail"].default_value = 6.0
        b = nt.nodes.new("ShaderNodeBump")
        b.inputs["Strength"].default_value = bump
        nt.links.new(tex.outputs["Fac"], b.inputs["Height"])
        nt.links.new(b.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def mesh_object(name, verts, faces, material=None, smooth=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    me.update()
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    obj = bpy.data.objects.new(name, me)
    if material:
        me.materials.append(material)
    return link(obj)


# --------------------------------------------------------------- measures ---

class Body:
    def __init__(self):
        self.verts, self.polys, self.bvh = body_world_data()
        zs = [v.z for v in self.verts]
        self.height = max(zs)
        brow = bpy.data.objects.get("Brahman.eyebrow010")
        if brow:
            bz = [(brow.matrix_world @ Vector(c)).z for c in brow.bound_box]
            self.brow_top = max(bz)
        else:
            self.brow_top = self.height * 0.935
        # shoulder top: highest point in a narrow x-band beside the neck
        self.shoulder_l = self._shoulder(+1)
        self.shoulder_r = self._shoulder(-1)
        self.waist_z = self.height * 0.585
        self.ankle_z = self.height * 0.055
        print("height %.3f brow %.3f shoulderL %s" % (self.height, self.brow_top, tuple(round(c, 3) for c in self.shoulder_l)))

    def _shoulder(self, side):
        cand = [v for v in self.verts if 0.12 < side * v.x < 0.16 and v.z < self.height * 0.9]
        top = max(cand, key=lambda v: v.z)
        return Vector((side * 0.14, top.y, top.z))

    def band(self, z, dz, max_abs_x):
        return [v for v in self.verts if abs(v.z - z) < dz and abs(v.x) < max_abs_x]

    def ray_out(self, origin, direction):
        hit = self.bvh.ray_cast(origin, direction.normalized(), 2.0)
        return hit[0]

    def nearest(self, p):
        loc, normal, idx, dist = self.bvh.find_nearest(p)
        return loc, normal


# ------------------------------------------------------------------ veshti ---

def build_veshti(body):
    rings, segs = 46, 96
    z_top, z_bot = body.waist_z, body.ankle_z + 0.02
    radii = []
    centers = []
    for i in range(rings):
        t = i / (rings - 1)
        z = z_top + (z_bot - z_top) * t
        pts = body.band(z, 0.02, 0.32)
        if not pts:
            pts = body.band(z, 0.05, 0.32)
        cy = sum(p.y for p in pts) / len(pts)
        c = Vector((0.0, cy, z))
        r = []
        for s in range(segs):
            a = 2 * math.pi * s / segs
            d = Vector((math.cos(a), math.sin(a), 0))
            r.append(max(max((p - c).dot(d) for p in pts), 0.05))
        radii.append(r)
        centers.append(c)

    # cloth hangs: below the widest ring, never get narrower (no cling between legs)
    widest = max(range(rings // 2), key=lambda i: sum(radii[i]))
    for i in range(widest + 1, rings):
        for s in range(segs):
            radii[i][s] = max(radii[i][s], radii[i - 1][s] * 0.995)
        centers[i].y = centers[i - 1].y * 0.9 + centers[i].y * 0.1

    verts, faces = [], []
    for i in range(rings):
        t = i / (rings - 1)
        hang = max(0.0, (t - 0.15) / 0.85)
        for s in range(segs):
            a = 2 * math.pi * s / segs
            # vertical folds that deepen toward the hem, plus a front pleat bunch
            fold = noise.noise(Vector((math.cos(a) * 3.0, math.sin(a) * 3.0, t * 0.6))) * 0.026
            fold += math.sin(a * 11 + t * 2.0) * 0.009
            fold += noise.noise(Vector((math.cos(a) * 9.0, math.sin(a) * 9.0, t * 2.5))) * 0.006
            front = max(0.0, -math.sin(a))  # front of body is -Y
            pleat = 0.012 * front ** 6 * (1 + math.sin(a * 23) ) * hang
            r = radii[i][s] + 0.014 + 0.05 * hang ** 1.4 + hang * fold + pleat
            if i == 0:
                r -= 0.004
            c = centers[i]
            verts.append((c.x + r * math.cos(a), c.y + r * math.sin(a), c.z))
    for i in range(rings - 1):
        for s in range(segs):
            a0 = i * segs + s
            a1 = i * segs + (s + 1) % segs
            b0 = (i + 1) * segs + s
            b1 = (i + 1) * segs + (s + 1) % segs
            faces.append((a0, b0, b1, a1))

    mat = veshti_material()
    obj = mesh_object("Veshti", verts, faces, mat)
    sol = obj.modifiers.new("Thickness", "SOLIDIFY")
    sol.thickness = 0.003
    sub = obj.modifiers.new("Smooth", "SUBSURF")
    sub.levels = 1
    sub.render_levels = 2

    # rolled waist fold (the tucked top of the veshti)
    roll_verts, roll_faces = [], []
    tube_segs = 10
    r0 = radii[0]
    c0 = centers[0]
    for s in range(segs):
        a = 2 * math.pi * s / segs
        base_r = r0[s] + 0.018
        for k in range(tube_segs):
            b = 2 * math.pi * k / tube_segs
            rr = base_r + 0.012 * math.cos(b)
            z = c0.z - 0.004 + 0.012 * math.sin(b)
            roll_verts.append((c0.x + rr * math.cos(a), c0.y + rr * math.sin(a), z))
    for s in range(segs):
        for k in range(tube_segs):
            a0 = s * tube_segs + k
            a1 = s * tube_segs + (k + 1) % tube_segs
            b0 = ((s + 1) % segs) * tube_segs + k
            b1 = ((s + 1) % segs) * tube_segs + (k + 1) % tube_segs
            roll_faces.append((a0, b0, b1, a1))
    roll = mesh_object("Veshti_WaistRoll", roll_verts, roll_faces, mat)
    roll.modifiers.new("Smooth", "SUBSURF").render_levels = 1
    return obj


def veshti_material():
    """Cream handloom cotton with a gold zari (kasavu) border near the hem."""
    mat = bpy.data.materials.new("Veshti_Cotton")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.85
    bsdf.inputs["Sheen Weight"].default_value = 0.6
    bsdf.inputs["Sheen Roughness"].default_value = 0.5

    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Generated"], sep.inputs[0])

    # Generated Z: 0 = hem, 1 = waist
    color_ramp = nt.nodes.new("ShaderNodeValToRGB")
    cr = color_ramp.color_ramp
    cr.interpolation = "CONSTANT"
    cream = (0.74, 0.70, 0.60, 1)
    gold = (0.62, 0.40, 0.06, 1)
    cr.elements[0].position = 0.0
    cr.elements[0].color = cream
    cr.elements[1].position = 0.02
    cr.elements[1].color = gold
    for pos, col in ((0.075, cream), (0.088, gold), (0.096, cream), (0.985, gold)):
        e = cr.elements.new(pos)
        e.color = col
    nt.links.new(sep.outputs["Z"], color_ramp.inputs["Fac"])

    metal_ramp = nt.nodes.new("ShaderNodeValToRGB")
    mr = metal_ramp.color_ramp
    mr.interpolation = "CONSTANT"
    mr.elements[0].position = 0.0
    mr.elements[0].color = (0, 0, 0, 1)
    mr.elements[1].position = 0.02
    mr.elements[1].color = (1.0, 1.0, 1.0, 1)
    for pos, v in ((0.075, 0.0), (0.088, 1.0), (0.096, 0.0), (0.985, 1.0)):
        e = mr.elements.new(pos)
        e.color = (v, v, v, 1)
    nt.links.new(sep.outputs["Z"], metal_ramp.inputs["Fac"])

    # subtle woven texture
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.inputs["Scale"].default_value = 400.0
    wave.inputs["Distortion"].default_value = 2.0
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 0.08
    nt.links.new(color_ramp.outputs["Color"], mul.inputs[6])
    nt.links.new(wave.outputs["Color"], mul.inputs[7])
    nt.links.new(mul.outputs[2], bsdf.inputs["Base Color"])
    nt.links.new(metal_ramp.outputs["Color"], bsdf.inputs["Metallic"])
    # zari threads are shinier than cotton
    rough = nt.nodes.new("ShaderNodeMapRange")
    rough.inputs["To Min"].default_value = 0.85
    rough.inputs["To Max"].default_value = 0.35
    nt.links.new(metal_ramp.outputs["Color"], rough.inputs["Value"])
    nt.links.new(rough.outputs["Result"], bsdf.inputs["Roughness"])

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.15
    nt.links.new(wave.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


# ------------------------------------------------------------------- janeu ---

def build_janeu(body):
    """Sacred thread: loop in the plane through left shoulder -> right hip and the front/back axis."""
    top = body.shoulder_l + Vector((0, 0, -0.01))
    bottom = Vector((-0.17, 0.0, body.waist_z - 0.03))
    center = (top + bottom) / 2
    pts = body.band(center.z, 0.02, 0.2)
    center.y = sum(p.y for p in pts) / len(pts)
    u = (top - bottom).normalized()
    yv = Vector((0, 1, 0))
    yv = (yv - u * yv.dot(u)).normalized()

    samples = 160
    path = []
    for k in range(samples):
        a = 2 * math.pi * k / samples
        d = u * math.cos(a) + yv * math.sin(a)
        hit = body.ray_out(center, d)
        if hit is None:
            continue
        loc, normal = body.nearest(hit)
        out = (loc - center).normalized()
        n = normal if normal.dot(out) > 0 else -normal
        path.append(loc + n * 0.0025)
    # smooth the path a little so it doesn't follow every skin bump
    for _ in range(4):
        path = [(path[i - 1] + path[i] * 2 + path[(i + 1) % len(path)]) / 4 for i in range(len(path))]

    curve = bpy.data.curves.new("Janeu", "CURVE")
    curve.dimensions = "3D"
    curve.bevel_depth = 0.0012
    curve.bevel_resolution = 2
    spl = curve.splines.new("POLY")
    spl.points.add(len(path) - 1)
    for p, co in zip(spl.points, path):
        p.co = (co.x, co.y, co.z, 1)
    spl.use_cyclic_u = True
    obj = bpy.data.objects.new("Janeu", curve)
    curve.materials.append(make_material("Janeu_Cotton", (0.85, 0.80, 0.62, 1), roughness=0.9, sheen=0.4))
    link(obj)
    return obj


# --------------------------------------------------------------- tripundra ---

def surface_strip(body, name, x_min, x_max, z, width, material, steps=40, offset=0.0007):
    """Thin ribbon lying on the face, found by ray casting from in front (-Y)."""
    verts, faces = [], []
    for k in range(steps + 1):
        x = x_min + (x_max - x_min) * k / steps
        taper = math.sin(math.pi * k / steps) ** 0.35  # ash lines thin out at the ends
        for dz in (-width / 2 * taper, width / 2 * taper):
            hit = body.bvh.ray_cast(Vector((x, -1.0, z + dz)), Vector((0, 1, 0)), 2.0)
            if hit[0] is None:
                return None
            loc, n = hit[0], hit[1]
            if n.y > 0:
                n = -n
            verts.append(loc + n * offset)
    for k in range(steps):
        a = k * 2
        faces.append((a, a + 2, a + 3, a + 1))
    return mesh_object(name, verts, faces, material)


def surface_disc(body, name, cx, cz, radius, material, segs=24, offset=0.0009):
    pts = [(cx, cz)] + [(cx + radius * math.cos(2 * math.pi * s / segs), cz + radius * math.sin(2 * math.pi * s / segs)) for s in range(segs)]
    verts = []
    for x, z in pts:
        hit = body.bvh.ray_cast(Vector((x, -1.0, z)), Vector((0, 1, 0)), 2.0)
        loc, n = hit[0], hit[1]
        if n.y > 0:
            n = -n
        verts.append(loc + n * offset)
    faces = [(0, s + 1, (s + 1) % segs + 1) for s in range(segs)]
    return mesh_object(name, verts, faces, material)


def powder_material(name, color, coverage=0.55, scale=260.0):
    """Powder (ash / kumkum) smeared on skin: broken-up alpha so skin shows through, rough, no shine."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    try:
        mat.surface_render_method = "BLENDED"
    except AttributeError:
        mat.blend_method = "BLEND"
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = color
    bsdf.inputs["Roughness"].default_value = 1.0
    bsdf.inputs["Specular IOR Level"].default_value = 0.1
    coord = nt.nodes.new("ShaderNodeTexCoord")
    tex = nt.nodes.new("ShaderNodeTexNoise")
    tex.inputs["Scale"].default_value = scale
    tex.inputs["Detail"].default_value = 8.0
    tex.inputs["Roughness"].default_value = 0.7
    nt.links.new(coord.outputs["Object"], tex.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    lo = coverage * 0.85     # alpha in the thin patches (skin shows through)
    ramp.color_ramp.elements[0].position = 0.38
    ramp.color_ramp.elements[0].color = (lo, lo, lo, 1)
    ramp.color_ramp.elements[1].position = 0.62
    ramp.color_ramp.elements[1].color = (0.95, 0.95, 0.95, 1)
    nt.links.new(tex.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Alpha"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.3
    nt.links.new(tex.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def build_tilak(body):
    ash = powder_material("Vibhuti_Ash", (0.42, 0.41, 0.39, 1), coverage=0.45)
    kumkum = powder_material("Kumkum_Red", (0.30, 0.01, 0.012, 1), coverage=1.0, scale=500.0)
    z0 = body.brow_top + 0.009
    for i in range(3):
        surface_strip(body, f"Tripundra_{i + 1}", -0.044, 0.044, z0 + i * 0.0075, 0.0034, ash)
    surface_disc(body, "Kumkum_Dot", 0.0, z0 + 0.0075, 0.0036, kumkum)


# ------------------------------------------------------------- rudraksha ---

def build_mala(body):
    z_neck = body.shoulder_l.z + 0.035
    pts = body.band(z_neck, 0.01, 0.07)
    cy = sum(p.y for p in pts) / len(pts)
    center = Vector((0, cy, z_neck))
    raw = []
    n = 200
    for k in range(n):
        a = 2 * math.pi * k / n
        front = max(0.0, -math.sin(a))  # -Y is the front
        r = 0.068 + 0.03 * front
        z = z_neck - 0.20 * front ** 2.2 - 0.03
        raw.append(Vector((center.x + r * math.cos(a), center.y + r * math.sin(a), z)))
    bead_r = 0.0055
    path = raw
    # beads rest on the skin (gravity): snap to the surface, smooth, and re-snap so
    # smoothing never pulls beads back inside the neck/shoulders
    for _ in range(3):
        snapped = []
        for p in path:
            loc, normal = body.nearest(p)
            out = (p - loc)
            n = out.normalized() if out.length > 1e-5 else normal
            if n.dot(normal) < 0:      # point ended up inside the body
                n = normal
            snapped.append(loc + n * (bead_r * 1.15))
        path = [(snapped[i - 1] + snapped[i] * 2 + snapped[(i + 1) % len(snapped)]) / 4 for i in range(len(snapped))]
    final = []
    for p in path:
        loc, normal = body.nearest(p)
        if (p - loc).length < bead_r * 1.1 or (p - loc).dot(normal) < 0:
            p = loc + normal * (bead_r * 1.15)
        final.append(p)
    path = final
    # resample at bead spacing
    beads = [path[0]]
    spacing = bead_r * 2.15
    acc = 0.0
    for i in range(1, len(path) + 1):
        a, b = path[i - 1], path[i % len(path)]
        seg = (b - a).length
        while acc + seg >= spacing:
            t = (spacing - acc) / seg
            a = a.lerp(b, t)
            seg = (b - a).length
            beads.append(a.copy())
            acc = 0.0
        acc += seg

    mat = make_material("Rudraksha", (0.16, 0.06, 0.03, 1), roughness=0.55, bump=1.2)
    bm = bmesh.new()
    for p in beads:
        res = bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=7, radius=bead_r)
        bmesh.ops.translate(bm, verts=res["verts"], vec=p)
    me = bpy.data.meshes.new("Rudraksha_Mala")
    bm.to_mesh(me)
    bm.free()
    for poly in me.polygons:
        poly.use_smooth = True
    me.materials.append(mat)
    obj = bpy.data.objects.new("Rudraksha_Mala", me)
    link(obj)
    print("mala beads:", len(beads))
    return obj


# ------------------------------------------------------------------ shikha ---

def build_shikha(body):
    """Small knotted tuft at the crown/back of the head."""
    p = Vector((0.0, 0.06, body.height - 0.012))
    hit = body.bvh.ray_cast(p + Vector((0, 0.05, 0.25)), (p - (p + Vector((0, 0.05, 0.25)))).normalized(), 1.0)
    base = hit[0] if hit[0] is not None else p
    hair = make_material("Shikha_Hair", (0.02, 0.018, 0.016, 1), roughness=0.45)
    # knot
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.022, location=base + Vector((0, 0.012, 0.008)), segments=24, ring_count=16)
    knot = bpy.context.active_object
    knot.name = "Shikha_Knot"
    knot.scale = (1.0, 0.8, 0.75)
    knot.data.materials.append(hair)
    disp_tex = bpy.data.textures.new("ShikhaStrands", "STUCCI")
    disp_tex.noise_scale = 0.02
    disp = knot.modifiers.new("Strands", "DISPLACE")
    disp.texture = disp_tex
    disp.strength = 0.003
    bpy.ops.object.shade_smooth()
    for c in knot.users_collection:
        c.objects.unlink(knot)
    link(knot)

    # a very short stubble shadow on the scalp so the head reads as shaved, not bald
    return knot


def scalp_stubble():
    """Darken the top of the skull slightly in the skin shader (shaved-head shadow)."""
    body = body_object()
    mat = body.material_slots[0].material
    nt = mat.node_tree
    group = next((n for n in nt.nodes if n.type == "GROUP"), None)
    out = nt.nodes.get("Material Output")
    if group is None or out is None:
        return
    # Mix skin with a darker, rougher version on the scalp using object-space Z
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Object"], sep.inputs[0])
    h = max(v.co.z for v in body.data.vertices)
    rng = nt.nodes.new("ShaderNodeMapRange")
    rng.inputs["From Min"].default_value = h - 0.10
    rng.inputs["From Max"].default_value = h - 0.06
    nt.links.new(sep.outputs["Z"], rng.inputs["Value"])
    # keep forehead clear: only behind the hairline (y > -0.03)
    rng_y = nt.nodes.new("ShaderNodeMapRange")
    rng_y.inputs["From Min"].default_value = -0.07
    rng_y.inputs["From Max"].default_value = -0.03
    nt.links.new(sep.outputs["Y"], rng_y.inputs["Value"])
    mask = nt.nodes.new("ShaderNodeMath")
    mask.operation = "MULTIPLY"
    nt.links.new(rng.outputs["Result"], mask.inputs[0])
    nt.links.new(rng_y.outputs["Result"], mask.inputs[1])
    noise_t = nt.nodes.new("ShaderNodeTexNoise")
    noise_t.inputs["Scale"].default_value = 900
    stub = nt.nodes.new("ShaderNodeBsdfPrincipled")
    stub.inputs["Base Color"].default_value = (0.09, 0.065, 0.05, 1)
    stub.inputs["Roughness"].default_value = 0.8
    mix_mask = nt.nodes.new("ShaderNodeMath")
    mix_mask.operation = "MULTIPLY"
    nt.links.new(mask.outputs[0], mix_mask.inputs[0])
    mix_mask.inputs[1].default_value = 0.55
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(mix_mask.outputs[0], mix.inputs["Fac"])
    nt.links.new(group.outputs[0], mix.inputs[1])
    nt.links.new(stub.outputs["BSDF"], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])


# ------------------------------------------------------------------- main ---

def parent_costume_to_rig():
    rig = bpy.data.objects.get("Brahman")
    if not rig:
        return
    for obj in get_collection().objects:
        mw = obj.matrix_world.copy()
        obj.parent = rig
        obj.matrix_world = mw


def render(cam_name, filename):
    scene = bpy.context.scene
    scene.camera = bpy.data.objects[cam_name]
    scene.render.filepath = os.path.join(RENDER_DIR, filename)
    bpy.ops.render.render(write_still=True)


def main():
    body = Body()
    build_veshti(body)
    build_janeu(body)
    build_tilak(body)
    build_mala(body)
    build_shikha(body)
    scalp_stubble()
    parent_costume_to_rig()

    # 3/4 face camera to see tilak and shikha
    cam = bpy.data.objects["Cam_Face"]
    cam.location = (0.32, -0.9, body.height * 0.935)

    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLEND_DIR, "brahman_character.blend"))
    render("Cam_Full", "brahman_full.png")
    render("Cam_Face", "brahman_face.png")


main()
