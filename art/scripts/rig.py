arm=D.armatures.new('DB_skeleton')
rig=D.objects.new('DB_Rig',arm)
scene.collection.objects.link(rig)
C.view_layer.objects.active=rig
rig.select_set(True)
bpy.ops.object.mode_set(mode='EDIT')
for name,(p,parent) in joints.items():
    b=arm.edit_bones.new(name)
    b.head=p
    b.tail=Vector(p)+Vector((0,0,.065))
for name,(_,parent) in joints.items():
    if parent:
        arm.edit_bones[name].parent=arm.edit_bones[parent]
bpy.ops.object.mode_set(mode='OBJECT')
body.modifiers.new('Bind','ARMATURE').object=rig
assert set(groups).issubset(joints)
rig.animation_data_create()
for b in rig.pose.bones:
    b.rotation_mode='XYZ'
