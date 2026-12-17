import sys
bg = sys.argv[1] if len(sys.argv)>1 else 'transparent'
# 'nocat' leaves Atticus out (his shadow stays): the home page lays the moving
# cat (atticus-cat-live.svg) over the picture instead, at the box this prints.
# The share card needs him drawn in, so render it without 'nocat'.
nocat = len(sys.argv)>2 and sys.argv[2]=='nocat'
W,H=720,280
def P(pts): return ' '.join('%.1f,%.1f'%p for p in pts)
out=[]
def poly(pts,fill,extra=''):
    out.append('<polygon points="%s" fill="%s" stroke="%s" stroke-width="0.6" stroke-linejoin="round" %s/>'%(P(pts),fill,fill,extra))
def raw(s): out.append(s)

# ---- map geometry: accordion, 4 panels, 2 rows of facets
xs=[24,192,360,528,696]
top=[112,86,112,86,112]
mid=[t+72 for t in top]
bot=[t+142 for t in top]
# perspective: squeeze top edge inward a touch
def tx(x,row): # row 0 top,1 mid,2 bot
    k=[0.93,0.965,1.0][row]
    return 360+(x-360)*k
def pt(i,row):
    y=[top,mid,bot][row][i]
    return (tx(xs[i],row),y)
shadow=[pt(i,0) for i in range(5)]+[pt(i,2) for i in range(4,-1,-1)]
raw('<polygon points="%s" fill="#2B1F2E" opacity="0.30" filter="url(#blur10)" transform="translate(10,18)"/>'%P(shadow))
raw('<g filter="url(#paper)">')
lit=[('#E4EDDB','#D2E0C6'),('#D8E5CC','#C7D7B8')]   # upper,lower gradient pairs for lit panels
shd=[('#AAC197','#9CB687'),('#9FB88B','#8DAA78')]
for i in range(4):
    islit = (i%2==0)
    for row in range(2):
        a,b=pt(i,row),pt(i+1,row); c,d=pt(i+1,row+1),pt(i,row+1)
        gid='mp%d%d'%(i,row)
        c1,c2=(lit if islit else shd)[row]
        # shade toward the valley fold
        if islit: stops=(c2,c1) if i==0 else (c2,c1)
        else: stops=(c1,c2)
        raw('<linearGradient id="%s" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="%s"/><stop offset="1" stop-color="%s"/></linearGradient>'%(gid,stops[0],stops[1]))
        poly([a,b,c,d],'url(#%s)'%gid)
# streets (printed): follow panel shear
def along(off,row_frac):
    pts=[]
    for i in range(5):
        y=top[i]+off
        k=0.93+0.07*(off/142.0)
        pts.append((360+(xs[i]-360)*k,y))
    return pts
for off,wd in ((38,5),(104,5)):
    raw('<polyline points="%s" fill="none" stroke="#FFFFFF" stroke-opacity="0.9" stroke-width="%d" stroke-linejoin="round"/>'%(P(along(off,0)),wd))
def ymap(x,off):
    # y on map surface at x (untransformed x), offset from top edge
    for i in range(4):
        if xs[i]<=x<=xs[i+1]:
            t=(x-xs[i])/(xs[i+1]-xs[i]); return top[i]+(top[i+1]-top[i])*t+off
def mp(x,off):
    k=0.93+0.07*(off/142.0)
    return (360+(x-360)*k, ymap(x,off))
for x in (108,276,452,620):
    raw('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="#FFFFFF" stroke-opacity="0.9" stroke-width="5"/>'%(mp(x,1)+mp(x,141)))
# park block
pk=[mp(292,48),mp(346,48),mp(346,96),mp(292,96)]
poly(pk,'#8DBE74','opacity="0.9"')
pk2=[mp(124,112),mp(180,112),mp(180,136),mp(124,136)]
poly(pk2,'#8DBE74','opacity="0.9"')
# crease lines: mountain folds highlight, valley fold dark, mid crease
for i,kind in ((1,'m'),(2,'v'),(3,'m')):
    a,b=pt(i,0),pt(i,2)
    if kind=='m':
        raw('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="#FFFFFF" stroke-opacity="0.85" stroke-width="1.4"/>'%(a+b))
    else:
        raw('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="#4D603D" stroke-opacity="0.55" stroke-width="1.6"/>'%(a+b))
raw('<polyline points="%s" fill="none" stroke="#4D603D" stroke-opacity="0.28" stroke-width="1.2"/>'%P([pt(i,1) for i in range(5)]))
raw('<polyline points="%s" fill="none" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="1" transform="translate(0,-1.2)"/>'%P([pt(i,1) for i in range(5)]))
raw('</g>')


def tone(hexc,f):
    r,g,b=[int(hexc[i:i+2],16) for i in (1,3,5)]
    if f>=0: r,g,b=[round(v+(255-v)*f) for v in (r,g,b)]
    else: r,g,b=[round(v*(1+f)) for v in (r,g,b)]
    return '#%02X%02X%02X'%(r,g,b)
PAL={ # front-lit, front-right, side(shade), roof
 'white':('#FFFFFF','#F4EEEC','#C7B8B8','#E1D6D5'),
 'pink':('#FAB0C3','#F48FAA','#B84A68','#D9668A'),
 'blossom':('#FDE2EA','#F9CCD8','#C98D9E','#E8ADBE'),
 'plum':('#7A5B80','#614766','#2A1B2E','#45304A'),
 'pin':('#EE9AB0','#E27D98','#9E3F59','#BD5571'),  # the map's resting pins (darker pink)
}
def house(x,off,w,d,h,r,col):
    fl,fr,side,roof=PAL[col]
    bx,by=mp(x,off)
    sk=3.0
    A=(bx,by); B=(bx+w,by+sk); C=(bx+w,by+sk-h); D=(bx,by-h)
    apex=(bx+w/2,by+sk/2-h-r)
    dx,dy=d,-d*0.42
    B2=(B[0]+dx,B[1]+dy); C2=(C[0]+dx,C[1]+dy); apex2=(apex[0]+dx,apex[1]+dy)
    ov=4.0 # roof overhang flap
    Cx=(C[0]+ov*0.6,C[1]+ov); C2x=(C2[0]+ov*0.6,C2[1]+ov)
    sh=[B,B2,(B2[0]+h*0.62,B2[1]+h*0.17),(B[0]+h*0.62+r*0.3,B[1]+h*0.19),(A[0]+w*0.45,A[1]+7)]
    raw('<polygon points="%s" fill="#22281C" opacity="0.36" filter="url(#blur3)"/>'%P(sh))
    raw('<polyline points="%s" fill="none" stroke="#22281C" stroke-opacity="0.5" stroke-width="3" filter="url(#blur1)"/>'%P([(A[0]-1,A[1]+1.5),(B[0],B[1]+2),(B2[0]+1,B2[1]+1.5)]))
    raw('<g filter="url(#paper)">')
    # side wall: two facets
    poly([B,B2,C2],tone(side,-0.06)); poly([B,C2,C],tone(side,0.07))
    # roof plane + flap, two facets
    poly([Cx,C2x,apex2],tone(roof,-0.05)); poly([Cx,apex2,apex],tone(roof,0.08))
    m=((A[0]+B[0])/2,(A[1]+B[1])/2)
    # front: 4 facets around the centre crease
    poly([A,m,D],tone(fl,-0.05)); poly([D,m,apex],fl)
    poly([m,B,C],tone(fr,-0.05)); poly([m,C,apex],tone(fr,0.05))
    raw('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="#FFFFFF" stroke-opacity="0.6" stroke-width="0.9"/>'%(apex+m))
    raw('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="#FFFFFF" stroke-opacity="0.75" stroke-width="1"/>'%(apex+apex2))
    raw('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="#FFFFFF" stroke-opacity="0.35" stroke-width="0.8"/>'%(D+m))
    raw('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="#000000" stroke-opacity="0.12" stroke-width="0.8"/>'%(B+C2))
    raw('<line x1="%.1f" y1="%.1f" x2="%.1f" y2="%.1f" stroke="#000000" stroke-opacity="0.18" stroke-width="1.6"/>'%((C[0]+0.5,C[1]+ov+1.2,C2[0]+0.5,C2[1]+ov+1.2)))
    raw('</g>')
    return apex
houses={ # x, off, w,d,h,r,col
 'plum':(238,30,40,26,54,20,'plum'),
 'blossom':(408,26,44,28,48,24,'blossom'),
 'whiteR':(568,36,42,26,40,22,'white'),
 'whiteL':(52,58,48,30,48,26,'white'),
 'pinkM':(312,104,52,32,46,28,'pink'),
 'pinkR':(598,108,46,28,42,24,'pink'),
}
apx={}
for k,hx in sorted(houses.items(),key=lambda kv:kv[1][1]):
    apx[k]=house(*hx)

def pin(cx,cy,price,col,ground):
    l,m,dd,dk=PAL[col]
    s=11
    if ground: raw('<ellipse cx="%.1f" cy="%.1f" rx="9" ry="3" fill="#22281C" opacity="0.4" filter="url(#blur3)"/>'%(cx+3,ground))
    tw=14+len(price)*9.2
    x0=cx+17; y0=cy-13
    raw('<polygon points="%s" fill="#22281C" opacity="0.3" filter="url(#blur3)" transform="translate(3,5)"/>'%P([(x0,y0),(x0+tw,y0),(x0+tw,y0+24),(x0,y0+24)]))
    raw('<g filter="url(#paper)">')
    poly([(cx,cy-s),(cx-s,cy),(cx,cy+1)],l)
    poly([(cx,cy-s),(cx+s,cy),(cx,cy+1)],m)
    poly([(cx-s,cy),(cx,cy+1),(cx,cy+s*1.7)],dk)
    poly([(cx+s,cy),(cx,cy+1),(cx,cy+s*1.7)],dd)
    poly([(x0,y0+1.5),(x0+tw*0.5,y0),(x0+tw*0.5,y0+24),(x0,y0+25)],'#FFFFFF')
    poly([(x0+tw*0.5,y0),(x0+tw,y0+1.5),(x0+tw,y0+25),(x0+tw*0.5,y0+24)],'#EDE4E2')
    raw('</g>')
    raw('<text x="%.1f" y="%.1f" text-anchor="middle" font-family="Sora, sans-serif" font-weight="700" font-size="14.5" fill="#2B1F2E">%s</text>'%(x0+tw/2,y0+17.5,price))
a1=apx['whiteL']; pin(a1[0]+6,a1[1]-26,'$70','pink',None)
a2=apx['whiteR']; pin(a2[0]+6,a2[1]-26,'$180','pin',None)
g=mp(176,112); pin(g[0],g[1]-22,'$110','pin',g[1])
g=mp(452,100); pin(g[0],g[1]-22,'$650','pink',g[1])

# ---- Atticus, sitting on the front of the map (atticus-cat.svg, drawn by
# atticus-cat-gen.py; its viewBox is 240x300 with the paws at y=284)
import os, re
cat_src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'atticus-cat.svg')).read()
cat_body = re.sub(r'^.*?<svg[^>]*>|</svg>\s*$', '', cat_src, flags=re.S)
CAT_X, CAT_OFF, CAT_H = 556, 134, 92      # where his paws land on the map, and his height
cx_, cy_ = mp(CAT_X, CAT_OFF)
s = CAT_H / 300.0
raw('<ellipse cx="%.1f" cy="%.1f" rx="%.1f" ry="4" fill="#22281C" opacity="0.35" filter="url(#blur3)"/>' % (cx_ + 4, cy_ + 1, 80 * s * 1.1))
if nocat:
    L, T = cx_ - 120 * s, cy_ - 284 * s
    print('cat box, as %% of the picture: left %.3f%%, top %.3f%%, width %.3f%%' % (L / W * 100, T / H * 100, 240 * s / W * 100))
else:
    raw('<g transform="translate(%.1f,%.1f) scale(%.4f)">%s</g>' % (cx_ - 120 * s, cy_ - 284 * s, s, cat_body))

# ---- paper plane
raw('<g transform="translate(66,-2) scale(0.8)">')
raw('<polygon points="%s" fill="#22281C" opacity="0.15" filter="url(#blur6)" transform="translate(-14,104)"/>'%P([(300,44),(398,14),(356,70)]))
raw('<g filter="url(#paper)">')
poly([(296,44),(398,12),(340,54)],'#FFFFFF')
poly([(398,12),(340,54),(360,78)],'#E6DCDA')
poly([(398,12),(340,54),(346,67)],'#BCAAAA')
raw('<line x1="398" y1="12" x2="340" y2="54" stroke="#FFFFFF" stroke-opacity="0.9" stroke-width="1"/>')
raw('</g></g>')

svg='''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 %d %d" width="%d" height="%d">
<defs>
<filter id="paper" x="-5%%" y="-5%%" width="110%%" height="110%%" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency="1.7" numOctaves="2" seed="7" result="n"/>
<feDiffuseLighting in="n" surfaceScale="0.55" diffuseConstant="1.04" lighting-color="#FFFFFF" result="l"><feDistantLight azimuth="225" elevation="72"/></feDiffuseLighting>
<feTurbulence type="fractalNoise" baseFrequency="0.035 0.09" numOctaves="3" seed="11" result="f"/>
<feColorMatrix in="f" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0.42 0 0 0 -0.19" result="fm"/>
<feComposite in="fm" in2="SourceGraphic" operator="in" result="fmc"/>
<feComposite in="l" in2="SourceGraphic" operator="in" result="lc"/>
<feBlend in="SourceGraphic" in2="lc" mode="multiply" result="lit"/>
<feComposite in="fmc" in2="lit" operator="over"/>
</filter>
<filter id="blur1" x="-30%%" y="-60%%" width="160%%" height="220%%"><feGaussianBlur stdDeviation="1.3"/></filter>
<filter id="blur3" x="-30%%" y="-30%%" width="160%%" height="160%%"><feGaussianBlur stdDeviation="2.2"/></filter>
<filter id="blur6" x="-30%%" y="-30%%" width="160%%" height="160%%"><feGaussianBlur stdDeviation="5"/></filter>
<filter id="blur10" x="-20%%" y="-30%%" width="140%%" height="170%%"><feGaussianBlur stdDeviation="9"/></filter>
</defs>
%s
</svg>'''%(W,H,W*2,H*2,'\n'.join(out))
html='<!doctype html><html><head><meta charset="utf-8"><link href="https://fonts.googleapis.com/css2?family=Sora:wght@700&display=swap" rel="stylesheet"><style>html,body{margin:0;background:%s}svg{display:block}</style></head><body>%s</body></html>'%(bg,svg)
open('hero.html','w').write(html)
