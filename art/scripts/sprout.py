bud='FFECC1'
oval('Body',bud,(0,0,.27),(.368,.303,.263),taper=-.17,e=.9,n=60,m=34)
blush(.18,.268,.074,.052,'FF9B6C',.7)
joint('Head',(0,0,.441))
joint('Stem',(0,0,.498),'Head')
tube('Stem','63932C',[(0,0,.481),(.004,0,.581),(-.004,0,.664),(0,0,.71)],[.029,.024,.021,.016],14)
for side,s in sides:
    oval('Foot'+s,'AC6935',(side*.192,-.226,.096),(.085,.077,.103),side*.49,n=20,m=14)
    joint('Wing'+s,(0,0,.645),'Stem')
    tip='Leaf'+s
    joint(tip,(side*.081,0,.74),'Wing'+s)
    tube('Wing'+s,'7FA629',[(0,0,.629),(side*.026,0,.706),(side*.085,0,.751),(side*.128,0,.771)],[.02,.019,.017,.012])
    def leaf(u,v):
        w=(sin(pi*u)**.68)
        # Rise from the petiole, then flatten into a broad, slightly folded blade.
        return (side*(.057+.361*u-.035*v*w),
                .025*sin(pi*u)-.058*w*(1-v*v)+.021*v,
                .731+.129*u+.046*sin(u*pi)+.12*v*w+.023*side*u)
    n,m=16,8
    verts,polys=[],[]
    for i in range(n+1):
        for k in range(m+1):
            verts.append(leaf(.002+.996*i/n,2*k/m-1))
            if i and k:
                idx=i*(m+1)+k
                face=(idx-m-2,idx-1,idx,idx-m-1)
                polys.append(face if side==1 else face[::-1])
    count=len(verts)
    verts.extend([(x,y+.02,z) for x,y,z in verts[:]])
    polys.extend([tuple(x+count for x in reversed(f)) for f in polys[:]])
    edge=list(range(m+1))+list(range(2*m+1,count,m+1))+list(range(count-2,count-m-2,-1))+list(range(count-2*m-2,0,-m-1))
    for a,b in zip(edge,edge[1:]+edge[:1]):
        polys.append((a,b,b+count,a+count) if side==1 else (b,a,a+count,b+count))
    offset=len(vertices)
    add(tip,'A5CA34',verts,polys)
    for i in range(offset,len(vertices)):
        h=vertices[i][2]
        factor=max(0,min(1,(h-.681)*3.3))
        colors[i]=tuple(a+(b-a)*factor for a,b in zip(linear('609818'),linear('D0DD48')))+(1,)
    def vein(u,v):
        x,y,z=leaf(u,v)
        return (x,y-.002,z)
    tube(tip,'85AD26',[vein(.01+.98*i/16,0) for i in range(17)],[.008-.007*i/16 for i in range(17)],6)
    for j in [-1,1]:
        for u in [.19,.41,.59]:
            tube(tip,'8CB027',[vein(u+.19*t,j*.84*t**1.6) for t in [0,.2,.4,.6,.8,1]],[.004,.004,.003,.003,.002,.0006],6)
    joint('Eye'+s,(side*.115,-.284,.317),'Body')
    joint('Lid'+s,(side*.115,-.284,.317),'Eye'+s)
    oval('Lid'+s,'482617',(side*.115,-.294,.317),(.032,.02,.041),gloss=1)
    oval('Lid'+s,'FFFFFF',(side*.115-.007,-.312,.332),(.007,.005,.008),gloss=1)
arc('Body','563124',0,-.306,.293,.04,.009,-1)
oval('Head','79A427',(0,0,.478),(.281,.232,.099),n=25,m=14)
for row in range(2):
    for j in range(23):
        a=2*pi*(j+row*.46)/23
        r=.299-.075*row
        z=.455+.014*sin(a*5+.6)+.063*row
        oval('Head',['85B11C','99C634','6E9E16','A4C92D'][(j+row)%4],(r*cos(a),r*.813*sin(a),z),(.053,.058,.105),angle=(.99*sin(a),-1.01*cos(a),0),taper=.08,n=12,m=8)
for side,s in sides:
    for k in range(6):
        a=k*pi/3
        oval('Head','FFFEF2',(side*.226+cos(a)*.043,-.232,.502+sin(a)*.043),(.025,.019,.046),pi/2-a,n=14,m=9)
    oval('Head','FFBE25',(side*.226,-.253,.502),(.035,.022,.035))
body=finish()
