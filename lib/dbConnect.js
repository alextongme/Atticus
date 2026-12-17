const { MongoClient } = require('mongodb');
const { MemoryDb } = require('./memoryDb');
const { ensureDemoData } = require('./seed');
const { ensureMoreSellers } = require('./seedMore');
const { ensureSeedReviews } = require('./reviews');
const { resetSharedDataOnce } = require('./sandbox');

const uri = process.env.MONGODB_URI;
const dbName = process.env.DB_NAME || 'bargain';

let dbPromise;
let client = null;

// Use a real cluster when one is configured and reachable; otherwise fall back
// to the in-memory store so the public demo always works.
async function openDB() {
  if (!uri) {
    console.log('No MONGODB_URI set — using the in-memory demo store.');
    return new MemoryDb();
  }
  try {
    console.log('Connecting to MongoDB...');
    // On Vercel each running copy of the function opens its own pool, and a
    // free Atlas cluster allows 500 connections in all, so keep each pool small.
    client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000, maxPoolSize: 10 });
    await client.connect();
    console.log('MongoDB connected');
    const db = client.db(dbName);
    // ?near on the listing routes runs $geoNear on the approximate point (see
    // lib/geo.js), which needs this index. With two 2dsphere indexes on the
    // collection (an older one on `location`), $geoNear names its key.
    await db.collection('listings').createIndex({ approxLocation: '2dsphere' });
    // Search filters on these and sorts by the last two.
    await db.collection('listings').createIndex({ status: 1 });
    await db.collection('listings').createIndex({ category: 1 });
    await db.collection('listings').createIndex({ price: 1 });
    await db.collection('listings').createIndex({ createdAt: -1 });
    // A seller's page reads their ratings.
    await db.collection('reviews').createIndex({ subjectId: 1 });
    // MongoDB deletes a session row itself once its `expires` time has passed.
    await db.collection('sessions').createIndex({ expires: 1 }, { expireAfterSeconds: 0 });
    return db;
  } catch (err) {
    console.warn(`MongoDB unreachable (${err.message}) — using the in-memory demo store.`);
    return new MemoryDb();
  }
}

async function getDB() {
  if (!dbPromise) {
    dbPromise = openDB()
      .then(async db => {
        await resetSharedDataOnce(db);
        await ensureDemoData(db);
        await ensureMoreSellers(db);
        await ensureSeedReviews(db);
        return db;
      })
      .catch(err => {
        dbPromise = null;
        throw err;
      });
  }
  return dbPromise;
}

// Close the MongoDB connection, if there is one, so a test process can exit.
async function closeDB() {
  const open = client;
  client = null;
  dbPromise = null;
  if (open) await open.close();
}

module.exports = { getDB, closeDB };
