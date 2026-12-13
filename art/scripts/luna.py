plum='493569'
oval('Head',plum,(0,-.061,.566),(.29,.258,.248),taper=-.095,n=32,m=20)
oval('Body','382350',(0,0,.244),(.213,.21,.211),n=24,m=16)
# A thick, swept velvet wing with a paler lavender field and a dark outer edge.
def wing(bone,side,small):
    def surface(u,v,offset=0):
        profile=(sin(pi*u)**.57)*(.76+.37*u)
        if small:
            x=.107+.266*u+.05*v*profile
            z=.356-.262*u+.066*v*profile
            y=.122+.18*u*u-.01*v
        else:
            x=.136+.438*u+.078*v*profile
            z=.473-.31*u+.105*v*profile
            y=.085+.265*u*u-.04*v+.012*cos(2*pi*u)
        return (side*x,y+offset,z)
    n=24
    verts=[]
    faces_w=[]
    shades=[]
    for i in range(n+1):
        u=.002+.996*i/n
        for j in range(18):
            a=2*pi*j/18
            v=cos(a)
            verts.append(surface(u,v,-.024*sin(a)*sin(pi*u)**.65))
            if abs(v)>.88 or u>.93 or u<.09:
                col=linear('51366D')
            else:
                blend=max(0,min(1,u+.17-v*.31))
                col=tuple(d+(l-d)*blend for d,l in zip(linear('533C7E'),linear('EAC1FF')))
            shades.append(col+(1,))
            if i:
                k=i*18+j
                t=i*18+(j+1)%18
                faces_w.append((k-18,t-18,t,k) if side>0 else (k-18,k,t,t-18))
    for end in (0,n):
        ring=tuple(end*18+j for j in range(18))
        faces_w.append(ring if (end==n)==(side>0) else ring[::-1])
    add(bone,plum,verts,faces_w)
    colors[-len(shades):]=shades
    if small:
        tube(bone,'FFDA80',[surface(.7+.109*cos(a*pi/10),-.12-.4*sin(a*pi/10),-.031) for a in range(11)],
             [.001+.009*sin(a*pi/10) for a in range(11)],8)
    else:
        for sign in [-1,1]:
            for j in [-.52,.07,.58]:
                tube(bone,'70508E',[surface(.12+i*.097,j+.06*sin(i*.4),.031*sign) for i in range(9)],.003,6)
            for u,v,w in [(.32,.16,.013),(.54,.46,.032),(.62,-.37,.024),(.81,.04,.014),(.42,-.36,.009),(.74,.52,.007)]:
                x,y,z=surface(u,v,sign*.031)
                for twist in (0,pi/2):
                    oval(bone,'FFDF84',(x,y,z),(w*.255,.005,w),twist,n=8,m=6)
for side,s in sides:
    oval('Foot'+s,'362048',(side*.099,-.12,.062),(.064,.074,.062))
    joint('Wing'+s,(side*.136,.085,.473))
    joint('Hind'+s,(side*.107,.122,.356))
    wing('Wing'+s,side,False)
    wing('Hind'+s,side,True)
    eye(side,s,.118,-.302,.576,.075,'C27A2E','F3A744',False)
    joint('Feeler'+s,(side*.1,0,.74),'Head')
    def stalk(t):
        return (side*(.091+.289*t),0,.741+.275*t+.042*sin(pi*t))
    tube('Feeler'+s,'48305C',[stalk(i/12) for i in range(13)],[.013-i*.00093 for i in range(13)],8)
    for i in range(11):
        t=.055+.073*i
        x,y,z=stalk(t)
        dx,dy,dz=stalk(min(1,t+.224))
        breadth=.055*sin(t*pi)**.62
        for j in [-1,1]:
            plume('Feeler'+s,['684680','815A93','533868'][i%3],(x,y,z),
                  (dx+j*side*breadth*.54,-.009,dz-j*breadth),.016,.017,j*.009)
    for i in range(5):
        x=side*(.026+i*.045)
        plume('Body',['EBCCEB','D1B6E2','C0A2D2'][i%3],(x,-.194+.022*i,.398),
              (x*1.13,-.21+.019*i,.202+.021*i),.049,.054,side*.012)
    arc('Head','1E0F2D',side*.016,-.33,.53,.017,.005,-1)
    for i in range(6):
        plume('Head','583D77',(side*.218,-.108,.519+i*.036),
              (side*(.291+.014*sin(i)),-.087,.443+i*.038),.033,.041,-.009*side)
for layer in range(5):
    z=.464+layer*.068
    r=sqrt(max(.01,1-((z-.566)/.248)**2))
    for j in range(11):
        a=(j-5)*.268+.124*(layer%2)
        x=.28*r*sin(a)
        y=.243*r*cos(a)-.056
        plume('Head',['4E396C','503C72','5D4278'][(layer+j)%3],(x,y,z+.064),
              (x*1.045,y+.014,z-.066),.049,.028,.008)
tube('Head','FFD470',[(.063*cos(a*pi/16),-.253,.772-.062*sin(a*pi/16)) for a in range(17)],
     [.002+.017*sin(a*pi/16) for a in range(17)],10,1)
body=finish()
