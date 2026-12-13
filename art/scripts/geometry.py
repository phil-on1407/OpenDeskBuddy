import bpy, math
from math import pi, cos, sin, sqrt
from mathutils import Vector, Euler

D=bpy.data
C=bpy.context
assert all(o.name in ('Cube','Camera','Light') or o.name.startswith('DB_') for o in C.scene.objects)
if C.object and C.object.mode!='OBJECT':
    bpy.ops.object.mode_set(mode='OBJECT')
for obj in list(C.scene.objects):
    D.objects.remove(obj,do_unlink=True)
for group in (D.actions,D.meshes,D.armatures,D.materials):
    for data in list(group):
        if data.name.startswith('DB_') or isinstance(data, bpy.types.Action):
            group.remove(data)
scene=C.scene
scene.render.fps=24
scene.frame_set(1)
vertices,faces,colors,groups,slots=[],[],[],{},[]
joints={}
def joint(name,point,parent='Body'):
    joints[name]=(point,parent)
joint('Root',(0,0,0),None)
joint('Body',(0,0,.15),'Root')
joint('Head',(0,0,.52))
joint('Tail',(0,.22,.24))
sides=[(-1,'.R'),(1,'.L')]
for sign,s in sides:
    joint('Wing'+s,(sign*.26,0,.46))
    joint('Foot'+s,(sign*.14,-.1,.1),'Root')

def linear(hexcode):
    return tuple(((int(hexcode[i:i+2],16)/255+.055)/1.055)**2.4 for i in [0,2,4])
def add(bone,col,verts,polys,gloss=0):
    offset=len(vertices)
    rgb=linear(col)
    groups.setdefault(bone,[]).extend(range(offset,offset+len(verts)))
    vertices.extend(verts)
    colors.extend([tuple(min(1,v*(.87+.21*max(0,p[2]))) for v in rgb)+(1,) for p in verts])
    faces.extend([tuple(offset+i for i in f) for f in polys])
    slots.extend([gloss]*len(polys))
def power(x,e):
    return math.copysign(abs(x)**e,x)
def oval(bone,col,p,r,angle=0,taper=0,e=1,n=16,m=10,gloss=0):
    rot=Euler((0,angle,0) if isinstance(angle,(int,float)) else angle).to_matrix()
    v=[Vector(p)+rot@Vector((0,0,-r[2]))]
    f=[]
    for j in range(1,m):
        a=pi*(j/m-.5)
        z=power(sin(a),e)
        w=power(cos(a),e)*(1+taper*z)
        for i in range(n):
            t=2*pi*i/n
            v.append(Vector(p)+rot@Vector((r[0]*w*power(cos(t),e),r[1]*w*power(sin(t),e),r[2]*z)))
    last=len(v)
    v.append(Vector(p)+rot@Vector((0,0,r[2])))
    for i in range(n):
        a,b=1+i,1+(i+1)%n
        f.append((0,b,a))
        for j in range(m-2):
            f.append((a,b,b+n,a+n))
            a+=n
            b+=n
        f.append((a,b,last))
    add(bone,col,v,f,gloss)

def tube(bone,col,path,width,n=8,gloss=0):
    # Parallel transport avoids twists along S curves.
    v,f=[],[]
    pts=list(map(Vector,path))
    u=None
    for j,p in enumerate(pts):
        direction=(pts[min(j+1,len(pts)-1)]-pts[max(0,j-1)]).normalized()
        u=direction.orthogonal().normalized() if u is None else (u-direction*u.dot(direction)).normalized()
        w=direction.cross(u)
        rad=width[j] if isinstance(width,list) else width
        for i in range(n):
            a=i*2*pi/n
            v.append(p+rad*(u*cos(a)+w*sin(a)))
            if j:
                k=(j-1)*n+i
                l=(j-1)*n+(i+1)%n
                f.append((k,l,l+n,k+n))
    f.extend([tuple(reversed(range(n))),tuple(range(len(v)-n,len(v)))])
    add(bone,col,v,f,gloss)
def finish():
    mesh=D.meshes.new('DB_surface')
    mesh.from_pydata(vertices,[],faces)
    mesh.update()
    obj=D.objects.new('DB_'+species,mesh)
    C.scene.collection.objects.link(obj)
    for bone,indices in groups.items():
        obj.vertex_groups.new(name=bone).add(indices,1,'REPLACE')
    attr=mesh.color_attributes.new(name='Tint',type='FLOAT_COLOR',domain='POINT')
    attr.data.foreach_set('color',[x for c in colors for x in c])
    for name,rough in [('Velvet',.68),('Glass',.26)]:
        mat=D.materials.new('DB_'+name)
        mat.use_nodes=True
        nodes=mat.node_tree.nodes
        shader=nodes.get('Principled BSDF')
        vc=nodes.new('ShaderNodeVertexColor')
        vc.layer_name='Tint'
        mat.node_tree.links.new(vc.outputs['Color'],shader.inputs['Base Color'])
        shader.inputs['Roughness'].default_value=rough
        mesh.materials.append(mat)
    for poly,index in zip(mesh.polygons,slots):
        poly.use_smooth=True
        poly.material_index=index
    obj.select_set(True)
    C.view_layer.objects.active=obj
    mesh.calc_loop_triangles()
    print(species,len(mesh.loop_triangles),'triangles',len(groups),'weighted groups')
    return obj

def eye(side,s,x,y,z,r,iris='A75822',rim='51250F',white=True):
    loc=(side*x,y,z)
    joint('Eye'+s,loc,'Head')
    joint('Lid'+s,loc,'Eye'+s)
    def layer(color,depth,w,h,dx=0,dz=0):
        oval('Lid'+s,color,(side*x+dx*r,y-depth*r,z+dz*r),(r*w,r*.24*w,r*h),n=20 if w>.6 else 10,m=12 if w>.6 else 7,gloss=1)
    layer(rim,0,1.015,1.055)
    if white: layer('FFF8F1',.07,.984,1.01)
    dx=-side*.086 if white else -.035*side
    radius=.785 if white else .961
    start=len(vertices)
    layer(iris,.155,radius,radius*1.04,dx,.018)
    # Dark limbal band with a honey or blue lower iris.
    for idx in range(start,len(vertices)):
        zz=(vertices[idx][2]-z)/r
        light=max(.14,min(1.6,.73-1.35*zz))
        colors[idx]=tuple(min(1,c*light) for c in linear(iris))+(1,)
    layer('211525',.213,radius*.863,radius*.90,dx,.103)
    layer('100F1E',.26,radius*.73,radius*.75,dx,.126)
    layer('FFFFFF',.424,.168,.167,dx+.23,.38)
    layer('FFEFD8',.429,.065,.065,dx-.29,.207)
    # Graceful line on the top half, tapered at both corners.
    tube('Lid'+s,rim,[(side*x+r*cos(k*pi/12),y-.095*r,z+r*1.013*sin(k*pi/12)) for k in range(13)],
         [r*(.013+.056*sin(k*pi/12)) for k in range(13)],6)

def plume(bone,col,base,tip,width,depth,sweep=0,n=8):
    # Rounded vane, convex spine and swept point. Direction is base to tip.
    a,b=Vector(base),Vector(tip)
    axis=(b-a).normalized()
    across=axis.cross(Vector((0,-1,0))).normalized()
    outward=axis.cross(across)
    verts=[a]
    faces_local=[]
    stations=[(.16,.78),(.4,1),(.65,.81),(.86,.42)]
    for t,k in stations:
        center=a.lerp(b,t)+across*sweep*t*(1-t)*4
        for j in range(n):
            u=2*pi*j/n
            verts.append(center+across*(cos(u)*width*k)+outward*(sin(u)*depth*k))
    last=len(verts)
    verts.append(b)
    for j in range(n):
        lo,hi=1+j,1+(j+1)%n
        faces_local.append((0,hi,lo))
        for i in range(len(stations)-1):
            faces_local.append((lo,hi,hi+n,lo+n))
            lo+=n
            hi+=n
        faces_local.append((lo,hi,last))
    add(bone,col,verts,faces_local)

def arc(bone,col,x,y,z,r,thick=.008,up=1):
    tube(bone,col,[(x+r*t,y,z+up*r*.48*(1-t*t)) for t in [-1,-.75,-.5,-.25,0,.25,.5,.75,1]],[thick*f for f in [.25,.86,1,1,1,1,1,.86,.25]])

def codex_base(fox):
    fur='FFF9F6' if fox else 'AF7655'
    paw='FFF2EF' if fox else '694034'
    oval('Head',fur,(0,-.023,.673),(.306,.257,.216 if fox else .259),taper=-.19,n=60,m=36)
    # The face is one surface. A cream muzzle fades into the cheek line.
    for i,(x,y,z) in enumerate(vertices):
        if y>0: continue
        d=((abs(x)-.111)/.214)**2+((z-.531)/.112)**2
        if not fox and d<1.22:
            weight=min(1,(1.22-d)*3.6)*min(1,-y*11)
            colors[i]=tuple(a+(b-a)*weight for a,b in zip(colors[i],linear('FFDCB9')))+(1,)
    blush(.179,.591,.062,.029,'F78E67',.61)
    oval('Body','FFEBE6' if fox else 'E4B68E',(0,.026,.142),(.258,.216,.14),n=24,m=16)
    oval('Body','1A48C5',(0,.016,.309),(.221,.202,.184),taper=-.09,n=24,m=16)
    for side,s in sides:
        joint('Ear'+s,(side*.198,0,.774),'Head')
        if fox:
            start=len(vertices)
            oval('Ear'+s,fur,(side*.222,.01,.852),(.098,.079,.159),side*.418,-.48,n=26,m=18)
            for i in range(start,len(vertices)):
                x,y,z=vertices[i]
                t=max(0,min(1,(z+.22*abs(x)-.943)*23))
                colors[i]=tuple(a+(b-a)*t for a,b in zip(colors[i],linear('2049C5')))+(1,)
        else:
            oval('Ear'+s,fur,(side*.25,0,.79),(.079,.051,.081),n=22,m=14)
        oval('Foot'+s,paw,(side*.182,-.115,.102),(.1,.111,.101),angle=side*.25)
        joint('Wing'+s,(side*.167,-.104,.379))
        oval('Wing'+s,'1C49D1',(side*.159,-.151,.284),(.082,.088,.134),angle=side*.33 if fox else -.28*side,n=22,m=12)
        if not fox:
            oval('Wing'+s,'2351CC',(side*.228,-.16,.312),(.08,.091,.088))
def codex_detail(fox):
    fur='FFF9F8' if fox else 'A4684A'
    pale='FFF4EE' if fox else 'FFD9B5'
    blue='1C48C7'
    navy='1034A5'
    joint('Jaw',(0,-.248,.575),'Head')
    for side,s in sides:
        if fox:
            oval('Ear'+s,'6699E6',(side*.226,-.041,.856),(.067,.053,.117),side*.427,-.41)
            for i in range(3):
                plume('Ear'+s,'9ECEFC',(side*.192,-.087,.807+i*.029),
                      (side*(.248+i*.006),-.07,.855+i*.031),.017,.021,-side*.009)
            for i in range(3):
                plume('Head','FFF9F9',(side*.212,-.135,.553+.032*i),
                      (side*(.323+.01*i),-.06,.592+.042*i),.03,.041,side*.014)
        else:
            oval('Ear'+s,'834932',(side*.253,-.039,.788),(.05,.023,.052))
            oval('Ear'+s,'683F2D',(side*.256,-.05,.785),(.037,.015,.039))
        eye(side,s,.115,-.258,.671,.065 if fox else .069,'4170DE','3F2427')
        joint('Brow'+s,(side*.137,-.208,.769),'Head')
        arc('Brow'+s,'58342D',side*.14,-.224,.763,.024 if fox else .031,.005)
        if not fox:
            for k in range(3):
                tube('Head','FFE5C3',[(side*.109,-.283,.602-.014*k),(side*.165,-.267,.62-.023*k),
                    (side*.234,-.22,.619-.036*k)],[.003,.004,.0007],6)
        else:
            for k in range(3):
                tube('Head','FCAD8C',[(side*(.156+k*.014),-.262+k*.007,.596),(side*(.17+k*.014),-.247+k*.007,.579)],.0025,6)
        paw='FFF3ED' if fox else '8C583F'
        if fox:
            oval('Foot'+s,'E98388',(side*.189,-.224,.071),(.04,.011,.032),side*.28)
            for i in range(3):
                oval('Foot'+s,'FF999A',(side*.189+.031*(i-1),-.219,.119-.012*abs(i-1)),(.013,.012,.016),n=12,m=7)
        else:
            for i in range(3):
                oval('Foot'+s,'683D32',(side*.182+.044*(i-1),-.196,.105),(.043,.044,.076),side*.35,n=14,m=10)
        joint('Paw'+s,(side*(.083 if fox else .189),-.207,.184 if fox else .312),'Wing'+s)
        cuff=(side*(.113 if fox else .215),-.189,.197 if fox else .308)
        oval('Wing'+s,navy,cuff,(.079,.087,.043 if fox else .078),angle=side*.32)
        if not fox:
            for k in range(2):
                oval('Wing'+s,'F3FAFF',(side*.215,-.228-k*.022,.309),(.072-.007*k,.013,.073-.006*k),n=16,m=8)
        else:
            for i in range(12):
                a=pi*(i/11-.5)
                x=.113+.073*sin(a)
                y=-.188-.088*cos(a)
                tube('Wing'+s,'335AC8',[(side*x,y,.18-.018*sin(a)),(side*(x+.01),y,.218-.018*sin(a))],.003,5)
        oval('Paw'+s,paw,(side*(.075 if fox else .181),-.221 if fox else -.28,.099 if fox else .303),(.061,.07,.1 if fox else .05),side*.19)
        for k in range(3):
            if fox:
                oval('Paw'+s,paw,(side*.064+(k-1)*.032,-.269,.044),(.027,.036,.039),n=10,m=7)
            else:
                oval('Paw'+s,paw,(side*.163,-.306,.306+(k-1)*.024),(.035,.029,.018),n=10,m=7)
    for k in range(4):
        plume('Head',fur,(.102-.024*k,-.128,.845+.018*k+(.032 if not fox else 0)),
              (-.047-.029*k,-.159,.792+.033*k+(.065 if not fox else 0)),.028,.036,.027-.009*k)
    plume('Head',fur,(.05,-.035,.846 if fox else .896),(-.068,-.072,.962 if fox else .98),.038,.048,-.018)
    oval('Head',pale,(0,-.222,.564),(.136,.087,.082),n=26,m=16)
    oval('Jaw','6D2221',(0,-.304,.553),(.041,.016,.044),taper=.12)
    oval('Jaw','FF8D92',(0,-.318,.536),(.028,.006,.021))
    for side,s in sides:
        oval('Head',pale,(side*.037,-.297,.601),(.051,.038,.035))
        arc('Head','603125',side*.028,-.334,.592,.029,.004,-1)
    oval('Head','35212A',(0,-.338,.618),(.027 if fox else .04,.019,.018 if fox else .025),taper=.32,gloss=1)
    for z in [.194,.439]:
        oval('Body',navy,(0,0,z),(.236,.207,.047))
        if not fox:
            for i in [-1,1]:
                oval('Body','F4F8FC',(0,0,z+i*.012),(.239,.207,.009),n=26,m=7)
    if fox:
        path=[(.161,.118,.12),(.269,.144,.142),(.359,.164,.242),(.397,.15,.346),(.376,.132,.508),(.494,.117,.638)]
        tail_surface(path,[.074,.108,.14,.154,.125,.006],[fur,fur,blue,fur,fur])
    else:
        path=[(.13,.107,.092),(.25,.163,.093),(.346,.136,.119),(.403,.111,.157),(.428,.087,.21),(.447,.077,.278)]
        tail_surface(path,[.089,.088,.081,.072,.059,.031],[fur]*5)
        oval('Tail4',fur,(.442,.078,.264),(.037,.041,.038))
def terminal(bone,y,z,k):
    tube(bone,'FFFFFF',[(-.074*k,y,z+.04*k),(-.019*k,y,z),(-.074*k,y,z-.04*k)],.013*k,10)
    tube(bone,'FFFFFF',[(.003*k,y,z-.032*k),(.081*k,y,z-.032*k)],.012*k,10)

def tail_surface(path,widths,palette):
    # One swept surface across the whole chain. Each bend shares its boundary
    # ring, including the contrasting bands, so rotation never opens a gap.
    count=len(path)-1
    pts=list(map(Vector,path))
    rings=[]
    sizes=[]
    bands=[]
    segments=6
    for i in range(count):
        joint('Tail'+str(i),path[i],'Tail'+str(i-1) if i else 'Body')
        a,b,c,d=pts[max(i-1,0)],pts[i],pts[i+1],pts[min(i+2,count)]
        for k in range(segments):
            t=k/segments
            rings.append((2*b+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t**3)*.5)
            u=t*t*(3-2*t)
            sizes.append(widths[i]*(1-u)+widths[i+1]*u)
            bands.append(i)
    rings.append(pts[-1])
    bands.append(count-1)
    sizes.append(widths[-1])
    tube('TailSurface',palette[0],rings,sizes,20)
    for k,index in enumerate(groups.pop('TailSurface')):
        ring=k//20
        i=bands[ring]
        groups.setdefault('Tail'+str(i),[]).append(index)
        colors[index]=linear(palette[i])+(1,)

def blush(x,z,rx,rz,color='F49271',amount=.8,start=0):
    # Fade warm color into the surface rather than adding a separate cheek disc.
    tint=linear(color)
    for index in range(start,len(vertices)):
        p=vertices[index]
        if p[1]>=0: continue
        d=((abs(p[0])-x)/rx)**2+((p[2]-z)/rz)**2
        if d<1:
            t=amount*(1-d)**1.35
            colors[index]=tuple(a*(1-t)+b*t for a,b in zip(colors[index],tint))+(1,)

def retract(bone):
    center=Vector(joints[bone][0])
    for i in groups[bone]:
        vertices[i]=center.lerp(vertices[i],.1)
