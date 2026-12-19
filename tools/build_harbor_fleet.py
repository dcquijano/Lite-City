"""Run Blender in background with --python tools/build_harbor_fleet.py.
Model coordinates use metres, Y up and +Z forward in the exported game.
"""
import bpy
import math
from pathlib import Path
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[1]
CREAM, DARK, PAINT, GLASS, GOLD, RED = 'eae7da','202935','0a8991','195270','ffb23b','e24b36'
def pos(x,y,z):
    return (x,-z,y)

def material(rgb):
    mat = bpy.data.materials.get(rgb)
    if mat: return mat
    mat = bpy.data.materials.new(rgb)
    color = tuple((int(rgb[i:i+2],16)/255)**2.2 for i in (0,2,4))+(1,)
    mat.diffuse_color = color
    mat.use_nodes = True
    node = mat.node_tree.nodes.get("Principled BSDF")
    node.inputs['Base Color'].default_value = color
    node.inputs['Roughness'].default_value = .17 if rgb == GLASS else .49
    return mat

def empty(name, xyz, parent=None):
    obj = bpy.data.objects.new(name,None)
    bpy.context.collection.objects.link(obj)
    obj.parent = parent
    obj.location = pos(*xyz)
    return obj

def part(name, xyz, size, rgb, parent=None, sphere=False, segments=16):
    if sphere:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=segments,ring_count=max(5,segments//2),radius=.5)
    else:
        bpy.ops.mesh.primitive_cube_add(size=1)
    o=bpy.context.object
    o.name=name
    o.parent=parent
    o.location=pos(*xyz)
    w,h,d=size
    for v in o.data.vertices:
        v.co.x*=w
        v.co.y*=d
        v.co.z*=h
    o.data.materials.append(material(rgb))
    if sphere:
        for p in o.data.polygons: p.use_smooth=True
    elif min(size)>.06:
        mod=o.modifiers.new('Rounded seams','BEVEL')
        mod.width=min(.045,min(size)*.18)
        mod.segments=2
        bpy.ops.object.modifier_apply(modifier=mod.name)
    return o

def save(name):
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active=None
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'art'/(name+'.blend')),compress=True)
    bpy.ops.export_scene.gltf(filepath=str(ROOT/'public/assets/models'/(name+'.glb')),
        export_format='GLB',export_morph=True,export_animations=False,export_cameras=False,export_lights=False)

def aircraft(heli):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    near=empty('Detail',(0,0,0))
    far=empty('Silhouette',(0,0,0))
    empty('Pilot',(0,.31,.47))
    empty('Cockpit',(0,1.65,1.22))
    part('Collision',(0,1,0),(2,2,4.45),DARK).hide_render=True
    for root in (near,far):
        high=root==near
        part('Hull',(0,1.03,0),(2.18,1.93,4.86),PAINT if heli else CREAM,root,True,24 if high else 10)
        part('Cabin',(0,1.42,.67),(2.11,1.42,3.02),GLASS,root,True,20 if high else 10)
        part('Tail',(0,1.16,-3.18),(.39,.51,4.48),GOLD,root)
        part('Fin',(0,1.83,-5.13),(.15,1.62,.91),RED,root)
        part('Stabilizer',(0,1.37,-4.51),(3.14,.12,.81),PAINT,root)
        if not heli:
            part('Wing',(0,1.88,.19),(11.85,.18,1.61),GOLD,root)
        if not high: continue
        part('Pillar',(0,1.45,2.15),(.08,.83,.07),DARK,root)
        part('Nose light',(0,.98,2.36),(.36,.27,.16),CREAM,root,True)
        for s in [-1,1]:
            part('Belt',(s*.93,.87,.25),(.09,.14,2.26),GOLD,root)
            part('Frame',(s*1.04,1.45,.56),(.08,1.05,.1),DARK,root)
            part('Beacon',(s*(1.03 if heli else 5.93),1.88,.2),(.18,.18,.27),RED if s<0 else '45d475',root,True)
            part('Engine',(s*.51,1.86,-.65),(.61,.54,1.71),PAINT,root,True)
            if not heli:
                part('AileronL' if s<0 else 'AileronR',(s*4,1.86,-.72),(3.5,.12,.32),PAINT,root)
    gear=empty('Gear',(0,.46,0),near)
    for s in [-1,1]:
        for z in [-1.14,1.11]:
            part('Strut',(s*.78,-.23,z),(.092,.65,.092),DARK,gear)
            if not heli: part('Tire',(s*.78,-.5,z),(.24,.47,.47),DARK,gear,True)
        if heli: part('Skid',(s*.78,-.59,0),(.14,.16,3.97),DARK,gear)
    rotor=empty('Rotor',(0,2.62,0) if heli else (0,1.04,2.61))
    part('Axle',(0,-.3,0) if heli else (0,0,-.15),(.2,.72,.2) if heli else (.22,.22,.5),DARK,rotor)
    r=5.19 if heli else 1.14
    for i in range(4 if heli else 2):
        hub=empty('BladeRoot',(0,0,0),rotor)
        hub.rotation_euler[2 if heli else 1]=i*math.pi/(2 if heli else 1)
        part('Blade',(r*.5,0,0),(r,.085,.19),DARK,hub)
        part('Warning',(r*.95,0,0),(.12*r,.09,.2),GOLD,hub)
    if heli:
        tail=empty('TailRotor',(.2,2,-5.12))
        part('TailBlade',(0,0,0),(.08,1.4,.13),DARK,tail)
    else:
        part('Elevator',(0,1.35,-5.04),(2.9,.08,.28),GOLD)
    save('bay-helicopter' if heli else 'bay-plane')

def jet():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for name in ['Detail','Silhouette']:
        root=empty(name,(0,0,0))
        part('Hull',(0,.12,0),(1.18,.63,3.18),GOLD,root,True,20 if name=='Detail' else 10)
        part('Seat',(0,.48,-.35),(.63,.42,1.43),DARK,root,True)
        part('Cowl',(0,.53,.69),(.93,.84,1.33),PAINT,root,True)
        if name=='Detail':
            for s in [-1,1]:
                part('Rail',(s*.52,.23,-.33),(.11,.1,1.62),DARK,root)
            part('Windscreen',(0,.9,.86),(.72,.42,.36),GLASS,root,True)
            part('JetOutlet',(0,.12,-1.48),(.29,.28,.31),DARK,root,True)
    empty('Pilot',(0,.19,-.39))
    empty('Cockpit',(0,1.52,-.18))
    part('Collision',(0,.28,0),(1.18,.7,3.12),DARK).hide_render=True
    steering=empty('Handlebars',(0,.92,.42))
    part('Bar',(0,0,0),(.91,.07,.09),DARK,steering)
    for s in [-1,1]:
        part('Grip',(s*.42,0,-.055),(.16,.098,.16),RED,steering)
    save('bay-jetski')

def portraits():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for i,skin in enumerate(['c7855f','985839']):
        root=empty(['Lia','Fisher'][i],((i-.5)*.87,0,0))
        part('Jacket',(0,.17,0),(.75,.78,.44),[PAINT,GOLD][i],root,True,24)
        part('Neck',(0,.56,0),(.19,.3,.18),skin,root,True)
        head=empty('Head',(0,.62,0),root)
        part('Face',(0,.16,0),(.41,.48,.39),skin,head,True,28)
        part('Hair',(0,.34,-.03),(.46,.25,.42),DARK,head,True)
        if i:
            part('Hat',(0,.41,.05),(.5,.11,.51),RED,head,True)
        else:
            part('Bun',(0,.4,-.16),(.24,.24,.25),DARK,head,True)
        part('Nose',(0,.145,.19),(.058,.068,.062),skin,head,True)
        for s in [-1,1]:
            part('Ear',(s*.203,.14,-.01),(.06,.105,.056),skin,head,True)
            part('Brow',(s*.078,.243,.164),(.103,.018,.019),DARK,head,True)
            for n,x,w,h,z,c in [('White',.077,.085,.046,.175,CREAM),('Pupil',.069,.036,.04,.192,DARK)]:
                eye=part(n,(s*x,.194,z),(w,h,.023),c,head,True)
                eye.shape_key_add(name='Basis')
                for v in eye.shape_key_add(name='Blink').data: v.co.z*=.035
        mouth=part('Mouth',(0,.078,.176),(.112,.019,.019),'542832',head,True,24)
        mouth.shape_key_add(name='Basis')
        for key in ('Speak','Smile','Surprise'):
            for v in mouth.shape_key_add(name=key,from_mix=False).data:
                if key=='Speak': v.co.z=v.co.z*2.45-.007
                if key=='Smile': v.co.z+=7*v.co.x**2
                if key=='Surprise':
                    v.co.x*=.47
                    v.co.z*=3.14
    save('pier-portraits')

aircraft(False)
aircraft(True)
jet()
portraits()
