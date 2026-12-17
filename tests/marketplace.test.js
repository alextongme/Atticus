// HTTP tests for the marketplace features past the plan's cut line: seller
// pages and ratings, editing photos and the pin, price drops, the pickup plan,
// similar listings and reports. Run against the in-memory store or a real
// MongoDB, like api.test.js.
const { openStore, closeStore } = require('./testStore');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { ObjectId } = require('mongodb');
const app = require('../server');
const { getDB } = require('../lib/dbConnect');
const { neighborhoodOf } = require('../lib/neighborhoods');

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

// Each client is a visitor at its own address, so the rate limits count them
// apart (see api.test.js).
let clientCount = 0;
function client() {
  let cookie = '';
  const n = ++clientCount;
  const address = `10.2.${Math.floor(n / 256)}.${n % 256}`;
  return async function request(method, path, body) {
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
    return { status: res.status, body: isJson ? JSON.parse(text) : text };
  };
}

async function demoUser() {
  const request = client();
  const login = await request('POST', '/api/auth/demo');
  assert.equal(login.status, 200);
  return { request, user: login.body };
}

let userCount = 0;
async function signedInUser() {
  const username = `shopper${++userCount}`;
  const request = client();
  const credentials = { username, password: 'correct horse' };
  await request('POST', '/api/auth/signup', { ...credentials, fullname: 'Test Shopper' });
  assert.equal((await request('POST', '/api/auth/login', credentials)).status, 200);
  return { request, username, credentials };
}

async function sampleListing(request, title) {
  const { listings } = (await request('GET', '/api/listings/search?q=' + encodeURIComponent(title))).body;
  assert.ok(listings.length, `no listing matching ${title}`);
  return listings[0];
}

// Buy a sample listing at its asking price and pay: a finished sale.
async function buy(request, title) {
  const listing = await sampleListing(request, title);
  const offered = await request('POST', `/api/listings/${listing._id}/offers`, { amount: listing.price });
  assert.equal(offered.status, 201);
  const paid = await request('POST', `/api/conversations/${offered.body._id}/payment`, { method: 'cash' });
  assert.equal(paid.status, 200);
  return { listing, thread: paid.body };
}

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const png = name => [new Blob([PNG_BYTES], { type: 'image/png' }), name];

async function listingWithPhotos(request, count) {
  const form = new FormData();
  form.append('title', 'Desk lamp');
  form.append('price', '40');
  for (let i = 0; i < count; i++) form.append('images', ...png(`lamp${i}.png`));
  const created = await request('POST', '/api/listings', form);
  assert.equal(created.status, 201);
  return (await request('GET', `/api/listings/${created.body._id}`)).body;
}

const storedPhotos = async () => (await getDB()).collection('photos').countDocuments({});

// A day in New York as YYYY-MM-DD, `days` from today.
function nyDay(days = 0) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(Date.now() + days * 86400000));
}

const last = thread => thread.messages[thread.messages.length - 1];

// --- 2.9 Seller pages and ratings ---

test('a sample seller\'s page shows their name, member since, sales, listings and ratings', async () => {
  const { status, body } = await client()('GET', '/api/users/maya_r');

  assert.equal(status, 200);
  assert.equal(body.name, 'Maya R.');
  assert.equal(new Date(body.memberSince).toISOString().slice(0, 10), '2022-03-08');
  assert.equal(body.itemsSold, 31);
  assert.equal(body.own, false);
  assert.equal(body.listings.length, 4);
  assert.ok(body.listings.every(l => l.sellerName === 'Maya R.' && l.email === undefined));
  assert.equal(body.rating.count, 3);
  assert.equal(body.rating.average, 4.7);
  assert.equal(body.reviews[0].authorName, 'Sofia L.');
  assert.equal(body.reviews[0].authorUsername, 'sofia.l');
  const times = body.reviews.map(r => new Date(r.createdAt).getTime());
  assert.deepEqual(times, [...times].sort((a, b) => b - a));
});

test('an unknown seller is a 404, and a visitor\'s own page is seen only by them', async () => {
  assert.equal((await client()('GET', '/api/users/nobody-here')).status, 404);

  const { request, username } = await signedInUser();
  const own = await request('GET', `/api/users/${username}`);
  assert.equal(own.status, 200);
  assert.equal(own.body.own, true);
  assert.equal(own.body.itemsSold, 0);
  assert.equal(own.body.rating.count, 0);
  assert.equal((await client()('GET', `/api/users/${username}`)).status, 404);
});

test('a listing carries its seller\'s rating', async () => {
  const sofa = await sampleListing(client(), 'Chesterfield');
  const { body } = await client()('GET', `/api/listings/${sofa._id}`);
  assert.deepEqual(body.sellerRating, { average: 4.7, count: 3 });
});

test('after a sale the buyer rates the seller once, and the seller rates back', async () => {
  const { request, username } = await signedInUser();
  const listing = await sampleListing(request, 'Typewriter');
  const offered = await request('POST', `/api/listings/${listing._id}/offers`, { amount: listing.price });
  const id = offered.body._id;

  // Not before the buyer has picked how to pay.
  assert.equal((await request('POST', `/api/conversations/${id}/review`, { rating: 5 })).status, 409);
  await request('POST', `/api/conversations/${id}/payment`, { method: 'cash' });

  assert.equal((await request('POST', `/api/conversations/${id}/review`, { rating: 6 })).status, 400);
  assert.equal((await request('POST', `/api/conversations/${id}/review`, { rating: 4.5 })).status, 400);
  assert.equal((await request('POST', `/api/conversations/${id}/review`, { rating: 5, note: 'x'.repeat(281) })).status, 400);

  const rated = await request('POST', `/api/conversations/${id}/review`, { rating: 3, note: 'Fine, a little late.' });
  assert.equal(rated.status, 200);
  assert.deepEqual(rated.body.myReview, { rating: 3, note: 'Fine, a little late.' });
  assert.equal(rated.body.theirReview.rating, 5);
  assert.deepEqual(rated.body.messages.slice(-2).map(m => [m.kind, m.mine]), [['review', true], ['review', false]]);
  assert.equal(rated.body.otherUsername, 'sofia.l');
  assert.equal((await request('POST', `/api/conversations/${id}/review`, { rating: 5 })).status, 409);

  // The visitor sees their rating on Sofia's page; nobody else does.
  const seen = (await request('GET', '/api/users/sofia.l')).body;
  assert.equal(seen.rating.count, 4);
  assert.equal(seen.reviews[0].note, 'Fine, a little late.');
  assert.equal((await client()('GET', '/api/users/sofia.l')).body.rating.count, 3);

  // And Sofia's rating of them is on their own page, with the sale counted.
  const own = (await request('GET', `/api/users/${username}`)).body;
  assert.equal(own.rating.count, 1);
  assert.equal(own.reviews[0].authorUsername, 'sofia.l');
});

test('the demo copy keeps the demo account\'s ratings and can rate the buyer who paid', async () => {
  const { request, user } = await demoUser();
  const page = (await request('GET', `/api/users/${user.username}`)).body;
  assert.equal(page.own, true);
  assert.equal(page.rating.count, 2);
  assert.equal(page.itemsSold, 5); // four before the demo, and the armchairs Kwame paid for
  // The seed account's own address shows the visitor their copy.
  assert.equal((await request('GET', '/api/users/demo')).body.username, user.username);

  const kwame = (await request('GET', '/api/conversations')).body.find(c => c.otherName === 'Kwame A.');
  const rated = await request('POST', `/api/conversations/${kwame._id}/review`, { rating: 5 });
  assert.equal(rated.status, 200);
  assert.equal(rated.body.theirReview.rating, 5);
  assert.equal((await request('GET', `/api/users/${user.username}`)).body.rating.count, 3);
});

// --- 2.10 Editing photos and the pin ---

test('an edit can drop, reorder and add photos, and a dropped upload is deleted', async () => {
  const { request } = await signedInUser();
  const listing = await listingWithPhotos(request, 2);
  const [first, second] = listing.images;
  const before = await storedPhotos();

  const form = new FormData();
  form.append('order', JSON.stringify(['new:0', second]));
  form.append('images', ...png('new.png'));
  const res = await request('PUT', `/api/listings/${listing._id}/photos`, form);
  assert.equal(res.status, 200);
  assert.equal(res.body.images.length, 2);
  assert.match(res.body.images[0], /^\/uploads\/[0-9a-f]{24}$/);
  assert.equal(res.body.images[1], second);
  assert.equal(await storedPhotos(), before); // one added, one deleted
  const photos = (await getDB()).collection('photos');
  assert.equal(await photos.findOne({ _id: new ObjectId(first.slice('/uploads/'.length)) }), null);
});

test('a bad photo order is refused and stores nothing', async () => {
  const { request } = await signedInUser();
  const listing = await listingWithPhotos(request, 1);
  const before = await storedPhotos();
  const send = async (order, uploads = 0) => {
    const form = new FormData();
    if (order !== undefined) form.append('order', order);
    for (let i = 0; i < uploads; i++) form.append('images', ...png(`x${i}.png`));
    return (await request('PUT', `/api/listings/${listing._id}/photos`, form)).status;
  };

  assert.equal(await send('not json'), 400);
  assert.equal(await send(JSON.stringify(['/images/listings/macbook-1.jpg'])), 400); // not this listing's
  assert.equal(await send(JSON.stringify([listing.images[0], listing.images[0]])), 400);
  assert.equal(await send(JSON.stringify([listing.images[0]]), 1), 400); // the upload is not used
  assert.equal(await send(JSON.stringify(['new:1']), 1), 400);
  assert.equal(await storedPhotos(), before);

  const other = await signedInUser();
  const form = new FormData();
  form.append('order', '[]');
  assert.equal((await other.request('PUT', `/api/listings/${listing._id}/photos`, form)).status, 404);
});

test('reordering a sample listing\'s photos in the demo copy moves each credit with its photo', async () => {
  const { request } = await demoUser();
  const macbook = (await request('GET', '/api/profile')).body.listings.find(l => /MacBook/.test(l.title));
  const { images, photoCredits } = (await request('GET', `/api/listings/${macbook._id}`)).body;
  assert.ok(images.length >= 2);

  const form = new FormData();
  form.append('order', JSON.stringify([images[1], images[0]]));
  const res = await request('PUT', `/api/listings/${macbook._id}/photos`, form);
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.images, [images[1], images[0]]);
  assert.deepEqual(res.body.photoCredits, [photoCredits[1], photoCredits[0]]);
});

test('the seller can move the pin; the neighbourhood and approximate point follow', async () => {
  const { request } = await signedInUser();
  const created = await request('POST', '/api/listings', { title: 'Plant stand', price: '15', latitude: 40.7128, longitude: -74.006 });
  const id = created.body._id;

  assert.equal((await request('PUT', `/api/listings/${id}`, { latitude: 40.78 })).status, 400);
  // From the Financial District to the Upper West Side.
  const moved = await request('PUT', `/api/listings/${id}`, { latitude: 40.7812, longitude: -73.9665 });
  assert.equal(moved.status, 200);
  assert.equal(moved.body.latitude, 40.7812);
  assert.equal(moved.body.longitude, -73.9665);
  assert.equal(moved.body.neighborhood, neighborhoodOf(40.7812, -73.9665));
  assert.notEqual(moved.body.neighborhood, neighborhoodOf(40.7128, -74.006));

  const near = (await request('GET', '/api/listings/search?near=40.7812,-73.9665&within=300')).body.listings;
  assert.ok(near.some(l => l._id === id));
  const old = (await request('GET', '/api/listings/search?near=40.7128,-74.006&within=300')).body.listings;
  assert.ok(!old.some(l => l._id === id));
});

// --- 2.11 Price drops ---

test('lowering a price keeps the old one; a second drop keeps the first; a rise back clears it', async () => {
  const { request } = await signedInUser();
  const created = await request('POST', '/api/listings', { title: 'Bookcase', price: '80' });
  const id = created.body._id;

  const first = await request('PUT', `/api/listings/${id}`, { price: 70 });
  assert.equal(first.body.previousPrice, 80);
  assert.ok(first.body.priceDroppedAt);
  const second = await request('PUT', `/api/listings/${id}`, { price: 60 });
  assert.equal(second.body.previousPrice, 80);
  const up = await request('PUT', `/api/listings/${id}`, { price: 75 });
  assert.equal(up.body.previousPrice, 80);
  const back = await request('PUT', `/api/listings/${id}`, { price: 80 });
  assert.equal(back.body.previousPrice, null);
  assert.equal(back.body.priceDroppedAt, null);

  // An edit that leaves the price alone leaves the drop alone.
  await request('PUT', `/api/listings/${id}`, { price: 50 });
  assert.equal((await request('PUT', `/api/listings/${id}`, { title: 'Oak bookcase' })).body.previousPrice, 80);
});

test('the sofa and the speaker start with a price drop', async () => {
  const request = client();
  assert.equal((await sampleListing(request, 'Chesterfield')).previousPrice, 750);
  assert.equal((await sampleListing(request, 'Lumsing')).previousPrice, 35);
});

// --- 2.12 Pickup ---

test('the buyer proposes a pickup after agreeing a price, and the sample seller confirms', async () => {
  const { request } = await signedInUser();
  const listing = await sampleListing(request, 'Turntable');
  const messaged = await request('POST', `/api/listings/${listing._id}/messages`, { body: 'Hi!' });
  const id = messaged.body._id;
  const plan = { date: nyDay(3), time: '18:30', place: 'Library entrance' };

  assert.equal((await request('POST', `/api/conversations/${id}/pickup`, plan)).status, 409);
  await request('POST', `/api/conversations/${id}/offers`, { amount: listing.price });

  for (const bad of [
    { ...plan, date: '2026-02-30' },
    { ...plan, date: nyDay(-2) },
    { ...plan, date: nyDay(61) },
    { ...plan, time: '25:00' },
    { ...plan, place: '' },
    { ...plan, place: 'x'.repeat(101) },
  ]) {
    assert.equal((await request('POST', `/api/conversations/${id}/pickup`, bad)).status, 400, JSON.stringify(bad));
  }

  const proposed = await request('POST', `/api/conversations/${id}/pickup`, plan);
  assert.equal(proposed.status, 200);
  assert.deepEqual(
    { date: proposed.body.pickup.date, time: proposed.body.pickup.time, place: proposed.body.pickup.place, status: proposed.body.pickup.status },
    { ...plan, status: 'confirmed' }
  );
  assert.deepEqual(proposed.body.messages.slice(-2).map(m => [m.kind, m.event, m.mine]),
    [['pickup', 'proposed', true], ['pickup', 'confirmed', false]]);
  // Confirmed already: nothing left to confirm.
  assert.equal((await request('POST', `/api/conversations/${id}/pickup/confirm`)).status, 409);
});

test('the demo seller confirms the pickup Kwame proposed, and cannot propose one', async () => {
  const { request } = await demoUser();
  const kwame = (await request('GET', '/api/conversations')).body.find(c => c.otherName === 'Kwame A.');
  const thread = (await request('GET', `/api/conversations/${kwame._id}`)).body;
  assert.equal(thread.pickup.status, 'proposed');
  assert.equal(thread.pickup.time, '10:00');
  assert.equal(new Date(thread.pickup.date + 'T12:00:00Z').getUTCDay(), 6);

  const plan = { date: nyDay(2), time: '12:00', place: 'Bryant Park' };
  assert.equal((await request('POST', `/api/conversations/${kwame._id}/pickup`, plan)).status, 403);
  const confirmed = await request('POST', `/api/conversations/${kwame._id}/pickup/confirm`);
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.pickup.status, 'confirmed');
  assert.equal(last(confirmed.body).body, 'Great, see you then!');
});

// --- 2.13 Similar listings ---

test('similar listings share the category, leave the listing out, and are nearest first', async () => {
  const request = client();
  const sofa = await sampleListing(request, 'Chesterfield');
  const { status, body } = await request('GET', `/api/listings/${sofa._id}/similar`);

  assert.equal(status, 200);
  assert.ok(body.length > 0 && body.length <= 6);
  assert.ok(body.every(l => l.category === 'home' && l._id !== sofa._id && l.distance === undefined));
  // Nearest to the sofa's point first.
  const dist = l => Math.hypot(l.latitude - sofa.latitude, (l.longitude - sofa.longitude) * Math.cos(sofa.latitude * Math.PI / 180));
  const d = body.map(dist);
  for (let i = 1; i < d.length; i++) assert.ok(d[i] >= d[i - 1] - 0.003);

  assert.equal((await request('GET', '/api/listings/not-an-id/similar')).status, 400);
  assert.equal((await request('GET', `/api/listings/${new ObjectId()}/similar`)).status, 404);
});

test('a listing the visitor bought leaves their similar listings', async () => {
  const { request } = await signedInUser();
  const { listing } = await buy(request, 'Succulent');
  const sofa = await sampleListing(request, 'Chesterfield');
  const similar = (await request('GET', `/api/listings/${sofa._id}/similar`)).body;
  assert.ok(!similar.some(l => l._id === listing._id));
});

// --- 2.14 Reports ---

test('reporting a listing needs an account, a reason, and someone else\'s listing', async () => {
  const sofa = await sampleListing(client(), 'Chesterfield');
  assert.equal((await client()('POST', `/api/listings/${sofa._id}/report`, { reason: 'scam' })).status, 401);

  const { request } = await signedInUser();
  assert.equal((await request('POST', `/api/listings/${sofa._id}/report`, { reason: 'because' })).status, 400);
  assert.equal((await request('POST', `/api/listings/${sofa._id}/report`, { reason: 'scam', note: 'x'.repeat(501) })).status, 400);
  assert.equal((await request('POST', `/api/listings/${new ObjectId()}/report`, { reason: 'scam' })).status, 404);
  const own = await request('POST', '/api/listings', { title: 'My own lamp', price: '5' });
  assert.equal((await request('POST', `/api/listings/${own.body._id}/report`, { reason: 'scam' })).status, 400);
});

test('a reported listing is kept on file and gone for the reporter, even after signing in again', async () => {
  const { request, credentials } = await signedInUser();
  const camera = await sampleListing(request, 'Polaroid');

  const res = await request('POST', `/api/listings/${camera._id}/report`, { reason: 'wrong-category', note: 'Not a camera?' });
  assert.equal(res.status, 204);
  const report = await (await getDB()).collection('reports').findOne({ listingId: camera._id });
  assert.equal(report.reason, 'wrong-category');
  assert.equal(report.note, 'Not a camera?');

  const gone = async r => {
    assert.equal((await r('GET', `/api/listings/${camera._id}`)).status, 404);
    const search = (await r('GET', '/api/listings/search?q=Polaroid')).body;
    assert.equal(search.total, 0);
  };
  await gone(request);

  await request('POST', '/api/auth/logout');
  assert.equal((await request('POST', '/api/auth/login', credentials)).status, 200);
  await gone(request);

  // Everyone else still sees it.
  assert.equal((await client()('GET', `/api/listings/${camera._id}`)).status, 200);
});
