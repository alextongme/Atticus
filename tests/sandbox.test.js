// Sandboxes expire after a day, and the one-time reset clears whatever
// visitors wrote into the shared data before sandboxes existed.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { MemoryDb } = require('../lib/memoryDb');
const { ensureDemoData } = require('../lib/seed');
const { ensureMoreSellers } = require('../lib/seedMore');
const { SANDBOX_TTL, expireSandboxes, cloneSeedUser, resetSharedDataOnce } = require('../lib/sandbox');

test('expireSandboxes deletes sandboxes older than a day and keeps the rest', async () => {
  const db = new MemoryDb();
  const demo = await ensureDemoData(db);
  const fresh = await cloneSeedUser(db, demo);
  const old = await cloneSeedUser(db, demo);
  await db.collection('users').updateOne(
    { _id: old._id },
    { $set: { createdAt: new Date(Date.now() - SANDBOX_TTL - 1000) } }
  );
  const photos = db.collection('photos');
  await photos.insertMany([{ sandbox: old.sandbox }, { sandbox: fresh.sandbox }]);

  await expireSandboxes(db);

  assert.equal(await db.collection('users').findOne({ _id: old._id }), null);
  assert.equal(await db.collection('listings').countDocuments({ sandbox: old.sandbox }), 0);
  assert.equal(await db.collection('listings').countDocuments({ sandbox: fresh.sandbox }), 3);
  assert.equal(await db.collection('listings').countDocuments({ sandbox: null }), 3);
  assert.equal(await photos.countDocuments({ sandbox: old.sandbox }), 0);
  assert.equal(await photos.countDocuments({ sandbox: fresh.sandbox }), 1);
});

test('resetSharedDataOnce rebuilds the seed once, then leaves it alone', async () => {
  const db = new MemoryDb();
  const demo = await ensureDemoData(db);
  await ensureMoreSellers(db);
  const seedCount = await db.collection('listings').countDocuments();

  // What the shared demo used to collect: a visitor's account and listing,
  // and a demo listing renamed through the shared demo login.
  await db.collection('users').insertOne({ username: 'visitor', password: 'x' });
  await db.collection('listings').insertOne({ sellerId: String(demo._id), username: 'demo', title: 'Something rude' });
  await db.collection('listings').updateOne({ title: 'Korilakkuma Plush Collectible' }, { $set: { title: 'Also rude' } });

  const boot = async () => {
    await resetSharedDataOnce(db);
    await ensureDemoData(db);
    await ensureMoreSellers(db);
  };
  await boot();

  const titles = (await db.collection('listings').find({}).toArray()).map(l => l.title);
  assert.equal(titles.length, seedCount);
  assert.ok(titles.includes('Korilakkuma Plush Collectible'));
  assert.ok(!titles.includes('Something rude') && !titles.includes('Also rude'));
  assert.equal(await db.collection('users').findOne({ username: 'visitor' }), null);

  // A later boot keeps every row, sandboxes included.
  const visitor = await cloneSeedUser(db, await ensureDemoData(db));
  await boot();
  assert.equal(await db.collection('listings').countDocuments({ sandbox: visitor.sandbox }), 3);
  assert.equal(await db.collection('listings').countDocuments({ sandbox: null }), seedCount);
});
