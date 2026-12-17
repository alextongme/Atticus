# Atticus

[![CI](https://github.com/alextongme/BarGain/actions/workflows/ci.yml/badge.svg)](https://github.com/alextongme/BarGain/actions/workflows/ci.yml)

A marketplace for your neighborhood: post things for sale, find what is a short walk away on a live map, make an offer, and meet in public to swap. Atticus, the mascot, is a black cat folded from paper. (Until December 2026 this was BarGain: *"The only bar that doesn't sell alcohol."*)

**Live demo: https://bargain.alextong.me/**

![Atticus's browse page, signed in to the demo account: paper-card listings with photos, prices, condition and neighbourhood on the left, and on the right a map of New York with each listing's price on a folded pin](./docs/browse.jpg)

Click **or look around with a sample account** on the home page to sign in as the demo user, browse the map and post or edit listings. The pages come from Vercel's CDN, and the API runs as a Vercel Function on a free MongoDB Atlas cluster. The listings are sample data: seven made-up sellers around New York. Each has a gallery of real for-sale photos from [Flickr](https://www.flickr.com), shared under Creative Commons licenses and resized; every photo is credited under it on the listing page.

## What it does

- **Browse and search** every listing by words in its title or description, filter by category, condition and price, sort by newest, price or distance, and page through 24 at a time; every filter stays in the address, so a search can be shared. Results show on a map centred on you (or on New York if location is off). One endpoint does it all: `GET /api/listings/search` runs a 2dsphere `$geoNear` in MongoDB, and the haversine formula in the in-memory store.
- **Neighbourhoods and radius.** Each listing names its New York neighbourhood (a built-in table, no outside service) and, once your location is known, how many minutes' walk it is. The area button in the header limits browsing to 1, 3, 5 or 10 miles.
- **Privacy.** A seller's email and phone never leave their account: buyers reach them in messages. Anyone but the seller sees a listing's spot moved 40 to 150 m, drawn as a circle, and distance searches run on that moved point too, so they can't be used to find the real one.
- **Price pins.** Each listing shows its price on the map. Listings too close to tell apart at the current zoom merge into one pin with the lowest price and a count, like `$12 +4`, and split apart as you zoom in.
- **Sell.** Post a listing with a category, a condition (new to for parts) and up to 5 photos (JPEG, PNG, GIF or WebP; the browser shrinks any photo over 800 kB before upload), then edit it (add, remove and reorder photos, or drag its pin), mark it sold or delete it from your account page. An accepted offer marks it Pending and a paid one Sold, and sold listings leave the search results.
- **Favorites and price drops.** Save listings to come back to. Each listing shows how many people are watching it. Lower a price and it shows the old one crossed out ("was $750"); the account page flags a saved listing that dropped.
- **Seller pages and ratings.** Every seller has a page with what they have for sale, how long they have been a member, how many things they have sold and their ratings. After a sale the buyer and the seller rate each other from 1 to 5 stars.
- **Similar listings and reports.** A listing shows others in its category, nearest first. Report one with a reason and it is gone for you from then on.
- **Messages and offers.** Message a seller or make an offer straight from any listing (signed out, you log in and come back with the offer filled in); a Messages page lists your conversations, with an unread count in the navbar. Inside a conversation either side can propose a price, and the other accepts or declines it. An accepted price is locked into the thread, and the buyer then picks a way to pay (Venmo, PayPal, Cash App, Apple Pay, card or cash at pickup). That step is for show: no money moves. Then the buyer proposes a day, a time and a public place to meet, and the seller confirms it on the same receipt. The other people here are sample accounts, so they answer once by themselves, and the thread says so.

![Atticus's home page: "Unfold your neighborhood." beside a folded-paper map of houses, price pins and Atticus the cat, over a row of the newest listings](./docs/home.jpg)

## How it works

The demo is public and anyone can post, so every visitor gets a private sandbox. The sample listings belong to no sandbox: everyone sees them and nobody can change them. Signing up creates a new sandbox, and signing in to the shared demo account gives you a private copy of it with its own sandbox, so your edits never touch the originals. Everything you create is stamped with your sandbox and shown only to you, photos included: they're stored outside `public/` and served by a route that checks your session. Sandboxes older than a day are deleted, with their accounts, listings and photos. A stranger can post anything, and the next visitor still sees a clean demo. The code is in [`lib/sandbox.js`](./lib/sandbox.js).

## Run it locally

```bash
git clone https://github.com/alextongme/BarGain.git && cd BarGain
npm install
npm start
```

Then open http://localhost:3000. Set `MONGODB_URI` (and optionally `DB_NAME`) to use a real MongoDB; without it the app uses an in-memory store with the demo listings. Outside local testing, also set `SESSION_SECRET` to a long random string.

## Tests

```bash
npm test
```

The tests use Node's built-in test runner and need no database or network. They cover the in-memory store's query and update operators, the demo seed and the sample sellers with their photo credits, the sandboxes (expiry and the one-time reset of shared data), messaging (auto-replies, offers and counters, the agreed price, picking a way to pay, conversations kept private to a sandbox), and the `/api` routes over HTTP: signup, login and logout, search, nearest-first listings, creating listings, seller-only edit and delete, favorites, search filters, sorts and pages, listing status, approximate locations, rate limits, seller pages and ratings, editing photos and the pin, price drops, pickup plans, similar listings, reports, and bad input (refused with a 4xx, nothing saved). GitHub Actions runs them on every push and pull request, then runs the HTTP tests a second time against a real MongoDB, to show the in-memory store behaves like the driver. To do that locally, set `TEST_MONGODB_URI` (for example `mongodb://localhost:27017`); the tests use a database of their own and drop it at the end.

## Built with

- Node.js and Express 4, serving a JSON REST API under `/api`
- MongoDB 7 (native driver), with an in-memory fallback so the demo still works when no database is reachable
- express-session and bcryptjs for login, with sessions kept in MongoDB by a small hand-written store
- multer for photo uploads, each photo kept in MongoDB and served only to the visitor who posted it
- Vanilla HTML, CSS and JavaScript single-page front end
- Leaflet with OpenStreetMap tiles (no API key needed)
- Hosted on Vercel: the pages on its CDN, the Express app as one function

## Status

Live. This is version 2. The 2016 original was my first full-stack app, built at General Assembly with EJS templates, jQuery and the Google Maps API, with the signup and login forms courtesy of [Bobby King](https://github.com/gittheking). [REVAMP.md](./REVAMP.md) covers the rebuild. Everything the 2016 version left as future work (finishing the styling, favorites on the account page, photo uploads) is now done.

<details>
<summary>The 2016 wireframes</summary>

![The 2016 BarGain title art](wireframes/bargain.png)

#### Title page
![Title page wireframe](wireframes/1.png)
#### Login page
![Login page wireframe](wireframes/2.png)
#### Signup page
![Signup page wireframe](wireframes/3.png)
#### Deciding page
![Deciding page wireframe](wireframes/4.png)
#### All listings page with Google Map markers
![All listings page wireframe](wireframes/5.png)
#### New listing page
![New listing page wireframe](wireframes/6.png)
#### Search results page
![Search results page wireframe](wireframes/7.png)

</details>

## License

[MIT](./LICENSE)

---

Built by [Alex Tong](https://alextong.me/?utm_source=github&utm_medium=bio&utm_campaign=evergreen&utm_content=footer).
