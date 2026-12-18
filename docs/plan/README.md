# Atticus (was BarGain): the Crease look, and the features a real marketplace has

Written 2026-12-17. Alex picked the Crease (origami) direction and approved the home page mockup
("this looks good"). This is the plan for putting it into the real app, plus the features that make the
app behave like a real marketplace. The same day he renamed the app **Atticus**; "Crease" is now only the
name of the look. The mockup files still say "Crease" in the logo: read that as "Atticus".

- Mockup to build from: `docs/visual-directions/CreaseHome.dc.html` (canvas:
  https://claude.ai/artifact/1hbEFJv2NFW9ruWuBDF6zp#artboard-CreaseHome)
- Hero art source: `docs/visual-directions/assets-src/crease-hero-gen.py`
- Work one step at a time. Each step ships by itself: tests green, pages looked at in a browser, then merge.

## Decided by Alex

- Crease is the direction (over Tally).
- The origami should look realistic, like the Odysseus Origami and Paper-cut references.
- It must read as a real marketplace (OfferUp is the comparison). Other brands are inspiration only.
- The home page mockup with the rendered origami hero looks good.
- The plan should include features that make the app more robust and realistic.
- The app is renamed **Atticus**, and Crease stays as the look. He did not love the ten names on the canvas,
  proposed "what about atticus", and said "ok do it" to "Atticus as the name and Crease as the look".
- Atticus is also the mascot, a black cat ("can u make atticus a black cat too, give the site a mascot,
  maybe make them out of origami"). He left the look to me ("just do one. pick whatever u want"). Drawn
  2026-12-17: a sitting origami black cat, paper black on the front and coral on the back (coral shows only
  inside the ears and on the nose), yellow eyes. Source `docs/visual-directions/assets-src/atticus-cat-gen.py`
  writes `atticus-cat.svg` (whole cat) and `atticus-head.svg` (head, for the logo and icons). Canvas board
  "Atticus · The mascot".
- No white tile behind Atticus ("i dont like how the cat icon has a white background in the footer"). On
  a dark background he gets a thin lit edge instead (four 1px `drop-shadow`s in `#8A97B0`, see
  `.footer-logo img`). He said everything else in step 1.2 "looks great".

## Open: my leans, not Alex's calls

| Question | Lean | Why |
|---|---|---|
| When do the address, the GitHub repo and the alextong.me card change name? | Together, in step 1.8, when the new look goes live | The name inside the app changes as each step rewrites its page. The outside names flip in one go so the card never says one name while the site says another. |
| New address | `atticus.alextong.me`, with `bargain.alextong.me` redirecting to it | Google did not know the site on 2026-12-12 (alextong.me SEO snapshot), so no ranking is lost. |
| Hidden names: database `bargain`, the Render service, the package name, the session secret fallback, the test database | Leave them | Nobody sees them, and a new database name could point the app at an empty database. |
| Which features? | Everything in Part 2 above the cut line | Each is something every real marketplace has and the app lacks. |
| Hero art | Keep the drawn SVG hero for now | Alex approved it. See the Odysseus note in step 1.4. |
| Font | Sora + Space Mono, as in the mockup | Alex approved the mockup. Note: the app used Sora before 2026-12-11 and moved off it. |
| New colours for the black cat? | **Sakura, Alex's call** (2026-12-17: "ok go with sakura", picked from six options after liking Washi or Sakura) | Plum-black ink and cat, cherry-pink buttons, ear backs and nose, green eyes, leaf-green panels and hero map, dark-pink map pins. Token names `--coral`/`--mint` kept. Step 1.1's values below are the first (Crease) palette, kept as history. |
| The header's area button | Says "New York" and opens the map | Every sample listing is in New York. Step 2.5 turns it into the radius choice. |

## Graphics to do (Alex's, later)

Alex, 2026-12-17: "build everything. i will dela with graphics later on, just leave it as todos", then
"built it as best as ur graphic capabilities allow u to". Everything below shipped as code-drawn art;
each item is a place a better picture could go in. Code marks them `TODO(graphics)`.

- [ ] **Home hero, realistic.** An image model with Odysseus's free Origami style prompt (`styles.json`,
  slug `origami`); the render costs money. Keep the four prices ($70, $110, $650, $180) and Atticus on the
  map. Replace `public/images/hero-map.webp` (1440 × 560, transparent).
- [ ] **Share card and icons, designed.** `public/og-image.jpg` (1200 × 630), `favicon.svg`,
  `favicon-32.png` and `apple-touch-icon.png` (180) are code-drawn from Atticus's head and the hero by
  `atticus-icons-gen.py`. Fine as they are; swap in designed ones if you want them.

## Part 1: the Crease look and the name Atticus (no behaviour changes)

All in `public/css/styles.css`, `public/js/app.js` and `public/index.html`. No API changes.

**The rename, counted 2026-12-17:** "BarGain" is on 45 lines in 13 files outside `docs/`. 17 are text a
visitor sees (`app.js` 11, `index.html` 6), 12 are README, `REVAMP.md`, file-header comments and a log
line, 7 carry the address, 2 the GitHub repo name, 6 are hidden names (see Open), and 1 is the ordinary
word "bargains" in the hero that step 1.4 deletes. Each step below changes the name in the code it
rewrites. The address and repo lines wait for step 1.8. The tagline "The only bar that doesn't sell
alcohol" retires with the old name; the 2016 title art stays in the README as history.

**1.1 Tokens and type.** Replace `:root` in `styles.css` with the Crease palette (navy `#1A2748`, coral
`#FF6B5C` / `#D4483A`, mint `#BFE6E0`, paper `#E9EEF2`, grey-blue `#55627F`, border `#C3CED6`). Fonts become
Sora (text, headings, prices) and Space Mono (receipts only); change the Google Fonts link in `index.html`.
Corners go square. Add one reusable folded-corner style (the clipped corner plus the lit triangle) and one
paper shadow. Permanent Marker and the round neon price stickers are retired.
*Check:* coral buttons carry navy text, as in the mockup; confirm 4.5:1 contrast for every text and
background pair.
*Done 2026-12-17 (`e98b154`).* *Measured 2026-12-17:* `#D4483A` fails as text (4.4:1 on white), so coral text uses `#C23B2E`; grey-blue on
the old darker paper fails, so paper-dark is `#DDE4EA`; field edges need `#7A879F` for 3:1.

**1.2 Header, category bar, footer.** Logo: Atticus's head (`atticus-head.svg`, copied to `public/images/`)
and the word "Atticus", in the header and the footer; it replaces the mockup's folded diamond. Search box with the location button inside it, coral Sell button
with the folded corner, Messages, Log in. Category bar under it. Navy footer with "Meet in public. Pay
when it is in your hands." The mobile menu keeps working. The browser tab title in `app.js` becomes
"Atticus".
*Done 2026-12-17.* The category bar links to `#/browse?cat=<key>`; browse starts filtered by it, and a chip
click rewrites the address and the bar. The footer took the rhino, LinkedIn and GitHub links (they floated
in the corner before). Header height is `--nav-h`.

**1.3 Listing cards.** White card, folded top-right corner, square photo, bold price, heart, one-line
title, then "6 min walk" when the distance is known (distance ÷ 80 m a minute; miles past 30 minutes). The
neighbourhood name arrives in step 2.5.
*Done 2026-12-17.* The title's link stretches over the card, so the heart is a real button beside it. A
heart reads the person's saves (`favoriteListings` on the user; sample listings never record who saved
them); signed out, it sends you to log in. The distance is worked out in the browser from the location
the map already asks for. My calls, not Alex's: the last line keeps the category ("6 min walk ·
Electronics", or just "Electronics" before the location is known) until 2.5 brings the neighbourhood,
and past 50 miles it shows no distance, so a visitor in another city doesn't see "2,400 mi" on every card.

**1.4 Home page.** `#/` becomes the marketplace itself for everyone, signed in or not: the hero ("Unfold
your neighborhood." plus the origami map), "Just listed near you", the "Make an offer" banner, "Under
$50". The current marketing hero, the street video and "How it works" go; the About page keeps the
explanation. Ship the hero as a WebP in `public/images/` (the PNG is about 860 kB). Atticus (the whole
cat) sits on the origami map.
- The four prices in the picture match real sample listings ($70 camera, $110 turntable, $650 sofa, $180
  bike). Keep them in step with the seed.
- **Reminder for Alex (he asked on 2026-12-17 to be reminded):** a more realistic hero is possible with an
  image model. Odysseus supplies the Origami style prompt for free (`styles.json`, slug `origami`); the
  render itself needs a paid image model. Raise this when this step starts, and spend nothing without his yes.
  *Raised 2026-12-17; Alex: "i will deal with graphics later on, just leave it as todos". On the list below.*
*Done 2026-12-17.* The hero is `public/images/hero-map.webp` (109 kB), rendered from
`crease-hero-gen.py` by headless Chrome, with Atticus now drawn into the picture (`CAT_X` in the script).
The newest ten listings, then the banner, then up to ten under $50; the location fills in walk times only
if the person already allowed it, so the home page never asks. The banner shows the Chesterfield sofa
(else the most watched listing), never the person's own. The street video is deleted. Signed-out
visitors keep a quiet "or look around with a sample account" link under the hero text.

**1.5 Browse, search and the map.** Same split layout. Map price pills become white folded tags with a
coral or yellow diamond pin, as in the hero. Category chips match the category bar.
*Done 2026-12-17.* Pins are yellow; the one under the pointer, picked, or tied to a hovered card turns
coral, tag and all (`mapTag` in `app.js`). On browse the chip row is gone: the category bar is the filter
and filters in place, keeping the map, with the address following. Search keeps chips, drawn like the bar.

**1.6 The other pages.** Listing page, sell and edit forms, login and signup, account, messages, About,
not-found, toast, dialogs, skeletons. The offer panel in a conversation becomes the receipt from the
mockup (Space Mono, dashed rules, torn bottom edge). Empty states and not-found show Atticus in place of
the plain icon. Every "BarGain" in these pages' text becomes
"Atticus" (login, signup, About, the demo notes under a deal and a thread).
*Done 2026-12-17.* Login, signup, sell, edit and the listing's buy box are white folded sheets (the
buy box's wrapper is what sticks). The listing price is plain bold text, not a tag on a white box. The
conversation's deal panel is the receipt in both states ("MAKE AN OFFER", then "DEAL" with the payment
choice inside). `emptyState()` puts the whole Atticus over every "nothing here yet" message and the
not-found page; About is rewritten around three folded steps with a plain note that it is a demo. The
About page names Alex without a link: the footer already carries the tagged alextong.me link, and
no allowed UTM value fits an About link.

**1.7 Finish.** New favicon, apple-touch icon and `og-image.jpg` from Atticus's head (on a white tile:
the dark head vanishes on a dark browser tab), new README screenshots, rewrite the design section of
`REVAMP.md` (the "one shadow, everything else flat" rule changes). The name in `index.html` (title, Open
Graph tags, the JSON-LD name, the no-JavaScript line), the README and `REVAMP.md` headings and the
file-header comments becomes Atticus. Look at every page at phone, tablet and desktop widths, and under
reduced motion. Then `git grep -i bargain` should show only the address, the repo name, the hidden names
and the old mockups.
*Done 2026-12-17, but for the README screenshots.* `atticus-icons-gen.py` writes the favicon (since
2026-12-18 no background and the head filling the tile, at Alex's ask; the 180 px touch icon keeps its
white tile because iOS fills transparency with black), the page for the 32 px and 180 px icons, and the share card (logo, headline, the origami
map); its docstring has the render commands. `REVAMP.md`'s design section is rewritten for Crease. The
README's two screenshots (and their captions, which still say BarGain) are retaken after Part 2, which
changes what they would show. `git grep -i bargain` now shows only those two captions, history ("was
BarGain", the 2016 title art), the address, the repo name and the hidden names.

**1.8 The outside names flip together.** Only when the new look is live, and only on Alex's say.
- *Address.* Alex adds `atticus.alextong.me` to the Vercel project and sets `bargain.alextong.me` to
  redirect to it. Then the 7 address lines change: `index.html` (canonical, `og:url`, `og:image`, JSON-LD
  url), `sitemap.xml`, `robots.txt`, the README's live-demo line.
- *GitHub repo.* Rename `alextongme/BarGain`; GitHub redirects the old links. Then the README badge and
  clone lines, and the local remote.
- *alextong.me (a different repo).* `src/lib/projects.ts` (title, live, wake, github),
  `src/__tests__/work-card-wake.test.ts`, and the allowed-hosts line in `next.config.ts` (line 27 on
  2026-12-17). Miss that last one and the card's wake-up call to `/api/warm` fails without an error.
- Whether another product is called Atticus: one search on 2026-12-17 found no marketplace, and found two
  legal-tech companies and a book-formatting tool.

*Done 2026-12-17.* The address lines, README badge and clone lines now
say `atticus.alextong.me` and `alextongme/Atticus`. `vercel.json` sends every `bargain.alextong.me` path to
the same path on `atticus.alextong.me` (308); it is there, not in the server's `REDIRECT_TO`, because Vercel
serves `public/` without touching Express. Also renamed: the package name, the dev session secret and the
test database prefix. Left on purpose: the database name `bargain` in `lib/dbConnect.js` (renaming it would
orphan the live data) and `render.yaml` (old Render setup). DNS is an A record at Squarespace, host
`atticus`, data `76.76.21.21`. Vercel had not issued its HTTPS certificate 5 minutes after DNS answered;
`vercel certs issue atticus.alextong.me` did it in 10 seconds. The repo is `alextongme/Atticus` (GitHub
forwards the old URL), and the alextong.me card, its wake ping and its `connect-src` host point at
atticus (`e27fba5` there). Keep the `bargain` CNAME at Squarespace and the domain on the Vercel project:
the redirect only runs for a host Vercel serves.

## Part 2: marketplace features

Found by reading the code on 2026-12-17. Ordered by how much each one makes the app feel real.
Every step adds tests that run against both stores (in-memory and MongoDB, as CI does today).

**2.1 Keep seller contact details private.** Today every listing carries the seller's email and phone,
the API returns them to anyone, and the listing page prints them (`routes/api.js` listing create;
`app.js` lines 933-934). Real marketplaces keep contact inside messages. Stop storing them on listings,
strip them from every listing response, and replace the block on the listing page with the Message button
and the seller's name.
*Done 2026-12-17.* New listings and the seed no longer copy them; `publicListing()` in `routes/api.js`
strips them from every listing answer, older rows included. The reset marker in `lib/sandbox.js` is bumped
(`shared-data-reset-2026-12-atticus`) so the live seed is rebuilt without them. Part 2's later seed
changes ride on the same marker, since nothing deploys until the branch is merged.

**2.2 Listing status: available, pending, sold.** Today an accepted offer changes nothing on the listing.
- Accepting an offer marks the listing Pending. Picking a way to pay, or the seller pressing "Mark as
  sold", marks it Sold.
- Pending and sold listings show a badge. Sold ones leave browse and search, stay on the seller's account
  page, and refuse new messages and offers.
- The seller can put a pending listing back to available.
*Done 2026-12-17* (`lib/listingStatus.js`). A visitor's own listing keeps its status on the row. A seed
listing is shared, so its status for one visitor comes from that visitor's own deal about it; nobody else
sees it change. My call: "Put back on sale" also works on a sold listing, because a sample buyer pays the
moment a price is agreed, so the seller's own listings go straight past pending. The demo copy now starts
with its armchairs sold (Kwame has paid), which shows the badge on the account page.

**2.3 Condition, and a fixed category list.** Add a condition field (New, Like new, Good, Fair, For
parts) to the sell and edit forms, cards and the listing page; give every sample listing one. The server
accepts only the known categories (today it takes any text up to 50 characters).
*Done 2026-12-17.* The keys live in `lib/catalog.js`; a test checks the page's labels use the same keys.
My call on placement: the condition sits on the card's photo as a small white label (bottom left), so the
card's one text line stays free for the walk and the place in 2.5. Listings made before this have no
condition and show none; the server still takes a listing without one, the forms require it.

**2.4 Search that filters, sorts and pages.** Today search matches the title only, the category filter
runs in the browser, and the API returns every listing in one answer.
- Match the title and the description.
- Server-side filters: category, price from and to, condition, distance.
- Sort: nearest, newest, price low to high, price high to low.
- Pages of 24 with a "Load more" button.
- The in-memory store (`lib/memoryDb.js`) needs sort, skip and limit added to match the driver. Add
  indexes on status, category, price and createdAt in `lib/dbConnect.js`.
- "Under $50" on the home page becomes a real query.
*Done 2026-12-17.* `GET /api/listings/search` takes q, category, condition, min, max, near and within,
sort and page, and answers `{ listings, total, page, pageSize }`. `GET /api/listings` still answers the
plain list it always did; the app no longer calls it. The page has a filter bar (price from and to,
condition, sort; search adds a category menu, browse keeps the category bar), and every filter goes in the
address. My calls: Newest is the default sort, so the list never reorders itself when the location
arrives; "Nearest" asks for it. Search's category chips are gone, replaced by the menu. "Under $50" is
$49.99 or less, cheapest first, and its "See all" opens browse with that filter.

**2.5 Neighbourhood names and a search radius.** "Park Slope" in the mockup is a placeholder; the sample
listings sit across New York.
- A small built-in table of New York neighbourhoods with their centre points (`lib/neighborhoods.js`); a
  listing gets the nearest one. No outside service and no API key. Outside New York it says "Near you".
- Cards and the listing page show "6 min walk · Chelsea".
- The location button in the header opens a radius choice (1, 3, 5, 10 miles, anywhere), remembered in the
  browser.
*Done 2026-12-17.* 84 neighbourhoods across the five boroughs, centres approximate; past 3 km from every
centre a listing has no name. Every listing answer carries `neighborhood`, worked out from the exact point
(so 2.6's shifted point won't move it). My calls: with no name the card falls back to the category, not
"Near you" (which says nothing on a card when the walk time is unknown); the radius centres on New York
when the location is unknown, and the map draws the circle being searched. The listing page shows the
walk only if location is already allowed, like the home page.

**2.6 Approximate location.** Today the API gives every listing's exact point to anyone. The server sends
other people a point shifted by up to about 150 m, the same shift every time for one listing, and the
listing page shows a circle with "Approximate location". The seller still sees and stores the exact point.
*Done 2026-12-17.* `withLocation()` in `lib/geo.js` moves the point 40 to 150 m in a random direction,
picked once when the listing is saved (not from the exact point, which anyone could test with a listing of
their own). It is stored as `approxLocation`, sandbox copies keep it, and every distance search runs on it, so asking "within 30 m of here?" over and
over can't close in on the real spot. Answers to anyone but the seller also round `distance` to 100 m and
never carry either GeoJSON point. The listing
page draws a 150 m circle and no pin. Note: today only seed listings (made-up sellers) are ever seen by
someone else, since a visitor's own listings stay in their sandbox; this is ready for when that changes.
Walk times on other people's listings are worked out from the moved point, so they can be off by about
two minutes.

**2.7 Make an offer from the listing.** Today an offer needs a conversation first. Add
`POST /api/listings/:id/offers`, which starts the conversation with the offer. It powers the home page
banner's receipt and a "Make an offer" button on the listing page. Signed-out visitors are sent to log in
and brought back.
*Done 2026-12-17.* A second offer on the same listing goes into the conversation already open. The listing
page has a small "Make an offer" form under the message box (hidden once a price is agreed). Signed in,
the home banner's receipt sends the offer and opens the conversation; signed out, it goes to log in and
comes back to the listing with the amount filled in, ready to send. Log in and sign up now carry
`?next=` for any page that needs an account.

**2.8 Limits on writing.** Only sign-in is rate limited today. Add limits for posting listings, messages,
offers and favorites with the existing `lib/rateLimit.js`.
*Done 2026-12-17.* Per address: 20 listings an hour; 60 messages, 30 offers and 120 saves or unsaves in 15
minutes. Both ways to send a message share one count, and both ways to make an offer share another. The
page shows the server's message in a toast. My call: edits, status changes and deletes stay unlimited (they
change rows that exist; they can't fill the database).

--- cut line: everything above is the plan; below is optional, in order of value ---

Alex, 2026-12-17: "do the optional steps too". All six built the same day, on the branch
`atticus-finish`, with tests in `tests/marketplace.test.js`.

**2.9 Public seller pages and ratings.** `#/u/:username`: name, member since, items for sale, items
sold, average rating. After a sale each side rates the other from 1 to 5 with a short note; the sample
accounts start with ratings and rate back by themselves.
*Done 2026-12-17.* `GET /api/users/:username`; ratings in a `reviews` collection (`lib/reviews.js`), 16
seed ratings between the sample sellers. The seller's name on a listing and in a conversation links to
the page, and the account page links to your own. My calls: "after a sale" means once the buyer has
picked how to pay (the pickup is in the future in a demo, so waiting for it would leave nothing to
rate); a sample account rates back 5 stars with a fixed note; items sold is a seed `pastSales` count
plus sales in the demo; a copy of the demo account keeps the demo account's ratings. A visitor's
ratings sit in their sandbox like everything else they make.

**2.10 Edit photos and location.** Today an edit changes five text fields only. Let the seller add,
remove and reorder photos and move the pin.
*Done 2026-12-17.* `PUT /api/listings/:id/photos` takes the kept photos in order plus new files; a dropped
upload's row is deleted, and a sample photo's credit moves with it. The edit form has photo tiles (arrow
buttons to move, a cross to remove, the first is the cover) and a map: drag the pin, click the map, or
"Use my location". A moved pin gets a new approximate point.

**2.11 Price drops.** Lowering a price keeps the old one. Cards show "was $80", and the account page
flags a saved listing whose price fell.
*Done 2026-12-17.* `previousPrice` and `priceDroppedAt` on the row. My call: a second drop keeps the
first price (80, 70, 60 shows "was $80"), and raising it back to that price or above clears it. The
Chesterfield (was $750) and the Bluetooth speaker (was $35) start dropped, and the demo account has the
sofa saved, so the favorites tab shows the flag.

**2.12 Pickup plan.** After a price is agreed, the buyer proposes a day, a time and a public place; the
seller confirms. It prints on the receipt.
*Done 2026-12-17.* Kept as the date and time typed (New York's calendar, today to 60 days out), not one
instant. A sample seller confirms at once; a sample buyer proposes one two days out right after paying,
and Kwame's armchair thread in the demo inbox starts with a Saturday 10 AM proposal for the demo account
to confirm. The buyer can change it.

**2.13 Similar listings** on the listing page: same category, nearest first.
*Done 2026-12-17.* `GET /api/listings/:id/similar`, up to six, nearest to the listing (newest when it has
no place), still for sale for this visitor.

**2.14 Report a listing.** A Report button with a reason. The report is stored and the listing is hidden
from that visitor.
*Done 2026-12-17.* Six reasons and an optional note, in a `reports` collection. The listing joins the
account's `hiddenListings` (kept on the user and the session), which `visibleListings` leaves out
everywhere. Signed out, Report sends you to log in.

**2.15 Featured listings.** Alex, 2026-12-17: the offer banner "shud be a 'featured' listing. as if the
seller paid the company to have it featured", with a way for sellers to feature their own; he picked a
pretend checkout over Stripe test mode.
*Done 2026-12-17.* `POST /api/listings/:id/feature` with 1, 7 or 30 days ($2, $5, $15, my prices) sets
`featuredUntil`; more days add on. Nothing is charged and the receipt on `#/feature/:id` says so. Every
listing carries `featured`; `?featured=1` on search finds them. Featured listings get a pink tag on cards and
the listing page, and the home banner picks one at random (never your own). The seed keeps the Chesterfield
sofa featured, buying it another week at start-up once under a day is left.

**Motion and the map, 2026-12-17.** Atticus moves (tail, blink, ear) and is a button on the hero: hover
swishes his tail, a click makes him hop. Six small motions from /ui-ideas went in with him: the save heart
pops, the Sell and SEND OFFER folds open, a first offer throws paper scraps (canvas-confetti, vendored), the
hero word turns closet → garage → neighborhood, icon-only controls get tooltips, and the edit page's loader
is a book turning a page. The map is OpenFreeMap's vector tiles in Sakura colours (Alex picked a free restyle
over Google Maps, which needs a billing account). The share card (`og-image.jpg`) was rendered
before the hero left the cat out, so it still shows him; `atticus-icons-gen.py` says how to render it again
with him. Still owed: the alextong.me card's clip, when Alex says the design has settled.

## Not doing, and why

- **Real payments.** The demo's rule is that no money moves.
- **Email verification and password reset.** They need an email sender, and every account is deleted
  after a day.
- **Live chat.** Every other account is a sample account that answers by itself.
- **Shipping, moderation tools for an admin.** Outside what a local demo needs.

## After it ships

The BarGain case study on alextong.me shows the old look and the old name in its screenshots and clip.
Re-recording them is a separate job in a different repo; step 1.8 changes only the card's name and links.
