// Minimal in-memory stand-in for the slice of the MongoDB driver this app uses.
// Keeps the demo alive without an external cluster; data resets on restart.
const { ObjectId } = require('mongodb');
const { distanceMeters } = require('./geo');

const sameId = (a, b) => String(a) === String(b);

function matchesValue(value, condition) {
  // Like MongoDB, null matches a missing field as well as a null one.
  if (condition === null) return value === null || value === undefined;
  if (condition instanceof ObjectId) return sameId(value, condition);
  if (condition && typeof condition === 'object' && !Array.isArray(condition) && !(condition instanceof Date)) {
    if ('$ne' in condition) return !matchesValue(value, condition.$ne);
    if ('$lt' in condition) return value != null && value < condition.$lt;
    if ('$in' in condition) return condition.$in.some(c => matchesValue(value, c));
    if ('$nin' in condition) return !condition.$nin.some(c => matchesValue(value, c));
    if ('$regex' in condition) {
      const re = new RegExp(condition.$regex, condition.$options || '');
      return typeof value === 'string' && re.test(value);
    }
  }
  // A plain value matches an array field when any element equals it.
  if (Array.isArray(value) && !Array.isArray(condition)) return value.some(v => matchesValue(v, condition));
  if (value instanceof ObjectId) return sameId(value, condition);
  return value === condition;
}

const matches = (doc, filter = {}) =>
  Object.entries(filter).every(([key, condition]) =>
    key === '$or' ? condition.some(sub => matches(doc, sub)) : matchesValue(doc[key], condition));

function applyUpdate(doc, update) {
  for (const [op, fields] of Object.entries(update)) {
    for (const [key, value] of Object.entries(fields)) {
      if (op === '$set') {
        doc[key] = value;
      } else if (op === '$addToSet') {
        if (!Array.isArray(doc[key])) doc[key] = [];
        if (!doc[key].some(v => sameId(v, value))) doc[key].push(value);
      } else if (op === '$pull') {
        if (Array.isArray(doc[key])) doc[key] = doc[key].filter(v => !sameId(v, value));
      }
    }
  }
  return doc;
}

// $geoNear from a GeoJSON point, as a 2dsphere index answers it: the documents
// matching `query` that have a point under `key`, within `maxDistance` meters,
// nearest first, each a copy carrying its distance under `distanceField`.
function geoNear(docs, { near, key, distanceField, maxDistance = Infinity, query = {} }) {
  return docs
    .filter(d => d[key] && d[key].type === 'Point' && matches(d, query))
    .map(d => ({ ...d, [distanceField]: distanceMeters(near.coordinates, d[key].coordinates) }))
    .filter(d => d[distanceField] <= maxDistance)
    .sort((a, b) => a[distanceField] - b[distanceField]);
}

class MemoryCollection {
  constructor() {
    this.docs = [];
  }

  async findOne(filter = {}) {
    return this.docs.find(d => matches(d, filter)) || null;
  }

  find(filter = {}) {
    const results = this.docs.filter(d => matches(d, filter));
    return { toArray: async () => results };
  }

  // Only the stages the routes use: $geoNear, then $limit.
  aggregate(pipeline) {
    let results = this.docs;
    for (const stage of pipeline) {
      const [name, spec] = Object.entries(stage)[0];
      if (name === '$geoNear') results = geoNear(results, spec);
      else if (name === '$limit') results = results.slice(0, spec);
      else throw new Error(`The in-memory store has no ${name} stage`);
    }
    return { toArray: async () => results };
  }

  async countDocuments(filter = {}) {
    return this.docs.filter(d => matches(d, filter)).length;
  }

  async insertOne(doc) {
    const stored = Object.assign({ _id: new ObjectId() }, doc);
    this.docs.push(stored);
    return { acknowledged: true, insertedId: stored._id };
  }

  async insertMany(docs) {
    const insertedIds = {};
    for (const [i, doc] of docs.entries()) {
      const { insertedId } = await this.insertOne(doc);
      insertedIds[i] = insertedId;
    }
    return { acknowledged: true, insertedCount: docs.length, insertedIds };
  }

  // With { upsert: true } and no match, inserts a new document: the filter's
  // plain field values, with the update applied, as MongoDB builds it.
  async updateOne(filter, update, options = {}) {
    const doc = this.docs.find(d => matches(d, filter));
    if (doc) {
      applyUpdate(doc, update);
      return { matchedCount: 1, modifiedCount: 1 };
    }
    if (!options.upsert) return { matchedCount: 0, modifiedCount: 0 };
    const base = {};
    for (const [key, value] of Object.entries(filter)) {
      const isOperator = key.startsWith('$')
        || (value && typeof value === 'object' && !(value instanceof ObjectId) && !(value instanceof Date)
          && !Array.isArray(value) && Object.keys(value).some(k => k.startsWith('$')));
      if (!isOperator) base[key] = value;
    }
    const { insertedId } = await this.insertOne(applyUpdate(base, update));
    return { matchedCount: 0, modifiedCount: 0, upsertedId: insertedId };
  }

  async findOneAndUpdate(filter, update, options = {}) {
    const doc = this.docs.find(d => matches(d, filter));
    if (!doc) return null;
    const before = { ...doc };
    applyUpdate(doc, update);
    return options.returnDocument === 'after' ? doc : before;
  }

  async deleteOne(filter) {
    const index = this.docs.findIndex(d => matches(d, filter));
    if (index === -1) return { deletedCount: 0 };
    this.docs.splice(index, 1);
    return { deletedCount: 1 };
  }

  async deleteMany(filter = {}) {
    const before = this.docs.length;
    this.docs = this.docs.filter(d => !matches(d, filter));
    return { deletedCount: before - this.docs.length };
  }
}

class MemoryDb {
  constructor() {
    this.collections = new Map();
  }

  collection(name) {
    if (!this.collections.has(name)) this.collections.set(name, new MemoryCollection());
    return this.collections.get(name);
  }
}

module.exports = { MemoryDb };
