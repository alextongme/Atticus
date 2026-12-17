# Atticus (was BarGain): Architecture & Design Decisions

## Overview

Atticus began in 2016 as BarGain, an Express/EJS/MongoDB app, and was rebuilt into a single-page application that keeps the original idea: a buy-and-sell marketplace built around where you are. It was renamed Atticus in December 2026.

## Architecture

### Before
- Express 4 + EJS server-side templates
- MongoDB 2.x (native driver) with per-request connections
- Google Maps API (hardcoded key) + server-side Google Geolocation API
- Node 6.6.0, deployed on Heroku

### After
- **Frontend**: Vanilla HTML/CSS/JS SPA with hash-based routing, served as static files (Vercel's CDN in production, Express locally)
- **Backend**: Express 4 JSON REST API (`/api/*` endpoints)
- **Database**: MongoDB via MongoDB Atlas (free tier) with the native driver 7, connection pooling; an in-memory stand-in when no database is set or reachable
- **Maps**: Leaflet + OpenStreetMap tiles, in their own colours (no API key needed)
- **Geolocation**: Browser-native `navigator.geolocation` (replaced server-side Google API)
- **Deployment**: Vercel, the pages on its CDN and the Express app as one function (auto-deploy on push to master); moved from Render in December 2026

## Design System

### Direction: Crease (folded paper)
Plum-black ink on warm rice paper, one cherry pink for action, pale leaf green for quiet panels, and origami as the one ornament: a sheet with its top-right corner folded down. Chosen 2026-12-17 over the "stoop sale" neon stickers, and the app was renamed Atticus the same day. Atticus is also the mascot, a black cat folded from paper. The colours started as navy, coral and mint and became Sakura the same day (Alex: "ok go with sakura"), picked from six options; the token names `--coral` and `--mint` stayed, so `--coral` is the pink and `--mint` the green. The mockup it was built from is `docs/visual-directions/CreaseHome.dc.html`; the plan, step by step, is `docs/plan/README.md`. The live tokens are in `:root` at the top of `public/css/styles.css`.

### Typography
- **Sora** (400–800) for everything, prices included. Prices are bold text, not stickers.
- **Space Mono** only on receipts: the home page's offer and a conversation's deal.
- Small labels are sentence case; receipts are the one place for capitals.

### Colour tokens
| Token | Value | Usage |
|---|---|---|
| `--ink` | `#2B1F2E` | Text, headings, the footer, the selected category |
| `--muted` | `#6E5F70` | Secondary text (5.9:1 on white) |
| `--paper` | `#F5EFEA` | The page |
| `--paper-dark` | `#EBE1DA` | Photo wells, skeletons |
| `--white` | `#FFFFFF` | Sheets: cards, forms, the buy box, receipts |
| `--coral` | `#F48FAA` | Cherry pink: primary buttons, a picked map tag; always with ink text (7.0:1) |
| `--coral-dark` | `#D2637F` | The fold's dark side, a saved heart, rings; never text (3.6:1) |
| `--coral-ink` | `#B23A5C` | Pink as text (5.8:1 on white) |
| `--mint` | `#DCE8D2` | Pale leaf green: the offer banner, step icons |
| `--border` | `#D8CACB` | Dividers |
| `--field-edge` | `#968592` | Form field edges (3:1) |

White text never sits on the pink (2.2:1). Every text pair was measured on 2026-12-17 and passes 4.5:1.

### The rules
1. **Sheets fold, nothing else decorates.** A sheet of paper (a card, a form, the buy box, the offer banner, a map tag) gets `.folded`: a clip-path cuts the top-right corner and a gradient flap lies over it. Its shadow, `--shadow-paper` (a `drop-shadow` filter), goes on the parent as `.paper`, because the clip-path would cut off a shadow on the sheet itself. Things that float (the toast, the open menu, popups) keep `--shadow-float`.
2. **Square corners everywhere.**
3. **Hover only where there is a mouse, and always mirrored on focus.** Every hover effect sits in one `@media (hover: hover) and (pointer: fine)` block, and each has the same look on `:focus-visible`.
4. **One focus ring:** 2px ink. A card's ring goes round the whole card (`:has(.card-link:focus-visible)`).

### Key patterns
- **Listing cards.** A white folded sheet: square photo, bold price, a save heart, a one-line title, then "6 min walk" once the location is known (80 m a minute; miles past 30 minutes; nothing past 50 miles). The title's link stretches over the card (`::after`), so the heart is a real button beside it, not a button inside a link.
- **Map tags.** As in the hero picture: a paper diamond pin whose tip is the point, and a white folded tag beside it. Dark pink pins; the one under the pointer, picked, or tied to a hovered card turns the light pink. Tags that would overlap merge ("$85 +3"), worked out again on every zoom.
- **Home.** The origami hero (`public/images/hero-map.webp`, drawn by `docs/visual-directions/assets-src/crease-hero-gen.py` with `transparent nocat`; the moving Atticus is laid over it at the box the generator prints, `.home-hero-cat`), the newest listings, the "Make an offer" banner with its receipt, showing a featured listing, and "Under $50". The home page never asks for the location; walk times appear only if it was already allowed.
- **Browse and search.** At 1024px and wider the results sit in a list column beside a sticky map (40%). On browse the category bar is the filter and works in place; search has chips drawn like the bar.
- **Receipts.** Space Mono on a white slip, dashed rules, a torn bottom edge, tilted a degree or two. The home page's offer and a conversation's deal (before a price is agreed and after) use the same `.receipt`.
- **Atticus.** The page uses the moving cat (`atticus-cat-live.svg`, `atticus-head-live.svg`: tail swish, blink, ear twitch); the still files stay for the generators, favicon and share card. On the hero he is a button: `petCat` puts his SVG inline so hover swishes his tail and a click makes him hop. The head is the logo; the whole cat sits on the hero map, beside the About intro and over every empty state and the not-found page. On the dark footer he gets a thin lit edge instead of a tile. The favicon puts his head on a white tile, since a dark head vanishes on a dark tab.
- **Skeletons, not spinners,** in the shape of the page, with `aria-busy` and hidden "Loading…" text. The edit and feature pages, which have no list to sketch, show a book turning a page.
- **Featured listings.** A seller "pays" on a receipt (`#/feature/:id`, nothing charged) for 1, 7 or 30 days. A pink Featured tag on cards and the listing page; the home banner shows one.
- **Small motions.** The save heart pops; the Sell and SEND OFFER folds open on hover (`--fold` is a registered `@property`); a first offer and featuring throw paper scraps (canvas-confetti 1.9.4, vendored in `public/js/vendor/`, own canvas, `useWorker: false`, because the CSP refuses its blob worker); the hero word turns over once; icon-only controls get tooltips (Escape hides them).

### Motion
Short entrance fades only. Under `prefers-reduced-motion: reduce`, animations and transitions drop to ~0, smooth scrolling turns off, skeletons stop pulsing, and Leaflet's zoom, fade and marker animations are switched off.

## Technical Tradeoffs

### Vanilla JS vs Framework
Chose vanilla JS over React/Vue because:
- No build step needed — deploy as-is
- No framework runtime to ship: the app's own JS is about 86 KB, unminified and served as written
- The app has ~10 pages with simple interactions — a framework adds complexity without proportional benefit
- Better portfolio signal: shows you can build without framework scaffolding

### Leaflet vs Google Maps
Switched from Google Maps to Leaflet + OpenStreetMap because:
- No API key required (the old Google key was hardcoded in source)
- Free with no usage limits
- The base map is now OpenFreeMap's vector tiles (free, no key) in the site's colours (`public/map-style.json`, from `map-style-gen.py`), drawn by MapLibre GL 5 inside Leaflet through MapLibre's Leaflet layer, so markers stay Leaflet. MapLibre loads only on map pages, pinned with Subresource Integrity; its CSP build runs a vendored worker. Without WebGL, OSM's raster tiles stand in
- Google Maps was weighed again in Dec 2026 and passed over: it needs a billing account and a key
- Shows breadth of mapping library experience (Google Maps on other projects)

### Hash Routing vs History API
Chose hash routing (`#/path`) because:
- Works with static file serving — no server-side catch-all needed
- No 404 issues on page refresh
- Simpler implementation, no build tools required

### MongoDB Atlas vs Render Postgres
Kept MongoDB (via Atlas free tier) instead of switching to Render Postgres because:
- Portfolio diversity: shows both MongoDB and Postgres experience (Noteworthy uses Postgres)
- Zero data migration needed — same schema, same queries
- Atlas free tier is genuinely free with 512MB storage

### Session Auth vs JWT
Kept session-based auth instead of switching to JWT because:
- Simpler implementation for a server-rendered-adjacent app
- No token refresh logic needed
- Express-session handles expiry and invalidation natively

## Security Improvements

| Issue                       | Before                        | After                           |
|-----------------------------|-------------------------------|---------------------------------|
| Session secret              | Hardcoded `'alextong'`        | `process.env.SESSION_SECRET`    |
| Google API key              | Hardcoded in EJS templates    | Eliminated (using Leaflet)      |
| Search injection            | Raw `new RegExp(userInput)`   | Escaped special chars           |
| Password in responses       | Included in user objects      | Stripped via destructuring      |
| DB connections               | New connection per request    | Connection pool (singleton)     |
| Listing ownership           | No server-side check          | `sellerId` verified on edit/delete |
| Sign-in guessing           | Unlimited tries               | Login, signup and demo share 30 tries per address per 15 minutes, then 429 (`lib/rateLimit.js`) |
| Session fixation            | Session id kept across sign-in | `session.regenerate()` on every sign-in |
| Password hashing            | Synchronous, blocks the server | Async `bcrypt.hash` / `bcrypt.compare` |
| Security headers            | None                          | CSP naming only unpkg, Google Fonts and OSM tiles (no inline script), HSTS, nosniff, frame denial, referrer policy (`lib/securityHeaders.js`) |
| CDN files                   | Leaflet from unpkg, unchecked | Pinned with Subresource Integrity hashes |

## API Endpoints

| Method   | Path                    | Auth | Description              |
|----------|-------------------------|------|--------------------------|
| `GET`    | `/api/health`           | No   | 200 once the server is up, no database call (Render's health check) |
| `GET`    | `/api/warm`             | No   | Opens the database connection and pings it; alextong.me calls it before a visitor clicks through |
| `GET`    | `/api/me`               | Yes  | Current user             |
| `POST`   | `/api/auth/login`       | No   | Log in                   |
| `POST`   | `/api/auth/signup`      | No   | Create account           |
| `POST`   | `/api/auth/demo`        | No   | Sign in to a private copy of the demo account |
| `POST`   | `/api/auth/logout`      | No   | Log out                  |
| `GET`    | `/api/listings`         | No   | All listings; with `?near=lat,lng` (and optional `within` meters, `limit`) the nearest first, each with its `distance` |
| `GET`    | `/api/listings/search`  | No   | Search by title; takes `?near` too, and `?featured=1` |
| `GET`    | `/api/listings/:id`     | No   | Single listing           |
| `POST`   | `/api/listings`         | Yes  | Create listing           |
| `PUT`    | `/api/listings/:id`     | Yes  | Update own listing       |
| `DELETE` | `/api/listings/:id`     | Yes  | Delete own listing       |
| `POST`   | `/api/listings/:id/feature` | Yes | Feature own listing for 1, 7 or 30 days (nothing charged) |
| `GET`    | `/api/profile`          | Yes  | User profile + data      |
| `POST`   | `/api/favorites/:id`    | Yes  | Add favorite             |
| `DELETE` | `/api/favorites/:id`    | Yes  | Remove favorite          |
| `GET`    | `/api/conversations`    | Yes  | Your conversations       |
| `GET`    | `/api/conversations/unread` | Yes | Unread count         |
| `POST`   | `/api/listings/:id/messages` | Yes | Message the seller  |
| `GET`    | `/api/conversations/:id` | Yes | One conversation (marks it read) |
| `POST`   | `/api/conversations/:id/messages` | Yes | Reply          |
| `POST`   | `/api/conversations/:id/offers` | Yes | Propose a price  |
| `POST`   | `/api/conversations/:id/offers/:offerId/accept` | Yes | Accept an offer |
| `POST`   | `/api/conversations/:id/offers/:offerId/decline` | Yes | Decline an offer |
| `POST`   | `/api/conversations/:id/payment` | Yes | Buyer picks a way to pay |

## Deployment

- **Provider**: Vercel (Hobby). `public/` is served from the CDN; `api/index.js` exports the Express app as one function, and `vercel.json` rewrites `/api/*` and `/uploads/*` to it and sets the security headers on the static files
- **Auto-deploy**: On push to `master` branch
- **Database**: MongoDB Atlas (free M0 cluster), holding the data, the sessions and visitors' photos. Vercel runs the function as several short-lived copies with read-only disks, so nothing can live in the server's memory or on its disk
- **Photo size**: Vercel refuses a request body over 4.5 MB, so the server takes photos up to 800 kB each and the browser shrinks larger ones first
- **Environment Variables** (Production only): `MONGODB_URI`, `SESSION_SECRET`, `DB_NAME`, `NODE_ENV=production`. Preview builds get none and run on the in-memory store
- **Render**: the old service stays up with `REDIRECT_TO` set, which sends every page request to the new address (`render.yaml`)
