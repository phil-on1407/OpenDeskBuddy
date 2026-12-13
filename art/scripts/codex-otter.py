codex_base(False)
codex_detail(False)
joint('Badge',(0,-.224,.334))
for side,s in sides:
    for h in (.208,.419):
        oval('Body','D9C5A4',(side*.135,-.189,h),(.015,.018,.015),gloss=1)
# Rounded enamel backed by a rolled silver perimeter. Interpolate the contour
# through the cloud's three lobes and the wide, flat base.
outline=[(-.108,-.074),(-.152,-.056),(-.17,-.021),(-.168,.022),(-.149,.053),(-.112,.071),(-.092,.071),(-.074,.111),(-.04,.14),(0,.151),(.04,.144),(.077,.115),(.095,.071),(.121,.069),(.148,.056),(.17,.027),(.17,-.023),(.15,-.056),(.115,-.073),(.044,-.078),(-.042,-.078)]
rim=[]
for i in range(len(outline)):
    a,b,c,d=[Vector(outline[(i+k)%len(outline)]) for k in (-1,0,1,2)]
    for j in range(4):
        t=j/4
        rim.append((2*b+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t**3)*.5)
def cloud(radius,depth,palette):
    n=len(rim)
    vertices_local=[]
    faces_local=[]
    for r,y in [(.89,.025),(1,.011),(1,0),(.97,-.012),(.91,-.019),(.56,-.024),(.19,-.028)]:
        base=len(vertices_local)
        for j,(x,z) in enumerate(rim):
            vertices_local.append((x*r*radius,depth+y,.296+z*r*radius))
            if base:
                lo=base+j
                hi=base+(j+1)%n
                faces_local.append((lo-n,lo,hi,hi-n))
    faces_local.extend([tuple(range(n)),tuple(reversed(range(6*n,7*n)))])
    first=len(vertices)
    add('Badge',palette[0],vertices_local,faces_local,1)
    for i,(_,y,z) in enumerate(vertices_local):
        t=min(1,max(0,(z-.22)/.19))
        colors[first+i]=tuple(a+(b-a)*t for a,b in zip(linear(palette[0]),linear(palette[1])))+(1,)
cloud(1.04,-.282,('76809C','F4F4FA'))
cloud(.979,-.294,('3415C9','00DAFF'))
terminal('Badge',-.332,.308,1.08)
body=finish()
