gold='ECA54E'
oval('Body',gold,(0,0,.305),(.356,.298,.299),taper=-.13,n=32,m=18)
oval('Head','F2A54B',(0,-.014,.659),(.375,.305,.307),taper=-.065,n=32,m=20)
oval('Tail','BE6B33',(0,.212,.191),(.15,.148,.092),angle=(.35,0,0))
for k in range(3):
    plume('Tail','F6B25E',((k-1)*.058,.29,.24),((k-1)*.092,.361,.129),.05,.026)
oval('Head','FFEBCC',(0,-.224,.626),(.176,.091,.172),n=24,m=16)
oval('Body','FFE2AF',(0,-.134,.301),(.31,.187,.27),taper=-.12,n=26,m=16)
for side,s in sides:
    oval('Wing'+s,'D28740',(side*.32,-.033,.345),(.08,.154,.163),-side*.39,.18)
    oval('Foot'+s,'E7841B',(side*.14,-.16,.056),(.085,.1,.056))
    oval('Head','FFF1D7',(side*.12,-.207,.657),(.21,.142,.214),side*.56,-.012,n=28,m=18)
    eye(side,s,.123,-.338,.667,.091,'B86723','5A2F22')
    for j in range(3):
        profile=[(.006,-.312,.786),(.056,-.309,.824),(.129,-.285,.853),(.205,-.247,.862),(.267,-.201,.862),(.318,-.16,.886)]
        tube('Head',['E67D1F','FAA436','FFD375'][j],[(side*x,y-.003*j,z+j*.008) for x,y,z in profile],
             [.001,.015,.017,.014,.009,.001],8)
    for i in range(8):
        t=i/7
        x=.26+.051*sin(pi*t)
        z=.469+.296*t
        plume('Head',['E69B49','FFBE68','F6AC55'][i%3],
            (side*x,-.104,z+.08),(side*(x+.074),-.092,z-.045),.036,.049,side*.014)
    for i in range(3):
        x=side*(.18+.04*i)
        plume('Head',['F8B75E','E99737','FFCC7B'][i],
            (x,-.098,.866-.022*i),(side*(.282+.036*i),-.075,.967-.041*i),.038,.052,side*.024)
    for k in range(3):
        oval('Foot'+s,'FC9B25',(side*.14+(k-1)*.045,-.229,.042),(.029,.073,.04),angle=(.21,0,(k-1)*.105),n=12,m=8)
    # Fan the primaries around the shoulder. Shorter coverts overlap them.
    for row in range(3):
        for k in range(5-row):
            x=.287+.027*k
            z=.329+.061*row
            y=-.172+.039*k-.013*row
            plume('Wing'+s,['CF803C','E99A48','FFBF67'][row],
                (side*(x-.015),y,z+.04),(side*(x+.036+.014*k),y-.034,z-.175+.03*row+.011*k),
                .055,.047,-side*.013,10)
# Swept crown and down along the pale belly.
for i in range(11):
    x=(i-5)*.034
    plume('Head',['EA9837','FFBC5E','FFCB79'][i%3],(x,-.158,.85-abs(x)*.16),
          (x-.053,-.049,.987-abs(x)*.27+.012*cos(i*2.1)),.048,.036,-.007)
# Follow the breast surface rather than a planar grid of feathers.
for row in range(4):
    for k in range(8):
        x=(k-3.5+.4*(row%2))*.056
        z=.152+.068*row+.009*cos(k*3.4)
        def down_y(h):
            return -.134-.187*sqrt(max(.03,1-(x/(.31*(1-.12*(h-.301)/.27)))**2-((h-.301)/.27)**2))
        plume('Body',['FFDA9D','FFE2AC','FFEBBB','FFF0C8'][row],
              (x,down_y(z+.064)+.01,z+.064),(x*1.06,down_y(z-.045)-.016,z-.045),.045,.014,.003)
for side,s in sides:
    for i in range(8):
        a=.34+i*.266
        x=.123+.173*cos(a)
        z=.666-.16*sin(a)
        plume('Head','FFEFCC',(side*x,-.241,z+.033),(side*(x+.024*cos(a)),-.23,z-.026),.035,.028)
oval('Head','78202A',(0,-.334,.568),(.041,.049,.055),taper=.39)
oval('Head','F97D57',(0,-.376,.545),(.022,.006,.013))
oval('Head','FFAD22',(0,-.35,.612),(.047,.051,.032),taper=.06,gloss=1)
plume('Head','F89B21',(0,-.369,.629),(0,-.407,.577),.038,.023)
for side,s in sides:
    oval('Head','A44312',(side*.021,-.394,.621),(.005,.004,.007),n=8,m=6)
joint('Bag',(-.205,-.283,.323))
strap=[(.308,-.161,.471),(.252,-.249,.423),(.167,-.313,.366),(.063,-.345,.304),(-.08,-.349,.243),(-.213,-.289,.231)]
tube('Body','1D5254',strap,.029)
tube('Body','398781',[(x,y-.01,z+.004) for x,y,z in strap],.024)
# A framed brass buckle and a flap with curved edge stitching.
tube('Body','FFBD54',[(.032,-.374,.252),(.085,-.374,.279),(.062,-.374,.33),(.009,-.374,.304),(.032,-.374,.252)],.006,8,1)
oval('Bag','185157',(-.204,-.305,.201),(.134,.065,.112),.14,e=.45,n=20,m=12)
oval('Bag','307476',(-.204,-.353,.246),(.133,.032,.064),.14,e=.51,n=20,m=12)
tube('Bag','194F50',[(x,-.38,z) for x,z in [(-.331,.257),(-.311,.216),(-.283,.199),(-.201,.186),(-.117,.183),(-.091,.212)]],.006)
for k in range(10):
    x=(k-4.5)*.022
    tube('Bag','C1DABC',[(-.21+x+d,-.382,.195-x*.14+.89*x*x) for d in [0,.011]],.0024,6)
oval('Bag','FFBF57',(-.209,-.384,.173),(.021,.014,.021),gloss=1)
for side,s in sides:
    oval('Bag','FFE2AA',(-.202+.024*side,-.385,.249),(.026,.007,.025),n=12,m=7)
    oval('Bag','255B5D',(-.202+.024*side,-.392,.249),(.012,.005,.012),n=10,m=6)
    plume('Bag','FFE2AA',(-.202+.023*side,-.386,.262),(-.202+.052*side,-.386,.281),.01,.006)
for row in range(6):
    z=.488+row*.075
    for k in range(11):
        a=(k-5)*.265+(.114 if row%2 else 0)
        def surface(h,scale):
            ring=sqrt(max(.025,1-((h-.659)/.306)**2))*scale
            return (.369*sin(a)*ring,.301*cos(a)*ring-.014,h)
        plume('Head',['E89B45','F2A953','F7B969'][(k+row)%3],surface(z+.047,.985),surface(z-.077,1.002),.059,.029,.005)
tube('Body','246E6D',[(.308,-.161,.471),(.335,.017,.457),(.272,.149,.415),(.137,.27,.353),(-.03,.303,.285),(-.19,.256,.232),(-.291,.119,.199),(-.321,-.048,.189),(-.281,-.226,.197)],.029)
body=finish()
