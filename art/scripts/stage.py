def place(obj,p):
    scene.collection.objects.link(obj)
    obj.location=p
    obj.rotation_euler=(Vector((0,0,.5))-Vector(p)).to_track_quat('-Z','Y').to_euler()
    return obj
cam=place(D.objects.new('DB_Camera',D.cameras.new('Portrait')),(-.76,-5,.92))
cam.data.type='ORTHO'
cam.data.ortho_scale=1.31
scene.camera=cam
scene.render.engine='CYCLES'
scene.cycles.samples=12
scene.cycles.use_denoising=True
scene.render.film_transparent=True
scene.render.resolution_percentage=100
scene.render.resolution_x=scene.render.resolution_y=512
scene.render.image_settings.file_format='PNG'
scene.render.image_settings.color_mode='RGBA'
scene.view_settings.view_transform='Khronos PBR Neutral'
for name,p,power_value,c in [('Key',(-2,-3,3.5),188,(1,.925,.84)),('Fill',(2,-2,1.2),91,(.91,.94,1)),('Rim',(1,1,2.6),190,(1,.82,.61))]:
    data=D.lights.new(name,'AREA')
    data.energy=power_value
    data.shape='DISK'
    data.size=2.4
    data.color=c
    place(D.objects.new('DB_'+name,data),p)
scene.world.color=(.4,.4,.4)
