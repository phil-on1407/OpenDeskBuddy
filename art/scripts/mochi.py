white='FFF9F1'
ginger='F89A40'
# Paint a single asymmetric patch directly onto the forehead and crown.
oval('Head',white,(0,-.018,.633),(.365,.297,.289),taper=-.115,n=76,m=44)
for i,(x,y,z) in enumerate(vertices):
    d=((x-.182)/.185)**2+((z-.884+.16*y)/.158)**2
    weight=min(1,max(0,2.7*(1.21-d)))
    colors[i]=tuple(a+(b-a)*weight for a,b in zip(colors[i],linear(ginger)))+(1,)
blush(.197,.568,.063,.044,'FFB090',.63)
oval('Body',white,(0,.026,.268),(.293,.268,.265),taper=-.125,n=30,m=18)
for side,s in sides:
    joint('Ear'+s,(side*.213,0,.813),'Head')
    oval('Ear'+s,ginger if side==1 else white,(side*.237,-.008,.851),(.105,.099,.151),side*.35,-.45,n=24,m=14)
    oval('Ear'+s,'FFC1AF',(side*.251,-.062,.866),(.08,.058,.11),side*.35,-.48)
    oval('Ear'+s,'F59080',(side*.251,-.078,.865),(.057,.045,.088),side*.34,-.51)
    oval('Foot'+s,white,(side*.191,-.113,.117),(.119,.153,.117),side*.19)
    joint('Wing'+s,(side*.117,-.155,.314))
    oval('Wing'+s,white,(side*.085,-.192,.18),(.084,.092,.167),side*.124)
    oval('Wing'+s,white,(side*.079,-.234,.066),(.083,.092,.065))
    for j in range(3):
        oval('Wing'+s,'FFF9EA',(side*.078+.034*(j-1),-.299,.054),(.026,.03,.042),n=12,m=8)
    joint('Eye'+s,(side*.141,-.302,.661),'Head')
    joint('Lid'+s,(side*.141,-.301,.661),'Eye'+s)
    arc('Lid'+s,'4D2723',side*.141,-.308,.645,.062,.015)
    arc('Head','713226',side*.034,-.319,.598,.035,.006,-1)
    for k in range(2):
        tube('Head','75442D',[(side*.213,-.263,.589-k*.027),(side*.277,-.231,.597-.045*k),(side*.322,-.179,.587-.063*k)],[.004,.008,.002])
    joint('Pupil'+s,(side*.14,-.256,.657),'Eye'+s)
    oval('Pupil'+s,'3E2423',(side*.14,-.301,.651),(.039,.016,.049),gloss=1)
    oval('Pupil'+s,'FFFFFF',(side*.128,-.316,.67),(.01,.005,.011),gloss=1,n=10,m=7)
    retract('Pupil'+s)
oval('Head','ED7462',(0,-.321,.605),(.025,.02,.016),taper=.39,gloss=1)
oval('Body','C32C25',(0,.009,.381),(.291,.279,.055))
joint('Bell',(0,-.25,.365))
oval('Bell','FDB638',(0,-.277,.318),(.058,.052,.06),gloss=1)
oval('Bell','FFE365',(0,-.277,.321),(.064,.059,.008),gloss=1)
oval('Bell','894415',(0,-.325,.296),(.009,.006,.011))
tube('Bell','894415',[(0,-.325,.297),(0,-.321,.279),(0,-.308,.267)],.003)
path=[(-.156,.161,.103),(-.299,.182,.103),(-.4,.17,.148),(-.47,.151,.232),(-.48,.13,.352),(-.463,.12,.433)]
tail_surface(path,[.064,.076,.092,.097,.097,.075],[ginger,ginger,ginger,'FFF0CA',ginger])
oval('Tail4',ginger,(-.469,.122,.398),(.087,.092,.094),.2)
# Folded inside the skull at rest, expanded by the focus clip.
joint('Headset',(0,0,.628),'Head')
tube('Headset','37214F',[(.381*cos(pi*i/24),.012,.616+.36*sin(pi*i/24)) for i in range(25)],.029,12)
tube('Headset','8747B5',[(.382*cos(pi*i/24),-.005,.618+.365*sin(pi*i/24)) for i in range(25)],.019,10)
for side,s in sides:
    for offset,color,radius in [(.357,'392552',.123),(.393,'B16BEB',.112),(.421,'622DA3',.092)]:
        oval('Headset',color,(side*offset,-.009,.609),(.051,radius,radius*1.08),e=.78)
    tube('Headset','F6E4FF',[(side*.473,y,.609+z) for y,z in [(-.041,.042),(0,-.014),(.041,.042)]],.007,6)
retract('Headset')
body=finish()
