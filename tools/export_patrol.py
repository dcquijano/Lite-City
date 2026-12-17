"""Run in Blender 4.5 with art/coast-patrol.blend open."""
from pathlib import Path

import bpy


output = Path(__file__).resolve().parents[1] / "public/assets/models/coast-patrol.glb"
bpy.ops.export_scene.gltf(
    filepath=str(output),
    export_format="GLB",
    export_yup=True,
    export_vertex_color="ACTIVE",
    export_animation_mode="SCENE",
    export_anim_scene_split_object=False,
    export_frame_range=True,
    export_force_sampling=True,
    export_cameras=False,
    export_lights=False,
)
