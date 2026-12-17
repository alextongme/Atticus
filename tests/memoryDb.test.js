// The in-memory store stands in for MongoDB on the public demo, so its query
// and update operators have to behave like the driver calls the routes make.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ObjectId } = require('mongodb');
const { MemoryDb } = require('../lib/memoryDb');

const listings = async docs => {
  const col = new MemoryDb().collection('listings');
  await col.insertMany(docs);
  return col;
};

test('insertOne assigns an ObjectId that findOne can look up', async () => {
  const col = new MemoryDb().collection('listings');
  const { insertedId } = await col.insertOne({ title: 'Lamp' });

  assert.ok(insertedId instanceof ObjectId);
  // The routes rebuild the id from a URL string, so match on a fresh instance.
  const found = await col.findOne({ _id: new ObjectId(String(insertedId)) });
  assert.equal(found.title, 'Lamp');
  assert.equal(await col.findOne({ _id: new ObjectId() }), null);
});

test('find matches every field in the filter', async () => {
  const col = await listings([
    { title: 'Lamp', sellerId: 'a' },
    { title: 'Lamp', sellerId: 'b' },
    { title: 'Desk', sellerId: 'a' },
  ]);

  const found = await col.find({ title: 'Lamp', sellerId: 'a' }).toArray();
  assert.equal(found.length, 1);
  assert.equal(await col.countDocuments({ sellerId: 'a' }), 2);
  assert.equal(await col.countDocuments(), 3);
});

test('$regex honours $options and skips non-string values', async () => {
  const col = await listings([{ title: 'MacBook Pro' }, { title: 'Notebook' }, { title: 42 }]);

  const insensitive = await col.find({ title: { $regex: 'book', $options: 'i' } }).toArray();
  assert.deepEqual(insensitive.map(d => d.title), ['MacBook Pro', 'Notebook']);

  const sensitive = await col.find({ title: { $regex: 'book' } }).toArray();
  assert.deepEqual(sensitive.map(d => d.title), ['Notebook']);
});

test('$in matches ObjectIds by value', async () => {
  const col = await listings([{ title: 'Lamp' }, { title: 'Desk' }, { title: 'Chair' }]);
  const [lamp, , chair] = col.docs;

  const ids = [lamp._id, chair._id].map(id => new ObjectId(String(id)));
  const found = await col.find({ _id: { $in: ids } }).toArray();
  assert.deepEqual(found.map(d => d.title), ['Lamp', 'Chair']);
});

test('$nor leaves out a document that matches any of its filters', async () => {
  const col = await listings([{ title: 'Lamp' }, { title: 'Desk', status: 'sold' }, { title: 'Chair' }]);
  const [lamp] = col.docs;

  const found = await col.find({ $nor: [{ _id: { $in: [new ObjectId(String(lamp._id))] } }, { status: 'sold' }] }).toArray();
  assert.deepEqual(found.map(d => d.title), ['Chair']);
});

test('$nin leaves out ObjectIds by value, and $ne matches a missing field', async () => {
  const col = await listings([{ title: 'Lamp' }, { title: 'Desk', status: 'sold' }, { title: 'Chair' }]);
  const [lamp] = col.docs;

  const found = await col.find({ _id: { $nin: [new ObjectId(String(lamp._id))] }, status: { $ne: 'sold' } }).toArray();
  assert.deepEqual(found.map(d => d.title), ['Chair']);
});

test('updateOne applies $set and reports when nothing matched', async () => {
  const col = await listings([{ title: 'Lamp', price: 10 }]);

  assert.deepEqual(await col.updateOne({ title: 'Lamp' }, { $set: { price: 12 } }), {
    matchedCount: 1,
    modifiedCount: 1,
  });
  assert.equal((await col.findOne({ title: 'Lamp' })).price, 12);

  assert.deepEqual(await col.updateOne({ title: 'Desk' }, { $set: { price: 1 } }), {
    matchedCount: 0,
    modifiedCount: 0,
  });
});

test('updateOne with upsert inserts the filter\'s fields plus the update, once', async () => {
  const col = new MemoryDb().collection('sessions');

  const first = await col.updateOne({ _id: 'abc' }, { $set: { session: '{}', n: 1 } }, { upsert: true });
  assert.equal(first.upsertedId, 'abc');
  assert.deepEqual(await col.findOne({ _id: 'abc' }), { _id: 'abc', session: '{}', n: 1 });

  const second = await col.updateOne({ _id: 'abc' }, { $set: { n: 2 } }, { upsert: true });
  assert.deepEqual(second, { matchedCount: 1, modifiedCount: 1 });
  assert.equal((await col.find({}).toArray()).length, 1);
  assert.equal((await col.findOne({ _id: 'abc' })).n, 2);

  // An operator in the filter is not copied into the new document.
  await col.updateOne({ name: 'x', n: { $lt: 0 } }, { $set: { tag: 1 } }, { upsert: true });
  const made = await col.findOne({ name: 'x' });
  assert.equal(made.tag, 1);
  assert.equal('n' in made, false);
  assert.ok(made._id instanceof ObjectId);
});

test('$addToSet does not add a value twice and $pull removes it', async () => {
  const col = await listings([{ title: 'Lamp' }]);

  await col.updateOne({ title: 'Lamp' }, { $addToSet: { favoriteUsers: 'ana' } });
  await col.updateOne({ title: 'Lamp' }, { $addToSet: { favoriteUsers: 'ana' } });
  await col.updateOne({ title: 'Lamp' }, { $addToSet: { favoriteUsers: 'ben' } });
  assert.deepEqual((await col.findOne({ title: 'Lamp' })).favoriteUsers, ['ana', 'ben']);

  await col.updateOne({ title: 'Lamp' }, { $pull: { favoriteUsers: 'ana' } });
  assert.deepEqual((await col.findOne({ title: 'Lamp' })).favoriteUsers, ['ben']);
});

test('findOneAndUpdate returns the document before or after the update', async () => {
  const col = await listings([{ title: 'Lamp', price: 10 }]);

  const before = await col.findOneAndUpdate({ title: 'Lamp' }, { $set: { price: 11 } });
  assert.equal(before.price, 10);

  const after = await col.findOneAndUpdate(
    { title: 'Lamp' },
    { $set: { price: 12 } },
    { returnDocument: 'after' }
  );
  assert.equal(after.price, 12);

  assert.equal(await col.findOneAndUpdate({ title: 'Desk' }, { $set: { price: 1 } }), null);
});

test('deleteOne removes one matching document', async () => {
  const col = await listings([{ title: 'Lamp' }, { title: 'Lamp' }]);

  assert.deepEqual(await col.deleteOne({ title: 'Lamp' }), { deletedCount: 1 });
  assert.equal(await col.countDocuments({ title: 'Lamp' }), 1);
  assert.deepEqual(await col.deleteOne({ title: 'Desk' }), { deletedCount: 0 });
});

const point = (lat, lng) => ({ type: 'Point', coordinates: [lng, lat] });

test('$geoNear lists the matching points nearest first, with their distance in meters', async () => {
  const col = await listings([
    { title: 'Far', location: point(0, 1) },
    { title: 'Here', location: point(0, 0) },
    { title: 'Hidden', location: point(0, 0.5), sandbox: 'x' },
    { title: 'Nowhere' },
  ]);
  const stage = { near: point(0, 0), key: 'location', distanceField: 'distance', spherical: true, query: { sandbox: null } };

  const found = await col.aggregate([{ $geoNear: stage }]).toArray();
  assert.deepEqual(found.map(d => d.title), ['Here', 'Far']);
  assert.equal(found[0].distance, 0);
  // One degree along the equator, on MongoDB's 6378.1 km sphere.
  assert.ok(Math.abs(found[1].distance - 111318.8) < 1);
  // The stored documents are not changed.
  assert.equal((await col.findOne({ title: 'Far' })).distance, undefined);

  const within = await col.aggregate([{ $geoNear: { ...stage, maxDistance: 1000 } }]).toArray();
  assert.deepEqual(within.map(d => d.title), ['Here']);
  const first = await col.aggregate([{ $geoNear: stage }, { $limit: 1 }]).toArray();
  assert.deepEqual(first.map(d => d.title), ['Here']);
});

test('aggregate refuses a stage the store does not have', async () => {
  const col = await listings([{ title: 'Lamp' }]);

  assert.throws(() => col.aggregate([{ $group: { _id: null } }]), /no \$group stage/);
});
