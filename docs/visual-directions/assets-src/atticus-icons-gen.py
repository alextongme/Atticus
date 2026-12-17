"""Atticus's site icons and share card, from atticus-head.svg and the hero.

Writes into OUT (the first argument):
  favicon.svg          Atticus's head on a white tile (a dark head vanishes on a dark tab)
  icon.html            that tile at full window size, for headless Chrome to shoot at 32 and 180 px
  og.html              the 1200x630 share card: logo, headline, the origami map

Render (see docs/plan/README.md, step 1.7):
  chrome --headless --window-size=720,720  --screenshot=icon-720.png icon.html
      then shrink with Pillow (LANCZOS) to favicon-32.png and apple-touch-icon.png (180).
      A tiny window renders blank in headless Chrome, so shoot big and scale down.
  chrome --headless --window-size=1200,630 --virtual-time-budget=5000 --screenshot=og.png og.html
      then save as og-image.jpg (quality 86).
og.html reads hero-map.webp from the same folder. Don't copy public/images/hero-map.webp: since
2026-12-17 it leaves Atticus out (the page lays the moving cat over it). Render one with him instead:
  python3 crease-hero-gen.py transparent        (no 'nocat'; writes hero.html)
  chrome --headless --hide-scrollbars --default-background-color=00000000 --window-size=1440,560
      --virtual-time-budget=5000 --screenshot=hero.png hero.html
      then save as hero-map.webp with Pillow.
"""
import os
import re
import sys

OUT = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))

head = open(os.path.join(HERE, 'atticus-head.svg')).read()
polys = re.sub(r'^.*?<svg[^>]*>|</svg>\s*$', '', head, flags=re.S).strip()

# The head's own box is x 56..184, y 20..142 (viewBox 50 12 140 140). On the
# tile it fills about 80% of the width, centred, sitting a little low so the
# ears have room.
TILE = 140
S = 0.86
W, H = (184 - 56) * S, (142 - 20) * S
tx, ty = (TILE - W) / 2 - 56 * S, (TILE - H) / 2 - 20 * S + 2
tile = (
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {t} {t}">'
    '<rect width="{t}" height="{t}" fill="#FFFFFF"/>'
    '<g transform="translate({x:.1f},{y:.1f}) scale({s})">{p}</g>'
    '</svg>'
).format(t=TILE, x=tx, y=ty, s=S, p=polys)
open(os.path.join(OUT, 'favicon.svg'), 'w').write(tile + '\n')

open(os.path.join(OUT, 'icon.html'), 'w').write(
    '<!doctype html><html><head><meta charset="utf-8"><style>'
    'html,body{margin:0;height:100%;background:#fff}svg{display:block;width:100vw;height:100vh}'
    '</style></head><body>' + tile + '</body></html>'
)

head_inline = head.replace('role="img" aria-label="Atticus"', 'width="64" height="64" aria-hidden="true"')
open(os.path.join(OUT, 'og.html'), 'w').write('''<!doctype html><html><head><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=Sora:wght@400;800&display=swap" rel="stylesheet">
<style>
html,body{margin:0;width:1200px;height:630px;overflow:hidden;background:#F5EFEA;color:#2B1F2E;font-family:Sora,sans-serif}
.logo{position:absolute;left:72px;top:64px;display:flex;align-items:center;gap:16px;font-weight:800;font-size:40px;letter-spacing:-0.02em}
h1{position:absolute;left:72px;top:170px;margin:0;font-weight:800;font-size:76px;line-height:1.02;letter-spacing:-0.035em}
p{position:absolute;left:76px;top:356px;margin:0;font-size:26px;line-height:1.4;color:#6E5F70;max-width:15em}
img{position:absolute;right:-40px;bottom:36px;width:780px;height:auto}
.bar{position:absolute;left:0;right:0;bottom:0;height:14px;background:#F48FAA}
</style></head><body>
<div class="logo">''' + head_inline + '''Atticus</div>
<h1>Unfold your<br>neighborhood.</h1>
<p>Buy and sell with people a short walk away.</p>
<img src="hero-map.webp" alt="">
<div class="bar"></div>
</body></html>
''')
