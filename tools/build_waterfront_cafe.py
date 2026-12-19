"""Build the enterable Marina Waterfront Cafe (.blend) and export its runtime GLB.

Run in Blender 4.x from the repository root:
  blender --background --python tools/build_waterfront_cafe.py
"""
from pathlib import Path
import sys
import bpy

root = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def make_mat(name, rgba, metallic=0.0, roughness=0.65, alpha=1.0):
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


def add_box(name, loc, size, mat, parent):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True)
    obj.data.materials.append(mat)
    obj.parent = parent
    return obj


mat_stucco = make_mat("Cafe_Stucco", (0.95, 0.90, 0.80), roughness=0.82)
mat_wood = make_mat("Cafe_Wood", (0.45, 0.28, 0.16), roughness=0.58)
mat_tile = make_mat("Cafe_Tile", (0.78, 0.72, 0.64), roughness=0.45)
mat_awning = make_mat("Cafe_Awning", (0.12, 0.56, 0.58), roughness=0.72)
mat_glass = make_mat("Cafe_Glass", (0.72, 0.88, 0.96), roughness=0.08, alpha=0.32)
mat_board = make_mat("Menu_Board", (0.12, 0.14, 0.16), roughness=0.85)

cafe = bpy.data.objects.new("WaterfrontCafe", None)
scene.collection.objects.link(cafe)

# Footprint ~11m wide x 9m deep x 4m tall with recessed entry & storefront windows
add_box("Floor", (0, 0, 0.05), (11.0, 9.0, 0.10), mat_tile, cafe)
add_box("Roof", (0, 0, 3.95), (11.4, 9.4, 0.24), mat_stucco, cafe)
add_box("Wall_Back", (0, -4.4, 2.0), (11.0, 0.24, 3.9), mat_stucco, cafe)
add_box("Wall_Left", (-5.4, 0, 2.0), (0.24, 9.0, 3.9), mat_stucco, cafe)
add_box("Wall_Right", (5.4, 0, 2.0), (0.24, 9.0, 3.9), mat_stucco, cafe)
add_box("Front_Glass_L", (-3.2, 4.35, 1.85), (3.8, 0.08, 2.4), mat_glass, cafe)
add_box("Front_Glass_R", (3.2, 4.35, 1.85), (3.8, 0.08, 2.4), mat_glass, cafe)
add_box("Awning", (0, 5.15, 3.15), (11.2, 1.8, 0.12), mat_awning, cafe)
add_box("Counter", (0, -1.6, 0.52), (5.8, 0.9, 1.04), mat_wood, cafe)
add_box("Menu_Board", (0, -4.2, 2.45), (3.4, 0.08, 1.15), mat_board, cafe)

door = bpy.data.objects.new("Cafe_Door", None)
door.location = (-0.85, 4.25, 1.2)
scene.collection.objects.link(door)
door.parent = cafe
add_box("Door_Leaf", (0.85, 0, 0), (1.65, 0.08, 2.35), mat_wood, door)

for i, x in enumerate([-3.2, 3.2]):
    add_box(f"Table_{i}", (x, 1.2, 0.76), (1.3, 1.1, 0.08), mat_wood, cafe)
    add_box(f"Chair_{i}A", (x - 0.85, 1.2, 0.44), (0.48, 0.48, 0.44), mat_awning, cafe)
    add_box(f"Chair_{i}B", (x + 0.85, 1.2, 0.44), (0.48, 0.48, 0.44), mat_awning, cafe)

bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(root / "art/waterfront-cafe.blend"), compress=True)
if "--export-glb" in sys.argv:
    bpy.ops.export_scene.gltf(
        filepath=str(root / "public/assets/models/waterfront-cafe.glb"),
        export_format="GLB",
        export_yup=True,
        export_cameras=False,
        export_lights=False,
    )
