// HTTP tests for the /api routes. The app runs on an ephemeral port against
// the in-memory store, or a real MongoDB when TEST_MONGODB_URI is set (see
// testStore.js).
const { openStore, closeStore } = require('./testStore');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ObjectId } = require('mongodb');
const app = require('../server');
const { getDB } = require('../lib/dbConnect');

let server;
let base;

before(async () => {
  await openStore();
  server = app.listen(0);
  await new Promise(resolve => server.once('listening', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  server.closeAllConnections();
  await closeStore();
});

// A small client that keeps the session cookie between calls, like a browser.
// Each client is a visitor at its own address, as the host's proxy reports it
// in X-Forwarded-For, so the sign-in rate limit counts them apart.
let clientCount = 0;
function client() {
  let cookie = '';
  const n = ++clientCount;
  const address = `10.0.${Math.floor(n / 256)}.${n % 256}`;
  async function request(method, path, body) {
    const headers = { 'x-forwarded-for': address };
    if (cookie) headers.cookie = cookie;
    const isForm = body instanceof FormData;
    if (body !== undefined && !isForm) headers['content-type'] = 'application/json';
    const res = await fetch(base + path, {
      method,
      headers,
      body: body === undefined || isForm ? body : JSON.stringify(body),
    });
    const setCookie = res.headers.get('set-cookie');
    if (setCookie) cookie = setCookie.split(';')[0];
    const text = await res.text();
    const isJson = (res.headers.get('content-type') || '').includes('application/json');
    return { status: res.status, headers: res.headers, body: isJson ? JSON.parse(text) : text };
  }
  request.cookie = () => cookie;
  return request;
}

let userCount = 0;

// Sign up a new user and log in. Returns the logged-in client and the username.
async function signedInUser() {
  const username = `user${++userCount}`;
  const request = client();
  const credentials = { username, password: 'correct horse' };
  await request('POST', '/api/auth/signup', { ...credentials, email: `${username}@example.com` });
  const login = await request('POST', '/api/auth/login', credentials);
  assert.equal(login.status, 200);
  return { request, username };
}

async function createListing(request, fields = {}) {
  const res = await request('POST', '/api/listings', { title: 'Road bike', price: '250', ...fields });
  assert.equal(res.status, 201);
  return res.body._id;
}

// The first bytes of a PNG file, enough to pass as one.
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);

// --- Listings: public reads ---

test('GET /api/listings includes the seeded demo listings', async () => {
  const { status, body } = await client()('GET', '/api/listings');

  assert.equal(status, 200);
  assert.equal(body.filter(l => l.username === 'demo').length, 3);
});

test('search matches titles case-insensitively', async () => {
  const { body } = await client()('GET', '/api/listings/search?q=macbook');

  assert.equal(body.listings.length, 1);
  assert.equal(body.total, 1);
  assert.match(body.listings[0].title, /MacBook/);
});

test('search treats regex characters in the query as plain text', async () => {
  const request = client();

  // Unescaped, ".*" would match every title.
  const wildcard = await request('GET', '/api/listings/search?q=' + encodeURIComponent('.*'));
  assert.deepEqual(wildcard.body.listings, []);
  assert.equal(wildcard.body.total, 0);

  const literal = await request('GET', '/api/listings/search?q=' + encodeURIComponent('(Set of 2)'));
  assert.equal(literal.body.listings.length, 1);
});

// The demo account's plush sits at 40.7128,-74.006, apart from every other listing.
const PLUSH = '40.7128,-74.006';

test('?near lists the nearest listings first, each with its distance', async () => {
  const request = client();

  const all = await request('GET', '/api/listings');
  const near = await request('GET', `/api/listings?near=${PLUSH}&limit=100`);
  assert.equal(near.status, 200);
  assert.equal(near.body.length, all.body.length);
  assert.equal(near.body[0].title, 'Korilakkuma Plush Collectible');
  // Measured to its approximate point, 40 to 150 m from the real one.
  assert.ok(near.body[0].distance <= 200);
  const distances = near.body.map(l => l.distance);
  assert.deepEqual(distances, [...distances].sort((a, b) => a - b));

  const three = await request('GET', `/api/listings?near=${PLUSH}&limit=3`);
  assert.deepEqual(three.body.map(l => l._id), near.body.slice(0, 3).map(l => l._id));
  assert.equal((await request('GET', `/api/listings?near=${PLUSH}`)).body.length, 20);

  const within = await request('GET', `/api/listings?near=${PLUSH}&within=3000&limit=100`);
  assert.ok(within.body.length > 0 && within.body.length < near.body.length);
  assert.ok(within.body.every(l => l.distance <= 3000));
});

test('?near keeps to the visitor\'s sandbox and leaves out a listing with no location', async () => {
  const { request } = await signedInUser();
  await createListing(request, { title: 'Null Island lamp', latitude: 0, longitude: 0 });
  await createListing(request, { title: 'Lamp with no place' });

  const mine = await request('GET', '/api/listings?near=0,0&limit=100');
  assert.equal(mine.body[0].title, 'Null Island lamp');
  assert.ok(!mine.body.some(l => l.title === 'Lamp with no place'));
  assert.ok((await request('GET', '/api/listings')).body.some(l => l.title === 'Lamp with no place'));

  const theirs = await client()('GET', '/api/listings?near=0,0&limit=100');
  assert.ok(!theirs.body.some(l => l.title === 'Null Island lamp'));
});

test('search takes ?near too, nearest first unless another sort is asked for', async () => {
  const { body } = await client()('GET', `/api/listings/search?q=a&near=${PLUSH}`);

  assert.ok(body.listings.every(l => /a/i.test(l.title + l.description)));
  assert.equal(body.listings[0].title, 'Korilakkuma Plush Collectible');
  const distances = body.listings.map(l => l.distance);
  assert.deepEqual(distances, [...distances].sort((a, b) => a - b));

  const cheap = (await client()('GET', `/api/listings/search?near=${PLUSH}&within=3000&sort=price-asc`)).body;
  const prices = cheap.listings.map(l => l.price);
  assert.ok(prices.length > 0 && cheap.listings.every(l => l.distance <= 3000));
  assert.deepEqual(prices, [...prices].sort((a, b) => a - b));
  assert.equal(cheap.total, cheap.listings.length);
});

test('a bad ?near, ?within or ?limit is refused', async () => {
  const request = client();

  for (const query of ['near=', 'near=abc', 'near=40.7', 'near=1,2,3', 'near=91,0', 'near=0,181',
    'near=1,2&near=3,4', `near=${PLUSH}&within=0`, `near=${PLUSH}&within=far`,
    `near=${PLUSH}&limit=0`, `near=${PLUSH}&limit=2.5`, `near=${PLUSH}&limit=101`]) {
    assert.equal((await request('GET', '/api/listings?' + query)).status, 400, query);
  }
  assert.equal((await request('GET', '/api/listings/search?q=a&near=abc')).status, 400);
});

// --- Search: filters, sorts and pages ---

const searchFor = async query => (await client()('GET', '/api/listings/search?' + query)).body;

test('every listing answer names its neighbourhood, or null without one', async () => {
  const { listings } = await searchFor('q=chesterfield');
  assert.equal(listings[0].neighborhood, 'Williamsburg');

  const { request } = await signedInUser();
  const nowhere = await createListing(request, { title: 'Lamp with no place' });
  const boston = await createListing(request, { title: 'Boston lamp', latitude: 42.36, longitude: -71.06 });
  assert.equal((await request('GET', `/api/listings/${nowhere}`)).body.neighborhood, null);
  assert.equal((await request('GET', `/api/listings/${boston}`)).body.neighborhood, null);
  const mine = (await request('GET', '/api/profile')).body.listings;
  assert.ok(mine.every(l => 'neighborhood' in l));
});

test('only the seller sees a listing\'s exact point; others get one 40 to 150 m off, the same each time', async () => {
  const { distanceMeters } = require('../lib/geo');
  const seller = await signedInUser();
  const id = await createListing(seller.request, { title: 'Exact lamp', latitude: 40.7465, longitude: -74.0014 });
  const exact = [-74.0014, 40.7465];

  const own = (await seller.request('GET', `/api/listings/${id}`)).body;
  assert.deepEqual([own.longitude, own.latitude], exact);
  assert.equal(own.approximate, false);
  assert.equal(own.location, undefined);

  // A seed listing, as an anonymous visitor sees it, twice.
  const stored = await (await getDB()).collection('listings').findOne({ title: 'Brown Leather Chesterfield Sofa, 4-Seater', sandbox: null });
  const seen = [];
  for (let i = 0; i < 2; i++) {
    const { listings } = await searchFor('q=chesterfield');
    seen.push(listings[0]);
  }
  assert.equal(seen[0].approximate, true);
  assert.equal(seen[0].location, undefined);
  assert.deepEqual([seen[0].latitude, seen[0].longitude], [seen[1].latitude, seen[1].longitude]);
  const off = distanceMeters([stored.longitude, stored.latitude], [seen[0].longitude, seen[0].latitude]);
  assert.ok(off >= 39 && off <= 151, `moved ${off} m`);
  assert.equal(seen[0].neighborhood, 'Williamsburg');

  // Distances to other people's listings come rounded to 100 m.
  const near = await searchFor(`near=${PLUSH}&within=5000`);
  assert.ok(near.listings.every(l => l.distance % 100 === 0));

  // A distance search runs on the approximate point, so it can't be used to
  // close in on the exact one: 30 m round the real spot finds nothing.
  const sofa = l => l.title === stored.title;
  const atExact = await searchFor(`near=${stored.latitude},${stored.longitude}&within=30`);
  assert.ok(!atExact.listings.some(sofa));
  const atShown = await searchFor(`near=${seen[0].latitude},${seen[0].longitude}&within=30`);
  assert.ok(atShown.listings.some(sofa));
});

test('each saved listing gets its own random move, so the exact point does not give it away', () => {
  const { withLocation, distanceMeters } = require('../lib/geo');
  const at = { latitude: 40.7465, longitude: -74.0014 };
  const [a, b] = [withLocation(at), withLocation(at)];
  assert.notDeepEqual(a.approxLocation.coordinates, b.approxLocation.coordinates);
  for (const { approxLocation } of [a, b]) {
    const off = distanceMeters([at.longitude, at.latitude], approxLocation.coordinates);
    assert.ok(off >= 39 && off <= 151, `moved ${off} m`);
  }
});

test('search matches the description as well as the title', async () => {
  // "Knopf" is only in the 1966 cookbook's description.
  const { listings } = await searchFor('q=knopf');
  assert.deepEqual(listings.map(l => l.title), ['Feasts for All Seasons (1966 Cookbook)']);
});

test('search filters by category, condition and price, the bounds included', async () => {
  const electronics = await searchFor('category=electronics');
  assert.ok(electronics.total > 1);
  assert.ok(electronics.listings.every(l => l.category === 'electronics'));

  const fair = await searchFor('condition=fair');
  assert.ok(fair.total > 0 && fair.listings.every(l => l.condition === 'fair'));

  // The plush is $28: a bound at its price keeps it.
  const band = await searchFor('min=28&max=50');
  assert.ok(band.listings.some(l => l.price === 28));
  assert.ok(band.listings.every(l => l.price >= 28 && l.price <= 50));

  const all = await searchFor('');
  const under50 = (await client()('GET', '/api/listings')).body.filter(l => l.price <= 50).length;
  assert.equal((await searchFor('max=50')).total, under50);
  assert.ok(all.total > band.total);
});

test('search sorts newest first by default, or by price either way', async () => {
  const newest = (await searchFor('')).listings.map(l => Date.parse(l.createdAt));
  assert.deepEqual(newest, [...newest].sort((a, b) => b - a));

  const up = (await searchFor('sort=price-asc')).listings.map(l => l.price);
  assert.deepEqual(up, [...up].sort((a, b) => a - b));
  const down = (await searchFor('sort=price-desc')).listings.map(l => l.price);
  assert.deepEqual(down, [...down].sort((a, b) => b - a));
});

test('search answers a page of 24 at a time, with the total', async () => {
  const first = await searchFor('sort=price-asc');
  const second = await searchFor('sort=price-asc&page=2');
  assert.equal(first.pageSize, 24);
  assert.equal(first.page, 1);
  assert.equal(first.listings.length, Math.min(24, first.total));
  assert.equal(second.listings.length, first.total - first.listings.length);

  const ids = first.listings.concat(second.listings).map(l => l._id);
  assert.equal(new Set(ids).size, first.total);
  assert.deepEqual((await searchFor('page=50')).listings, []);
});

test('a bad search parameter is refused', async () => {
  const request = client();
  for (const query of ['category=furniture', 'condition=mint', 'min=-1', 'max=abc', 'min=50&max=10',
    'sort=nearest', 'sort=cheapest', 'page=0', 'page=1.5', 'page=1001', 'category=home&category=baby',
    'q=' + 'x'.repeat(101)]) {
    assert.equal((await request('GET', '/api/listings/search?' + query)).status, 400, query);
  }
});

test('GET /api/listings/:id returns 404 for an unknown id and 400 for a malformed one', async () => {
  const request = client();

  assert.equal((await request('GET', `/api/listings/${new ObjectId()}`)).status, 404);
  assert.equal((await request('GET', '/api/listings/not-an-id')).status, 400);
});

// --- Seller contact stays private ---

test('no listing answer carries a seller\'s email or phone', async () => {
  const seller = await signedInUser();
  const id = await createListing(seller.request, { title: 'Private lamp' });
  const stored = await (await getDB()).collection('listings').findOne({ _id: new ObjectId(id) });
  assert.equal(stored.email, undefined);
  assert.equal(stored.tel, undefined);

  // A row from before the change still has them; they must not leave the server.
  const db = await getDB();
  await db.collection('listings').updateOne({ _id: new ObjectId(id) }, { $set: { email: 'old@example.com', tel: '555-0199' } });
  await seller.request('POST', `/api/favorites/${id}`);

  const leaks = l => l.email !== undefined || l.tel !== undefined;
  const answers = [
    (await client()('GET', '/api/listings')).body,
    (await client()('GET', '/api/listings/search?q=a')).body.listings,
    (await seller.request('GET', '/api/listings')).body,
    [(await seller.request('GET', `/api/listings/${id}`)).body],
    [(await seller.request('PUT', `/api/listings/${id}`, { price: 30 })).body],
    (await seller.request('GET', '/api/profile')).body.listings,
    (await seller.request('GET', '/api/profile')).body.favorites,
  ];
  for (const listings of answers) {
    assert.ok(listings.length > 0);
    assert.ok(!listings.some(leaks), JSON.stringify(listings.find(leaks)));
  }
  assert.ok(answers[2].some(l => l._id === id));
});

// --- Auth ---

test('signup requires a username and a password, and rejects a taken username', async () => {
  const request = client();
  const body = { username: 'taken', password: 'correct horse' };

  assert.equal((await request('POST', '/api/auth/signup', { username: 'nopass' })).status, 400);
  assert.equal((await request('POST', '/api/auth/signup', { password: 'nouser' })).status, 400);
  assert.equal((await request('POST', '/api/auth/signup', body)).status, 201);
  assert.equal((await request('POST', '/api/auth/signup', body)).status, 409);
});

test('login rejects a wrong password and an unknown user', async () => {
  const { username } = await signedInUser();
  const request = client();

  const wrong = await request('POST', '/api/auth/login', { username, password: 'wrong' });
  assert.equal(wrong.status, 401);

  const unknown = await request('POST', '/api/auth/login', { username: 'nobody', password: 'pw' });
  assert.equal(unknown.status, 401);

  assert.equal((await request('GET', '/api/me')).status, 401);
});

test('login starts a session and never returns the password hash', async () => {
  const username = 'hashcheck';
  const request = client();
  await request('POST', '/api/auth/signup', { username, password: 'correct horse' });

  const login = await request('POST', '/api/auth/login', { username, password: 'correct horse' });
  assert.equal(login.status, 200);
  assert.equal(login.body.username, username);
  assert.equal('password' in login.body, false);

  const me = await request('GET', '/api/me');
  assert.equal(me.status, 200);
  assert.equal(me.body.username, username);
  assert.equal('password' in me.body, false);
});

test('logout ends the session', async () => {
  const { request } = await signedInUser();

  assert.equal((await request('POST', '/api/auth/logout')).status, 204);
  assert.equal((await request('GET', '/api/me')).status, 401);
});

// The cookie holds the signed session id, s:<id>.<signature>, URL-encoded.
const sessionId = request => decodeURIComponent(request.cookie().split('=')[1]).slice(2).split('.')[0];

test('a session lives in the database: a row at sign-in, gone at logout', async () => {
  const { request } = await signedInUser();
  const sessions = (await getDB()).collection('sessions');
  const id = sessionId(request);

  const row = await sessions.findOne({ _id: id });
  assert.ok(row, 'no sessions row after sign-in');
  assert.ok(row.expires > new Date());
  assert.equal(typeof JSON.parse(row.session).userId, 'string');

  assert.equal((await request('POST', '/api/auth/logout')).status, 204);
  assert.equal(await sessions.findOne({ _id: id }), null);
});

test('a session whose row has expired is signed out', async () => {
  const { request } = await signedInUser();
  const sessions = (await getDB()).collection('sessions');
  await sessions.updateOne({ _id: sessionId(request) }, { $set: { expires: new Date(Date.now() - 1000) } });

  assert.equal((await request('GET', '/api/me')).status, 401);
});

test('signing in again gives a new session id, and the old one stops working', async () => {
  const { request, username } = await signedInUser();
  const before = request.cookie();

  const again = await request('POST', '/api/auth/login', { username, password: 'correct horse' });
  assert.equal(again.status, 200);
  assert.notEqual(request.cookie(), before);
  assert.equal((await request('GET', '/api/me')).status, 200);
  const stale = await fetch(base + '/api/me', { headers: { cookie: before } });
  assert.equal(stale.status, 401);
});

test('sign-in, signup and the demo share a limit of 30 tries per address', async () => {
  const request = client();
  const wrong = { username: 'nobody-here', password: 'wrong password' };

  for (let i = 0; i < 30; i++) {
    assert.equal((await request('POST', '/api/auth/login', wrong)).status, 401);
  }
  const limited = await request('POST', '/api/auth/login', wrong);
  assert.equal(limited.status, 429);
  assert.match(limited.body.error, /Too many sign-in attempts/);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  assert.equal((await request('POST', '/api/auth/demo')).status, 429);
  assert.equal((await request('POST', '/api/auth/signup', { username: 'late-comer', password: 'correct horse' })).status, 429);

  // Another address is not held back.
  assert.equal((await client()('POST', '/api/auth/login', wrong)).status, 401);
});

test('demo login signs in to a private copy of the demo user', async () => {
  const request = client();

  assert.equal((await request('POST', '/api/auth/demo')).status, 200);
  const me = (await request('GET', '/api/me')).body;
  assert.match(me.username, /^demo-[0-9a-f]{6}$/);

  // The copy owns its own copies of the demo listings.
  const profile = (await request('GET', '/api/profile')).body;
  assert.equal(profile.listings.length, 3);
  assert.ok(profile.listings.every(l => l.username === me.username));
});

test('signing in to the demo account with its password also gives a copy', async () => {
  const request = client();
  const login = await request('POST', '/api/auth/login', { username: 'demo', password: 'demo' });

  assert.equal(login.status, 200);
  assert.match(login.body.username, /^demo-[0-9a-f]{6}$/);
});

test('after a demo sign-in, no listing shows up twice', async () => {
  const request = client();
  await request('POST', '/api/auth/demo');

  const titles = (await request('GET', '/api/listings')).body.map(l => l.title);
  assert.equal(new Set(titles).size, titles.length);

  // The same listings as anyone else, less the demo copy's armchairs, which
  // start sold (their buyer has already paid) and so leave its browse.
  const anonymous = (await client()('GET', '/api/listings')).body.map(l => l.title);
  assert.deepEqual([...titles].sort(), anonymous.filter(t => !/Armchairs/.test(t)).sort());
});

// --- Listings: writes ---

test('creating a listing requires a session, a title and a price', async () => {
  const anonymous = await client()('POST', '/api/listings', { title: 'Road bike', price: 250 });
  assert.equal(anonymous.status, 401);

  const { request } = await signedInUser();
  assert.equal((await request('POST', '/api/listings', { price: 250 })).status, 400);
  assert.equal((await request('POST', '/api/listings', { title: 'Road bike' })).status, 400);
});

test('a new listing stores numbers, defaults and its seller', async () => {
  const { request, username } = await signedInUser();
  const id = await createListing(request, { price: '250' });

  const { body } = await request('GET', `/api/listings/${id}`);
  assert.equal(body.price, 250);
  assert.equal(body.quantity, 1);
  assert.equal(body.category, 'other');
  assert.equal(body.username, username);
  assert.deepEqual(body.images, []);
});

test('only the seller can edit a listing', async () => {
  const seller = await signedInUser();
  const other = await signedInUser();
  const id = await createListing(seller.request);
  const edit = { title: 'Road bike (sold)', price: 200, quantity: 1, description: '', category: 'other' };

  assert.equal((await other.request('PUT', `/api/listings/${id}`, edit)).status, 404);
  assert.equal((await seller.request('GET', `/api/listings/${id}`)).body.title, 'Road bike');

  const updated = await seller.request('PUT', `/api/listings/${id}`, edit);
  assert.equal(updated.status, 200);
  assert.equal(updated.body.title, 'Road bike (sold)');
  assert.equal(updated.body.price, 200);
});

test('only the seller can delete a listing', async () => {
  const seller = await signedInUser();
  const other = await signedInUser();
  const id = await createListing(seller.request);

  await other.request('DELETE', `/api/listings/${id}`);
  assert.equal((await seller.request('GET', `/api/listings/${id}`)).status, 200);

  await seller.request('DELETE', `/api/listings/${id}`);
  assert.equal((await seller.request('GET', `/api/listings/${id}`)).status, 404);
});

// --- Sandboxes: what one visitor writes, nobody else sees ---

test('a visitor\'s listing is invisible to other visitors and to anonymous ones', async () => {
  const a = await signedInUser();
  const b = await signedInUser();
  const id = await createListing(a.request, { title: 'Zebra-striped kayak' });

  for (const request of [b.request, client()]) {
    assert.equal((await request('GET', `/api/listings/${id}`)).status, 404);
    assert.ok(!(await request('GET', '/api/listings')).body.some(l => l._id === id));
    assert.deepEqual((await request('GET', '/api/listings/search?q=zebra')).body.listings, []);
  }
  assert.equal((await a.request('GET', '/api/listings/search?q=zebra')).body.listings.length, 1);
});

test('seed listings cannot be edited or deleted, even from a demo copy', async () => {
  const request = client();
  await request('POST', '/api/auth/demo');
  const seed = (await client()('GET', '/api/listings')).body.find(l => l.username === 'maya_r');
  const edit = { title: 'Changed', price: 1, quantity: 1, description: '', category: 'other' };

  assert.equal((await request('PUT', `/api/listings/${seed._id}`, edit)).status, 404);
  await request('DELETE', `/api/listings/${seed._id}`);
  assert.equal((await client()('GET', `/api/listings/${seed._id}`)).body.title, seed.title);
});

test('editing and deleting a demo copy changes nothing for anyone else', async () => {
  const request = client();
  await request('POST', '/api/auth/demo');
  const [first, second] = (await request('GET', '/api/profile')).body.listings;
  const edit = { title: 'Edited by a visitor', price: 1, quantity: 1, description: '', category: 'other' };

  assert.equal((await request('PUT', `/api/listings/${first._id}`, edit)).status, 200);
  assert.equal((await request('DELETE', `/api/listings/${second._id}`)).status, 204);

  const mine = (await request('GET', '/api/listings')).body.map(l => l.title);
  assert.ok(mine.includes('Edited by a visitor'));
  assert.ok(!mine.includes(second.title));

  const everyone = (await client()('GET', '/api/listings')).body.map(l => l.title);
  assert.ok(!everyone.includes('Edited by a visitor'));
  assert.ok(everyone.includes(first.title));
  assert.ok(everyone.includes(second.title));
});

test('an uploaded photo is served only to the visitor who uploaded it', async () => {
  const a = await signedInUser();
  const b = await signedInUser();
  const form = new FormData();
  form.append('title', 'Lamp with photo');
  form.append('price', '20');
  form.append('images', new Blob([PNG_BYTES], { type: 'image/png' }), 'lamp.png');

  const created = await a.request('POST', '/api/listings', form);
  assert.equal(created.status, 201);
  const [image] = (await a.request('GET', `/api/listings/${created.body._id}`)).body.images;
  assert.match(image, /^\/uploads\/[0-9a-f]{24}$/);

  // Sent back byte for byte, with its type, cached only by the visitor's browser.
  const own = await fetch(base + image, { headers: { cookie: a.request.cookie() } });
  assert.equal(own.status, 200);
  assert.equal(own.headers.get('content-type'), 'image/png');
  assert.equal(own.headers.get('cache-control'), 'private, max-age=86400');
  assert.deepEqual(new Uint8Array(await own.arrayBuffer()), PNG_BYTES);

  assert.equal((await b.request('GET', image)).status, 404);
  assert.equal((await client()('GET', image)).status, 404);
  assert.equal((await a.request('GET', '/uploads/not-a-photo-id')).status, 404);
  // Not reachable through the public folder either.
  assert.equal(fs.existsSync(path.join(__dirname, '..', 'public', image)), false);
});

test('deleting a listing deletes its uploaded photos', async () => {
  const { request } = await signedInUser();
  const form = new FormData();
  form.append('title', 'Lamp to delete');
  form.append('price', '20');
  form.append('images', new Blob([PNG_BYTES], { type: 'image/png' }), 'lamp.png');

  const created = await request('POST', '/api/listings', form);
  assert.equal(created.status, 201);
  const [image] = (await request('GET', `/api/listings/${created.body._id}`)).body.images;
  const photos = (await getDB()).collection('photos');
  const _id = new ObjectId(image.slice('/uploads/'.length));
  assert.ok(await photos.findOne({ _id }));

  assert.equal((await request('DELETE', `/api/listings/${created.body._id}`)).status, 204);
  assert.equal(await photos.findOne({ _id }), null);
  assert.equal((await request('GET', image)).status, 404);
});

// --- Profile and favorites ---

test('profile lists the user\'s own listings and favorites', async () => {
  const user = await signedInUser();
  const id = await createListing(user.request);
  const seed = (await client()('GET', '/api/listings')).body.find(l => l.username === 'maya_r');

  // Favoriting twice must not list the item twice.
  assert.equal((await user.request('POST', `/api/favorites/${id}`)).status, 204);
  assert.equal((await user.request('POST', `/api/favorites/${id}`)).status, 204);
  assert.equal((await user.request('POST', `/api/favorites/${seed._id}`)).status, 204);

  const profile = (await user.request('GET', '/api/profile')).body;
  assert.deepEqual(profile.listings.map(l => l._id), [id]);
  assert.deepEqual(profile.favorites.map(l => l._id).sort(), [id, seed._id].sort());
  assert.deepEqual(profile.favorites.find(l => l._id === id).favoriteUsers, [user.username]);

  // A seed listing's watchers stay as seeded for everyone else.
  const after = (await client()('GET', `/api/listings/${seed._id}`)).body;
  assert.deepEqual(after.favoriteUsers, seed.favoriteUsers);
});

test('another visitor\'s listing cannot be favorited', async () => {
  const seller = await signedInUser();
  const buyer = await signedInUser();
  const id = await createListing(seller.request);

  assert.equal((await buyer.request('POST', `/api/favorites/${id}`)).status, 404);
  assert.deepEqual((await seller.request('GET', `/api/listings/${id}`)).body.favoriteUsers, []);
});

test('removing a favorite takes it off the profile and the listing', async () => {
  const user = await signedInUser();
  const id = await createListing(user.request);
  await user.request('POST', `/api/favorites/${id}`);

  assert.equal((await user.request('DELETE', `/api/favorites/${id}`)).status, 204);

  assert.deepEqual((await user.request('GET', '/api/profile')).body.favorites, []);
  assert.deepEqual((await user.request('GET', `/api/listings/${id}`)).body.favoriteUsers, []);
});

// --- Bad input: answered with a 4xx, and nothing is saved ---

const storedPhotos = async () => (await getDB()).collection('photos').countDocuments({});

// Each file is [name, type, size, first bytes]; by default a tiny PNG.
function listingForm(files) {
  const form = new FormData();
  form.append('title', 'Lamp');
  form.append('price', '20');
  for (const [name, type, size = PNG_BYTES.length, header = PNG_BYTES] of files) {
    const bytes = new Uint8Array(size);
    bytes.set(header.subarray(0, size));
    form.append('images', new Blob([bytes], { type }), name);
  }
  return form;
}

test('deleting a listing that is missing or not yours answers 404, a malformed id 400', async () => {
  const seller = await signedInUser();
  const other = await signedInUser();
  const id = await createListing(seller.request);

  assert.equal((await other.request('DELETE', `/api/listings/${id}`)).status, 404);
  assert.equal((await seller.request('DELETE', `/api/listings/${new ObjectId()}`)).status, 404);
  assert.equal((await seller.request('DELETE', '/api/listings/not-an-id')).status, 400);

  assert.equal((await seller.request('DELETE', `/api/listings/${id}`)).status, 204);
  assert.equal((await seller.request('DELETE', `/api/listings/${id}`)).status, 404);
});

test('a new listing with a bad field is refused', async () => {
  const { request } = await signedInUser();
  const bad = [
    { price: 'abc' },
    { price: '' },
    { price: -1 },
    { price: { $gt: 0 } },
    { title: '   ' },
    { title: 'x'.repeat(101) },
    { title: ['Road bike'] },
    { quantity: 0 },
    { quantity: 1.5 },
    { quantity: 'many' },
    { description: { text: 'hi' } },
    { category: 7 },
    { category: 'furniture' },
    { category: 'Electronics' },
    { condition: 'mint' },
    { condition: ['good'] },
    { latitude: 91, longitude: 0 },
    { latitude: 0, longitude: 'east' },
  ];

  for (const fields of bad) {
    const res = await request('POST', '/api/listings', { title: 'Road bike', price: 250, ...fields });
    assert.equal(res.status, 400, JSON.stringify(fields));
    assert.equal(typeof res.body.error, 'string');
  }
  assert.deepEqual((await request('GET', '/api/profile')).body.listings, []);
});

test('a new listing treats blank form fields as not sent', async () => {
  const { request } = await signedInUser();
  const id = await createListing(request, { price: '0', quantity: '', category: '', latitude: '', longitude: '' });

  const { body } = await request('GET', `/api/listings/${id}`);
  assert.equal(body.price, 0);
  assert.equal(body.quantity, 1);
  assert.equal(body.category, 'other');
  assert.equal(body.condition, null);
  assert.equal(body.latitude, null);
  assert.equal(body.longitude, null);
});

test('a listing keeps its condition, and an edit can change it', async () => {
  const { request } = await signedInUser();
  const id = await createListing(request, { category: 'sports', condition: 'like-new' });
  assert.equal((await request('GET', `/api/listings/${id}`)).body.condition, 'like-new');

  const updated = await request('PUT', `/api/listings/${id}`, { condition: 'fair' });
  assert.equal(updated.body.condition, 'fair');
  assert.equal(updated.body.category, 'sports');
});

test('the page and the server know the same categories, conditions and report reasons', () => {
  const { CATEGORIES, CONDITIONS, REPORT_REASONS } = require('../lib/catalog');
  const page = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
  const keysOf = name => {
    const block = page.match(new RegExp('var ' + name + ' = \\{([^}]*)\\}'))[1];
    return [...block.matchAll(/^\s*'?([a-z-]+)'?:/gm)].map(m => m[1]);
  };
  assert.deepEqual(keysOf('CATEGORIES'), CATEGORIES);
  assert.deepEqual(keysOf('CONDITIONS'), CONDITIONS);
  assert.deepEqual(keysOf('REPORT_REASONS'), REPORT_REASONS);
});

test('editing a listing with a bad field is refused and changes nothing', async () => {
  const { request } = await signedInUser();
  const id = await createListing(request, { quantity: 3, description: 'Steel frame' });
  const before = (await request('GET', `/api/listings/${id}`)).body;
  const bad = [
    { price: 'abc' },
    { price: '' },
    { price: -5 },
    { title: '' },
    { quantity: 0 },
    { quantity: '2.5' },
    { description: 12 },
    { category: {} },
    { category: 'furniture' },
    { condition: 'mint' },
    {},
  ];

  for (const fields of bad) {
    const res = await request('PUT', `/api/listings/${id}`, fields);
    assert.equal(res.status, 400, JSON.stringify(fields));
  }
  assert.deepEqual((await request('GET', `/api/listings/${id}`)).body, before);
  assert.equal((await request('PUT', '/api/listings/not-an-id', { price: 1 })).status, 400);
});

test('editing a listing changes only the fields that were sent', async () => {
  const { request } = await signedInUser();
  const id = await createListing(request, { quantity: 3, description: 'Steel frame', category: 'sports' });

  const updated = await request('PUT', `/api/listings/${id}`, { price: '199.50' });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.price, 199.5);
  assert.equal(updated.body.title, 'Road bike');
  assert.equal(updated.body.quantity, 3);
  assert.equal(updated.body.description, 'Steel frame');
  assert.equal(updated.body.category, 'sports');
});

test('login and signup refuse a username or password that is not text', async () => {
  const request = client();
  const bad = [
    { username: { $ne: null }, password: 'pw' },
    { username: 'demo', password: { $ne: null } },
    { username: ['demo'], password: 'pw' },
    { username: 'demo', password: 12345 },
  ];

  for (const body of bad) {
    assert.equal((await request('POST', '/api/auth/login', body)).status, 400, JSON.stringify(body));
    assert.equal((await request('POST', '/api/auth/signup', body)).status, 400, JSON.stringify(body));
  }
  const oddEmail = { username: 'oddemail', password: 'correct horse', email: { a: 1 } };
  assert.equal((await request('POST', '/api/auth/signup', oddEmail)).status, 400);
  assert.equal((await request('GET', '/api/me')).status, 401);
});

test('signup refuses a short or long username, a short or long password, and long details', async () => {
  const request = client();
  const ok = { username: 'lengths', password: 'correct horse' };
  const bad = {
    'username under 3': { ...ok, username: 'ab' },
    'username over 30': { ...ok, username: 'u'.repeat(31) },
    'password under 8': { ...ok, password: 'short' },
    'password over 72 bytes': { ...ok, password: 'é'.repeat(37) },
    'name over 100': { ...ok, fullname: 'n'.repeat(101) },
    'email over 254': { ...ok, email: 'e'.repeat(250) + '@x.io' },
    'phone over 30': { ...ok, tel: '5'.repeat(31) },
  };

  for (const [name, body] of Object.entries(bad)) {
    const res = await request('POST', '/api/auth/signup', body);
    assert.equal(res.status, 400, name);
    assert.equal(typeof res.body.error, 'string', name);
  }
  assert.equal((await request('POST', '/api/auth/signup', ok)).status, 201);
});

test('login answers 401 at once for a name or password longer than any account has', async () => {
  const request = client();

  assert.equal((await request('POST', '/api/auth/login', { username: 'u'.repeat(31), password: 'correct horse' })).status, 401);
  assert.equal((await request('POST', '/api/auth/login', { username: 'demo', password: 'p'.repeat(73) })).status, 401);
});

test('search refuses a repeated or nested q', async () => {
  const request = client();

  assert.equal((await request('GET', '/api/listings/search?q=bike&q=lamp')).status, 400);
  assert.equal((await request('GET', '/api/listings/search?q[a]=bike')).status, 400);
  assert.equal((await request('GET', '/api/listings/search')).status, 200);
});

test('GET /api/health answers 200, uncached, without starting a session', async () => {
  const res = await fetch(base + '/api/health');

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('set-cookie'), null);
});

test('GET /api/warm opens the database and answers 200, uncached, without starting a session', async () => {
  const res = await fetch(base + '/api/warm');

  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.equal(res.headers.get('set-cookie'), null);
});

test('with REDIRECT_TO set, page requests get a 301 to the same path there, and /api is left alone', async () => {
  const get = url => fetch(base + url, { redirect: 'manual' });
  assert.equal((await get('/')).status, 200, 'redirects with REDIRECT_TO unset');

  process.env.REDIRECT_TO = 'https://new.example.com/';
  try {
    for (const url of ['/', '/css/styles.css', '/some/page?x=1']) {
      const res = await get(url);
      assert.equal(res.status, 301, url);
      assert.equal(res.headers.get('location'), 'https://new.example.com' + url, url);
    }
    assert.equal((await fetch(base + '/', { method: 'HEAD', redirect: 'manual' })).status, 301);
    assert.equal((await get('/api/health')).status, 200);
    assert.equal((await get('/api/listings')).status, 200);
    assert.equal((await get('/api/no-such-thing')).status, 404);
    // Only reads move: anything else still reaches the app.
    assert.equal((await fetch(base + '/api/auth/logout', { method: 'POST' })).status, 204);
  } finally {
    delete process.env.REDIRECT_TO;
  }
});

test('a form-encoded body is not read', async () => {
  const username = `form${++userCount}`;
  await client()('POST', '/api/auth/signup', { username, password: 'correct horse' });

  const res = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-forwarded-for': '10.9.9.9' },
    body: new URLSearchParams({ username, password: 'correct horse' }).toString(),
  });
  assert.equal(res.status, 400);
  assert.equal(res.headers.get('set-cookie'), null);
});

test('vercel.json gives the static files the same security headers as the app', () => {
  const { HEADERS } = require('../lib/securityHeaders');
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'));
  const all = config.headers.find(h => h.source === '/(.*)');
  const set = Object.fromEntries(all.headers.map(h => [h.key, h.value]));

  assert.deepEqual(set, HEADERS);
  assert.equal(require('../api'), app);
});

test('vercel.json sends every bargain.alextong.me path to atticus.alextong.me', () => {
  const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'vercel.json'), 'utf8'));
  const [rule, ...rest] = config.redirects;

  assert.equal(rest.length, 0);
  assert.deepEqual(rule.has, [{ type: 'host', value: 'bargain.alextong.me' }]);
  assert.equal(rule.source, '/:path(.*)');
  assert.equal(rule.destination, 'https://atticus.alextong.me/:path');
  assert.equal(rule.permanent, true);
});

test('every response carries the security headers, and the page loads no inline script', async () => {
  for (const url of ['/', '/api/health', '/css/styles.css', '/no/such/page']) {
    const res = await fetch(base + url);
    const csp = res.headers.get('content-security-policy') || '';
    assert.match(csp, /script-src 'self' https:\/\/unpkg\.com(;|$)/, url);
    assert.match(csp, /frame-ancestors 'none'/, url);
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff', url);
    assert.equal(res.headers.get('x-frame-options'), 'DENY', url);
    assert.equal(res.headers.get('x-powered-by'), null, url);
    await res.text();
  }

  // script-src has no 'unsafe-inline', so an inline handler or script would not run.
  const page = await (await fetch(base + '/')).text();
  const js = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'app.js'), 'utf8');
  for (const source of [page, js]) assert.doesNotMatch(source, /\son[a-z]+=["'\\]/);
  assert.doesNotMatch(page, /<script>/);
  // The Leaflet files from unpkg are pinned with Subresource Integrity.
  assert.equal((page.match(/unpkg\.com[^"]+" integrity="sha256-/g) || []).length, 2);
});

test('an unknown /api path answers 404 in JSON, and any other unknown path a 404 page', async () => {
  const request = client();

  for (const method of ['GET', 'POST', 'PUT', 'DELETE']) {
    const res = await request(method, '/api/no-such-thing');
    assert.equal(res.status, 404, method);
    assert.deepEqual(res.body, { error: 'Not found' });
  }

  const home = await request('GET', '/');
  assert.equal(home.status, 200);
  assert.match(home.body, /<html/i);

  const missing = await request('GET', '/some/page');
  assert.equal(missing.status, 404);
  assert.match(missing.body, /<html/i);
});

test('a refused upload answers 400 and stores no photo', async () => {
  const { request } = await signedInUser();
  const before = await storedPhotos();
  const sixPhotos = [1, 2, 3, 4, 5, 6].map(n => [`photo${n}.png`, 'image/png']);
  const refused = {
    'wrong type': [['notes.txt', 'text/plain']],
    'image name, wrong content type': [['photo.png', 'text/html']],
    'an extension that only starts like an image one': [['photo.jpgx', 'image/jpeg']],
    'a content type that only contains an image name': [['photo.png', 'text/png']],
    'image name and type, but not an image inside': [['photo.png', 'image/png', 32, new TextEncoder().encode('<html><script>')]],
    'over 800 kB': [['huge.png', 'image/png', 800 * 1024 + 1]],
    'six photos': sixPhotos,
    'a good photo, then a bad file': [['ok.png', 'image/png'], ['notes.txt', 'text/plain']],
  };

  for (const [name, files] of Object.entries(refused)) {
    const res = await request('POST', '/api/listings', listingForm(files));
    assert.equal(res.status, 400, name);
    assert.equal(typeof res.body.error, 'string', name);
  }
  assert.deepEqual((await request('GET', '/api/profile')).body.listings, []);
  assert.equal(await storedPhotos(), before);
});

test('a JPEG, PNG, GIF and WebP photo are each accepted', async () => {
  const { request } = await signedInUser();
  const ascii = text => [...text].map(c => c.charCodeAt(0));
  const form = listingForm([
    ['a.jpg', 'image/jpeg', 12, new Uint8Array([0xff, 0xd8, 0xff, 0xe0])],
    ['b.png', 'image/png'],
    ['c.gif', 'image/gif', 12, new Uint8Array(ascii('GIF89a'))],
    ['d.webp', 'image/webp', 12, new Uint8Array(ascii('RIFF\0\0\0\0WEBP'))],
  ]);

  const created = await request('POST', '/api/listings', form);
  assert.equal(created.status, 201);
  const { images } = (await request('GET', `/api/listings/${created.body._id}`)).body;
  assert.equal(images.length, 4);
  assert.equal((await request('DELETE', `/api/listings/${created.body._id}`)).status, 204);
});

test('a listing refused for a bad field does not keep its photo', async () => {
  const { request } = await signedInUser();
  const before = await storedPhotos();
  const form = listingForm([['lamp.png', 'image/png']]);
  form.set('price', 'abc');

  assert.equal((await request('POST', '/api/listings', form)).status, 400);
  assert.equal(await storedPhotos(), before);
});

test('a photo at 800 kB is accepted', async () => {
  const { request } = await signedInUser();
  const created = await request('POST', '/api/listings', listingForm([['big.png', 'image/png', 800 * 1024]]));

  assert.equal(created.status, 201);
  assert.equal((await request('DELETE', `/api/listings/${created.body._id}`)).status, 204);
});

test('once 300 photos are stored, a new photo is refused but a listing without one is not', async () => {
  const { request } = await signedInUser();
  const photos = (await getDB()).collection('photos');
  const filler = 300 - (await photos.countDocuments({}));
  await photos.insertMany(Array.from({ length: filler }, () => ({ sandbox: 'filler', type: 'image/png', data: Buffer.from(PNG_BYTES) })));
  try {
    const refused = await request('POST', '/api/listings', listingForm([['lamp.png', 'image/png']]));
    assert.equal(refused.status, 503);
    assert.match(refused.body.error, /no room for more photos/);
    assert.equal(await photos.countDocuments({}), 300);
    assert.deepEqual((await request('GET', '/api/profile')).body.listings, []);

    assert.equal((await request('POST', '/api/listings', listingForm([]))).status, 201);
  } finally {
    await photos.deleteMany({ sandbox: 'filler' });
  }
});

test('a favorite with a malformed or unknown id is refused and saves nothing', async () => {
  const { request } = await signedInUser();

  assert.equal((await request('POST', '/api/favorites/not-an-id')).status, 400);
  assert.equal((await request('POST', `/api/favorites/${new ObjectId()}`)).status, 404);
  assert.equal((await request('DELETE', '/api/favorites/not-an-id')).status, 400);

  assert.deepEqual((await request('GET', '/api/me')).body.favoriteListings, []);
  assert.deepEqual((await request('GET', '/api/profile')).body.favorites, []);
});

test('removing a favorite that is not there changes nothing', async () => {
  const user = await signedInUser();
  const id = await createListing(user.request);
  await user.request('POST', `/api/favorites/${id}`);

  assert.equal((await user.request('DELETE', `/api/favorites/${new ObjectId()}`)).status, 204);
  assert.deepEqual((await user.request('GET', '/api/me')).body.favoriteListings, [id]);
});

// --- Limits on writing ---

test('one address may post 20 listings an hour and save or unsave 120 times in 15 minutes', async () => {
  const { request } = await signedInUser();
  for (let i = 0; i < 20; i++) await createListing(request, { title: `Lamp ${i}` });
  const listing = await request('POST', '/api/listings', { title: 'One too many', price: '5' });
  assert.equal(listing.status, 429);
  assert.match(listing.body.error, /a lot of listings/);
  assert.ok(Number(listing.headers.get('retry-after')) > 0);

  const { listings } = (await request('GET', '/api/listings/search?q=chesterfield')).body;
  const path = `/api/favorites/${listings[0]._id}`;
  for (let i = 0; i < 60; i++) {
    assert.equal((await request('POST', path)).status, 204);
    assert.equal((await request('DELETE', path)).status, 204);
  }
  assert.equal((await request('POST', path)).status, 429);

  // Another address is not held back.
  const other = await signedInUser();
  await createListing(other.request);
  assert.equal((await other.request('POST', path)).status, 204);
});

// --- Featuring a listing ---

test('search with featured=1 finds the featured seed sofa, and every listing says whether it is featured', async () => {
  const request = client();
  const { status, body } = await request('GET', '/api/listings/search?featured=1');

  assert.equal(status, 200);
  assert.deepEqual(body.listings.map(l => l.title), ['Brown Leather Chesterfield Sofa, 4-Seater']);
  assert.equal(body.listings[0].featured, true);
  assert.ok(new Date(body.listings[0].featuredUntil) > new Date(Date.now() + 24 * 60 * 60 * 1000));

  const all = await request('GET', '/api/listings');
  assert.ok(all.body.every(l => typeof l.featured === 'boolean'));
  assert.equal(all.body.filter(l => l.featured).length, 1);
  assert.equal((await request('GET', '/api/listings/search?featured=yes')).status, 400);
});

test('a seller features their own listing for a plan, charged nothing, and more days add on', async () => {
  const { request } = await signedInUser();
  const id = await createListing(request);
  const DAY = 24 * 60 * 60 * 1000;

  const first = await request('POST', `/api/listings/${id}/feature`, { days: 7 });
  assert.equal(first.status, 200);
  assert.equal(first.body.charged, 0);
  assert.equal(first.body.price, 5);
  assert.equal(first.body.listing.featured, true);
  const until = new Date(first.body.listing.featuredUntil).getTime();
  assert.ok(Math.abs(until - (Date.now() + 7 * DAY)) < 60 * 1000);

  const more = await request('POST', `/api/listings/${id}/feature`, { days: 1 });
  assert.equal(new Date(more.body.listing.featuredUntil).getTime(), until + DAY);

  const found = await request('GET', '/api/listings/search?featured=1');
  assert.ok(found.body.listings.some(l => l._id === id));
});

test('featuring needs a plan, a signed-in seller, their own listing, and one still for sale', async () => {
  const { request } = await signedInUser();
  const id = await createListing(request);
  const { request: stranger } = await signedInUser();
  const seed = (await client()('GET', '/api/listings')).body[0];

  for (const days of [0, 2, '7x', null]) {
    assert.equal((await request('POST', `/api/listings/${id}/feature`, { days })).status, 400, String(days));
  }
  assert.equal((await client()('POST', `/api/listings/${id}/feature`, { days: 7 })).status, 401);
  assert.equal((await stranger('POST', `/api/listings/${id}/feature`, { days: 7 })).status, 404);
  assert.equal((await stranger('POST', `/api/listings/${seed._id}/feature`, { days: 7 })).status, 404);

  await request('PUT', `/api/listings/${id}/status`, { status: 'sold' });
  assert.equal((await request('POST', `/api/listings/${id}/feature`, { days: 7 })).status, 400);
});
