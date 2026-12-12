# BarGain Revamp — Architecture & Design Decisions

## Overview

BarGain was rebuilt from a 2016 Express/EJS/MongoDB app into a modern single-page application while preserving the original concept: a geolocation-based buy/sell marketplace.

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

### Direction: stoop sale
The neon price stickers from a stoop sale (pink, yellow, green, blue) on a cool white, with deep grape ink for text. Chosen 2026-12-11 so BarGain no longer shares the orange, cream and ink of alextong.me. The live tokens are in `:root` at the top of `public/css/styles.css`.

### Typography
- **Bricolage Grotesque** (weight 400–800) for headings, the logo and prices; **Figtree** for text and controls. Replaced Anybody on 2026-12-11: stretching Anybody to 135–150% wide made the headlines look squashed. (Anybody itself had replaced Sora and Outfit earlier that day.)
- **Permanent Marker** only for prices, written on the price stickers.
- Small labels (categories) are sentence case, not tracked capitals.

### Colour tokens
| Token | Value | Usage |
|---|---|---|
| `--paper` | `#F7F5FC` | Page background |
| `--paper-dark` | `#EEEAF8` | Image wells, skeletons, nav hover |
| `--white` | `#FFFFFF` | Cards, inputs, the buy box |
| `--pink` | `#D4145A` | Primary button, prices, active states |
| `--pink-hover` | `#B00F4A` | Primary button hover, link hover |
| `--pink-soft` | `#FFE3EE` | First step-icon tile |
| `--yellow` | `#FFD23F` | Map price pills (the price stickers) |
| `--yellow-soft` | `#FFF5CC` | Second step-icon tile |
| `--green` | `#12A15E` | The hero badge dot |
| `--green-soft` | `#DDF5E8` | Third step-icon tile |
| `--blue` | `#2F6BF0` | The "you are here" dot |
| `--ink` | `#231942` | Text, focus ring, outline-button hover |
| `--ink-light` | `#43376A` | Secondary text, nav links |
| `--muted` | `#6E6789` | Labels, categories, hints |
| `--border` | `#E2DDF0` | 1px borders |
| `--border-light` | `#ECE9F6` | Dividers |

Pink passes 4.5:1 as text on both `--paper` and white, and white text passes on it.

### The four rules
1. **Each colour has a job.** Pink on the primary button, prices and active states (selected chip, active price pill, selected thumbnail); yellow on the map's price pills; blue only for "you are here"; the soft tints only behind the step icons. No colour washes behind text.
2. **One shadow, for things that float.** `--shadow-float: 0 10px 30px rgba(35,25,66,0.10), 0 1px 3px rgba(35,25,66,0.06)` on the toast, map popups, the sticky buy box, the open mobile menu and the corner links. Everything else is flat with a 1px border. Nothing lifts on hover.
3. **Hover only where there is a mouse, and always mirrored on focus.** Every hover effect sits in one `@media (hover: hover) and (pointer: fine)` block, and each has the same look on `:focus-visible`. Touch screens never get a stuck hover.
4. **One focus ring.** `:focus-visible { outline: 2px solid var(--ink); outline-offset: 2px; }`, ink so it shows on pink buttons and on the map. Form fields draw their own: pink border plus `0 0 0 3px rgba(212,20,90,0.22)`.

### Key patterns
- **Split map (browse and search).** At 1024px and wider the results sit in a list column with a sticky map on the right (40%); below that the map stacks above the list. A count heading and category chips sit over the grid.
- **Price pills.** Map markers are `L.divIcon`s with a 0×0 icon and a pill centred on the point by CSS. Pills are yellow, like price stickers. Hovering or focusing a card lights its pill pink; clicking a pill marks and scrolls to its card. Pills that would overlap merge into one ("$85 +3", the lowest price and how many more), worked out again on every zoom; clicking a merged pill zooms in until its pills come apart, without letting any leave the map. Below zoom 16 only; Enter and Space press a pill, since Leaflet 1.9's own Enter handling never reaches the click.
- **Map tiles in colour.** Plain OpenStreetMap tiles. They were greyed with a CSS filter until 2026-12-11; the yellow pills with an ink border stand out on the coloured map. CARTO's Positron tiles were the plan, but CARTO now returns "API key required" tiles without a key.
- **Listing page.** Large 4:3 gallery with thumbnails, beside a buy box that sticks only when the window is at least 800px tall (a sticky box taller than the window would hide its own bottom). The main photo is shown whole (`object-fit: contain`), as on eBay, so a tall shot keeps its top and bottom; the credit for the photo on screen sits under the thumbnails.
- **Sample photos.** Each sample listing has 3–5 photos of one real item, taken by its owner and shared on Flickr under CC BY, CC BY-SA or public domain terms: phone shots on floors, tables and driveways, as on a resale site, instead of the stock photos used before 2026-12-11. They are resized to 1000px and kept in `public/images/listings/`; `lib/listingPhotos.json` holds each photo's credit, which the listing page shows.
- **Skeletons, not spinners,** on browse, search, the listing page and the profile, with `aria-busy` and hidden "Loading…" text.
- **Photo dropzone** on the sell form: the real file input stays focusable; its label is the drop target.
- **Landing hero.** Two columns at 1024px and wider: the pitch on the left, a CSS-only map fragment (in OpenStreetMap's colours) with real demo listings floating over it on the right, sized in container query units so it scales down to phones. NYC street footage (`public/videos/nyc.mp4`, 854px wide, no audio, about 4 MB) plays behind the whole hero at 18% opacity (6% until 2026-12-11); it is left out of the page under reduced motion.

- **Price stickers.** Every price (cards, the hero cards, the listing page, offers, the agreed price) is written in marker on a round neon sticker, tilted, overlapping the photo's corner. Colour comes from a hash of the listing id, so neighbouring cards mix and a listing keeps its colour; offers are pink (yours) or yellow (theirs), an agreed price is green. The stickers use lighter neon tints (`--sticker-*`) so ink text passes contrast on all four.
- **Messages.** "Message [seller]" on the listing page starts a conversation; `#/messages` is the inbox (unread count in the navbar) and `#/messages/:id` the conversation, with a side panel to propose a price, accept it, and then pick a way to pay (Venmo, PayPal, Cash App, Apple Pay, card, cash at pickup; for show, nothing is charged). Every other account is a sample account, so it answers by itself (`lib/messages.js`): one reply to the first message, a seller takes 85% of the asking price or more, a buyer pays up to 95%, anything else gets a counter halfway between. The demo account starts with two buyer conversations. Conversations live in the visitor's sandbox and expire with it.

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
- OSM tiles need no styling: the yellow price pills stand out on them as they are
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
| `GET`    | `/api/listings/search`  | No   | Search by title; takes `?near` too |
| `GET`    | `/api/listings/:id`     | No   | Single listing           |
| `POST`   | `/api/listings`         | Yes  | Create listing           |
| `PUT`    | `/api/listings/:id`     | Yes  | Update own listing       |
| `DELETE` | `/api/listings/:id`     | Yes  | Delete own listing       |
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
