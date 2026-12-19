"""Build the editable coastal speedboat (.blend) and export its runtime GLB.

Run in Blender 4.x from the repository root:
  blender --background --python tools/build_coastal_speedboat.py
"""
from pathlib import Path
import math
import sys
import bpy

root = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def make_mat(name, rgba, metallic=0.0, roughness=0.45, alpha=1.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgba[:3], 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
    return mat


def add_box(name, loc, size, mat, parent, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True)
    obj.data.materials.append(mat)
    obj.parent = parent
    return obj


mat_hull = make_mat("Hull_White", (0.94, 0.96, 0.97), roughness=0.22)
mat_stripe = make_mat("Hull_Teal", (0.09, 0.56, 0.62), roughness=0.28)
mat_deck = make_mat("Deck_Teak", (0.64, 0.45, 0.28), roughness=0.68)
mat_seat = make_mat("Seat_Cream", (0.92, 0.88, 0.80), roughness=0.62)
mat_glass = make_mat("Windshield", (0.14, 0.28, 0.38), roughness=0.08, alpha=0.45)
mat_metal = make_mat("Outboard_Metal", (0.16, 0.19, 0.24), metallic=0.75, roughness=0.35)

boat = bpy.data.objects.new("CoastalSpeedboat", None)
scene.collection.objects.link(boat)

add_box("Hull_Lower", (0, 0.0, 0.16), (2.16, 5.2, 0.58), mat_hull, boat)
add_box("Hull_Stripe", (0, 0.1, 0.46), (2.22, 4.9, 0.16), mat_stripe, boat)
add_box("Deck_Floor", (0, -0.35, 0.36), (1.76, 3.0, 0.08), mat_deck, boat)
add_box("Console", (0.32, 0.45, 0.72), (0.68, 0.65, 0.62), mat_hull, boat)
add_box("Windshield", (0, 0.92, 1.04), (1.88, 0.12, 0.46), mat_glass, boat, rot=(-0.48, 0, 0))
add_box("Seat_Helm", (0.36, -0.25, 0.62), (0.56, 0.54, 0.44), mat_seat, boat)
add_box("Seat_Rear", (0, -1.45, 0.58), (1.64, 0.58, 0.40), mat_seat, boat)

helm = bpy.data.objects.new("SteeringWheel", None)
helm.location = (0.32, 0.12, 0.88)
scene.collection.objects.link(helm)
helm.parent = boat
bpy.ops.mesh.primitive_torus_add(major_radius=0.16, minor_radius=0.02, location=(0, 0, 0), rotation=(math.pi * 0.35, 0, 0))
bpy.context.active_object.parent = helm

prop = bpy.data.objects.new("Propeller", None)
prop.location = (0, -2.85, -0.18)
scene.collection.objects.link(prop)
prop.parent = boat
for i in range(3):
    a = i * math.tau / 3
    add_box(f"Blade_{i}", (0, 0, 0), (0.04, 0.08, 0.34), mat_metal, prop, rot=(0, a, 0))

bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(root / "art/coastal-speedboat.blend"), compress=True)
if "--export-glb" in sys.argv:
    bpy.ops.export_scene.gltf(
        filepath=str(root / "public/assets/models/coastal-speedboat.glb"),
        export_format="GLB",
        export_yup=True,
        export_cameras=False,
        export_lights=False,
    )
