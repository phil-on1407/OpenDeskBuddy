"""Reopen sources read-only in background Blender and render consistent views."""
import bpy
from pathlib import Path
from mathutils import Vector

root=Path(__file__).resolve().parents[1]
for path in sorted((root/'source').glob('*.blend')):
    bpy.ops.wm.open_mainfile(filepath=str(path),load_ui=False)
    scene=bpy.context.scene
    scene.frame_set(1)
    rig=scene.objects['DB_Rig']
    mesh=scene.objects['DB_'+path.stem]
    assert len(bpy.data.actions)==13 and mesh.modifiers['Bind'].object==rig
    assert all(len(v.groups)==1 and abs(v.groups[0].weight-1)<1e-5 for v in mesh.data.vertices)
    if 'References' in bpy.data.collections:
        assert bpy.data.collections['References'].hide_render
    (root/'review'/path.stem).mkdir(parents=True,exist_ok=True)
    print('REOPEN',path.stem,len(rig.data.bones),len(bpy.data.actions))
    scene.render.resolution_x=scene.render.resolution_y=192
    scene.cycles.samples=4
    cam=scene.camera
    for label,pos in [('front',(0,-5,.5)),('back',(0,5,.5)),('left',(5,0,.5)),('right',(-5,0,.5))]:
        cam.location=pos
        cam.rotation_euler=(Vector((0,0,.5))-Vector(pos)).to_track_quat('-Z','Y').to_euler()
        scene.render.filepath=str(root/'review'/path.stem/(label+'.png'))
        bpy.ops.render.render(write_still=True)
