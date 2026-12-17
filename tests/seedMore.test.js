// The extra sellers run on every boot, after the demo seed. They must not
// duplicate data, and the "watching" counts must agree with each user's
// favorites, the same way the favorite routes keep them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { MemoryDb } = require('../lib/memoryDb');
const { ensureDemoData, DEMO_USERNAME } = require('../lib/seed');
const { ensureMoreSellers, SELLERS } = require('../lib/seedMore');

const { CATEGORIES, CONDITIONS } = require('../lib/catalog');

async function seededDb() {
  const db = new MemoryDb();
  await ensureDemoData(db);
  await ensureMoreSellers(db);
  return db;
}

test('adds six sellers with four listings each, all with a photo and a New York location', async () => {
  const db = await seededDb();
  const listings = await db.collection('listings').find({}).toArray();
  const seeded = listings.filter(l => l.username !== DEMO_USERNAME);

  assert.equal(SELLERS.length, 6);
  assert.equal(seeded.length, 24);
  for (const listing of seeded) {
    assert.ok(CATEGORIES.includes(listing.category), listing.title);
    assert.ok(CONDITIONS.includes(listing.condition), listing.title);
    assert.equal(typeof listing.price, 'number');
    assert.match(listing.images[0], /^\/images\/listings\/.+\.jpg$/);
    assert.ok(listing.latitude > 40.6 && listing.latitude < 40.9, listing.title);
    assert.ok(listing.longitude > -74.1 && listing.longitude < -73.8, listing.title);
    assert.ok(!listing.favoriteUsers.includes(listing.username), 'sellers do not watch their own listings');
  }
});

test('every watcher has the listing in their favorites, and every favorite lists its watcher', async () => {
  const db = await seededDb();
  const listings = await db.collection('listings').find({}).toArray();
  const users = await db.collection('users').find({}).toArray();
  const byUsername = Object.fromEntries(users.map(u => [u.username, u]));
  const byId = Object.fromEntries(listings.map(l => [String(l._id), l]));

  for (const listing of listings) {
    for (const watcher of listing.favoriteUsers) {
      assert.ok(byUsername[watcher].favoriteListings.includes(String(listing._id)), `${watcher} / ${listing.title}`);
    }
  }
  for (const user of users) {
    for (const id of user.favoriteListings) {
      assert.ok(byId[id].favoriteUsers.includes(user.username), `${user.username} / ${id}`);
    }
  }
  assert.equal(byUsername[DEMO_USERNAME].favoriteListings.length, 4);
});

test('running the seed again adds nothing', async () => {
  const db = await seededDb();
  await ensureDemoData(db);
  await ensureMoreSellers(db);

  assert.equal(await db.collection('users').countDocuments(), 7);
  assert.equal(await db.collection('listings').countDocuments(), 27);
  const demo = await db.collection('users').findOne({ username: DEMO_USERNAME });
  assert.equal(demo.favoriteListings.length, 4);
});

test('seeded sellers cannot be signed into with an obvious password', async () => {
  const db = await seededDb();
  for (const seller of SELLERS) {
    const user = await db.collection('users').findOne({ username: seller.username });
    for (const guess of ['demo', seller.username, 'password', '']) {
      assert.equal(bcrypt.compareSync(guess, user.password), false);
    }
  }
});

test('leaves a real account that already uses a seller username alone', async () => {
  const db = new MemoryDb();
  await ensureDemoData(db);
  await db.collection('users').insertOne({
    name: 'Someone Real',
    username: 'maya_r',
    email: 'someone@real.test',
    password: bcrypt.hashSync('secret', 4),
    favoriteListings: [],
  });
  await ensureMoreSellers(db);

  const real = await db.collection('users').findOne({ username: 'maya_r' });
  assert.equal(await db.collection('listings').countDocuments({ sellerId: String(real._id) }), 0);
  assert.deepEqual(real.favoriteListings, []);
  assert.equal(await db.collection('listings').countDocuments(), 3 + 20);
});
