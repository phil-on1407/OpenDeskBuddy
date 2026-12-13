# Author-only reference planes appear from their front side in ortho views.
refdir=root/'art'/'references'/('Codex-'+species[6:].title()) if species.startswith('codex-') else root/'art'/'references'/'OpenDeskBuddy'/'characters'/species
refs=D.collections.new('References')
scene.collection.children.link(refs)
refs.hide_render=True
refs.hide_select=True
for filename,direction in [('front',(0,-1,0)),('back',(0,1,0)),('facing-left',(1,0,0)),('facing-right',(-1,0,0))]:
    plane=D.objects.new('Reference '+filename,None)
    refs.objects.link(plane)
    plane.empty_display_type='IMAGE'
    plane.data=D.images.load(str(refdir/(filename+'.png')))
    plane.data.pack()
    plane.rotation_euler=Vector(direction).to_track_quat('Z','Y').to_euler()
    plane.location=Vector((0,0,.5))-Vector(direction)*.77
    plane.color[3]=.35
    plane.use_empty_image_alpha=True
    plane.empty_image_side='FRONT'
    plane.show_empty_image_perspective=False
    plane.empty_display_size=1.16
    plane.hide_render=True
refs.hide_viewport=True
