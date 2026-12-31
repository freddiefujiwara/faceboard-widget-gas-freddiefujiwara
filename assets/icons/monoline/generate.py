"""Generate original 128px monoline launcher icons. Requires Pillow."""
from pathlib import Path
from PIL import Image, ImageDraw
from math import sin, cos, pi
import hashlib

DEST=Path(__file__).resolve().parent
SIZE=128
S=4
TILE="#293E49"
BORDER="#38515B"
INK="#E8F2F2"
ACCENT="#9FC8C9"

def draw_icon(name, fn):
    im=Image.new("RGBA",(SIZE*S,SIZE*S),(0,0,0,0))
    d=ImageDraw.Draw(im)
    def p(point): return tuple(round(v*S) for v in point)
    def line(points,w=6,col=INK):
        pts=[p(z) for z in points]
        d.line(pts,fill=col,width=round(w*S),joint="curve")
        r=w*S/2
        for x,y in (pts[0],pts[-1]):
            d.ellipse((x-r,y-r,x+r,y+r),fill=col)
    def rect(box,r=8,w=6,col=INK):
        d.rounded_rectangle(p(box),round(r*S),outline=col,width=round(w*S))
    def ellipse(box,w=6,col=INK):
        d.ellipse(p(box),outline=col,width=round(w*S))
    def arc(box,a,b,w=6,col=INK):
        d.arc(p(box),a,b,fill=col,width=round(w*S))
    def dot(x,y,r=4,col=ACCENT):
        d.ellipse(p((x-r,y-r,x+r,y+r)),fill=col)
    def poly(points,col=INK):
        d.polygon([p(z) for z in points],fill=col)
    d.rounded_rectangle(p((2,2,125,125)),radius=round(29*S),fill=TILE,outline=BORDER,width=2*S)
    fn(line,rect,ellipse,arc,dot,poly)
    im=im.resize((SIZE,SIZE),Image.Resampling.LANCZOS)
    im.save(DEST/f"{name}.png",optimize=True)
    return im

def wallet(l,r,e,a,d,p):
    r((29,42,100,88),9);l([(31,42),(80,28),(92,42)],5);r((72,54,100,74),6,5);d(81,64,3)
def home(l,r,e,a,d,p):
    l([(25,59),(64,28),(103,59)],6);l([(36,55),(36,96),(92,96),(92,55)],6);r((55,72,73,96),3,5)
def person_dev(l,r,e,a,d,p):
    e((45,24,73,52));a((28,57,90,110),180,360);l([(28,88),(28,98),(77,98)],5);l([(86,67),(99,77),(86,87)],5,ACCENT)
def car(l,r,e,a,d,p):
    l([(30,57),(40,38),(88,38),(98,57)],6);r((26,56,102,85),10);l([(35,85),(35,94)],6);l([(93,85),(93,94)],6);l([(34,66),(94,66)],4,ACCENT);d(39,75,3);d(89,75,3)
def picture(l,r,e,a,d,p):
    r((27,30,100,98),8);e((40,42,56,58),5);l([(32,85),(56,66),(68,77),(84,60),(97,76)],5,ACCENT)
def food_health(l,r,e,a,d,p):
    l([(42,29),(42,56),(48,64),(48,98)],6);l([(32,29),(32,55),(42,65)],5);l([(52,29),(52,55),(42,65)],5)
    a((68,31,98,78),180,360,6);l([(68,54),(68,77),(86,77),(86,98)],6)
    l([(91,31),(91,77)],6,ACCENT)
def social(l,r,e,a,d,p):
    r((25,33,91,75),12);l([(38,75),(29,87),(51,75)],5);r((48,63,103,95),10);l([(85,95),(96,103),(96,95)],4);d(43,53,3);d(57,53,3);d(71,53,3)
def development(l,r,e,a,d,p):
    l([(45,43),(25,64),(45,85)],6);l([(83,43),(103,64),(83,85)],6);l([(72,34),(56,94)],6,ACCENT)
def chat(l,r,e,a,d,p):
    # Abstract six-spoke conversational rosette, not an official brand logo.
    for i in range(6):
        theta=i*pi/3
        points=[]
        for j in range(33):
            t=j/32
            xx=64+35*sin(pi*t)*cos(theta)-24*cos(pi*t)*sin(theta)
            yy=64+35*sin(pi*t)*sin(theta)+24*cos(pi*t)*cos(theta)
            points.append((xx,yy))
        l(points,4.5)
    d(64,64,3,ACCENT)
def muse(l,r,e,a,d,p):
    l([(30,82),(30,47),(48,67),(64,44),(81,67),(98,47),(98,82)],7)
    l([(45,94),(83,94)],4,ACCENT)
def duet(l,r,e,a,d,p):
    e((28,39,78,89),6);e((50,39,100,89),6,ACCENT);d(64,64,4)
def gemini(l,r,e,a,d,p):
    p([(64,25),(75,52),(103,64),(75,75),(64,103),(53,75),(25,64),(53,52)],INK)
    p([(64,39),(70,57),(89,64),(70,70),(64,89),(58,70),(39,64),(58,57)],ACCENT)
def calendar(l,r,e,a,d,p):
    r((29,37,99,99),8);l([(29,53),(99,53)],5);l([(46,28),(46,44)],6);l([(82,28),(82,44)],6)
    for x,y in [(46,69),(64,69),(82,69),(46,84),(64,84),(82,84)]: d(x,y,3,ACCENT if (x,y)==(64,84) else INK)
def reader(l,r,e,a,d,p):
    l([(64,40),(51,31),(29,31),(27,88),(51,88),(64,98),(77,88),(101,88),(99,31),(77,31),(64,40),(64,98)],5.5)
    l([(38,49),(51,49)],4,ACCENT);l([(38,62),(51,62)],4,ACCENT);l([(77,49),(90,49)],4,ACCENT);l([(77,62),(90,62)],4,ACCENT)
def camera(l,r,e,a,d,p):
    r((27,43,101,95),9);l([(42,43),(47,32),(70,32),(77,43)],5);e((48,52,81,85),6);d(90,54,3)
def settings(l,r,e,a,d,p):
    pts=[]
    for i in range(48):
        theta=2*pi*i/48-pi/2
        rad=37 if i%6 in (1,2,3) else 30
        pts.append((64+rad*cos(theta),64+rad*sin(theta)))
    l(pts+[pts[0]],5.5);e((50,50,78,78),5.5,ACCENT)

ICONS={'wallet':wallet,'home':home,'self-dev':person_dev,'car':car,'picture':picture,'food-health':food_health,'social':social,'development':development,'chat':chat,'muse':muse,'duet':duet,'gemini':gemini,'calendar':calendar,'reader':reader,'camera':camera,'settings':settings}

if __name__ == "__main__":
    hashes=set()
    for name,fn in ICONS.items():
        im=draw_icon(name,fn)
        assert im.size==(128,128) and im.getpixel((0,0))[3]==0
        hashes.add(hashlib.sha256((DEST/f"{name}.png").read_bytes()).digest())
    assert len(hashes)==len(ICONS)==16
