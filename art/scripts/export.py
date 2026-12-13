"""Run only in a dedicated Blender --factory-startup process."""
import bpy, sys
from pathlib import Path
scripts = Path(__file__).resolve().parent
root = scripts.parents[1]
species = sys.argv[sys.argv.index('--')+1]
assert species in ('owl','dragon','mochi','orbit','sprout','luna','codex-fox','codex-otter')
def run(name):
    file = scripts / (name + '.py')
    exec(compile(file.read_text(), str(file), 'exec'), globals())
def build():
    for name in ('geometry',species,'bake','rig','motion','stage'):
        run(name)
    if (root/'art'/'references').is_dir():
        run('references')
build()
import hashlib, json
out=root/'assets'/'buddies'/species
review=root/'art'/'review'/species
out.mkdir(parents=True,exist_ok=True)
review.mkdir(parents=True,exist_ok=True)
C.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(root/'art'/'source'/(species+'.blend')),compress=True)
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
rig.select_set(True)
glb=out/'buddy.glb'
bpy.ops.export_scene.gltf(filepath=str(glb),use_selection=True,export_format='GLB',
    export_tangents=species!='orbit',export_vertex_color='ACTIVE',export_animation_mode='ACTIONS',export_force_sampling=True,
    export_anim_slide_to_zero=True,export_reset_pose_bones=True,export_optimize_animation_keep_anim_armature=False,export_optimize_animation_size=True,export_yup=True,export_cameras=False,export_lights=False)
def render(path,dim,action,frame):
    rig.animation_data.action=None
    for bone in rig.pose.bones: bone.matrix_basis=__import__("mathutils").Matrix.Identity(4)
    rig.animation_data.action=D.actions[action]
    scene.frame_set(frame)
    scene.render.resolution_x=scene.render.resolution_y=dim
    scene.render.filepath=str(path)
    bpy.ops.render.render(write_still=True)
render(out/'poster.png',512,'idle',1)
render(out/'thumbnail.png',256,'idle',1)
render(out/'blink.png',256,'blink',3)
if species=='owl':
    for action,frames in durations.items():
        render(review/(action+'-pose.png'),160,action,1+frames//(4 if action in ('success','walk') else 2))
manifest=dict(schemaVersion=1,id=species,name=species.replace('-',' ').title(),kind='glb',model=glb.name,
    poster='poster.png',thumbnail='thumbnail.png',fallback={'idle':'thumbnail.png','blink':'blink.png'},
    license='LicenseRef-Project-Art-Pending',footAnchor=[.5,.92],sha256=hashlib.sha256(glb.read_bytes()).hexdigest(),
    source='art/source/'+species+'.blend',provenance='Original Blender geometry and motion from supplied art direction',
    collision='Projected bone hulls',clips={k:dict(name=k,loop=k in ('idle','walk','perch','drag','sleep','focus'),duration=v/24) for k,v in durations.items()})
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
