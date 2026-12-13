shell='FFF1DC'
metal='626171'
bronze='C19972'
def ring(bone,col,p,r,rad,normal='Y',gloss=1):
    x,y,z=p
    path=[]
    for i in range(33):
        u,v=r*cos(i*pi/16),r*sin(i*pi/16)
        path.append((x+u,y,z+v) if normal=='Y' else (x,y+u,z+v))
    tube(bone,col,path,rad,8,gloss)
oval('Head',shell,(0,0,.619),(.362,.264,.24),e=.77,n=40,m=24)
oval('Body',shell,(0,.006,.218),(.233,.21,.203),taper=-.06,e=.77,n=32,m=18)
oval('Body',metal,(0,0,.397),(.149,.15,.056),e=.57)
oval('Body',bronze,(0,-.004,.404),(.152,.152,.029),e=.74,gloss=1)
for side,s in sides:
    # Rounded ear bezel over two recessed concentric rings.
    oval('Head',metal,(side*.34,0,.622),(.051,.126,.134),e=.66)
    oval('Head',shell,(side*.375,0,.622),(.058,.126,.127),e=.73,n=28,m=18)
    oval('Head','6D6263',(side*.427,0,.622),(.012,.093,.093),gloss=1)
    ring('Head',bronze,(side*.427,0,.622),.095,.005,'X')
    ring('Head','66F2FF',(side*.438,0,.622),.07,.008,'X')
    oval('Head','7D7777',(side*.436,0,.622),(.011,.058,.058),gloss=1)
    joint('Wing'+s,(side*.211,0,.299))
    oval('Wing'+s,'514956',(side*.215,0,.288),(.066,.079,.068))
    oval('Wing'+s,shell,(side*.268,-.035,.218),(.063,.073,.108),-side*.54)
    for k in range(3):
        oval('Wing'+s,'FFEACF',(side*(.255+.027*k),-.071,.171+k*.006),(.025,.04,.054),-side*.35,n=12,m=9)
    oval('Foot'+s,'83757C',(side*.153,-.125,.108),(.099,.078,.108))
    oval('Foot'+s,shell,(side*.164,-.188,.109),(.102,.086,.107),e=.86,n=22,m=14)
    oval('Foot'+s,'615957',(side*.164,-.255,.101),(.081,.036,.081),e=.91,gloss=1)
    ring('Foot'+s,bronze,(side*.164,-.274,.102),.074,.004)
    joint('Eye'+s,(side*.116,-.32,.631),'Head')
    joint('Lid'+s,(side*.116,-.324,.631),'Eye'+s)
    # Diffused cyan halo with a much brighter, round-ended core.
    for depth,r,color in [(-.327,.02,'096079'),(-.341,.012,'28EEFF'),(-.35,.006,'E1FFFF')]:
        pts=[(side*.116+.052*cos(i*pi/16),depth,.608+.056*sin(i*pi/16)) for i in range(17)]
        tube('Lid'+s,color,pts,r,9)
        for point in [pts[0],pts[-1]]:
            oval('Lid'+s,color,point,(r,r,r),n=8,m=6)
    # Narrow molded seams along the temple.
    tube("Head","C29876",[(side*.218,-.142,.789),(side*.254,-.131,.766),(side*.297,-.107,.729)],.002,6)
    for i in range(2):
        tube('Body','C5A483',[(side*(.049+.022*i),-.204,.085),(side*(.057+.021*i),-.208,.143) ],.0025,6)
oval('Head','C8A987',(0,-.213,.621),(.293,.094,.179),e=.62,n=36,m=22)
oval('Head','524850',(0,-.222,.621),(.283,.094,.169),e=.62,n=36,m=22)
oval('Head','211D29',(0,-.232,.622),(.276,.095,.163),e=.62,n=38,m=24,gloss=1)
joint('Antenna',(0,0,.84),'Head')
tube('Antenna',metal,[(0,0,.842),(0,0,.88),(0,0,.95)],[.032,.024,.012],16)
oval('Antenna','FFDBA3',(0,0,.956),(.058,.058,.058),gloss=1)
oval('Body',bronze,(0,-.194,.252),(.078,.032,.078))
oval('Body',shell,(0,-.209,.252),(.072,.022,.072))
ring('Body','52E9FD',(0,-.224,.252),.053,.009)
oval('Body','F6F0DE',(0,-.224,.252),(.044,.014,.044),gloss=1)
body=finish()
