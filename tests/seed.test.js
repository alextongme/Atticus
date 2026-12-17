// The seed runs on every boot and on every demo login, so it must not
// duplicate data.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');
const { MemoryDb } = require('../lib/memoryDb');
const { ensureDemoData, DEMO_USERNAME } = require('../lib/seed');
const { CONDITIONS } = require('../lib/catalog');

test('ensureDemoData creates the demo user with a hashed password and three listings', async () => {
  const db = new MemoryDb();
  const user = await ensureDemoData(db);

  assert.equal(user.username, DEMO_USERNAME);
  assert.notEqual(user.password, 'demo');
  assert.ok(bcrypt.compareSync('demo', user.password));

  const listings = await db.collection('listings').find({}).toArray();
  assert.equal(listings.length, 3);
  for (const listing of listings) {
    assert.equal(listing.sellerId, String(user._id));
    assert.equal(typeof listing.price, 'number');
    assert.ok(CONDITIONS.includes(listing.condition), listing.title);
    assert.equal(listing.email, undefined);
  }
});

test('ensureDemoData is idempotent', async () => {
  const db = new MemoryDb();
  const first = await ensureDemoData(db);
  const second = await ensureDemoData(db);

  assert.equal(String(second._id), String(first._id));
  assert.equal(await db.collection('users').countDocuments(), 1);
  assert.equal(await db.collection('listings').countDocuments(), 3);
});
