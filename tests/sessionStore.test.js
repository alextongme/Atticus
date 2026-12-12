// The session store keeps sessions in the database, so every copy of the app
// on Vercel sees the same ones. Runs on the in-memory store here.
const { openStore, closeStore } = require('./testStore');
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { promisify } = require('node:util');
const { DbSessionStore } = require('../lib/sessionStore');
const { getDB } = require('../lib/dbConnect');

const store = new DbSessionStore();
const get = promisify(store.get.bind(store));
const set = promisify(store.set.bind(store));
const destroy = promisify(store.destroy.bind(store));

const session = (expires, data = {}) => ({
  cookie: { originalMaxAge: 60000, expires: expires.toISOString(), httpOnly: true, path: '/' },
  ...data,
});

before(openStore);
after(closeStore);

test('a session that was set reads back the same, and is gone once destroyed', async () => {
  const sess = session(new Date(Date.now() + 60000), { userId: 'u1', sandbox: 's1' });
  await set('sid-1', sess);

  assert.deepEqual(await get('sid-1'), sess);
  await destroy('sid-1');
  assert.equal(await get('sid-1'), null);
});

test('setting a session again replaces it, in one row', async () => {
  const later = new Date(Date.now() + 120000);
  await set('sid-2', session(new Date(Date.now() + 60000), { userId: 'a' }));
  await set('sid-2', session(later, { userId: 'b' }));

  assert.equal((await get('sid-2')).userId, 'b');
  const rows = await (await getDB()).collection('sessions').find({ _id: 'sid-2' }).toArray();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].expires.getTime(), later.getTime());
});

test('an expired session reads as missing', async () => {
  await set('sid-3', session(new Date(Date.now() - 1000), { userId: 'old' }));

  assert.equal(await get('sid-3'), null);
});

test('an unknown session id reads as missing', async () => {
  assert.equal(await get('no-such-sid'), null);
});
