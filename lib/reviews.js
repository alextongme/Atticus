// Ratings after a sale: once the buyer has picked how to pay, each side rates
// the other from 1 to 5 with a short note. The sample sellers start with
// ratings from one another: seed rows (no sandbox) that everyone sees. A
// visitor's ratings, and the ones the sample accounts give back, are stamped
// with the visitor's sandbox, so only that visitor sees them.
//
// A review row: { subjectId, authorId, rating, note, listingTitle, role (the
// author's side of the deal: buyer or seller), conversationId, sandbox, createdAt }.
const { ObjectId } = require('mongodb');

const MAX_NOTE = 280;
const DAY = 24 * 60 * 60 * 1000;

// A whole number of stars from 1 to 5, or null.
function readRating(value) {
  const n = typeof value === 'number' ? value
    : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
}

// An optional note: '' when none was sent, null when it is not text or too long.
function readNote(value) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string' || value.trim().length > MAX_NOTE) return null;
  return value.trim();
}

// The ids a person's ratings are filed under. A copy of a seed account
// carries the seed account's ratings as well as its own.
function subjectIds(user) {
  return [String(user._id), user.clonedFrom].filter(Boolean).map(String);
}

// The reviews a session may see: the seed's, and its own sandbox's.
function visibleReviews(session) {
  return session.sandbox ? { $or: [{ sandbox: null }, { sandbox: session.sandbox }] } : { sandbox: null };
}

// { average (one decimal), count } for a person, as this session sees them.
async function ratingOf(db, session, user) {
  const rows = await db.collection('reviews')
    .find({ subjectId: { $in: subjectIds(user) }, ...visibleReviews(session) }).toArray();
  return summary(rows);
}

function summary(rows) {
  if (!rows.length) return { average: null, count: 0 };
  const total = rows.reduce((sum, r) => sum + r.rating, 0);
  return { average: Math.round((total / rows.length) * 10) / 10, count: rows.length };
}

// A person's reviews, newest first, with each author's name and username.
async function reviewsOf(db, session, user, limit = 20) {
  const rows = (await db.collection('reviews')
    .find({ subjectId: { $in: subjectIds(user) }, ...visibleReviews(session) }).toArray())
    .sort((a, b) => b.createdAt - a.createdAt);
  const ids = [...new Set(rows.map(r => r.authorId))].filter(id => ObjectId.isValid(id)).map(id => new ObjectId(id));
  const authors = ids.length ? await db.collection('users').find({ _id: { $in: ids } }).toArray() : [];
  const byId = {};
  for (const a of authors) byId[String(a._id)] = a;
  return {
    ...summary(rows),
    reviews: rows.slice(0, limit).map(r => {
      const author = byId[r.authorId];
      return {
        rating: r.rating,
        note: r.note,
        role: r.role,
        listingTitle: r.listingTitle,
        createdAt: r.createdAt,
        authorName: author ? author.name || author.username : 'A buyer',
        // Only a seed author has a page everyone can open.
        authorUsername: author && !author.sandbox ? author.username : null,
      };
    }),
  };
}

// --- The sample sellers' ratings of one another ---
// `about` was rated by `by`, who was on the `role` side of the deal.
const SEED_REVIEWS = [
  { about: 'maya_r', by: 'sofia.l', role: 'buyer', rating: 5, daysAgo: 12, listingTitle: 'Rattan Accent Chair', note: 'Exactly as pictured, and Maya helped me carry it to the car.' },
  { about: 'maya_r', by: 'ben_w', role: 'buyer', rating: 5, daysAgo: 40, listingTitle: 'Le Creuset Dutch Oven', note: 'Quick replies, easy pickup on Bedford Ave.' },
  { about: 'maya_r', by: 'priya.k', role: 'buyer', rating: 4, daysAgo: 95, listingTitle: 'Floor Lamp', note: 'Lamp works great. Pickup ran a little late but she kept me posted.' },
  { about: 'jtorres', by: 'kwame_a', role: 'buyer', rating: 5, daysAgo: 21, listingTitle: 'Car Roof Rack', note: 'Knows his stuff. Showed me how to fit it.' },
  { about: 'jtorres', by: 'maya_r', role: 'buyer', rating: 4, daysAgo: 160, listingTitle: 'Floor Jack', note: 'Fair price, works fine.' },
  { about: 'priya.k', by: 'maya_r', role: 'buyer', rating: 5, daysAgo: 8, listingTitle: 'Wool Peacoat', note: 'Lovely coat, and Priya was right on time.' },
  { about: 'priya.k', by: 'sofia.l', role: 'seller', rating: 5, daysAgo: 33, listingTitle: 'Vintage Film Camera', note: 'Paid on the spot, friendly. Would sell to her again.' },
  { about: 'priya.k', by: 'jtorres', role: 'buyer', rating: 5, daysAgo: 71, listingTitle: 'Kids Balance Bike', note: 'My son loves it. Smooth swap at the library.' },
  { about: 'ben_w', by: 'kwame_a', role: 'buyer', rating: 4, daysAgo: 15, listingTitle: 'Camping Lantern', note: 'Works, one scuff he did not mention, but he knocked $5 off.' },
  { about: 'ben_w', by: 'priya.k', role: 'buyer', rating: 5, daysAgo: 58, listingTitle: 'Board Game Bundle', note: 'Every piece there. Great seller.' },
  { about: 'sofia.l', by: 'ben_w', role: 'buyer', rating: 5, daysAgo: 6, listingTitle: 'Leather Card Wallet', note: 'Like new, as she said.' },
  { about: 'sofia.l', by: 'maya_r', role: 'buyer', rating: 5, daysAgo: 49, listingTitle: 'Desk Organizer Set', note: 'Easy, friendly, on time.' },
  { about: 'sofia.l', by: 'priya.k', role: 'seller', rating: 4, daysAgo: 120, listingTitle: 'Bookshelf', note: 'Rescheduled once, then all good.' },
  { about: 'kwame_a', by: 'jtorres', role: 'buyer', rating: 5, daysAgo: 27, listingTitle: 'Guitar Amp', note: 'Let me play it before buying. Sounds great.' },
  { about: 'demo', by: 'ben_w', role: 'buyer', rating: 5, daysAgo: 18, listingTitle: 'Mechanical Keyboard', note: 'Mike was quick to reply and met me at the subway exit.' },
  { about: 'demo', by: 'sofia.l', role: 'buyer', rating: 4, daysAgo: 64, listingTitle: 'Standing Desk Mat', note: 'Good condition, fair price.' },
];

// Add the seed ratings once, after every seed account exists.
async function ensureSeedReviews(db) {
  const reviews = db.collection('reviews');
  if (await reviews.countDocuments({ sandbox: null }) > 0) return;
  const users = await db.collection('users').find({ sandbox: null }).toArray();
  const idOf = {};
  for (const u of users) idOf[u.username] = String(u._id);
  const now = Date.now();
  const rows = SEED_REVIEWS.filter(r => idOf[r.about] && idOf[r.by]).map(r => ({
    subjectId: idOf[r.about],
    authorId: idOf[r.by],
    rating: r.rating,
    note: r.note,
    listingTitle: r.listingTitle,
    role: r.role,
    conversationId: null,
    sandbox: null,
    createdAt: new Date(now - r.daysAgo * DAY),
  }));
  if (rows.length) await reviews.insertMany(rows);
}

module.exports = { MAX_NOTE, readRating, readNote, subjectIds, ratingOf, reviewsOf, ensureSeedReviews, SEED_REVIEWS };
