"""Atticus's site icons and share card, from atticus-head.svg and the hero.

Writes into OUT (the first argument):
  favicon.svg          Atticus's head filling the tile, no background
  icon.html            that favicon at full window size, for headless Chrome to shoot at 32 px
  icon-touch.html      the head on a white tile, for the 180 px apple-touch-icon
  og.html              the 1200x630 share card: logo, headline, the origami map

Render (see docs/plan/README.md, step 1.7):
  chrome --headless --default-background-color=00000000 --window-size=720,720
      --screenshot=icon-720.png icon.html          (and icon-touch.html -> touch-720.png)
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

# The head's own box is x 56..184, y 20..142 (viewBox 50 12 140 140), centred
# on a 140 tile at scale s.
#   Favicon: no background (Alex, 2026-12-18: "transparent back, no white"), and
#   the head fills the tile edge to edge.
#   Apple touch icon: keeps a white tile, since iOS paints a transparent icon's
#   background black, and a margin so its rounded corners miss the ear tips.
TILE = 140


def tile(s, bg):
    w, h = (184 - 56) * s, (142 - 20) * s
    x, y = (TILE - w) / 2 - 56 * s, (TILE - h) / 2 - 20 * s
    rect = '<rect width="{t}" height="{t}" fill="{bg}"/>'.format(t=TILE, bg=bg) if bg else ''
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {t} {t}">{r}'
        '<g transform="translate({x:.1f},{y:.1f}) scale({s})">{p}</g>'
        '</svg>'
    ).format(t=TILE, r=rect, x=x, y=y, s=s, p=polys)


def page(svg):
    return (
        '<!doctype html><html><head><meta charset="utf-8"><style>'
        'html,body{margin:0;height:100%;background:transparent}svg{display:block;width:100vw;height:100vh}'
        '</style></head><body>' + svg + '</body></html>'
    )


fav = tile(1.07, None)
open(os.path.join(OUT, 'favicon.svg'), 'w').write(fav + '\n')
open(os.path.join(OUT, 'icon.html'), 'w').write(page(fav))
open(os.path.join(OUT, 'icon-touch.html'), 'w').write(page(tile(0.95, '#FFFFFF')))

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
