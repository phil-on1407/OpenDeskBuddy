sage='92BE76'
vanilla='FFE6A5'
oval('Body',sage,(0,.022,.299),(.262,.245,.264),taper=-.19,n=28,m=18)
oval('Head','98C176',(0,-.045,.669),(.308,.284,.259),taper=-.22,n=52,m=32)
blush(.205,.601,.083,.066)
oval('Head','B3D483',(0,-.259,.6),(.154,.107,.089),n=28,m=16)
oval('Body',vanilla,(0,-.156,.271),(.151,.118,.233),taper=-.17,n=24,m=14)
for level in [.158,.223,.292,.364]:
    pts=[]
    for k in range(-6,7):
        x=k*.018
        z=level+.86*x*x
        y=-.156-.119*sqrt(max(.02,1-(x/(.151*(1-.17*(z-.271)/.233)))**2-((z-.271)/.233)**2))
        pts.append((x,y,z))
    tube('Body','E5BC74',pts,.003)
# Each panel has a bowed top edge, a scalloped trailing edge and a thin closed rim.
def membrane(side,s):
    joint('Wing'+s,(side*.17,.125,.451))
    joint('Tip'+s,(side*.329,.135,.564),'Wing'+s)
    def pos(x,z,extra=0):
        return (side*x,.118+1.27*(x-.258)**2+extra,z)
    spars=[(.182,.405),(.271,.317),(.435,.304),(.575,.403)]
    crest=[(.18,.435),(.267,.555),(.321,.564),(.575,.403)]
    for panel in range(3):
        v,f=[],[]
        nx,ny=9,8
        bone=('Wing' if panel<2 else 'Tip')+s
        def point(u,t):
            ax,az=crest[panel]
            bx,bz=crest[panel+1]
            cx,cz=spars[panel]
            dx,dz=spars[panel+1]
            x=(ax*(1-u)+bx*u)*(1-t)+(cx*(1-u)+dx*u)*t
            z=((1-u)*az+u*bz+sin(pi*u)*[.012,.006,.032][panel])*(1-t)+((1-u)*cz+u*dz+.042*sin(pi*u))*t
            return pos(x,z,.028*sin(pi*u)*sin(pi*t))
        for j in range(ny):
            for i in range(nx):
                v.append(point(i/(nx-1)*.994,j/(ny-1)))
                if i and j:
                    k=j*nx+i
                    poly=(k-nx-1,k-1,k,k-nx)
                    f.append(poly if side==1 else poly[::-1])
        count=len(v)
        v.extend([(x,y+.014,z) for x,y,z in v[:]])
        f.extend([tuple(ind+count for ind in reversed(poly)) for poly in f[:]])
        edge=list(range(nx))+list(range(2*nx-1,count,nx))+list(range(count-2,count-nx-1,-1))+list(range(count-2*nx,0,-nx))
        for a,b in zip(edge,edge[1:]+edge[:1]):
            poly=(a,b,b+count,a+count)
            f.append(poly if side==1 else poly[::-1])
        add(bone,'FFCF7C',v,f)
        tube(bone,'70A359',[point(0,i/8) for i in range(9)],[.018-.009*i/8 for i in range(9)])
        tube(bone,'65974B',[point(i/12,0) for i in range(13)],[.019-.015*i/12 if panel==2 else .019 for i in range(13)],10)
for side,s in sides:
    oval('Foot'+s,sage,(side*.193,-.084,.132),(.139,.177,.132))
    oval('Foot'+s,'CACC7A',(side*.19,-.229,.117),(.102,.042,.109))
    oval('Foot'+s,vanilla,(side*.19,-.267,.085),(.057,.013,.048))
    for k in range(3):
        oval('Foot'+s,vanilla,(side*.19+(k-1)*.048,-.259,.164-.012*abs(k-1)),(.017,.012,.02),n=12,m=8)
    oval('Head',vanilla,(side*.175,0,.884),(.059,.065,.137),side*.49,-.39)
    for z in [.89,.929]:
        x=.175+(z-.884)*.52
        oval('Head','F7D690',(side*x,0,z),(.057-(z-.89)*.25,.065-(z-.89)*.3,.007),side*.49,n=18,m=6)
    eye(side,s,.136,-.297,.684,.065,'A55B1A','6C4322')
    arc('Head','537140',side*.14,-.245,.786,.032,.008)
    oval('Head','53633E',(side*.059,-.358,.624),(.012,.008,.016),side*.27,n=12,m=7)
    for k in range(2):
        oval('Head','7CAB57',(side*.314,.011,.736-k*.102),(.048,.066,.113-k*.017),side*(1.07+k*.78),-.35)
    oval('Head','D3D889',(side*.323,-.022,.747),(.024,.037,.084),side*1.09,-.37)
    oval('Body','80B665',(side*.148,-.18,.342),(.069,.069,.124),side*.4)
    for k in range(3):
        oval('Body','86B766',(side*.118+.03*(k-1),-.236,.265+.005*k),(.018,.026,.033),n=12,m=7)
    membrane(side,s)
for k in range(5):
    oval('Head','659B50',(0,.018+k*.058,.921-.014*k*k),(.04,.062,.062),angle=(-.49,0,0),taper=-.38)
tailpath=[(0,.183,.157),(-.07,.274,.126),(-.192,.39,.098),(-.34,.466,.086),(-.444,.459,.148)]
tail_surface(tailpath,[.112,.107,.078,.053,.006],[sage]*4)
for i,(x,y,z) in enumerate(tailpath[1:]):
    oval('Tail'+str(i),'5A8D51',(x,y,z+.087-i*.022),(.026,.035,.044-i*.006),-.5,-.4)
for i in range(4):
    oval('Body','548850',(0,.237,.454-.072*i),(.044,.083,.064),angle=(-.51,0,0),taper=-.25)
oval('Head','702227',(0,-.342,.568),(.077,.027,.057),taper=.23)
oval('Head','FF8272',(0,-.365,.537),(.046,.009,.022))
for side,s in sides:
    oval('Head',vanilla,(side*.054,-.368,.591),(.01,.009,.016),taper=.51,n=10,m=7)
body=finish()
