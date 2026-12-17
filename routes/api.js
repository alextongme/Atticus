const router = require('express').Router();
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { ObjectId } = require('mongodb');
const multer = require('multer');
const path = require('path');
const { getDB } = require('../lib/dbConnect');
const { ensureDemoData } = require('../lib/seed');
const { visibleListings, removeListingPhotos, expireSandboxes, cloneSeedUser } = require('../lib/sandbox');
const messages = require('../lib/messages');
const { toPoint, withLocation, approximatePoint } = require('../lib/geo');
const { rateLimit } = require('../lib/rateLimit');
const { dealsFor, statusOf, withStatus, forSale } = require('../lib/listingStatus');
const { CATEGORIES, CONDITIONS, REPORT_REASONS } = require('../lib/catalog');
const { ratingOf, reviewsOf, readNote } = require('../lib/reviews');
const { neighborhoodOf } = require('../lib/neighborhoods');

const SALT_ROUNDS = 10;

// --- File Upload ---
// Photos are kept in the database, in the `photos` collection, not on disk:
// on Vercel the disk is read-only and every copy of the app has its own.
// Multer holds each one in memory until the listing is checked and saved.
// Vercel turns away a request body over 4.5 MB, so five photos at the most
// must fit under it: the browser shrinks large photos before sending.
const MAX_IMAGES = 5;
const MAX_PHOTO_BYTES = 800 * 1024;
// About 240 MB of a free Atlas cluster's 512 MB. Sandboxes older than a day
// are deleted with their photos, which frees the space again.
const MAX_STORED_PHOTOS = 300;
const IMAGE_EXTENSIONS = /^\.(jpe?g|png|gif|webp)$/;
const IMAGE_TYPES = /^image\/(jpeg|png|gif|webp)$/;
const NOT_AN_IMAGE = 'Only image files are allowed';
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES },
  fileFilter: (req, file, cb) => {
    if (IMAGE_EXTENSIONS.test(path.extname(file.originalname).toLowerCase()) && IMAGE_TYPES.test(file.mimetype)) {
      cb(null, true);
    } else {
      const err = new Error(NOT_AN_IMAGE);
      err.rejectedUpload = true;
      cb(err);
    }
  },
});

// The name and type above are whatever the browser sent, so the file's first
// bytes have to be a JPEG, PNG, GIF or WebP too.
function looksLikeImage(bytes) {
  const startsWith = (signature, at = 0) => signature.every((byte, i) => bytes[at + i] === byte);
  const text = (from, to) => bytes.subarray(from, to).toString('latin1');
  return startsWith([0xff, 0xd8, 0xff])
    || startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    || text(0, 6) === 'GIF87a' || text(0, 6) === 'GIF89a'
    || (text(0, 4) === 'RIFF' && text(8, 12) === 'WEBP');
}

const allImages = files => (files || []).every(file => looksLikeImage(file.buffer));

const UPLOAD_ERRORS = {
  LIMIT_FILE_SIZE: 'Each photo must be 800 kB or smaller',
  LIMIT_FILE_COUNT: 'Up to 5 photos per listing',
  LIMIT_UNEXPECTED_FILE: 'Up to 5 photos per listing, sent as "images"',
};

// Run the upload, and answer 400 when a file is turned away (wrong type, not
// an image inside, too big, too many) instead of letting it fall through as a 500.
// Nothing is stored yet, so a refused upload leaves nothing behind.
function uploadImages(req, res, next) {
  upload.array('images', MAX_IMAGES)(req, res, (err) => {
    if (!err) {
      if (allImages(req.files)) return next();
      return res.status(400).json({ error: NOT_AN_IMAGE });
    }
    if (err.rejectedUpload) return res.status(400).json({ error: err.message });
    if (err instanceof multer.MulterError) {
      return res.status(400).json({ error: UPLOAD_ERRORS[err.code] || 'Upload rejected' });
    }
    res.status(500).json({ error: 'Upload failed' });
  });
}

// Store a listing's photos, one `photos` row each, and return their addresses.
async function savePhotos(db, files, sandbox) {
  const images = [];
  for (const file of files) {
    const { insertedId } = await db.collection('photos').insertOne({
      sandbox,
      type: file.mimetype,
      data: file.buffer,
      createdAt: new Date(),
    });
    images.push('/uploads/' + insertedId);
  }
  return images;
}

// --- Listing fields ---
const MAX_TITLE = 100;
const MAX_DESCRIPTION = 2000;

// A number from JSON, or from a form field (a string). NaN for anything else,
// an empty string included.
function toNumber(value) {
  if (typeof value === 'number') return value;
  if (typeof value === 'string' && value.trim() !== '') return Number(value);
  return NaN;
}

// A form sends an empty string for a field the visitor left blank.
function isBlank(value) {
  return value === undefined || value === null || value === '';
}

// Check the listing fields a request sent. Returns { error } for the first bad
// one, or { fields } holding only the fields that were sent, as clean values.
function readListingFields(body) {
  const fields = {};

  if (body.title !== undefined) {
    if (typeof body.title !== 'string' || !body.title.trim() || body.title.length > MAX_TITLE) {
      return { error: `Title must be 1 to ${MAX_TITLE} characters` };
    }
    fields.title = body.title.trim();
  }

  if (body.price !== undefined) {
    const price = toNumber(body.price);
    if (!Number.isFinite(price) || price < 0) {
      return { error: 'Price must be a number, 0 or more' };
    }
    fields.price = price;
  }

  if (!isBlank(body.quantity)) {
    const quantity = toNumber(body.quantity);
    if (!Number.isInteger(quantity) || quantity < 1) {
      return { error: 'Quantity must be a whole number, 1 or more' };
    }
    fields.quantity = quantity;
  }

  if (body.description !== undefined) {
    if (typeof body.description !== 'string' || body.description.length > MAX_DESCRIPTION) {
      return { error: `Description must be text, up to ${MAX_DESCRIPTION} characters` };
    }
    fields.description = body.description;
  }

  if (!isBlank(body.category)) {
    if (!CATEGORIES.includes(body.category)) return { error: 'Pick one of the categories' };
    fields.category = body.category;
  }

  if (!isBlank(body.condition)) {
    if (!CONDITIONS.includes(body.condition)) return { error: 'Pick one of the conditions' };
    fields.condition = body.condition;
  }

  if (!isBlank(body.latitude)) {
    const latitude = toNumber(body.latitude);
    if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
      return { error: 'Latitude must be between -90 and 90' };
    }
    fields.latitude = latitude;
  }

  if (!isBlank(body.longitude)) {
    const longitude = toNumber(body.longitude);
    if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
      return { error: 'Longitude must be between -180 and 180' };
    }
    fields.longitude = longitude;
  }

  return { fields };
}

// --- Nearby ---
// ?near=lat,lng lists the nearest listings first, each with its distance in
// meters, and leaves out any listing without a location. ?within (meters)
// and ?limit narrow it.
const NEAR_LIMIT = 20;
const NEAR_LIMIT_MAX = 100;

// Returns { error }, or { near } (undefined when ?near was not sent).
function readNear(query) {
  if (query.near === undefined) return {};
  const parts = typeof query.near === 'string' ? query.near.split(',') : [];
  const [latitude, longitude] = parts.map(toNumber);
  if (parts.length !== 2 || !(latitude >= -90 && latitude <= 90) || !(longitude >= -180 && longitude <= 180)) {
    return { error: 'near must be latitude,longitude' };
  }
  const near = { point: toPoint(latitude, longitude), limit: NEAR_LIMIT };
  if (query.within !== undefined) {
    const within = toNumber(query.within);
    if (!Number.isFinite(within) || within <= 0) return { error: 'within must be a distance in meters, above 0' };
    near.within = within;
  }
  if (query.limit !== undefined) {
    const limit = toNumber(query.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > NEAR_LIMIT_MAX) {
      return { error: `limit must be a whole number from 1 to ${NEAR_LIMIT_MAX}` };
    }
    near.limit = limit;
  }
  return { near };
}

// The listings a filter lets through: all of them, or with ?near the nearest
// first, found by MongoDB's 2dsphere index (lib/dbConnect.js creates it).
// Distances are to each listing's approximate point (see publicListing).
async function findListings(db, filter, near) {
  const listings = db.collection('listings');
  if (!near) return listings.find(filter).toArray();
  const geoNear = { near: near.point, key: 'approxLocation', distanceField: 'distance', spherical: true, query: filter };
  if (near.within) geoNear.maxDistance = near.within;
  const found = await listings.aggregate([{ $geoNear: geoNear }, { $limit: near.limit }]).toArray();
  return found.map(l => ({ ...l, distance: Math.round(l.distance) }));
}

// --- Search ---
// GET /listings/search: what is for sale, filtered, sorted and a page at a
// time. ?q matches the title or the description; ?category and ?condition
// take one key each; ?min and ?max bound the price (both included); ?near
// with ?within keeps to a distance; ?sort is nearest (needs ?near), newest,
// price-asc or price-desc; ?page counts from 1.
const PAGE_SIZE = 24;
const MAX_PAGE = 1000;
const MAX_QUERY = 100;
const SORTS = {
  newest: { createdAt: -1, _id: -1 },
  'price-asc': { price: 1, _id: 1 },
  'price-desc': { price: -1, _id: -1 },
};

// Returns { error }, or { search } with every parameter checked.
function readSearch(query) {
  // ?q=a&q=b arrives as a list and ?q[a]=b as an object: each must be one string.
  for (const name of ['q', 'category', 'condition', 'min', 'max', 'sort', 'page', 'featured']) {
    if (query[name] !== undefined && typeof query[name] !== 'string') {
      return { error: name === 'q' ? 'Send one search term' : `Send one ${name}` };
    }
  }
  const { near, error } = readNear(query);
  if (error) return { error };
  const search = { near, q: (query.q || '').trim(), page: 1 };
  if (search.q.length > MAX_QUERY) return { error: `Search for up to ${MAX_QUERY} characters` };

  if (!isBlank(query.category)) {
    if (!CATEGORIES.includes(query.category)) return { error: 'Pick one of the categories' };
    search.category = query.category;
  }
  if (!isBlank(query.condition)) {
    if (!CONDITIONS.includes(query.condition)) return { error: 'Pick one of the conditions' };
    search.condition = query.condition;
  }
  for (const name of ['min', 'max']) {
    if (isBlank(query[name])) continue;
    const price = toNumber(query[name]);
    if (!Number.isFinite(price) || price < 0) return { error: `${name} must be a price, 0 or more` };
    search[name] = price;
  }
  if (search.min !== undefined && search.max !== undefined && search.min > search.max) {
    return { error: 'min must not be above max' };
  }
  // ?featured=1: only listings a seller is paying to feature right now.
  if (!isBlank(query.featured)) {
    if (query.featured !== '1') return { error: 'featured must be 1' };
    search.featured = true;
  }

  search.sort = query.sort || (near ? 'nearest' : 'newest');
  if (search.sort === 'nearest' && !near) return { error: 'Sorting by nearest needs near' };
  if (search.sort !== 'nearest' && !SORTS[search.sort]) {
    return { error: 'sort must be nearest, newest, price-asc or price-desc' };
  }

  if (!isBlank(query.page)) {
    const page = toNumber(query.page);
    if (!Number.isInteger(page) || page < 1 || page > MAX_PAGE) {
      return { error: `page must be a whole number from 1 to ${MAX_PAGE}` };
    }
    search.page = page;
  }
  return { search };
}

// Add the search's own conditions to the listings a visitor may see.
function searchFilter(filter, search) {
  const narrowed = { ...filter };
  if (search.q) {
    const pattern = { $regex: search.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
    // `filter` may hold its own $or (the visitor's sandbox), so this one goes under $and.
    narrowed.$and = [{ $or: [{ title: pattern }, { description: pattern }] }];
  }
  if (search.category) narrowed.category = search.category;
  if (search.condition) narrowed.condition = search.condition;
  if (search.min !== undefined || search.max !== undefined) {
    narrowed.price = {};
    if (search.min !== undefined) narrowed.price.$gte = search.min;
    if (search.max !== undefined) narrowed.price.$lte = search.max;
  }
  if (search.featured) narrowed.featuredUntil = { $gt: new Date() };
  return narrowed;
}

// One page of the listings a filter lets through, and how many there are in all.
async function searchListings(db, filter, search) {
  const listings = db.collection('listings');
  const skip = (search.page - 1) * PAGE_SIZE;
  if (!search.near) {
    const [page, total] = await Promise.all([
      listings.find(filter).sort(SORTS[search.sort]).skip(skip).limit(PAGE_SIZE).toArray(),
      listings.countDocuments(filter),
    ]);
    return { listings: page, total };
  }
  const geoNear = { near: search.near.point, key: 'approxLocation', distanceField: 'distance', spherical: true, query: filter };
  if (search.near.within) geoNear.maxDistance = search.near.within;
  const sorted = search.sort === 'nearest' ? [] : [{ $sort: SORTS[search.sort] }];
  const [page, counted] = await Promise.all([
    listings.aggregate([{ $geoNear: geoNear }, ...sorted, { $skip: skip }, { $limit: PAGE_SIZE }]).toArray(),
    listings.aggregate([{ $geoNear: geoNear }, { $count: 'total' }]).toArray(),
  ]);
  return {
    listings: page.map(l => ({ ...l, distance: Math.round(l.distance) })),
    total: counted.length ? counted[0].total : 0,
  };
}

// --- What a listing shows ---
// A listing as `viewerId` (the signed-in visitor, if any) sees it.
// - A seller's email and phone stay on their account: buyers reach them
//   through messages. Listings stopped copying them on 2026-12-17; this also
//   hides them on any older row still holding them.
// - It names its New York neighbourhood (null outside lib/neighborhoods.js),
//   worked out from the exact point.
// - Only the seller sees the exact point. Anyone else gets the approximate
//   one, 40 to 150 m off (lib/geo.js), marked `approximate`, with a distance
//   rounded to 100 m. Distance searches run on the approximate point too
//   (findListings, searchListings), so no answer can find the real spot.
//   Neither GeoJSON copy leaves the server.
function publicListing({ email, tel, location, approxLocation, ...listing }, viewerId) {
  const shown = {
    ...listing,
    neighborhood: neighborhoodOf(listing.latitude, listing.longitude),
    featured: isFeatured(listing),
    approximate: false,
  };
  const own = viewerId && listing.sellerId === String(viewerId);
  if (own || typeof listing.latitude !== 'number' || typeof listing.longitude !== 'number') return shown;
  Object.assign(shown, approximatePoint({ ...listing, approxLocation }), { approximate: true });
  if (typeof listing.distance === 'number') shown.distance = Math.round(listing.distance / 100) * 100;
  return shown;
}

// A listing is featured while its paid time (`featuredUntil`) lasts.
const isFeatured = listing => listing.featuredUntil != null && new Date(listing.featuredUntil) > new Date();

// Listings as one visitor sees them: seller names, each one's status for this
// visitor (`deals` from dealsFor), and publicListing's rules.
async function listingsForVisitors(db, listings, session, deals = {}) {
  return withStatus(await messages.withSellerNames(db, listings), deals)
    .map(listing => publicListing(listing, session.userId));
}

// --- Auth Middleware ---
async function authenticate(req, res, next) {
  if (!req.session.userId) {
    return res.status(401).json({ error: 'Not authenticated' });
  }
  try {
    const db = await getDB();
    const user = await db.collection('users').findOne({ _id: new ObjectId(req.session.userId) });
    // A seed account (no sandbox) is never signed into directly.
    if (!user || !user.sandbox) return res.status(401).json({ error: 'User not found' });
    req.user = user;
    next();
  } catch (err) {
    res.status(500).json({ error: 'Server error' });
  }
}

// Start a session for a sandboxed user and return them without the hash. The
// session gets a new id first, so an id planted before sign-in is worthless.
async function signIn(req, user) {
  await new Promise((resolve, reject) => req.session.regenerate(err => (err ? reject(err) : resolve())));
  req.session.userId = String(user._id);
  req.session.sandbox = user.sandbox;
  req.session.clonedFrom = user.clonedFrom;
  req.session.hiddenListings = user.hiddenListings || [];
  const { password, ...safeUser } = user;
  return safeUser;
}

// =====================
//   HEALTH
// =====================

// Answers as soon as the server is up, with no database call: Render's health
// check uses it.
router.get('/health', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true });
});

// Opens the database connection (and builds the seed on an empty database),
// then pings it. alextong.me's /work card calls it before a visitor clicks
// through, so on Vercel both the function and its connection are ready.
router.get('/warm', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const db = await getDB();
    if (typeof db.command === 'function') await db.command({ ping: 1 });
    res.json({ ok: true });
  } catch (err) {
    res.status(503).json({ ok: false });
  }
});

// =====================
//   AUTH
// =====================

// Signing in, signing up and the demo button share one limit per address.
// Each demo click copies the demo account (about 14 rows) and every one of
// them hashes a password, so a script hammering them is held back.
const authLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  message: 'Too many sign-in attempts from your network. Wait a few minutes and try again.',
});

// Limits on writing, per address, so a script can't fill the database. Each
// is shared by the routes that do the same thing (both ways to send a
// message count together). Set well above what a person does by hand.
const MINUTE = 60 * 1000;
const listingLimit = rateLimit({
  windowMs: 60 * MINUTE, max: 20,
  message: 'You have posted a lot of listings this hour. Wait a while and try again.',
});
const messageLimit = rateLimit({
  windowMs: 15 * MINUTE, max: 60,
  message: 'You are sending messages very fast. Wait a few minutes and try again.',
});
const offerLimit = rateLimit({
  windowMs: 15 * MINUTE, max: 30,
  message: 'You are making offers very fast. Wait a few minutes and try again.',
});
const favoriteLimit = rateLimit({
  windowMs: 15 * MINUTE, max: 120,
  message: 'You are saving and unsaving very fast. Wait a few minutes and try again.',
});
// New photos on an edit add rows like a new listing does.
const photoLimit = rateLimit({
  windowMs: 60 * MINUTE, max: 40,
  message: 'You have changed photos a lot this hour. Wait a while and try again.',
});
const reportLimit = rateLimit({
  windowMs: 15 * MINUTE, max: 20,
  message: 'You have sent a lot of reports. Wait a few minutes and try again.',
});
const reviewLimit = rateLimit({
  windowMs: 15 * MINUTE, max: 30,
  message: 'You are rating very fast. Wait a few minutes and try again.',
});
const featureLimit = rateLimit({
  windowMs: 15 * MINUTE, max: 20,
  message: 'You are featuring listings very fast. Wait a few minutes and try again.',
});

// Featuring: a seller pays to tag a listing Featured and put it in the home
// page's banner for a while. This is a demo, so no card is asked for and
// nothing is charged; the plan sets only how long it lasts. Featuring again
// adds the days to whatever is left. Days: price in dollars.
const FEATURE_PLANS = { 1: 2, 7: 5, 30: 15 };
const DAY = 24 * 60 * MINUTE;

// A username or password has to be a non-empty string. Anything else (an
// object, a list) would reach the database query or the hash as it is.
function isText(value) {
  return typeof value === 'string' && value !== '';
}

// Account field lengths. bcrypt reads only a password's first 72 bytes, so
// a longer one would match on its start alone.
const USERNAME_MIN = 3;
const USERNAME_MAX = 30;
const PASSWORD_MIN = 8;
const PASSWORD_MAX_BYTES = 72;
const MAX_FULLNAME = 100;
const MAX_EMAIL = 254;
const MAX_TEL = 30;

// The first thing wrong with a signup, or null.
function signupError({ fullname, username, email, tel, password }) {
  if (!isText(username) || !isText(password)) return 'Username and password required';
  for (const value of [fullname, email, tel]) {
    if (value !== undefined && typeof value !== 'string') return 'Name, email and phone must be text';
  }
  if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) {
    return `Username must be ${USERNAME_MIN} to ${USERNAME_MAX} characters`;
  }
  if (password.length < PASSWORD_MIN || Buffer.byteLength(password) > PASSWORD_MAX_BYTES) {
    return `Password must be ${PASSWORD_MIN} to ${PASSWORD_MAX_BYTES} characters`;
  }
  if ((fullname || '').length > MAX_FULLNAME || (email || '').length > MAX_EMAIL || (tel || '').length > MAX_TEL) {
    return 'Name, email or phone is too long';
  }
  return null;
}

router.get('/me', authenticate, (req, res) => {
  const { password, ...user } = req.user;
  res.json(user);
});

router.post('/auth/login', authLimit, async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!isText(username) || !isText(password)) {
      return res.status(400).json({ error: 'Username and password required' });
    }
    // No account has a name or password this long: skip the lookup and the hash.
    if (username.length > USERNAME_MAX || Buffer.byteLength(password) > PASSWORD_MAX_BYTES) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    const db = await getDB();
    let user = await db.collection('users').findOne({ username });
    if (!user || !(await bcrypt.compare(password, user.password))) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    if (!user.sandbox) user = await cloneSeedUser(db, user);
    res.json(await signIn(req, user));
  } catch (err) {
    res.status(500).json({ error: 'Login failed' });
  }
});

router.post('/auth/signup', authLimit, async (req, res) => {
  try {
    const { fullname, username, email, tel, password } = req.body;
    const error = signupError(req.body);
    if (error) return res.status(400).json({ error });
    const db = await getDB();
    await expireSandboxes(db);
    const existing = await db.collection('users').findOne({ username });
    if (existing) {
      return res.status(409).json({ error: 'Username already taken' });
    }
    const result = await db.collection('users').insertOne({
      name: fullname,
      username,
      email,
      tel,
      password: await bcrypt.hash(password, SALT_ROUNDS),
      favoriteListings: [],
      sandbox: crypto.randomUUID(),
      createdAt: new Date(),
    });
    res.status(201).json({ _id: result.insertedId, username });
  } catch (err) {
    res.status(500).json({ error: 'Signup failed' });
  }
});

router.post('/auth/demo', authLimit, async (req, res) => {
  try {
    const db = await getDB();
    const user = await cloneSeedUser(db, await ensureDemoData(db));
    res.json(await signIn(req, user));
  } catch (err) {
    console.error('Demo login error:', err.message);
    res.status(500).json({ error: 'Demo login failed: ' + err.message });
  }
});

router.post('/auth/logout', (req, res) => {
  req.session.destroy(() => {
    res.status(204).end();
  });
});

// =====================
//   LISTINGS
// =====================

router.get('/listings', async (req, res) => {
  try {
    const { near, error } = readNear(req.query);
    if (error) return res.status(400).json({ error });
    const db = await getDB();
    const deals = await dealsFor(db, req.session);
    const listings = await findListings(db, forSale(visibleListings(req.session), deals), near);
    res.json(await listingsForVisitors(db, listings, req.session, deals));
  } catch (err) {
    res.status(500).json({ error: 'Could not fetch listings' });
  }
});

router.get('/listings/search', async (req, res) => {
  try {
    const { search, error } = readSearch(req.query);
    if (error) return res.status(400).json({ error });
    const db = await getDB();
    const deals = await dealsFor(db, req.session);
    const filter = searchFilter(forSale(visibleListings(req.session), deals), search);
    const { listings, total } = await searchListings(db, filter, search);
    res.json({
      listings: await listingsForVisitors(db, listings, req.session, deals),
      total,
      page: search.page,
      pageSize: PAGE_SIZE,
    });
  } catch (err) {
    res.status(500).json({ error: 'Search failed' });
  }
});

router.get('/listings/:id', async (req, res) => {
  try {
    const db = await getDB();
    const listing = await db.collection('listings').findOne({
      _id: new ObjectId(req.params.id),
      ...visibleListings(req.session),
    });
    if (!listing) return res.status(404).json({ error: 'Listing not found' });
    const [shown] = await listingsForVisitors(db, [listing], req.session, await dealsFor(db, req.session));
    const seller = ObjectId.isValid(listing.sellerId)
      && await db.collection('users').findOne({ _id: new ObjectId(listing.sellerId) });
    shown.sellerRating = seller ? await ratingOf(db, req.session, seller) : { average: null, count: 0 };
    res.json(shown);
  } catch (err) {
    res.status(400).json({ error: 'Invalid listing ID' });
  }
});

// Up to six other listings in the same category, still for sale, nearest to
// this one first (or newest, when it has no place).
const SIMILAR = 6;
router.get('/listings/:id/similar', async (req, res) => {
  try {
    let listingId;
    try { listingId = new ObjectId(req.params.id); } catch (err) {
      return res.status(400).json({ error: 'Invalid listing ID' });
    }
    const db = await getDB();
    const listing = await db.collection('listings').findOne({ _id: listingId, ...visibleListings(req.session) });
    if (!listing) return res.status(404).json({ error: 'Listing not found' });
    const deals = await dealsFor(db, req.session);
    const filter = { ...forSale(visibleListings(req.session), deals), category: listing.category };
    const listings = db.collection('listings');
    // One more than needed: the listing itself is among them.
    const found = listing.approxLocation
      ? await listings.aggregate([
        { $geoNear: { near: listing.approxLocation, key: 'approxLocation', distanceField: 'distance', spherical: true, query: filter } },
        { $limit: SIMILAR + 1 },
      ]).toArray()
      : await listings.find(filter).sort(SORTS.newest).limit(SIMILAR + 1).toArray();
    // The distance is from the listing, not from the visitor: leave it out.
    const others = found.filter(l => String(l._id) !== String(listing._id)).slice(0, SIMILAR)
      .map(({ distance, ...l }) => l);
    res.json(await listingsForVisitors(db, others, req.session, deals));
  } catch (err) {
    res.status(500).json({ error: 'Could not load similar listings' });
  }
});

// Report a listing. The report is kept, and the listing is gone for the
// visitor who sent it, everywhere, from then on.
const MAX_REPORT_NOTE = 500;
router.post('/listings/:id/report', reportLimit, authenticate, async (req, res) => {
  try {
    const { reason } = req.body;
    if (!REPORT_REASONS.includes(reason)) return res.status(400).json({ error: 'Pick a reason' });
    const note = readNote(req.body.note);
    if (note === null || note.length > MAX_REPORT_NOTE) {
      return res.status(400).json({ error: `Keep the note to ${MAX_REPORT_NOTE} characters` });
    }
    let listingId;
    try { listingId = new ObjectId(req.params.id); } catch (err) {
      return res.status(404).json({ error: 'Listing not found' });
    }
    const db = await getDB();
    const listing = await db.collection('listings').findOne({ _id: listingId, ...visibleListings(req.session) });
    if (!listing) return res.status(404).json({ error: 'Listing not found' });
    if (listing.sellerId === String(req.user._id)) return res.status(400).json({ error: 'This is your own listing' });
    const id = String(listing._id);
    await db.collection('reports').insertOne({
      listingId: id,
      listingTitle: listing.title,
      reporterId: String(req.user._id),
      reason,
      note,
      sandbox: req.user.sandbox,
      createdAt: new Date(),
    });
    await db.collection('users').updateOne({ _id: req.user._id }, { $addToSet: { hiddenListings: id } });
    req.session.hiddenListings = [...new Set([...(req.session.hiddenListings || []), id])];
    res.status(204).end();
  } catch (err) {
    res.status(500).json({ error: 'Could not send the report' });
  }
});

router.post('/listings', listingLimit, authenticate, uploadImages, async (req, res) => {
  let db;
  let images = [];
  try {
    let { fields, error } = readListingFields(req.body);
    if (!error && (fields.title === undefined || fields.price === undefined)) {
      error = 'Title and price required';
    }
    if (error) return res.status(400).json({ error });
    const files = req.files || [];
    db = await getDB();
    if (files.length && (await db.collection('photos').countDocuments({})) + files.length > MAX_STORED_PHOTOS) {
      return res.status(503).json({
        error: 'The demo has no room for more photos right now. Post without photos, or try again tomorrow.',
      });
    }
    images = await savePhotos(db, files, req.user.sandbox);
    const result = await db.collection('listings').insertOne(withLocation({
      sellerId: String(req.session.userId),
      username: req.user.username,
      title: fields.title,
      price: fields.price,
      quantity: fields.quantity === undefined ? 1 : fields.quantity,
      description: fields.description || '',
      category: fields.category || 'other',
      condition: fields.condition || null,
      latitude: fields.latitude === undefined ? null : fields.latitude,
      longitude: fields.longitude === undefined ? null : fields.longitude,
      images,
      favoriteUsers: [],
      createdAt: new Date(),
      sandbox: req.user.sandbox,
    }));
    res.status(201).json({ _id: result.insertedId });
  } catch (err) {
    // The photos were stored but the listing was not: take them out again.
    if (images.length) await removeListingPhotos(db, { images }).catch(() => {});
    res.status(500).json({ error: 'Could not create listing' });
  }
});

// The price a listing shows as "was" after this change, or null for none.
// A drop keeps the highest price before it, so two drops in a row still show
// the first price; a rise to that price or above clears it.
function priceDrop(listing, price) {
  const was = Math.max(Number(listing.previousPrice) || 0, Number(listing.price) || 0);
  return price < was ? was : null;
}

router.put('/listings/:id', authenticate, async (req, res) => {
  try {
    const { fields, error } = readListingFields(req.body);
    if (error) return res.status(400).json({ error });
    const changes = {};
    for (const name of ['title', 'price', 'quantity', 'description', 'category', 'condition']) {
      if (fields[name] !== undefined) changes[name] = fields[name];
    }
    // Moving the pin needs both halves of the point.
    if ((fields.latitude === undefined) !== (fields.longitude === undefined)) {
      return res.status(400).json({ error: 'Send latitude and longitude together' });
    }
    if (Object.keys(changes).length === 0 && fields.latitude === undefined) {
      return res.status(400).json({ error: 'Nothing to update' });
    }
    let listingId;
    try { listingId = new ObjectId(req.params.id); } catch (err) {
      return res.status(400).json({ error: 'Invalid listing ID' });
    }
    const db = await getDB();
    const mine = { _id: listingId, sellerId: String(req.session.userId), sandbox: req.user.sandbox };
    const listing = await db.collection('listings').findOne(mine);
    if (!listing) return res.status(404).json({ error: 'Listing not found or not yours' });
    if (changes.price !== undefined && changes.price !== listing.price) {
      const was = priceDrop(listing, changes.price);
      changes.previousPrice = was;
      if (was === null) changes.priceDroppedAt = null;
      else if (changes.price < listing.price) changes.priceDroppedAt = new Date();
    }
    if (fields.latitude !== undefined) {
      // A new spot gets a new approximate point too (lib/geo.js).
      const { location, approxLocation } = withLocation({ latitude: fields.latitude, longitude: fields.longitude });
      Object.assign(changes, { latitude: fields.latitude, longitude: fields.longitude, location, approxLocation });
    }
    await db.collection('listings').updateOne(mine, { $set: changes });
    const result = { ...listing, ...changes };
    res.json(publicListing({ ...result, status: statusOf(result, {}) }, req.session.userId));
  } catch (err) {
    res.status(500).json({ error: 'Could not update listing' });
  }
});

// --- Editing photos ---
// `order` lists the photos the listing keeps, in order: each an address it
// already has, or "new:N" for the Nth uploaded file. Every upload must be
// used, so nothing is stored that the listing will not show. Without `order`
// the uploads go after the photos it has.
function readPhotoOrder(order, current, uploads) {
  if (order === undefined) {
    return { order: [...current.map(src => ({ src })), ...Array.from({ length: uploads }, (_, i) => ({ upload: i }))] };
  }
  let list;
  try { list = JSON.parse(order); } catch (err) { list = null; }
  if (!Array.isArray(list) || list.some(item => typeof item !== 'string')) {
    return { error: 'order must be a list of photos' };
  }
  if (list.length > MAX_IMAGES) return { error: `Up to ${MAX_IMAGES} photos per listing` };
  if (new Set(list).size !== list.length) return { error: 'A photo can be in the order only once' };
  const picked = [];
  for (const item of list) {
    const match = /^new:(\d+)$/.exec(item);
    if (match) {
      const i = Number(match[1]);
      if (i >= uploads) return { error: 'The order names a photo that was not sent' };
      picked.push({ upload: i });
    } else if (current.includes(item)) {
      picked.push({ src: item });
    } else {
      return { error: 'The order names a photo this listing does not have' };
    }
  }
  if (picked.filter(p => p.upload !== undefined).length !== uploads) {
    return { error: 'Every photo sent must be in the order' };
  }
  return { order: picked };
}

router.put('/listings/:id/photos', photoLimit, authenticate, uploadImages, async (req, res) => {
  let db;
  let saved = [];
  try {
    let listingId;
    try { listingId = new ObjectId(req.params.id); } catch (err) {
      return res.status(400).json({ error: 'Invalid listing ID' });
    }
    db = await getDB();
    const mine = { _id: listingId, sellerId: String(req.session.userId), sandbox: req.user.sandbox };
    const listing = await db.collection('listings').findOne(mine);
    if (!listing) return res.status(404).json({ error: 'Listing not found or not yours' });
    const files = req.files || [];
    const current = listing.images || [];
    const { order, error } = readPhotoOrder(req.body.order, current, files.length);
    if (error) return res.status(400).json({ error });
    if (order.length > MAX_IMAGES) return res.status(400).json({ error: `Up to ${MAX_IMAGES} photos per listing` });
    if (files.length && (await db.collection('photos').countDocuments({})) + files.length > MAX_STORED_PHOTOS) {
      return res.status(503).json({ error: 'The demo has no room for more photos right now. Try again tomorrow.' });
    }
    saved = await savePhotos(db, files, req.user.sandbox);
    const images = order.map(p => (p.src !== undefined ? p.src : saved[p.upload]));
    const changes = { images };
    // A sample photo's credit moves with it; an uploaded one has none.
    if (Array.isArray(listing.photoCredits)) {
      changes.photoCredits = images.map(src => {
        const at = current.indexOf(src);
        return at >= 0 ? listing.photoCredits[at] || null : null;
      });
    }
    await db.collection('listings').updateOne(mine, { $set: changes });
    saved = [];
    await removeListingPhotos(db, { images: current.filter(src => !images.includes(src)) });
    const result = { ...listing, ...changes };
    res.json(publicListing({ ...result, status: statusOf(result, {}) }, req.session.userId));
  } catch (err) {
    if (saved.length) await removeListingPhotos(db, { images: saved }).catch(() => {});
    res.status(500).json({ error: 'Could not update photos' });
  }
});

// The seller marks their listing sold, or puts it back on sale (a buyer who
// never came, a sale that fell through).
router.put('/listings/:id/status', authenticate, async (req, res) => {
  try {
    const { status } = req.body;
    if (status !== 'sold' && status !== 'available') {
      return res.status(400).json({ error: 'Status must be sold or available' });
    }
    const db = await getDB();
    const result = await db.collection('listings').findOneAndUpdate(
      { _id: new ObjectId(req.params.id), sellerId: String(req.session.userId), sandbox: req.user.sandbox },
      { $set: { status } },
      { returnDocument: 'after' }
    );
    if (!result) return res.status(404).json({ error: 'Listing not found or not yours' });
    res.json(publicListing({ ...result, status: statusOf(result, {}) }, req.session.userId));
  } catch (err) {
    res.status(400).json({ error: 'Invalid listing ID' });
  }
});

router.post('/listings/:id/feature', featureLimit, authenticate, async (req, res) => {
  const days = Number(req.body && req.body.days);
  if (!Object.hasOwn(FEATURE_PLANS, days)) return res.status(400).json({ error: 'Pick 1, 7 or 30 days' });
  try {
    const db = await getDB();
    const own = { _id: new ObjectId(req.params.id), sellerId: String(req.session.userId), sandbox: req.user.sandbox };
    const listing = await db.collection('listings').findOne(own);
    if (!listing) return res.status(404).json({ error: 'Listing not found or not yours' });
    if (statusOf(listing, {}) === 'sold') return res.status(400).json({ error: 'A sold listing cannot be featured' });
    const from = Math.max(Date.now(), isFeatured(listing) ? new Date(listing.featuredUntil).getTime() : 0);
    const result = await db.collection('listings').findOneAndUpdate(
      own,
      { $set: { featuredUntil: new Date(from + days * DAY) } },
      { returnDocument: 'after' }
    );
    res.json({
      listing: publicListing({ ...result, status: statusOf(result, {}) }, req.session.userId),
      days,
      price: FEATURE_PLANS[days],
      charged: 0,
    });
  } catch (err) {
    res.status(400).json({ error: 'Invalid listing ID' });
  }
});

router.delete('/listings/:id', authenticate, async (req, res) => {
  try {
    const db = await getDB();
    const listing = await db.collection('listings').findOne({
      _id: new ObjectId(req.params.id),
      sellerId: String(req.session.userId),
      sandbox: req.user.sandbox,
    });
    if (!listing) {
      return res.status(404).json({ error: 'Listing not found or not yours' });
    }
    await db.collection('listings').deleteOne({ _id: listing._id });
    // Its photos go with it: sandbox expiry only finds the photos of listings that still exist.
    await removeListingPhotos(db, listing);
    res.status(204).end();
  } catch (err) {
    res.status(400).json({ error: 'Invalid listing ID' });
  }
});

// =====================
//   PROFILE & FAVORITES
// =====================

router.get('/profile', authenticate, async (req, res) => {
  try {
    const db = await getDB();
    const listings = await db.collection('listings')
      .find({ sellerId: String(req.session.userId), sandbox: req.user.sandbox }).toArray();

    const favIds = (req.user.favoriteListings || []).map(id => {
      try { return new ObjectId(id); } catch (e) { return null; }
    }).filter(Boolean);

    const favorites = favIds.length
      ? await db.collection('listings').find({ _id: { $in: favIds }, ...visibleListings(req.session) }).toArray()
      : [];

    const { password, ...user } = req.user;
    res.json({
      user,
      listings: withStatus(listings, {}).map(l => publicListing(l, req.session.userId)),
      favorites: await listingsForVisitors(db, favorites, req.session, await dealsFor(db, req.session)),
    });
  } catch (err) {
    res.status(500).json({ error: 'Could not load profile' });
  }
});

router.post('/favorites/:id', favoriteLimit, authenticate, async (req, res) => {
  try {
    const db = await getDB();
    const listing = await db.collection('listings').findOne({
      _id: new ObjectId(req.params.id),
      ...visibleListings(req.session),
    });
    if (!listing) return res.status(404).json({ error: 'Listing not found' });
    await db.collection('users').updateOne(
      { _id: new ObjectId(req.session.userId) },
      { $addToSet: { favoriteListings: req.params.id } }
    );
    // Only a listing in the visitor's own sandbox records who is watching it;
    // seed listings stay as they are for everyone else.
    await db.collection('listings').updateOne(
      { _id: listing._id, sandbox: req.user.sandbox },
      { $addToSet: { favoriteUsers: req.user.username } }
    );
    res.status(204).end();
  } catch (err) {
    res.status(400).json({ error: 'Could not add favorite' });
  }
});

router.delete('/favorites/:id', favoriteLimit, authenticate, async (req, res) => {
  try {
    const listingId = new ObjectId(req.params.id); // throws on a malformed id, before any write
    const db = await getDB();
    await db.collection('users').updateOne(
      { _id: new ObjectId(req.session.userId) },
      { $pull: { favoriteListings: req.params.id } }
    );
    await db.collection('listings').updateOne(
      { _id: listingId, sandbox: req.user.sandbox },
      { $pull: { favoriteUsers: req.user.username } }
    );
    res.status(204).end();
  } catch (err) {
    res.status(400).json({ error: 'Could not remove favorite' });
  }
});

// =====================
//   MESSAGES
// =====================

router.get('/conversations', authenticate, async (req, res) => {
  try {
    const db = await getDB();
    res.json(await messages.conversationList(db, req.user));
  } catch (err) {
    res.status(500).json({ error: 'Could not load messages' });
  }
});

router.get('/conversations/unread', authenticate, async (req, res) => {
  try {
    const db = await getDB();
    const list = await messages.conversationList(db, req.user);
    res.json({ count: list.filter(c => c.unread).length });
  } catch (err) {
    res.status(500).json({ error: 'Could not load messages' });
  }
});

// Message a listing's seller. Starts the conversation the first time.
router.post('/listings/:id/messages', messageLimit, authenticate, async (req, res) => {
  try {
    const body = messages.readBody(req.body.body);
    if (!body) return res.status(400).json({ error: 'Write a message, up to 1000 characters' });
    const db = await getDB();
    let listing;
    try {
      listing = await db.collection('listings').findOne({
        _id: new ObjectId(req.params.id),
        ...visibleListings(req.session),
      });
    } catch (err) { listing = null; }
    if (!listing) return res.status(404).json({ error: 'Listing not found' });
    const me = String(req.user._id);
    if (listing.sellerId === me) return res.status(400).json({ error: 'This is your own listing' });
    // A sold listing takes no new conversations; one already open goes on.
    if (statusOf(listing, await dealsFor(db, req.session)) === 'sold') {
      const open = await db.collection('conversations')
        .findOne({ listingId: String(listing._id), buyerId: me, sandbox: req.user.sandbox });
      if (!open) return res.status(409).json({ error: 'This listing has sold' });
    }
    const conv = await messages.conversationFor(db, req.user, listing);
    await messages.sendText(db, conv, me, body);
    res.status(201).json(await messages.threadView(db, conv, me));
  } catch (err) {
    res.status(500).json({ error: 'Could not send message' });
  }
});

// Make an offer straight from a listing: starts the conversation with the
// offer in it (or adds it to the one already open), and the seller answers.
router.post('/listings/:id/offers', offerLimit, authenticate, async (req, res) => {
  try {
    const amount = messages.readAmount(req.body.amount);
    if (amount === null) return res.status(400).json({ error: 'Offer a price above $0' });
    const db = await getDB();
    let listing;
    try {
      listing = await db.collection('listings').findOne({
        _id: new ObjectId(req.params.id),
        ...visibleListings(req.session),
      });
    } catch (err) { listing = null; }
    if (!listing) return res.status(404).json({ error: 'Listing not found' });
    const me = String(req.user._id);
    if (listing.sellerId === me) return res.status(400).json({ error: 'This is your own listing' });
    if (statusOf(listing, await dealsFor(db, req.session)) === 'sold') {
      return res.status(409).json({ error: 'This listing has sold' });
    }
    const conv = await messages.conversationFor(db, req.user, listing);
    const result = await messages.makeOffer(db, conv, me, amount);
    if (result.error) return res.status(result.status || 400).json({ error: result.error });
    res.status(201).json(await messages.threadView(db, conv, me));
  } catch (err) {
    res.status(500).json({ error: 'Could not send offer' });
  }
});

// Every route below works on one of the visitor's own conversations.
async function loadConversation(req, res, next) {
  try {
    const db = await getDB();
    req.conv = await messages.findConversation(db, req.user, req.params.id);
    if (!req.conv) return res.status(404).json({ error: 'Conversation not found' });
    req.db = db;
    req.me = String(req.user._id);
    next();
  } catch (err) {
    res.status(500).json({ error: 'Could not load conversation' });
  }
}

// Run one action, then answer with the whole thread as it now stands.
function threadAction(action) {
  return async (req, res) => {
    try {
      const result = (await action(req)) || {};
      if (result.error) return res.status(result.status || 400).json({ error: result.error });
      res.json(await messages.threadView(req.db, req.conv, req.me));
    } catch (err) {
      res.status(500).json({ error: 'Something went wrong' });
    }
  };
}

router.get('/conversations/:id', authenticate, loadConversation, threadAction(() => {}));

router.post('/conversations/:id/messages', messageLimit, authenticate, loadConversation, threadAction(async req => {
  const body = messages.readBody(req.body.body);
  if (!body) return { error: 'Write a message, up to 1000 characters' };
  await messages.sendText(req.db, req.conv, req.me, body);
}));

router.post('/conversations/:id/offers', offerLimit, authenticate, loadConversation, threadAction(async req => {
  const amount = messages.readAmount(req.body.amount);
  if (amount === null) return { error: 'Offer a price above $0' };
  return messages.makeOffer(req.db, req.conv, req.me, amount);
}));

router.post('/conversations/:id/offers/:offerId/accept', authenticate, loadConversation,
  threadAction(req => messages.answerOffer(req.db, req.conv, req.me, req.params.offerId, true)));

router.post('/conversations/:id/offers/:offerId/decline', authenticate, loadConversation,
  threadAction(req => messages.answerOffer(req.db, req.conv, req.me, req.params.offerId, false)));

router.post('/conversations/:id/payment', authenticate, loadConversation,
  threadAction(req => messages.choosePayment(req.db, req.conv, req.me, req.body.method)));

router.post('/conversations/:id/pickup', messageLimit, authenticate, loadConversation,
  threadAction(req => messages.proposePickup(req.db, req.conv, req.me, req.body)));

router.post('/conversations/:id/pickup/confirm', authenticate, loadConversation,
  threadAction(req => messages.confirmPickup(req.db, req.conv, req.me)));

router.post('/conversations/:id/review', reviewLimit, authenticate, loadConversation,
  threadAction(req => messages.rate(req.db, req.conv, req.me, req.body)));

// =====================
//   SELLER PAGES
// =====================

// A person's public page: name, member since, what they have for sale, how
// many things they have sold, and their ratings. Anyone can open a sample
// account's page; a visitor's own account is seen only by that visitor.
router.get('/users/:username', async (req, res) => {
  try {
    const { username } = req.params;
    if (!isText(username) || username.length > USERNAME_MAX + 7) return res.status(404).json({ error: 'Not found' });
    const db = await getDB();
    const where = req.session.sandbox ? { $or: [{ sandbox: null }, { sandbox: req.session.sandbox }] } : { sandbox: null };
    let user = await db.collection('users').findOne({ username, ...where });
    // The seed account this visitor has a copy of: show them their copy.
    if (user && req.session.clonedFrom && String(user._id) === req.session.clonedFrom) {
      user = await db.collection('users').findOne({ _id: new ObjectId(req.session.userId) });
    }
    if (!user) return res.status(404).json({ error: 'Not found' });
    const sellerId = String(user._id);
    const deals = await dealsFor(db, req.session);
    const theirs = await db.collection('listings')
      .find({ sellerId, ...visibleListings(req.session) }).sort(SORTS.newest).toArray();
    const shown = await listingsForVisitors(db, theirs, req.session, deals);
    const ratings = await reviewsOf(db, req.session, user);
    res.json({
      username: user.username,
      name: user.name || user.username,
      memberSince: user.memberSince || user.createdAt || null,
      own: sellerId === String(req.session.userId),
      itemsSold: (Number(user.pastSales) || 0) + shown.filter(l => l.status === 'sold').length,
      listings: shown.filter(l => l.status !== 'sold'),
      rating: { average: ratings.average, count: ratings.count },
      reviews: ratings.reviews,
    });
  } catch (err) {
    res.status(500).json({ error: 'Could not load this page' });
  }
});

// Any other /api path, whatever the method: a JSON 404, not the home page.
router.use((req, res) => {
  res.status(404).json({ error: 'Not found' });
});

module.exports = router;
