"""Build the editable coastal sports sedan (.blend) and export its runtime GLB.

Run in Blender 4.x from the repository root:
  blender --background --python tools/build_coastal_sedan.py

Dimensions match VEHICLE_TYPES.sedan in src/vehicles/VehicleTypes.js:
  size: 1.84 m wide x 4.55 m long
  wheels: radius 0.34 m, width 0.24 m, track x = +-0.84 m, zf = +1.42 m, zr = -1.40 m
"""
from pathlib import Path
import math
import sys
import bpy

root = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def make_mat(name, rgba, metallic=0.0, roughness=0.5, alpha=1.0, emission=None):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*rgba[:3], 1.0)
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if alpha < 1.0:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 2.0
    return mat


def add_box(name, loc, size, mat, parent=None, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True)
    obj.data.materials.append(mat)
    if parent:
        obj.parent = parent
    return obj


def add_wheel(name, x, y, z, radius, width, tire_mat, rim_mat, parent):
    pivot = bpy.data.objects.new(name, None)
    pivot.location = (x, z, y)  # Blender Z-up; glTF exporter converts to Y-up
    scene.collection.objects.link(pivot)
    pivot.parent = parent
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=radius, depth=width,
                                        location=(0, 0, 0), rotation=(0, math.pi / 2, 0))
    tire = bpy.context.active_object
    tire.name = name + "_Tire"
    tire.data.materials.append(tire_mat)
    tire.parent = pivot
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=radius * 0.62, depth=width + 0.02,
                                        location=(0, 0, 0), rotation=(0, math.pi / 2, 0))
    rim = bpy.context.active_object
    rim.name = name + "_Rim"
    rim.data.materials.append(rim_mat)
    rim.parent = pivot
    return pivot


mat_body = make_mat("Body_Paint", (0.75, 0.22, 0.17), metallic=0.35, roughness=0.28)
mat_trim = make_mat("Body_Trim", (0.09, 0.10, 0.12), metallic=0.15, roughness=0.65)
mat_glass = make_mat("Cabin_Glass", (0.12, 0.20, 0.26), metallic=0.1, roughness=0.08, alpha=0.45)
mat_rubber = make_mat("Tire_Rubber", (0.07, 0.07, 0.08), metallic=0.0, roughness=0.88)
mat_alloy = make_mat("Alloy_Rim", (0.76, 0.80, 0.84), metallic=0.85, roughness=0.22)
mat_upholstery = make_mat("Cabin_Upholstery", (0.18, 0.16, 0.15), metallic=0.0, roughness=0.82)
mat_head = make_mat("Headlight_Lens", (1.0, 0.96, 0.86), emission=(1.0, 0.96, 0.86))
mat_brake = make_mat("BrakeLight_Lens", (0.85, 0.08, 0.08), emission=(0.9, 0.08, 0.08))

root_obj = bpy.data.objects.new("CoastalSedan", None)
scene.collection.objects.link(root_obj)

# Main lower tub, greenhouse pillars, bumpers & interior cabin (Blender Z-up)
add_box("Body_Paint", (0, 0.0, 0.56), (1.82, 4.46, 0.52), mat_body, root_obj)
add_box("Body_Roof", (0, -0.14, 1.38), (1.38, 1.66, 0.08), mat_body, root_obj)
add_box("Body_Trim", (0, 2.25, 0.34), (1.84, 0.14, 0.26), mat_trim, root_obj)
add_box("Cabin_Glass", (0, -0.10, 1.12), (1.46, 2.22, 0.44), mat_glass, root_obj)
add_box("Dashboard", (0, 0.54, 0.82), (1.46, 0.46, 0.26), mat_upholstery, root_obj)
add_box("Seat_FL", (0.38, -0.06, 0.62), (0.50, 0.54, 0.56), mat_upholstery, root_obj)
add_box("Seat_FR", (-0.38, -0.06, 0.62), (0.50, 0.54, 0.56), mat_upholstery, root_obj)

# Hinged doors, hood, trunk, steering wheel & wipers with proper pivot empties
for name, loc, size in [
    ("Door_FL", (0.89, 0.72, 0.64), (0.09, 1.06, 0.56)),
    ("Door_FR", (-0.89, 0.72, 0.64), (0.09, 1.06, 0.56)),
    ("Door_RL", (0.89, -0.34, 0.64), (0.09, 0.94, 0.56)),
    ("Door_RR", (-0.89, -0.34, 0.64), (0.09, 0.94, 0.56)),
]:
    piv = bpy.data.objects.new(name, None)
    piv.location = loc
    scene.collection.objects.link(piv)
    piv.parent = root_obj
    add_box(name + "_Panel", (0, -size[1] * 0.5, 0), size, mat_body, piv)

for name, loc, offset, size in [
    ("Hood", (0, 0.86, 0.90), (0, 0.68, -0.04), (1.64, 1.34, 0.09)),
    ("Trunk", (0, -1.46, 0.94), (0, -0.38, -0.03), (1.58, 0.76, 0.09)),
]:
    piv = bpy.data.objects.new(name, None)
    piv.location = loc
    scene.collection.objects.link(piv)
    piv.parent = root_obj
    add_box(name + "_Panel", offset, size, mat_body, piv)

steer = bpy.data.objects.new("SteeringWheel", None)
steer.location = (0.38, 0.34, 0.84)
scene.collection.objects.link(steer)
steer.parent = root_obj
bpy.ops.mesh.primitive_torus_add(major_radius=0.17, minor_radius=0.022, location=(0, 0, 0), rotation=(math.pi * 0.38, 0, 0))
wheel_mesh = bpy.context.active_object
wheel_mesh.name = "SteeringWheel_Rim"
wheel_mesh.data.materials.append(mat_trim)
wheel_mesh.parent = steer

for name, x in [("Wiper_L", 0.42), ("Wiper_R", -0.10)]:
    piv = bpy.data.objects.new(name, None)
    piv.location = (x, 0.78, 0.93)
    scene.collection.objects.link(piv)
    piv.parent = root_obj
    add_box(name + "_Blade", (-0.22, 0.0, 0.02), (0.48, 0.025, 0.02), mat_trim, piv)

add_box("Headlights", (0, 2.26, 0.66), (1.42, 0.05, 0.14), mat_head, root_obj)
add_box("BrakeLights", (0, -2.26, 0.72), (1.46, 0.05, 0.13), mat_brake, root_obj)

for name, x, z in [("Wheel_FL", 0.84, 1.42), ("Wheel_FR", -0.84, 1.42),
                   ("Wheel_RL", 0.84, -1.40), ("Wheel_RR", -0.84, -1.40)]:
    add_wheel(name, x, 0.34, z, 0.34, 0.24, mat_rubber, mat_alloy, root_obj)

bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(root / "art/coastal-sedan.blend"), compress=True)
if "--export-glb" in sys.argv:
    bpy.ops.export_scene.gltf(
        filepath=str(root / "public/assets/models/coastal-sedan.glb"),
        export_format="GLB",
        export_yup=True,
        export_cameras=False,
        export_lights=False,
    )
