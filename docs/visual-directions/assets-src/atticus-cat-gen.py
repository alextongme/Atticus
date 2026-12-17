"""Atticus, an origami black cat: flat paper facets, black on the front and
cherry pink on the back (the pink shows only where the paper folds back: the
inner ears and the nose). Sakura colours: plum-black facets, green eyes.
Writes the whole cat and a head-only icon."""
import sys

out = sys.argv[1]

TAIL = [
    ("166,284 182,284 214,250 203,241", "#1C151D"),
    ("203,241 214,250 223,205 211,203", "#2F2330"),
    ("211,203 223,205 205,182", "#3E2E3F"),
]
BODY = [
    ("92,134 106,156 104,214 56,236", "#2F2330"),    # left flank
    ("56,236 104,214 102,284 68,284", "#3E2E3F"),    # left haunch, lit
    ("148,134 134,156 136,214 184,236", "#181219"),  # right flank
    ("184,236 136,214 138,284 172,284", "#231A23"),  # right haunch
    ("92,134 148,134 120,178", "#271D28"),           # chest
    ("106,156 120,178 120,284 102,284", "#3A2B3C"),  # left leg
    ("134,156 120,178 120,284 138,284", "#211822"),  # right leg
    ("102,284 120,284 120,273 103,271", "#49364A"),  # left paw
    ("138,284 120,284 120,273 137,271", "#2A1F2B"),  # right paw
]
HEAD = [
    ("60,20 98,58 56,80", "#3E2E3F"),                # left ear
    ("65,37 87,58 63,70", "#F48FAA"),                # left ear, pink back
    ("180,20 142,58 184,80", "#1F1720"),             # right ear
    ("175,37 153,58 177,70", "#D2637F"),             # right ear, pink back in shade
    ("98,58 142,58 120,94", "#49364A"),              # forehead
    ("56,80 98,58 120,94 120,142 64,114", "#2F2330"),   # left cheek
    ("184,80 142,58 120,94 120,142 176,114", "#1C151D"),  # right cheek
    ("85,103 97,95 110,101 99,109", "#9ED25E"),      # eyes
    ("155,103 143,95 130,101 141,109", "#9ED25E"),
    ("97,97 99.5,102 97,107.5 94.8,102", "#0F0B10"),  # pupils
    ("143,97 145.2,102 143,107.5 140.5,102", "#0F0B10"),
    ("114,119 126,119 120,127", "#F48FAA"),          # nose
]


def polys(items, seam=True):
    # A stroke in the facet's own colour closes the hairline gaps that
    # anti-aliasing leaves between neighbouring facets.
    s = ' stroke="{0}" stroke-width="0.8" stroke-linejoin="round"' if seam else ''
    return "\n".join(
        f'  <polygon points="{p}" fill="{f}"' + s.format(f) + "/>" for p, f in items
    )


def svg(view, label, body):
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{view}" role="img" aria-label="{label}">\n'
        + body + "\n</svg>\n"
    )


cat = svg(
    "0 0 240 300",
    "Atticus, a black cat folded from paper",
    '  <ellipse cx="120" cy="287" rx="80" ry="5" fill="#2B1F2E" opacity="0.16"/>\n'
    + polys(TAIL) + "\n" + polys(BODY) + "\n" + polys(HEAD),
)
head = svg("50 12 140 140", "Atticus", polys(HEAD))
open(f"{out}/atticus-cat.svg", "w").write(cat)
open(f"{out}/atticus-head.svg", "w").write(head)
