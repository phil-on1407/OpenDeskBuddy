# Pack independent UV charts for future surface painting. Vertex colors already
# contain the sRGB palette converted to linear and the vertical light gradient.
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.quads_convert_to_tris(quad_method="BEAUTY",ngon_method="BEAUTY")
bpy.ops.uv.smart_project(angle_limit=1.25,island_margin=.002,margin_method='FRACTION')
bpy.ops.object.mode_set(mode='OBJECT')
# Bake local occlusion into the linear palette so overlapping feathers, paws
# and accessories retain contact shading without real-time shadow passes.
scene.render.engine='CYCLES'
scene.cycles.samples=12
mesh=body.data
tint=mesh.color_attributes['Tint']
ao=mesh.color_attributes.new(name='Occlusion',type='FLOAT_COLOR',domain='POINT')
mesh.color_attributes.active_color=ao
bpy.ops.object.bake(type='AO',target='VERTEX_COLORS')
tint=mesh.color_attributes['Tint']
for color,light in zip(tint.data,ao.data):
    strength=.47+.53*min(1,light.color[0])
    color.color=tuple(c*strength for c in color.color[:3])+(1,)
mesh.color_attributes.active_color=tint
mesh.color_attributes.remove(ao)

# A short, directional fibre field baked into tangent space. The separate
# gloss material keeps the glass eyes, visor and metallic fittings smooth.
if species != 'orbit':
    import numpy as np
    size=256
    rng=np.random.default_rng(17)
    y,x=np.mgrid[0:size,0:size]
    def smooth(noise,axis,count):
        for _ in range(count):
            noise=.5*noise+.25*(np.roll(noise,1,axis)+np.roll(noise,-1,axis))
        return noise
    grain=rng.normal(size=x.shape)
    field=smooth(smooth(grain,0,42),1,2)
    field=field[y,(x+np.rint(2.35*np.sin(y*.0491+x*.02454))).astype(int)%size]
    height=(field+.14*smooth(grain,0,4))
    if species in ('codex-fox','codex-otter'):
        height+=.055*np.sin((x+y)*pi/4)*np.cos((x-y)*pi/4)
    dx=np.roll(height,-1,1)-np.roll(height,1,1)
    dy=np.roll(height,-1,0)-np.roll(height,1,0)
    normal=np.stack((-dx,-dy,np.ones_like(dx)),axis=-1)
    normal/=np.linalg.norm(normal,axis=-1,keepdims=True)
    rgba=np.concatenate((.5*normal+.5,np.ones((size,size,1))),axis=2)
    tex=D.images.new('DB_Fibres',size,size,alpha=False,is_data=True)
    tex.colorspace_settings.name='Non-Color'
    tex.pixels.foreach_set(rgba.astype('float32').ravel())
    tex.update()
    tex.pack()
    for uv in mesh.uv_layers.active.data:
        uv.uv*=9
    tree=mesh.materials[0].node_tree
    sampler=tree.nodes.new('ShaderNodeTexImage')
    sampler.image=tex
    normal_map=tree.nodes.new('ShaderNodeNormalMap')
    normal_map.inputs['Strength'].default_value=.55 if species in ('owl','luna') else .38
    tree.links.new(sampler.outputs['Color'],normal_map.inputs['Color'])
    tree.links.new(normal_map.outputs['Normal'],tree.nodes['Principled BSDF'].inputs['Normal'])
