# BarGain: the Crease look, and the features a real marketplace has

Written 2026-12-17. Alex picked the Crease (origami) direction and approved the home page mockup
("this looks good"). This is the plan for putting it into the real app, plus the features that make the
app behave like a real marketplace.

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

## Open: my leans, not Alex's calls

| Question | Lean | Why |
|---|---|---|
| Rename the app to "Crease"? | Keep the name BarGain, use the Crease look | The domain, repo, README and the alextong.me case study all say BarGain. A rename adds work and no feature. |
| Which features? | Everything in Part 2 above the cut line | Each is something every real marketplace has and BarGain lacks. |
| Hero art | Keep the drawn SVG hero for now | Alex approved it. See the Odysseus note in step 1.4. |
| Font | Sora + Space Mono, as in the mockup | Alex approved the mockup. Note: the app used Sora before 2026-12-11 and moved off it. |

## Part 1: the Crease look (no behaviour changes)

All in `public/css/styles.css`, `public/js/app.js` and `public/index.html`. No API changes.

**1.1 Tokens and type.** Replace `:root` in `styles.css` with the Crease palette (navy `#1A2748`, coral
`#FF6B5C` / `#D4483A`, mint `#BFE6E0`, paper `#E9EEF2`, grey-blue `#55627F`, border `#C3CED6`). Fonts become
Sora (text, headings, prices) and Space Mono (receipts only); change the Google Fonts link in `index.html`.
Corners go square. Add one reusable folded-corner style (the clipped corner plus the lit triangle) and one
paper shadow. Permanent Marker and the round neon price stickers are retired.
*Check:* coral buttons carry navy text, as in the mockup; confirm 4.5:1 contrast for every text and
background pair.

**1.2 Header, category bar, footer.** Logo with the folded diamond, search box with the location button
inside it, coral Sell button with the folded corner, Messages, Log in. Category bar under it. Navy footer
with "Meet in public. Pay when it is in your hands." The mobile menu keeps working.

**1.3 Listing cards.** White card, folded top-right corner, square photo, bold price, heart, one-line
title, then "6 min walk" when the distance is known (distance ÷ 80 m a minute; miles past 30 minutes). The
neighbourhood name arrives in step 2.5.

**1.4 Home page.** `#/` becomes the marketplace itself for everyone, signed in or not: the hero ("Unfold
your neighborhood." plus the origami map), "Just listed near you", the "Make an offer" banner, "Under
$50". The current marketing hero, the street video and "How it works" go; the About page keeps the
explanation. Ship the hero as a WebP in `public/images/` (the PNG is about 860 kB).
- The four prices in the picture match real sample listings ($70 camera, $110 turntable, $650 sofa, $180
  bike). Keep them in step with the seed.
- **Reminder for Alex (he asked on 2026-12-17 to be reminded):** a more realistic hero is possible with an
  image model. Odysseus supplies the Origami style prompt for free (`styles.json`, slug `origami`); the
  render itself needs a paid image model. Raise this when this step starts, and spend nothing without his yes.

**1.5 Browse, search and the map.** Same split layout. Map price pills become white folded tags with a
coral or yellow diamond pin, as in the hero. Category chips match the category bar.

**1.6 The other pages.** Listing page, sell and edit forms, login and signup, account, messages, About,
not-found, toast, dialogs, skeletons. The offer panel in a conversation becomes the receipt from the
mockup (Space Mono, dashed rules, torn bottom edge).

**1.7 Finish.** New favicon and `og-image.jpg`, new README screenshots, rewrite the design section of
`REVAMP.md` (the "one shadow, everything else flat" rule changes). Look at every page at phone, tablet and
desktop widths, and under reduced motion.

## Part 2: marketplace features

Found by reading the code on 2026-12-17. Ordered by how much each one makes the app feel real.
Every step adds tests that run against both stores (in-memory and MongoDB, as CI does today).

**2.1 Keep seller contact details private.** Today every listing carries the seller's email and phone,
the API returns them to anyone, and the listing page prints them (`routes/api.js` listing create;
`app.js` lines 933-934). Real marketplaces keep contact inside messages. Stop storing them on listings,
strip them from every listing response, and replace the block on the listing page with the Message button
and the seller's name.

**2.2 Listing status: available, pending, sold.** Today an accepted offer changes nothing on the listing.
- Accepting an offer marks the listing Pending. Picking a way to pay, or the seller pressing "Mark as
  sold", marks it Sold.
- Pending and sold listings show a badge. Sold ones leave browse and search, stay on the seller's account
  page, and refuse new messages and offers.
- The seller can put a pending listing back to available.

**2.3 Condition, and a fixed category list.** Add a condition field (New, Like new, Good, Fair, For
parts) to the sell and edit forms, cards and the listing page; give every sample listing one. The server
accepts only the known categories (today it takes any text up to 50 characters).

**2.4 Search that filters, sorts and pages.** Today search matches the title only, the category filter
runs in the browser, and the API returns every listing in one answer.
- Match the title and the description.
- Server-side filters: category, price from and to, condition, distance.
- Sort: nearest, newest, price low to high, price high to low.
- Pages of 24 with a "Load more" button.
- The in-memory store (`lib/memoryDb.js`) needs sort, skip and limit added to match the driver. Add
  indexes on status, category, price and createdAt in `lib/dbConnect.js`.
- "Under $50" on the home page becomes a real query.

**2.5 Neighbourhood names and a search radius.** "Park Slope" in the mockup is a placeholder; the sample
listings sit across New York.
- A small built-in table of New York neighbourhoods with their centre points (`lib/neighborhoods.js`); a
  listing gets the nearest one. No outside service and no API key. Outside New York it says "Near you".
- Cards and the listing page show "6 min walk · Chelsea".
- The location button in the header opens a radius choice (1, 3, 5, 10 miles, anywhere), remembered in the
  browser.

**2.6 Approximate location.** Today the API gives every listing's exact point to anyone. The server sends
other people a point shifted by up to about 150 m, the same shift every time for one listing, and the
listing page shows a circle with "Approximate location". The seller still sees and stores the exact point.

**2.7 Make an offer from the listing.** Today an offer needs a conversation first. Add
`POST /api/listings/:id/offers`, which starts the conversation with the offer. It powers the home page
banner's receipt and a "Make an offer" button on the listing page. Signed-out visitors are sent to log in
and brought back.

**2.8 Limits on writing.** Only sign-in is rate limited today. Add limits for posting listings, messages,
offers and favorites with the existing `lib/rateLimit.js`.

--- cut line: everything above is the plan; below is optional, in order of value ---

**2.9 Public seller pages and ratings.** `#/u/:username`: name, member since, items for sale, items
sold, average rating. After a sale each side rates the other from 1 to 5 with a short note; the sample
accounts start with ratings and rate back by themselves.

**2.10 Edit photos and location.** Today an edit changes five text fields only. Let the seller add,
remove and reorder photos and move the pin.

**2.11 Price drops.** Lowering a price keeps the old one. Cards show "was $80", and the account page
flags a saved listing whose price fell.

**2.12 Pickup plan.** After a price is agreed, the buyer proposes a day, a time and a public place; the
seller confirms. It prints on the receipt.

**2.13 Similar listings** on the listing page: same category, nearest first.

**2.14 Report a listing.** A Report button with a reason. The report is stored and the listing is hidden
from that visitor.

## Not doing, and why

- **Real payments.** The demo's rule is that no money moves.
- **Email verification and password reset.** They need an email sender, and every account is deleted
  after a day.
- **Live chat.** Every other account is a sample account that answers by itself.
- **Shipping, moderation tools for an admin.** Outside what a local demo needs.

## After it ships

The BarGain case study on alextong.me shows the old look in its screenshots and clip. That is a separate
job in a different repo.
