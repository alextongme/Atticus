// Conversations between a buyer and a seller about one listing: messages, a
// price both sides agree to, and the way the buyer says they will pay (for
// show; no money moves). Like everything a visitor makes, a conversation lives
// in the visitor's sandbox, so the other person in it is always a sample
// account that nobody signs in to. That side answers by itself.
const { ObjectId } = require('mongodb');
const { setStatusFromDeal, conversationListingSold } = require('./listingStatus');
const { readRating, readNote } = require('./reviews');

const MAX_BODY = 1000;
const MAX_AMOUNT = 1000000;
const PAYMENT_METHODS = {
  venmo: 'Venmo',
  paypal: 'PayPal',
  cashapp: 'Cash App',
  applepay: 'Apple Pay',
  card: 'Card',
  cash: 'Cash at pickup',
};
const DEMO_IMAGES = { macbook: '/images/listings/macbook-1.jpg', chair: '/images/listings/danish-armchairs-1.jpg' };
const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const DAY = 24 * HOUR;

function toObjectId(id) {
  try { return new ObjectId(String(id)); } catch (e) { return null; }
}

// Message times only move forward, so two messages written in the same
// millisecond still sort in the order they were written.
let lastStamp = 0;
function stamp() {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return new Date(lastStamp);
}

// What a person is called on screen: their name, or their username when they gave none.
async function displayNames(db, ids) {
  const objectIds = [...new Set(ids.filter(Boolean).map(String))].map(toObjectId).filter(Boolean);
  if (!objectIds.length) return {};
  const users = await db.collection('users').find({ _id: { $in: objectIds } }).toArray();
  const names = {};
  for (const u of users) names[String(u._id)] = u.name || u.username;
  return names;
}

async function withSellerNames(db, listings) {
  const names = await displayNames(db, listings.map(l => l.sellerId));
  return listings.map(l => ({ ...l, sellerName: names[l.sellerId] || l.username }));
}

// A message must be text, 1 to 1000 characters once trimmed. Null otherwise.
function readBody(value) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > MAX_BODY) return null;
  return value.trim();
}

// An offer is a positive amount of dollars, kept to the cent. Null otherwise.
function readAmount(value) {
  const n = typeof value === 'number' ? value
    : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN;
  if (!Number.isFinite(n) || n <= 0 || n > MAX_AMOUNT) return null;
  return Math.round(n * 100) / 100;
}

// Round a counter-offer the way a person would: whole dollars under $100, fives above.
function roundPrice(n) {
  return n < 100 ? Math.round(n) : Math.round(n / 5) * 5;
}

const otherParty = (conv, me) => (conv.buyerId === me ? conv.sellerId : conv.buyerId);

async function loadMessages(db, conv) {
  const messages = await db.collection('messages')
    .find({ conversationId: String(conv._id), sandbox: conv.sandbox }).toArray();
  return messages.sort((a, b) => a.at - b.at);
}

async function addMessage(db, conv, fields, at) {
  const message = { conversationId: String(conv._id), sandbox: conv.sandbox, at: at || stamp(), ...fields };
  const { insertedId } = await db.collection('messages').insertOne(message);
  return { _id: insertedId, ...message };
}

async function updateConversation(db, conv, changes) {
  await db.collection('conversations').updateOne({ _id: conv._id }, { $set: changes });
  Object.assign(conv, changes);
}

async function findConversation(db, user, id) {
  const _id = toObjectId(id);
  if (!_id) return null;
  const me = String(user._id);
  const conv = await db.collection('conversations').findOne({ _id, sandbox: user.sandbox });
  return conv && (conv.buyerId === me || conv.sellerId === me) ? conv : null;
}

// The buyer's conversation about a listing, started if there is none yet.
async function conversationFor(db, user, listing) {
  const me = String(user._id);
  const existing = await db.collection('conversations')
    .findOne({ listingId: String(listing._id), buyerId: me, sandbox: user.sandbox });
  if (existing) return existing;
  const conv = {
    listingId: String(listing._id),
    listingTitle: listing.title,
    listingPrice: listing.price,
    listingImage: (listing.images && listing.images[0]) || null,
    buyerId: me,
    sellerId: listing.sellerId,
    sandbox: user.sandbox,
    agreedPrice: null,
    paymentMethod: null,
    autoReplied: false,
    readAt: new Date(),
    createdAt: new Date(),
  };
  const { insertedId } = await db.collection('conversations').insertOne(conv);
  return { _id: insertedId, ...conv };
}

// --- What the sample account does in reply ---

async function sampleSays(db, conv, me, body) {
  return addMessage(db, conv, { kind: 'text', senderId: otherParty(conv, me), body });
}

// A sample seller takes 85% of the asking price or more; a sample buyer pays up
// to 95%. Anything else gets a counter-offer halfway between.
async function sampleAnswersOffer(db, conv, me, offer, messages) {
  const sample = otherParty(conv, me);
  const price = Number(conv.listingPrice) || 0;
  const sampleIsSeller = conv.sellerId === sample;
  const ok = sampleIsSeller ? offer.amount >= price * 0.85 : offer.amount <= price * 0.95;
  if (ok || price <= 0) {
    await acceptOffer(db, conv, sample, offer);
    if (!sampleIsSeller) await sampleBuyerPays(db, conv, offer.amount);
    return;
  }
  await db.collection('messages').updateOne({ _id: offer._id }, { $set: { status: 'declined' } });
  await addMessage(db, conv, { kind: 'event', event: 'declined', amount: offer.amount, senderId: sample });
  const theirs = messages.filter(m => m.kind === 'offer' && m.senderId === sample).pop();
  const anchor = sampleIsSeller ? price : (theirs ? theirs.amount : price * 0.85);
  const limit = sampleIsSeller ? price * 0.85 : price * 0.95;
  const middle = roundPrice((offer.amount + anchor) / 2);
  const counter = sampleIsSeller ? Math.max(middle, roundPrice(limit)) : Math.min(middle, roundPrice(limit));
  await addMessage(db, conv, { kind: 'offer', amount: counter, status: 'pending', senderId: sample });
}

async function acceptOffer(db, conv, by, offer) {
  await db.collection('messages').updateOne({ _id: offer._id }, { $set: { status: 'accepted' } });
  await updateConversation(db, conv, { agreedPrice: offer.amount, agreedAt: new Date() });
  await addMessage(db, conv, { kind: 'event', event: 'accepted', amount: offer.amount, senderId: by });
  await setStatusFromDeal(db, conv, 'pending');
}

// A sample buyer picks how they will pay as soon as the price is settled,
// then proposes a pickup two days out, for the seller to confirm.
async function sampleBuyerPays(db, conv, amount) {
  await updateConversation(db, conv, { paymentMethod: 'venmo' });
  await addMessage(db, conv, { kind: 'payment', method: 'venmo', amount, senderId: conv.buyerId });
  await setStatusFromDeal(db, conv, 'sold');
  await setPickup(db, conv, conv.buyerId, { date: nyDate(Date.now() + 2 * DAY), time: '18:30', place: 'Public library entrance' });
}

// --- Pickup: where and when the two meet ---
// After a price is agreed, the buyer proposes a day, a time and a public
// place, and the seller confirms. Kept as the date and the time a person typed
// (New York time), not as one instant, so it reads the same to both sides.
const MAX_PLACE = 100;
const PICKUP_DAYS_AHEAD = 60;
const PICKUP_DATE = /^\d{4}-\d{2}-\d{2}$/;
const PICKUP_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

// A day in New York as YYYY-MM-DD.
function nyDate(ms) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(ms));
}

// The next Saturday in New York, never today.
function nextSaturday() {
  const today = new Date(nyDate(Date.now()) + 'T12:00:00Z');
  const ahead = (6 - today.getUTCDay() + 7) % 7 || 7;
  return nyDate(today.getTime() + ahead * DAY);
}

// Returns { error }, or { pickup } with the date, time and place checked: a
// real date from today to 60 days out, a 24-hour time, and a place.
function readPickup(body) {
  const { date, time, place } = body || {};
  if (typeof date !== 'string' || !PICKUP_DATE.test(date) || new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date) {
    return { error: 'Pick a day' };
  }
  if (date < nyDate(Date.now()) || date > nyDate(Date.now() + PICKUP_DAYS_AHEAD * DAY)) {
    return { error: `Pick a day from today to ${PICKUP_DAYS_AHEAD} days from now` };
  }
  if (typeof time !== 'string' || !PICKUP_TIME.test(time)) return { error: 'Pick a time' };
  if (typeof place !== 'string' || place.trim().length < 3 || place.trim().length > MAX_PLACE) {
    return { error: `Name a public place, up to ${MAX_PLACE} characters` };
  }
  return { pickup: { date, time, place: place.trim() } };
}

async function setPickup(db, conv, by, { date, time, place }) {
  await updateConversation(db, conv, { pickup: { date, time, place, status: 'proposed', proposedBy: by } });
  await addMessage(db, conv, { kind: 'pickup', event: 'proposed', date, time, place, senderId: by });
}

async function settlePickup(db, conv, by) {
  const { date, time, place } = conv.pickup;
  await updateConversation(db, conv, { pickup: { ...conv.pickup, status: 'confirmed' } });
  await addMessage(db, conv, { kind: 'pickup', event: 'confirmed', date, time, place, senderId: by });
}

// --- What the visitor can do ---

async function sendText(db, conv, me, body) {
  await addMessage(db, conv, { kind: 'text', senderId: me, body });
  if (conv.autoReplied) return;
  await updateConversation(db, conv, { autoReplied: true });
  await sampleSays(db, conv, me, conv.buyerId === me
    ? "Hi! Yes, it's still available. When would you like to come see it?"
    : 'Thanks for getting back to me! Let me know what price works for you.');
}

async function makeOffer(db, conv, me, amount) {
  if (conv.agreedPrice != null) return { error: 'You already agreed on a price', status: 409 };
  if (await conversationListingSold(db, conv)) return { error: 'This listing has sold', status: 409 };
  const messages = await loadMessages(db, conv);
  for (const m of messages) {
    if (m.kind === 'offer' && m.status === 'pending') {
      await db.collection('messages').updateOne({ _id: m._id }, { $set: { status: 'replaced' } });
    }
  }
  const offer = await addMessage(db, conv, { kind: 'offer', amount, status: 'pending', senderId: me });
  await sampleAnswersOffer(db, conv, me, offer, messages);
  return {};
}

async function answerOffer(db, conv, me, offerId, accept) {
  const _id = toObjectId(offerId);
  const offer = _id && await db.collection('messages')
    .findOne({ _id, conversationId: String(conv._id), sandbox: conv.sandbox });
  if (!offer || offer.kind !== 'offer') return { error: 'Offer not found', status: 404 };
  if (offer.senderId === me) return { error: 'You made this offer', status: 400 };
  if (offer.status !== 'pending' || conv.agreedPrice != null) {
    return { error: 'This offer is no longer open', status: 409 };
  }
  if (!accept) {
    await db.collection('messages').updateOne({ _id }, { $set: { status: 'declined' } });
    await addMessage(db, conv, { kind: 'event', event: 'declined', amount: offer.amount, senderId: me });
    return {};
  }
  if (await conversationListingSold(db, conv)) return { error: 'This listing has sold', status: 409 };
  await acceptOffer(db, conv, me, offer);
  if (conv.buyerId === me) {
    await sampleSays(db, conv, me, 'Deal! Pick how you want to pay and we are all set.');
  } else {
    await sampleBuyerPays(db, conv, offer.amount);
  }
  return {};
}

async function choosePayment(db, conv, me, method) {
  if (conv.buyerId !== me) return { error: 'Only the buyer picks how to pay', status: 403 };
  if (conv.agreedPrice == null) return { error: 'Agree on a price first', status: 409 };
  if (conv.paymentMethod) return { error: 'You already picked how to pay', status: 409 };
  if (!Object.prototype.hasOwnProperty.call(PAYMENT_METHODS, method)) {
    return { error: 'Pick one of the listed ways to pay', status: 400 };
  }
  await updateConversation(db, conv, { paymentMethod: method });
  await addMessage(db, conv, { kind: 'payment', method, amount: conv.agreedPrice, senderId: me });
  await setStatusFromDeal(db, conv, 'sold');
  await sampleSays(db, conv, me, 'Got it, thanks! See you at pickup.');
  return {};
}

// The buyer proposes the pickup (again, to change it). The sample seller
// confirms at once.
async function proposePickup(db, conv, me, body) {
  if (conv.buyerId !== me) return { error: 'The buyer proposes the pickup', status: 403 };
  if (conv.agreedPrice == null) return { error: 'Agree on a price first', status: 409 };
  const { pickup, error } = readPickup(body);
  if (error) return { error };
  await setPickup(db, conv, me, pickup);
  await settlePickup(db, conv, otherParty(conv, me));
  return {};
}

// The seller confirms the pickup the buyer proposed.
async function confirmPickup(db, conv, me) {
  if (!conv.pickup || conv.pickup.status !== 'proposed') return { error: 'There is no pickup to confirm', status: 409 };
  if (conv.pickup.proposedBy === me) return { error: 'The other person confirms your pickup', status: 400 };
  await settlePickup(db, conv, me);
  await sampleSays(db, conv, me, 'Great, see you then!');
  return {};
}

// What a sample account says when it rates the visitor back.
const RATE_BACK = {
  buyer: 'Easy to deal with and paid as agreed. Thanks!',
  seller: 'Item as described and a smooth handoff. Thanks!',
};

async function addReview(db, conv, by, rating, note) {
  await db.collection('reviews').insertOne({
    subjectId: otherParty(conv, by),
    authorId: by,
    rating,
    note,
    listingTitle: conv.listingTitle,
    role: conv.buyerId === by ? 'buyer' : 'seller',
    conversationId: String(conv._id),
    sandbox: conv.sandbox,
    createdAt: new Date(),
  });
  await addMessage(db, conv, { kind: 'review', rating, body: note, senderId: by });
}

// Once the sale is done (the buyer picked how to pay), each side rates the
// other once. The sample account rates the visitor back straight away.
async function rate(db, conv, me, body) {
  if (!conv.paymentMethod) return { error: 'Rate them once the sale is done', status: 409 };
  const rating = readRating(body && body.rating);
  if (rating === null) return { error: 'Pick 1 to 5 stars' };
  const note = readNote(body && body.note);
  if (note === null) return { error: 'Keep the note to 280 characters' };
  const reviews = db.collection('reviews');
  const mine = { conversationId: String(conv._id), sandbox: conv.sandbox, authorId: me };
  if (await reviews.findOne(mine)) return { error: 'You already rated this sale', status: 409 };
  await addReview(db, conv, me, rating, note);
  const sample = otherParty(conv, me);
  if (!(await reviews.findOne({ ...mine, authorId: sample }))) {
    await addReview(db, conv, sample, 5, RATE_BACK[conv.buyerId === me ? 'buyer' : 'seller']);
  }
  return {};
}

// --- What the visitor sees ---

function messageView(m, me) {
  return {
    _id: m._id,
    kind: m.kind,
    mine: m.senderId === me,
    at: m.at,
    body: m.body,
    amount: m.amount,
    status: m.status,
    event: m.event,
    method: m.method,
    date: m.date,
    time: m.time,
    place: m.place,
    rating: m.rating,
  };
}

const isUnread = (conv, last, me) => !!last && last.senderId !== me && (!conv.readAt || last.at > conv.readAt);

async function threadView(db, conv, me) {
  const messages = await loadMessages(db, conv);
  const names = await displayNames(db, [conv.buyerId, conv.sellerId]);
  const other = otherParty(conv, me);
  const otherUser = toObjectId(other) && await db.collection('users').findOne({ _id: toObjectId(other) });
  const reviews = await db.collection('reviews').find({ conversationId: String(conv._id), sandbox: conv.sandbox }).toArray();
  const reviewBy = id => {
    const r = reviews.find(row => row.authorId === id);
    return r ? { rating: r.rating, note: r.note } : null;
  };
  // Read up to the newest message, which can carry a stamp a few ms ahead of the clock.
  const newest = messages.length ? messages[messages.length - 1].at.getTime() : 0;
  await updateConversation(db, conv, { readAt: new Date(Math.max(Date.now(), newest)) });
  return {
    _id: conv._id,
    listingId: conv.listingId,
    listingTitle: conv.listingTitle,
    listingPrice: conv.listingPrice,
    listingImage: conv.listingImage,
    role: conv.buyerId === me ? 'buyer' : 'seller',
    myName: names[me],
    otherName: names[other] || 'Seller',
    // A sample account's page is open to everyone; link to it.
    otherUsername: otherUser && !otherUser.sandbox ? otherUser.username : null,
    agreedPrice: conv.agreedPrice,
    agreedAt: conv.agreedAt || null,
    paymentMethod: conv.paymentMethod,
    // `mine`: the visitor proposed it, so the other side confirms.
    pickup: conv.pickup ? {
      date: conv.pickup.date,
      time: conv.pickup.time,
      place: conv.pickup.place,
      status: conv.pickup.status,
      mine: conv.pickup.proposedBy === me,
    } : null,
    myReview: reviewBy(me),
    theirReview: reviewBy(other),
    messages: messages.map(m => messageView(m, me)),
  };
}

async function conversationList(db, user) {
  const me = String(user._id);
  const convs = (await db.collection('conversations').find({ sandbox: user.sandbox }).toArray())
    .filter(c => c.buyerId === me || c.sellerId === me);
  const messages = await db.collection('messages').find({ sandbox: user.sandbox }).toArray();
  const lastOf = {};
  for (const m of messages) {
    if (!lastOf[m.conversationId] || m.at > lastOf[m.conversationId].at) lastOf[m.conversationId] = m;
  }
  const names = await displayNames(db, convs.map(c => otherParty(c, me)));
  return convs
    .map(c => {
      const last = lastOf[String(c._id)];
      return {
        _id: c._id,
        listingTitle: c.listingTitle,
        listingImage: c.listingImage,
        role: c.buyerId === me ? 'buyer' : 'seller',
        otherName: names[otherParty(c, me)] || 'Seller',
        agreedPrice: c.agreedPrice,
        last: last ? messageView(last, me) : null,
        unread: isUnread(c, last, me),
        updatedAt: last ? last.at : c.createdAt,
      };
    })
    .sort((a, b) => b.updatedAt - a.updatedAt);
}

// --- The demo account's inbox ---

// Two buyers have already written to the demo account about its listings, so
// the seller's side of a conversation is there to see: one new offer to answer,
// and one finished deal with its agreed price and way to pay.
async function seedDemoInbox(db, user) {
  const sellerId = String(user._id);
  const listings = await db.collection('listings').find({ sellerId, sandbox: user.sandbox }).toArray();
  const byImage = src => listings.find(l => (l.images || []).includes(src));
  const buyer = username => db.collection('users').findOne({ username, sandbox: null });
  const now = Date.now();

  async function thread(listing, buyerUser, readAt, script) {
    if (!listing || !buyerUser) return;
    const buyerId = String(buyerUser._id);
    const conv = {
      listingId: String(listing._id),
      listingTitle: listing.title,
      listingPrice: listing.price,
      listingImage: (listing.images && listing.images[0]) || null,
      buyerId,
      sellerId,
      sandbox: user.sandbox,
      agreedPrice: null,
      paymentMethod: null,
      // The buyer answers the demo account's first message, unless it has already written.
      autoReplied: script.some(([, f]) => f.from === 'seller'),
      readAt,
      createdAt: new Date(now - 2 * 24 * HOUR),
    };
    const { insertedId } = await db.collection('conversations').insertOne(conv);
    conv._id = insertedId;
    for (const [minutesAgo, fields] of script) {
      const senderId = fields.from === 'buyer' ? buyerId : sellerId;
      const { from, ...rest } = fields;
      await addMessage(db, conv, { ...rest, senderId }, new Date(now - minutesAgo * MINUTE));
    }
    const agreed = script.find(([, f]) => f.kind === 'offer' && f.status === 'accepted');
    const paid = script.find(([, f]) => f.kind === 'payment');
    const pickup = script.find(([, f]) => f.kind === 'pickup');
    await updateConversation(db, conv, {
      agreedPrice: agreed ? agreed[1].amount : null,
      agreedAt: agreed ? new Date(now - agreed[0] * MINUTE) : null,
      paymentMethod: paid ? paid[1].method : null,
      pickup: pickup
        ? { date: pickup[1].date, time: pickup[1].time, place: pickup[1].place, status: 'proposed', proposedBy: buyerId }
        : null,
    });
    if (agreed) await setStatusFromDeal(db, conv, paid ? 'sold' : 'pending');
  }

  await thread(byImage(DEMO_IMAGES.macbook), await buyer('priya.k'), null, [
    [184, { from: 'buyer', kind: 'text', body: 'Hi! Is the MacBook still available? I could pick it up this week.' }],
    [183, { from: 'buyer', kind: 'offer', amount: 400, status: 'pending' }],
  ]);

  await thread(byImage(DEMO_IMAGES.chair), await buyer('kwame_a'), new Date(now), [
    [1500, { from: 'buyer', kind: 'text', body: 'Do the chairs come as a pair only? I could pick up Saturday morning.' }],
    [1480, { from: 'seller', kind: 'text', body: 'Pair only, sorry! Saturday morning works.' }],
    [1475, { from: 'buyer', kind: 'offer', amount: 300, status: 'accepted' }],
    [1460, { from: 'seller', kind: 'event', event: 'accepted', amount: 300 }],
    [1455, { from: 'buyer', kind: 'payment', method: 'venmo', amount: 300 }],
    [1450, { from: 'buyer', kind: 'text', body: 'Perfect. I sent a pickup time for Saturday at 10.' }],
    [1449, { from: 'buyer', kind: 'pickup', event: 'proposed', date: nextSaturday(), time: '10:00', place: 'Bryant Park, by the library steps' }],
  ]);
}

module.exports = {
  PAYMENT_METHODS,
  displayNames,
  withSellerNames,
  readBody,
  readAmount,
  findConversation,
  conversationFor,
  sendText,
  makeOffer,
  answerOffer,
  choosePayment,
  proposePickup,
  confirmPickup,
  rate,
  readPickup,
  threadView,
  conversationList,
  seedDemoInbox,
};
