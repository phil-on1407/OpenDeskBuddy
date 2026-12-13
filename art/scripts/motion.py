durations={'idle':96,'blink':5,'look':30,'walk':20,'jump':18,'perch':60,'drag':24,'sleep':120,'wake':24,'success':36,'error':42,'focus':96,'wave':30}
def pose(clip,frame):
    t=frame/durations[clip]
    cycle=2*pi*t
    beat=sin(cycle)
    lift=.5-.5*cos(cycle)
    double=sin(cycle)**2
    def key(name,prop,xyz):
        bone=rig.pose.bones.get(name)
        if bone is not None:
            setattr(bone,prop,xyz)
            bone.keyframe_insert(data_path=prop,frame=1+frame,group=name)
    def turn(name,nod=0,tilt=0,yaw=0):
        key(name,'rotation_euler',(nod,yaw,-tilt))
    def raise_by(name,z,y=0):
        key(name,'location',(0,z,-y))
    flap=tilt=nod=jump=squash=0
    blink=1
    if clip=='blink':
        blink=[1,.48,.04,.04,.63,1][frame]
    if clip=='idle':
        squash=.018*lift
        tilt=-.045*lift
    if clip=='walk':
        tilt=.09*beat
        flap=.16*beat
        raise_by('Body',.023*double)
    if clip=='jump':
        jump=[0,-.042,-.038,.01,.068,.098,.11,.11,.096,.072,.031,0,-.032,-.025,-.012,.005,.005,0,0][frame]
        flap=jump*5
        squash=min(0,jump*1.7)
    if clip=='look': tilt=-.21*lift
    if clip=='perch':
        nod=(.08+.044*lift if species in ("sprout","codex-otter") else .22+.12*lift)
        tilt=.11*beat
        turn('Bag',0,.12*beat)
    if clip=='drag':
        flap=.73+.11*beat
        nod=.14+.04*beat
        tilt=-.08
    if clip=='sleep':
        blink=.045
        nod=(.115 if species=="codex-otter" else .24)+.04*lift
        tilt=-.18
        squash=.028*lift
        flap=-.22
    if clip=='wake':
        blink=max(.04,min(1,t*5))
        nod=.24*(1-t)-.17*lift
        flap=.86*lift
    if clip=='success':
        jump=.063*double
        flap=.48*double
        tilt=.11*beat
    if clip=='error':
        nod=(.15 if species in ("sprout","codex-otter") else .32)*lift
        tilt=.26*lift
        squash=.08*max(0,sin(min(1,t*4)*pi))
    if clip=='focus':
        nod=.105+.018*lift
        squash=.009*lift
    if clip=='wave': tilt=-.19*lift
    if clip!='blink':
        if species!='orbit':
            key('Body','scale',(1-squash*.35,1+squash,1-squash*.35))
        turn('Head',nod,tilt)
        raise_by('Root',max(0,jump))
    for side,s in sides:
        if clip in ('blink','sleep','wake'):
            key('Lid'+s,'scale',(1,blink,1))
        if clip=='blink':continue
        if clip=='look':
            lead=sin(pi*min(1,t*1.33))**2
            key('Eye'+s,'location',(-(.006 if species=='mochi' else .012)*lead,0,0))
            turn('Ear'+s,0,side*lead*.21)
        if clip=='walk':
            raise_by('Foot'+s,max(0,beat*side)*.06,.044*cos(cycle)*side)
        if clip=='drag':
            raise_by('Foot'+s,.042)
            turn('Foot'+s,.36)
        spread=flap
        if clip=='wave' and side==(-1 if species.startswith('codex-') else 1):
            spread=(1.64+.34*sin(3*cycle))*min(1,3*lift)
        if species=='codex-fox' and side==-1 and clip=='wave':
            raised=min(1,3*lift)
            spread=(2.37+.175*sin(3*cycle))*raised
            key('Pads','scale',(1+9*raised,)*3)
            raise_by('Wing'+s,0,-.065*raised)
        if species in ('dragon','sprout'): spread*=-.5
        if species=='luna':
            spread*=.46
            if clip=='sleep': spread=-1.04
        turn('Wing'+s,0,-side*spread)
    if clip!='blink':
        turn('Tail',.12*beat,0,.18*beat)
        if species in ('dragon','mochi','codex-fox','codex-otter'):
            for i in range(5):
                turn('Tail'+str(i),.04*sin(cycle-i*.45),0,.145*sin(cycle-i*.45)+(.21 if clip=='sleep' else 0))
        if species=='dragon':
            for side,s in sides:
                turn('Tip'+s,0,-side*(.14*sin(cycle-.43)+(.32*double if clip=='success' else 0)))
        if species=='mochi':
            turn('Bell',0,.16*beat)
            if clip=='focus':key('Headset','scale',(10,10,10))
            if clip=='look':
                opened=min(1,4*lift)
                for side,s in sides:
                    key('Pupil'+s,'scale',(1+9*opened,)*3)
                    key('Lid'+s,'scale',(1-.86*opened,1-.97*opened,1))
        if species=='orbit':
            turn('Antenna',.13*sin(cycle-.5),.24*sin(cycle-.5)+.43*tilt)
            for side,s in sides:
                if clip=='success':key('Lid'+s,'scale',(1+.12*double,1+.27*double,1))
                if clip=='error':turn('Lid'+s,0,side*lift*.27)
        if species=='sprout':
            turn('Stem',.03*beat,.07*beat)
            for side,s in sides:
                turn('Leaf'+s,0,side*(.08*beat-2*jump+(.67 if clip=='sleep' else 0)))
        if species=='luna':
            for side,s in sides:
                turn('Feeler'+s,.06*beat,side*.073*beat)
                turn('Hind'+s,0,side*(.055*beat+(.47 if clip=='sleep' else 0)))
        if species.startswith('codex-'):
            turn('Jaw',.12*double if clip=='success' else .025*beat)
            turn('Hood',.047*beat)
            turn('Badge',0,.024*beat)
            for side,s in sides:
                turn('Paw'+s,0,side*.22*beat if clip=='wave' and side==-1 else 0)
                turn('Brow'+s,0,side*.35*lift if clip=='error' else 0)
                if clip!='look':turn('Ear'+s,0,side*.08*sin(cycle-.36))
for clip,frames in durations.items():
    act=D.actions.new(clip)
    act.use_fake_user=True
    rig.animation_data.action=act
    for part in rig.pose.bones:
        part.matrix_basis.identity()
        part.location=(0,0,0)
        part.rotation_euler=(0,0,0)
        part.scale=(1,1,1)
    for frame in range(frames+1):
        pose(clip,frame)
    if clip in ('walk','jump'):
        for frame in ([1,11] if clip=='walk' else [12]):
            act.pose_markers.new('contact').frame=frame
rig.animation_data.action=D.actions['idle']
scene.frame_end=97
scene.frame_set(1)
print('Rig',len(arm.bones),'actions',list(D.actions.keys()))
