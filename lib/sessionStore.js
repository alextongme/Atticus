// Sessions kept in the database instead of the server's memory. On Vercel the
// app runs as several short-lived copies, each with its own memory, so a
// session held in one copy is gone on the next request. Works on MongoDB and
// on the in-memory store alike: one `sessions` row per session id.
//
// The session is stored as a JSON string, so its keys never meet MongoDB's
// rules on field names. A row past its `expires` counts as missing; on MongoDB
// a TTL index (lib/dbConnect.js) deletes it soon after.
const { Store } = require('express-session');
const { getDB } = require('./dbConnect');

const DAY = 24 * 60 * 60 * 1000;

class DbSessionStore extends Store {
  get(sid, callback) {
    getDB()
      .then(db => db.collection('sessions').findOne({ _id: sid }))
      .then(row => {
        if (!row || row.expires <= new Date()) return callback(null, null);
        callback(null, JSON.parse(row.session));
      })
      .catch(callback);
  }

  set(sid, session, callback = () => {}) {
    const expires = session.cookie && session.cookie.expires
      ? new Date(session.cookie.expires)
      : new Date(Date.now() + DAY);
    getDB()
      .then(db => db.collection('sessions').updateOne(
        { _id: sid },
        { $set: { session: JSON.stringify(session), expires } },
        { upsert: true }
      ))
      .then(() => callback(null))
      .catch(callback);
  }

  destroy(sid, callback = () => {}) {
    getDB()
      .then(db => db.collection('sessions').deleteOne({ _id: sid }))
      .then(() => callback(null))
      .catch(callback);
  }
}

module.exports = { DbSessionStore };
