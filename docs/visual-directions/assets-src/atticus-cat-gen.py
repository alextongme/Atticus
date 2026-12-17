"""Atticus, an origami black cat: flat paper facets, black on the front and
cherry pink on the back (the pink shows only where the paper folds back: the
inner ears and the nose). Sakura colours: plum-black facets, green eyes.
Writes the whole cat and a head-only icon, still, plus a live (moving) copy of
each for the page: atticus-cat-live.svg and atticus-head-live.svg."""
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

# ---- The live versions the page shows: the same facets in groups that move.
# Slow, small idle loops: the tail swishes, the eyes blink, the right ear
# twitches. The cycles are different lengths so the three rarely line up and
# the loop never looks mechanical. Pivots use transform-box: fill-box with
# percentages of each group's own box, which every browser reads the same way
# (view-box pixel origins are read differently once the viewBox is offset, as
# the head's is). Reduced motion stops everything. The still files above stay
# for the hero picture, the share card and the icons.
#
# The right ear's back runs on under the cheek (two extra points), so when the
# ear twitches no sliver of background opens at its base; the cheek, drawn
# after it, hides the extra paper.
EAR_R = [("180,20 142,58 150,74 178,92 184,80", HEAD[2][1]), HEAD[3]]
# Ear group box: x 142..184, y 20..92; it pivots on the middle of its base
# (163,69). Tail box: x 166..223, y 182..284; it pivots where it meets the
# floor (174,284).
STYLE = """  <style>
    .tail { transform-box: fill-box; transform-origin: 14% 100%; animation: tail 7s ease-in-out infinite; }
    .ear { transform-box: fill-box; transform-origin: 50% 68%; animation: ear 9.3s ease-in-out 2.4s infinite; }
    .eyes { transform-box: fill-box; transform-origin: 50% 50%; animation: blink 5.7s 1.2s infinite; }
    @keyframes tail { 0%, 52%, 100% { transform: rotate(0); } 16% { transform: rotate(-10deg); } 32% { transform: rotate(6deg); } 44% { transform: rotate(-2deg); } }
    @keyframes ear { 0%, 80%, 84%, 88%, 100% { transform: rotate(0); } 82% { transform: rotate(7deg); } 86% { transform: rotate(4deg); } }
    @keyframes blink { 0%, 92%, 96%, 100% { transform: scaleY(1); } 94% { transform: scaleY(0.1); } }
    @media (prefers-reduced-motion: reduce) { .tail, .ear, .eyes { animation: none; } }
  </style>
"""


def live_head():
    return (polys(HEAD[0:2]) + '\n  <g class="ear">\n' + polys(EAR_R) + "\n  </g>\n"
            + polys(HEAD[4:7]) + '\n  <g class="eyes">\n' + polys(HEAD[7:11]) + "\n  </g>\n"
            + polys(HEAD[11:]))


cat_live = svg(
    "0 0 240 300",
    "Atticus, a black cat folded from paper",
    STYLE
    + '  <ellipse cx="120" cy="287" rx="80" ry="5" fill="#2B1F2E" opacity="0.16"/>\n'
    + '  <g class="tail">\n' + polys(TAIL) + "\n  </g>\n" + polys(BODY) + "\n" + live_head(),
)
head_live = svg("50 12 140 140", "Atticus", STYLE + live_head())
open(f"{out}/atticus-cat-live.svg", "w").write(cat_live)
open(f"{out}/atticus-head-live.svg", "w").write(head_live)
