"""Write public/map-style.json: OpenFreeMap's Positron style in Sakura colours.

OpenFreeMap serves vector map tiles with no key and no account. Their Positron
style is a quiet grey base; this recolours it to the site's palette (paper
land, green parks, lilac water, white streets, plum labels) and drops the
low-zoom shaded-relief raster the site never zooms out far enough to see.

    python3 docs/visual-directions/assets-src/map-style-gen.py

Run it again only to pick up a new Positron or to change a colour below.
"""
import json
import re
import urllib.request
from pathlib import Path

SOURCE = 'https://tiles.openfreemap.org/styles/positron'
OUT = Path(__file__).resolve().parents[3] / 'public' / 'map-style.json'

PAPER = '#F5EFEA'
PAPER_LIGHT = '#FBF8F6'
INK = '#2B1F2E'
MUTED = '#6E5F70'
HALO = 'rgba(245, 239, 234, 0.85)'

# First match wins: (layer id pattern, paint values to set).
PAINT = [
    (r'^background$', {'background-color': PAPER}),
    (r'^park$', {'fill-color': '#DCE8D2'}),
    (r'^landcover_wood$', {'fill-color': '#D3E2C7'}),
    (r'^landcover_(ice_shelf|glacier)$', {'fill-color': PAPER_LIGHT}),
    (r'^landuse_residential$', {'fill-color': '#EFE6E0'}),
    (r'^water$', {'fill-color': '#D9D2E3'}),
    (r'^waterway$', {'line-color': '#CFC6DB'}),
    (r'^building$', {'fill-color': '#E8DDD6', 'fill-outline-color': '#DCCFC7'}),
    (r'^aeroway', {'fill-color': PAPER_LIGHT, 'line-color': PAPER_LIGHT}),
    (r'^road_(area_)?pier$', {'fill-color': PAPER, 'line-color': PAPER}),
    (r'^highway_path$', {'line-color': PAPER_LIGHT}),
    (r'^highway_minor$', {'line-color': '#FFFFFF'}),
    (r'^highway_major_casing$', {'line-color': '#E2D5D4'}),
    (r'^highway_major_inner$', {'line-color': '#FFFFFF'}),
    (r'^highway_major_subtle$', {'line-color': 'rgba(216, 202, 203, 0.7)'}),
    (r'motorway.*casing$', {'line-color': '#E7C2CD'}),
    (r'motorway.*(inner|subtle)$', {'line-color': '#FBE4EB'}),
    (r'^railway.*dashline$', {'line-color': PAPER}),
    (r'^railway', {'line-color': '#D8CACB'}),
    (r'^boundary', {'line-color': '#C7B8B8'}),
    (r'^water(way)?_.*label$', {'text-color': '#7D6E8C', 'text-halo-color': HALO}),
    (r'^highway-name', {'text-color': '#8A7C8B', 'text-halo-color': HALO}),
    (r'^(airport|label_other|label_state)$', {'text-color': MUTED, 'text-halo-color': HALO}),
    (r'^label_', {'text-color': INK, 'text-halo-color': HALO}),
]


def main():
    # The server refuses Python's default user agent.
    request = urllib.request.Request(SOURCE, headers={'User-Agent': 'map-style-gen'})
    with urllib.request.urlopen(request) as res:
        style = json.load(res)

    style['name'] = 'Atticus Sakura (from OpenFreeMap Positron)'
    style['sources'].pop('ne2_shaded', None)
    style['layers'] = [l for l in style['layers'] if l.get('source') != 'ne2_shaded']

    for layer in style['layers']:
        for pattern, values in PAINT:
            if re.search(pattern, layer['id']):
                paint = layer.setdefault('paint', {})
                for key, value in values.items():
                    # Set only the colours this layer type draws with.
                    if key.split('-')[0] == layer['type'] or (layer['type'] == 'symbol' and key.startswith('text-')):
                        paint[key] = value
                break

    OUT.write_text(json.dumps(style, separators=(',', ':')) + '\n')
    print(f'wrote {OUT} ({OUT.stat().st_size // 1024} kB, {len(style["layers"])} layers)')


if __name__ == '__main__':
    main()
