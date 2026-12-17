// Every visitor works in a private sandbox. Seed rows (no `sandbox` field) are
// what everyone sees and nobody can change; whatever a visitor creates is
// stamped with their sandbox and shown only to them. Sandboxes last a day.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { ObjectId } = require('mongodb');
const { DEMO_USERNAME } = require('./seed');
const { seedDemoInbox } = require('./messages');

const SANDBOX_TTL = 24 * 60 * 60 * 1000;
const SALT_ROUNDS = 10;

// The listings a session may see: the seed, plus its own sandbox. A visitor
// signed into a copy of a seed account sees their copies of its listings
// instead of the originals, so nothing shows up twice. A listing the visitor
// reported is gone for them. It sits under $nor, the one key no caller adds
// to the filter themselves (they add _id, $and, sellerId and others).
function visibleListings(session) {
  let filter = { sandbox: null };
  if (session.sandbox) {
    if (session.clonedFrom) filter.sellerId = { $ne: session.clonedFrom };
    filter = { $or: [filter, { sandbox: session.sandbox }] };
  }
  const hidden = (session.hiddenListings || []).filter(id => ObjectId.isValid(id)).map(id => new ObjectId(id));
  return hidden.length ? { ...filter, $nor: [{ _id: { $in: hidden } }] } : filter;
}

// Delete a listing's uploaded photos: its `photos` rows. Seed photos sit in
// public/ and are shared by every copy of a listing, so only /uploads/ ones go.
async function removeListingPhotos(db, listing) {
  const ids = (listing.images || [])
    .filter(image => typeof image === 'string' && image.startsWith('/uploads/'))
    .map(image => image.slice('/uploads/'.length))
    .filter(id => ObjectId.isValid(id))
    .map(id => new ObjectId(id));
  if (ids.length) await db.collection('photos').deleteMany({ _id: { $in: ids } });
}

// Delete sandboxes older than a day: their accounts, listings and photos.
async function expireSandboxes(db) {
  const cutoff = new Date(Date.now() - SANDBOX_TTL);
  const expired = await db.collection('users')
    .find({ sandbox: { $ne: null }, createdAt: { $lt: cutoff } }).toArray();
  if (!expired.length) return;

  const sandboxes = expired.map(u => u.sandbox);
  await db.collection('photos').deleteMany({ sandbox: { $in: sandboxes } });
  await db.collection('listings').deleteMany({ sandbox: { $in: sandboxes } });
  await db.collection('conversations').deleteMany({ sandbox: { $in: sandboxes } });
  await db.collection('messages').deleteMany({ sandbox: { $in: sandboxes } });
  await db.collection('reviews').deleteMany({ sandbox: { $in: sandboxes } });
  await db.collection('reports').deleteMany({ sandbox: { $in: sandboxes } });
  await db.collection('users').deleteMany({ sandbox: { $in: sandboxes } });
}

// A seed account is shared by every visitor, so signing in to one gives a
// private copy of it: same name and listings, a fresh sandbox, and a password
// nobody knows.
async function cloneSeedUser(db, seedUser) {
  await expireSandboxes(db);

  const sandbox = crypto.randomUUID();
  const seedId = String(seedUser._id);
  const username = `${seedUser.username}-${crypto.randomBytes(3).toString('hex')}`;
  const { _id, password, ...profile } = seedUser;
  const result = await db.collection('users').insertOne({
    ...profile,
    username,
    password: await bcrypt.hash(crypto.randomBytes(24).toString('hex'), SALT_ROUNDS),
    favoriteListings: [...(seedUser.favoriteListings || [])],
    sandbox,
    clonedFrom: seedId,
    createdAt: new Date(),
  });

  const sellerId = String(result.insertedId);
  const seedListings = await db.collection('listings').find({ sellerId: seedId, sandbox: null }).toArray();
  if (seedListings.length) {
    await db.collection('listings').insertMany(seedListings.map(({ _id, ...listing }) => ({
      ...listing,
      sellerId,
      username,
      images: [...(listing.images || [])],
      favoriteUsers: [...(listing.favoriteUsers || [])],
      sandbox,
    })));
  }

  const clone = await db.collection('users').findOne({ _id: result.insertedId });
  if (seedUser.username === DEMO_USERNAME) await seedDemoInbox(db, clone);
  return clone;
}

// Before sandboxes, visitors wrote straight into the shared data: their
// accounts and listings, and edits to the demo account's own listings, all
// look like seed rows. Once per database, delete every row without a sandbox
// so the seed is rebuilt from the code on the same boot. The seed only adds
// to a seller with no listings, so a change to existing seed rows ships with
// a new marker. 2026-12-11: the demo account's email moved from a real
// company's domain to example.com, and every seed listing got the `location`
// point that ?near searches. 2026-12-17 (Atticus): seed listings no longer
// carry their seller's email and phone. 2026-12-17, later: sellers got a
// member-since date, past sales and ratings, and two listings a price drop.
const RESET_MARKER = 'shared-data-reset-2026-12-atticus-sellers';

async function resetSharedDataOnce(db) {
  const meta = db.collection('meta');
  if (await meta.findOne({ name: RESET_MARKER })) return;
  await db.collection('listings').deleteMany({ sandbox: null });
  await db.collection('users').deleteMany({ sandbox: null });
  await db.collection('reviews').deleteMany({ sandbox: null });
  await meta.insertOne({ name: RESET_MARKER, at: new Date() });
}

module.exports = {
  SANDBOX_TTL,
  visibleListings,
  removeListingPhotos,
  expireSandboxes,
  cloneSeedUser,
  resetSharedDataOnce,
};
