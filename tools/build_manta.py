"""Build the editable reef manta and its looping glTF from the repository root."""
from pathlib import Path
import math
import bpy

root = Path(__file__).resolve().parents[1]
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.render.fps = 24
scene.frame_start, scene.frame_end = 1, 73
verts, faces, colors = [], [], []

def face(points, color):
    faces.append(list(range(len(verts), len(verts)+len(points))))
    verts.extend(points)
    colors.append(color)

# Blender -Y is the nose. The flattened diamond section folds across the wings.
stations = [(0,-1.2,1.23,.32),(.48,-1.14,1,.29),(.96,-.8,.71,.16),
            (1.54,-.48,.51,.095),(2.25,.02,.43,.062),(2.92,.48,.49,.014)]
for s in [-1, 1]:
    for i, (a,b) in enumerate(zip(stations,stations[1:])):
        def section(row, t, up):
            x,front,back,h = row
            return (x*s,front+(back-front)*t,up*h*(.13+.87*math.sin(t*math.pi)))
        for up in [1,-1]:
            for j in range(10):
                p = [section(a,j/10,up),section(b,j/10,up),
                     section(b,(j+1)/10,up),section(a,(j+1)/10,up)]
                shade = 1 if up<0 else 2 if j==1 or (i==1 and j in [2,3]) else 0
                face(p if up*s>0 else p[::-1],shade)
        for t in [0,1]:
            face([section(a,t,1),section(b,t,1),section(b,t,-1),section(a,t,-1)],2)
    # Rolled feeding lobes and eyes
    for j in range(8):
        def ring(k, y, r, x, z):
            angle = math.pi*k/4
            return (s*(x+r*math.cos(angle)),y,z+r*math.sin(angle))
        for a,b,c in [((-.87,.17,.46,0),(-1.63,.065,.32,.11),2),
                      ((-.79,.105,.55,.135),(-.96,.08,.58,.145),3)]:
            face([ring(j,*a),ring(j+1,*a),ring(j+1,*b),ring(j,*b)],c)
            face([ring(j,*b),ring(j+1,*b),ring(j, b[0]-.02,0,*b[2:])],c)
    face([(0,.49,.28),(s*.08,1.08,.1),(0,1.16,.53)],0)
    face([(0,1,.16),(s*.068,1,.04),(0,3.42,-.18)],0)

mesh = bpy.data.meshes.new('Manta')
mesh.from_pydata(verts, [], faces)
ray = bpy.data.objects.new('Reef manta', mesh)
scene.collection.objects.link(ray)
bpy.context.view_layer.objects.active = ray
for name,rgb in [('Indigo',(.013,.053,.12)),('Pearl',(.63,.85,.92)),
                 ('Lagoon',(.035,.65,.72)),('Amber', (1,.5,.026))]:
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*rgb,1)
    mesh.materials.append(mat)
for poly,color in zip(mesh.polygons, colors):
    poly.material_index = color
ray.shape_key_add(name='Basis')
for name,phase,sign in [('Lift',0,1),('Downstroke',36,-1)]:
    key = ray.shape_key_add(name=name)
    for point in key.data:
        x,y,z = point.co
        span = max(0,abs(x)-.52)
        point.co.z += sign*span**1.55*.38
        point.co.x *= 1-.036*span
        if y>1.4:
            point.co.x += sign*.17
    for f in [1,19,37,55,73]:
        key.value = max(0,math.cos((f-1-phase)*math.pi/36))
        key.keyframe_insert(data_path='value', frame=f)
scene.frame_set(1)
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'art/reef-manta.blend'), compress=True)
bpy.ops.export_scene.gltf(filepath=str(root/'public/assets/models/reef-manta.glb'),
                          export_format='GLB', export_animations=True, export_morph=True)
