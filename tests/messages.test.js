// HTTP tests for messaging, agreed prices and the (pretend) ways to pay, run
// against the in-memory store or a real MongoDB, like api.test.js.
const { openStore, closeStore } = require('./testStore');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const app = require('../server');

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

// Each client is a visitor at its own address, so the sign-in rate limit
// counts them apart (see api.test.js).
let clientCount = 0;
function client() {
  let cookie = '';
  const n = ++clientCount;
  const address = `10.1.${Math.floor(n / 256)}.${n % 256}`;
  return async function request(method, path, body) {
    const headers = { 'x-forwarded-for': address };
    if (cookie) headers.cookie = cookie;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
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
  const username = `buyer${++userCount}`;
  const request = client();
  await request('POST', '/api/auth/signup', { username, password: 'correct horse', fullname: 'Test Buyer' });
  assert.equal((await request('POST', '/api/auth/login', { username, password: 'correct horse' })).status, 200);
  return request;
}

// A seed listing from one of the sample sellers, with its asking price.
async function sampleListing(request, title) {
  const { listings } = (await request('GET', '/api/listings/search?q=' + encodeURIComponent(title))).body;
  assert.ok(listings.length, `no listing matching ${title}`);
  return listings[0];
}

const last = thread => thread.messages[thread.messages.length - 1];

test('the demo account is called Mike Demo, on its profile and as a seller', async () => {
  const { user } = await demoUser();
  assert.equal(user.name, 'Mike Demo');

  const { body } = await client()('GET', '/api/listings/search?q=macbook');
  assert.equal(body.listings[0].sellerName, 'Mike Demo');
});

test('the demo inbox opens with two buyer conversations, one unread', async () => {
  const { request } = await demoUser();
  const { status, body } = await request('GET', '/api/conversations');

  assert.equal(status, 200);
  assert.equal(body.length, 2);
  assert.ok(body.every(c => c.role === 'seller'));
  assert.deepEqual(body.map(c => c.otherName).sort(), ['Kwame A.', 'Priya K.']);
  assert.equal((await request('GET', '/api/conversations/unread')).body.count, 1);
});

test('messaging a seller starts a conversation, and the seller answers once', async () => {
  const request = await signedInUser();
  const listing = await sampleListing(request, 'MacBook');

  const first = await request('POST', `/api/listings/${listing._id}/messages`, { body: 'Is this still available?' });
  assert.equal(first.status, 201);
  assert.equal(first.body.role, 'buyer');
  assert.equal(first.body.otherName, 'Mike Demo');
  assert.deepEqual(first.body.messages.map(m => m.mine), [true, false]);

  // Writing again goes to the same conversation, with no second automatic answer.
  const again = await request('POST', `/api/listings/${listing._id}/messages`, { body: 'Great, thanks.' });
  assert.equal(again.body._id, first.body._id);
  assert.equal(again.body.messages.length, 3);
  const inbox = (await request('GET', '/api/conversations')).body;
  assert.equal(inbox.length, 1);
  // The answer came back while the visitor was in the conversation, so it is already read.
  assert.equal(inbox[0].unread, false);
});

test('a message must be text, and your own listing cannot be messaged', async () => {
  const { request } = await demoUser();
  const own = (await request('GET', '/api/profile')).body.listings[0];
  const other = await sampleListing(request, 'MacBook');

  assert.equal((await request('POST', `/api/listings/${own._id}/messages`, { body: 'hi' })).status, 400);
  assert.equal((await request('POST', `/api/listings/${other._id}/messages`, { body: '   ' })).status, 400);
  assert.equal((await request('POST', `/api/listings/${other._id}/messages`, { body: { a: 1 } })).status, 400);
  assert.equal((await client()('POST', `/api/listings/${other._id}/messages`, { body: 'hi' })).status, 401);
});

test('a low offer is declined with a counter; accepting the counter agrees the price', async () => {
  const request = await signedInUser();
  const listing = await sampleListing(request, 'MacBook');
  const start = await request('POST', `/api/listings/${listing._id}/messages`, { body: 'Hi' });
  const id = start.body._id;

  const low = await request('POST', `/api/conversations/${id}/offers`, { amount: 200 });
  assert.equal(low.status, 200);
  const counter = last(low.body);
  assert.equal(counter.kind, 'offer');
  assert.equal(counter.mine, false);
  assert.equal(counter.status, 'pending');
  assert.ok(counter.amount > 200 && counter.amount < listing.price);
  assert.equal(low.body.agreedPrice, null);

  const accepted = await request('POST', `/api/conversations/${id}/offers/${counter._id}/accept`);
  assert.equal(accepted.body.agreedPrice, counter.amount);

  // Once agreed, the price is settled: no new offers, and the counter cannot be answered again.
  assert.equal((await request('POST', `/api/conversations/${id}/offers`, { amount: 5 })).status, 409);
  assert.equal((await request('POST', `/api/conversations/${id}/offers/${counter._id}/decline`)).status, 409);
});

test('a fair offer is accepted at once', async () => {
  const request = await signedInUser();
  const listing = await sampleListing(request, 'MacBook');
  const { body } = await request('POST', `/api/listings/${listing._id}/messages`, { body: 'Hi' });

  const offer = await request('POST', `/api/conversations/${body._id}/offers`, { amount: listing.price - 50 });
  assert.equal(offer.body.agreedPrice, listing.price - 50);
  assert.equal(last(offer.body).event, 'accepted');
});

test('an offer must be a price above $0', async () => {
  const request = await signedInUser();
  const listing = await sampleListing(request, 'MacBook');
  const { body } = await request('POST', `/api/listings/${listing._id}/messages`, { body: 'Hi' });

  for (const amount of [0, -5, 'abc', null, { a: 1 }]) {
    assert.equal((await request('POST', `/api/conversations/${body._id}/offers`, { amount })).status, 400);
  }
});

test('the buyer picks one way to pay, only after a price is agreed', async () => {
  const request = await signedInUser();
  const listing = await sampleListing(request, 'MacBook');
  const { body } = await request('POST', `/api/listings/${listing._id}/messages`, { body: 'Hi' });
  const id = body._id;

  assert.equal((await request('POST', `/api/conversations/${id}/payment`, { method: 'venmo' })).status, 409);
  await request('POST', `/api/conversations/${id}/offers`, { amount: listing.price });

  assert.equal((await request('POST', `/api/conversations/${id}/payment`, { method: 'bitcoin' })).status, 400);
  const paid = await request('POST', `/api/conversations/${id}/payment`, { method: 'paypal' });
  assert.equal(paid.status, 200);
  assert.equal(paid.body.paymentMethod, 'paypal');
  assert.ok(paid.body.messages.some(m => m.kind === 'payment' && m.method === 'paypal' && m.mine));
  assert.equal((await request('POST', `/api/conversations/${id}/payment`, { method: 'card' })).status, 409);
});

test('as the seller, accepting a buyer\'s offer agrees the price and the buyer picks how to pay', async () => {
  const { request } = await demoUser();
  const inbox = (await request('GET', '/api/conversations')).body;
  const priya = inbox.find(c => c.otherName === 'Priya K.');
  const thread = (await request('GET', `/api/conversations/${priya._id}`)).body;
  const offer = thread.messages.find(m => m.kind === 'offer' && m.status === 'pending');

  // The seller cannot pay, and opening the thread marked it read.
  assert.equal((await request('POST', `/api/conversations/${priya._id}/payment`, { method: 'venmo' })).status, 403);
  assert.equal((await request('GET', '/api/conversations/unread')).body.count, 0);

  const accepted = await request('POST', `/api/conversations/${priya._id}/offers/${offer._id}/accept`);
  assert.equal(accepted.body.agreedPrice, 400);
  assert.equal(accepted.body.paymentMethod, 'venmo');
});

test('as the seller, a price the buyer accepts is followed by the buyer picking how to pay and a pickup', async () => {
  const { request } = await demoUser();
  const priya = (await request('GET', '/api/conversations')).body.find(c => c.otherName === 'Priya K.');

  // $425 is under the 95% of $450 a sample buyer pays, so Priya takes it.
  const offered = await request('POST', `/api/conversations/${priya._id}/offers`, { amount: 425 });
  assert.equal(offered.body.agreedPrice, 425);
  assert.equal(offered.body.paymentMethod, 'venmo');
  const [paid, pickup] = offered.body.messages.slice(-2);
  assert.equal(paid.kind, 'payment');
  assert.equal(paid.mine, false);
  assert.equal(pickup.kind, 'pickup');
  assert.equal(pickup.event, 'proposed');
  assert.equal(offered.body.pickup.status, 'proposed');
});

test('the buyers in the demo inbox answer the seller once, unless the seller already wrote', async () => {
  const { request } = await demoUser();
  const inbox = (await request('GET', '/api/conversations')).body;
  const priya = inbox.find(c => c.otherName === 'Priya K.');
  const kwame = inbox.find(c => c.otherName === 'Kwame A.');

  const first = await request('POST', `/api/conversations/${priya._id}/messages`, { body: 'Yes, still available!' });
  assert.deepEqual(first.body.messages.slice(-2).map(m => m.mine), [true, false]);
  const second = await request('POST', `/api/conversations/${priya._id}/messages`, { body: 'Thursday works.' });
  assert.equal(last(second.body).mine, true);

  const done = await request('POST', `/api/conversations/${kwame._id}/messages`, { body: 'See you then.' });
  assert.equal(last(done.body).mine, true);
});

test('a conversation is private to its sandbox', async () => {
  const { request } = await demoUser();
  const [conv] = (await request('GET', '/api/conversations')).body;
  const stranger = await signedInUser();

  assert.equal((await stranger('GET', `/api/conversations/${conv._id}`)).status, 404);
  assert.equal((await stranger('POST', `/api/conversations/${conv._id}/messages`, { body: 'hi' })).status, 404);
  assert.equal((await stranger('GET', '/api/conversations/not-an-id')).status, 404);
  assert.equal((await client()('GET', '/api/conversations')).status, 401);
});

// --- Listing status: available, pending, sold ---

const statusIn = async (request, id) => (await request('GET', `/api/listings/${id}`)).body.status;
const inBrowse = async (request, id) => (await request('GET', '/api/listings')).body.some(l => l._id === id);

test('an agreed price marks a seed listing pending for that buyer only, and paying marks it sold', async () => {
  const request = await signedInUser();
  const someoneElse = await signedInUser();
  const listing = await sampleListing(request, 'MacBook');
  assert.equal(listing.status, 'available');
  const { body } = await request('POST', `/api/listings/${listing._id}/messages`, { body: 'Hi' });

  await request('POST', `/api/conversations/${body._id}/offers`, { amount: listing.price });
  assert.equal(await statusIn(request, listing._id), 'pending');
  assert.ok(await inBrowse(request, listing._id));

  await request('POST', `/api/conversations/${body._id}/payment`, { method: 'cash' });
  assert.equal(await statusIn(request, listing._id), 'sold');
  assert.ok(!(await inBrowse(request, listing._id)));
  const search = (await request('GET', '/api/listings/search?q=macbook')).body.listings;
  assert.ok(!search.some(l => l._id === listing._id));
  // The thread goes on: the buyer can still write to the seller.
  assert.equal((await request('POST', `/api/listings/${listing._id}/messages`, { body: 'On my way' })).status, 201);

  // Nobody else's world changed.
  assert.equal(await statusIn(someoneElse, listing._id), 'available');
  assert.ok(await inBrowse(someoneElse, listing._id));
  assert.ok(await inBrowse(client(), listing._id));
});

test('the demo copy starts with its armchairs sold, still on the account page', async () => {
  const { request } = await demoUser();
  const mine = (await request('GET', '/api/profile')).body.listings;
  const chairs = mine.find(l => /Armchairs/.test(l.title));
  const macbook = mine.find(l => /MacBook/.test(l.title));

  assert.equal(chairs.status, 'sold');
  assert.equal(macbook.status, 'available');
  assert.ok(!(await inBrowse(request, chairs._id)));
  assert.ok(await inBrowse(request, macbook._id));
});

test('a listing its seller marked sold takes no offer until it is back on sale', async () => {
  const { request } = await demoUser();
  const macbook = (await request('GET', '/api/profile')).body.listings.find(l => /MacBook/.test(l.title));
  const priya = (await request('GET', '/api/conversations')).body.find(c => c.otherName === 'Priya K.');
  const offer = (await request('GET', `/api/conversations/${priya._id}`)).body.messages
    .find(m => m.kind === 'offer' && m.status === 'pending');

  const sold = await request('PUT', `/api/listings/${macbook._id}/status`, { status: 'sold' });
  assert.equal(sold.status, 200);
  assert.equal(sold.body.status, 'sold');
  assert.equal((await request('POST', `/api/conversations/${priya._id}/offers/${offer._id}/accept`)).status, 409);
  assert.equal((await request('POST', `/api/conversations/${priya._id}/offers`, { amount: 440 })).status, 409);

  assert.equal((await request('PUT', `/api/listings/${macbook._id}/status`, { status: 'available' })).body.status, 'available');
  const accepted = await request('POST', `/api/conversations/${priya._id}/offers/${offer._id}/accept`);
  assert.equal(accepted.status, 200);
  // A sample buyer pays at once, so the sale goes straight to sold.
  assert.equal(await statusIn(request, macbook._id), 'sold');
});

test('only the seller sets a status, and only to sold or available', async () => {
  const { request } = await demoUser();
  const macbook = (await request('GET', '/api/profile')).body.listings.find(l => /MacBook/.test(l.title));
  const stranger = await signedInUser();
  const seed = await sampleListing(stranger, 'Chesterfield');

  for (const status of ['pending', 'gone', undefined, ['sold']]) {
    assert.equal((await request('PUT', `/api/listings/${macbook._id}/status`, { status })).status, 400, String(status));
  }
  assert.equal((await stranger('PUT', `/api/listings/${macbook._id}/status`, { status: 'sold' })).status, 404);
  assert.equal((await stranger('PUT', `/api/listings/${seed._id}/status`, { status: 'sold' })).status, 404);
  assert.equal((await client()('PUT', `/api/listings/${seed._id}/status`, { status: 'sold' })).status, 401);
  assert.equal((await request('PUT', '/api/listings/not-an-id/status', { status: 'sold' })).status, 400);
});

// --- Offers straight from a listing ---

test('an offer from the listing starts the conversation, and the seller answers it', async () => {
  const request = await signedInUser();
  const listing = await sampleListing(request, 'MacBook');

  const low = await request('POST', `/api/listings/${listing._id}/offers`, { amount: 200 });
  assert.equal(low.status, 201);
  assert.equal(low.body.role, 'buyer');
  assert.equal(low.body.messages[0].kind, 'offer');
  assert.equal(low.body.messages[0].mine, true);
  assert.equal(last(low.body).kind, 'offer'); // a counter-offer
  assert.equal(last(low.body).mine, false);

  // A second offer goes into the same conversation, and a fair one is taken.
  const fair = await request('POST', `/api/listings/${listing._id}/offers`, { amount: listing.price });
  assert.equal(fair.body._id, low.body._id);
  assert.equal(fair.body.agreedPrice, listing.price);
  assert.equal((await request('GET', '/api/conversations')).body.length, 1);
  assert.equal((await request('POST', `/api/listings/${listing._id}/offers`, { amount: 10 })).status, 409);
});

test('an offer from the listing needs a price, a session, someone else\'s listing and one not sold', async () => {
  const request = await signedInUser();
  const listing = await sampleListing(request, 'Chesterfield');
  for (const amount of [0, -1, 'abc', null]) {
    assert.equal((await request('POST', `/api/listings/${listing._id}/offers`, { amount })).status, 400);
  }
  assert.equal((await client()('POST', `/api/listings/${listing._id}/offers`, { amount: 500 })).status, 401);
  assert.equal((await request('POST', '/api/listings/not-an-id/offers', { amount: 5 })).status, 404);

  const { request: demo } = await demoUser();
  const chairs = (await demo('GET', '/api/profile')).body.listings.find(l => /Armchairs/.test(l.title));
  assert.equal((await demo('POST', `/api/listings/${chairs._id}/offers`, { amount: 5 })).status, 400);
});

// --- Limits on writing ---

test('one address may send 60 messages and make 30 offers in 15 minutes, by either route', async () => {
  const request = await signedInUser();
  const listing = await sampleListing(request, 'Chesterfield');
  const first = await request('POST', `/api/listings/${listing._id}/messages`, { body: 'Hi! Is this still available?' });
  assert.equal(first.status, 201);
  const conv = first.body._id;
  for (let i = 1; i < 60; i++) {
    assert.equal((await request('POST', `/api/conversations/${conv}/messages`, { body: `Question ${i}` })).status, 200);
  }
  const tooMany = await request('POST', `/api/conversations/${conv}/messages`, { body: 'One more' });
  assert.equal(tooMany.status, 429);
  assert.match(tooMany.body.error, /messages very fast/);
  assert.equal((await request('POST', `/api/listings/${listing._id}/messages`, { body: 'And again' })).status, 429);

  // Offers count apart from messages. Low offers keep the deal open.
  for (let i = 0; i < 15; i++) {
    assert.equal((await request('POST', `/api/listings/${listing._id}/offers`, { amount: 100 + i })).status, 201);
    assert.equal((await request('POST', `/api/conversations/${conv}/offers`, { amount: 100 + i })).status, 200);
  }
  assert.equal((await request('POST', `/api/listings/${listing._id}/offers`, { amount: 120 })).status, 429);
});
