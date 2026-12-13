"""Hand-pixelled 64px headphone skin. No input image."""
import struct, zlib
from pathlib import Path
pixels=[[0]*64 for _ in range(64)]
def disk(x,y,w,h,c):
    for j in range(max(y-h,0),min(y+h+1,64)):
        for i in range(max(x-w,0),min(x+w+1,64)):
            if ((j-y)/h)**2+((i-x)/w)**2<=1:
                pixels[j][i]=c
def line(x,y,X,Y,c,width=1):
    steps=max(abs(x-X),abs(y-Y),1)
    for i in range(steps+1):
        a,b=round(x+(X-x)*i/steps),round(y+(Y-y)*i/steps)
        for j in range(width):
            if 0<=a<64 and 0<=b+j<64:pixels[b+j][a]=c
for w,c in [(5,1),(4,3)]:
    for i in range(19):
        disk(41+i,47+int((i/6)**2),w,w,c if c==1 or i<14 else 4)
disk(33,43,16,15,1);disk(33,43,15,14,2)
disk(37,41,9,11,3);disk(27,45,8,12,4)
for x in [20,30,42]:
    disk(x,55,6,4,1);disk(x,55,5,3,4)
disk(29,20,20,18,1);disk(29,20,19,17,7);disk(29,20,17,15,6)
for x,sign in [(14,1),(43,-1)]:
    for i in range(16):
        for j in range(i+1):
            pixels[5+i][x+sign*(j-i//4)]=1 if j<2 or j>=i-1 else 2 if j<4 else 5
disk(28,25,19,14,1);disk(28,25,18,13,2)
disk(25,30,14,8,4);disk(23,29,9,7,4)
for x in [17,29,37]:line(x,12,x+2,17,3,2)
for x in [17,30]:
    line(x-3,24,x,21,1,2);line(x,21,x+3,24,1,2);disk(x,28,3,1,5)
line(21,28,24,30,3);line(24,30,27,28,3);line(23,27,25,27,5,2)
for w,h,c in [(10,11,1),(9,10,7),(7,9,6),(6,8,8),(5,6,6)]:
    disk(45,26,w,h,c)
for x,y in [(42,23),(48,23),(43,25),(47,25),(44,28),(46,28)]:pixels[y][x]=4
for x,y in [(5,17),(55,8),(11,42),(56,37)]:
    line(x,y-3,x,y+3,9);line(x-2,y,x+2,y,9)
def chunk(tag,b):
    return struct.pack('>I',len(b))+tag+b+struct.pack('>I',zlib.crc32(tag+b))
colors=[bytes.fromhex(x+'ff') for x in ['000000','251327','ffab4c','d96132','fff0ce','ff9e99','5c267e','a059d4','e187ff','ffe97a']]
colors[0]=bytes(4)
raw=b''.join(b'\0'+b''.join(colors[p] for p in row) for row in pixels)
(Path(__file__).resolve().parents[2]/'assets/buddies/mochi/pixel.png').write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>IIBBBBB',64,64,8,6,0,0,0))+chunk(b'IDAT',zlib.compress(raw))+chunk(b'IEND',b''))
