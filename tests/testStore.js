// Picks the store the HTTP tests run against. Require it before ../server.
//
// With TEST_MONGODB_URI set (CI sets it), they run against that MongoDB, in a
// database of their own that is dropped at the end, so the in-memory store is
// checked against the real driver. Without it they use the in-memory store
// and need no database and no network.
const assert = require('node:assert/strict');

const url = process.env.TEST_MONGODB_URI;
if (url) {
  process.env.MONGODB_URI = url;
  process.env.DB_NAME = `atticus-test-${process.pid}`;
} else {
  delete process.env.MONGODB_URI; // never reach for a real cluster from a test
}
process.env.NODE_ENV = 'test'; // the session cookie is HTTPS-only in production

// From before(): with TEST_MONGODB_URI set, fail at once if the app fell back
// to the in-memory store instead of connecting.
async function openStore() {
  const { getDB } = require('../lib/dbConnect');
  const { MemoryDb } = require('../lib/memoryDb');
  const db = await getDB();
  if (url) assert.ok(!(db instanceof MemoryDb), 'could not connect to TEST_MONGODB_URI');
}

// From after(): drop the test database and close the connection.
async function closeStore() {
  const { getDB, closeDB } = require('../lib/dbConnect');
  if (url) await (await getDB()).dropDatabase();
  await closeDB();
}

module.exports = { openStore, closeStore };
