// A listing is available, pending (a price is agreed) or sold (the buyer
// picked how to pay, or the seller marked it sold). Sold listings leave
// browse and search but can still be opened.
//
// A visitor's own listings sit in their sandbox and carry `status` on the row.
// Seed listings are shared by everyone and never change, so a seed listing's
// status for one visitor comes from that visitor's own deal about it: their
// conversation's agreed price and way to pay. Nobody else sees it change.
const { ObjectId } = require('mongodb');

const STATUSES = ['available', 'pending', 'sold'];

// Set the status of a conversation's listing, if the listing is the visitor's
// own (in the conversation's sandbox). A seed listing is left alone.
async function setStatusFromDeal(db, conv, status) {
  if (!ObjectId.isValid(conv.listingId)) return;
  await db.collection('listings').updateOne(
    { _id: new ObjectId(conv.listingId), sandbox: conv.sandbox },
    { $set: { status } }
  );
}

// Is this conversation's listing sold? Only the visitor's own listing can be
// sold under a conversation that has no deal of its own.
async function conversationListingSold(db, conv) {
  if (!ObjectId.isValid(conv.listingId)) return false;
  const listing = await db.collection('listings')
    .findOne({ _id: new ObjectId(conv.listingId), sandbox: conv.sandbox });
  return !!listing && listing.status === 'sold';
}

// The visitor's deals on seed listings: { listingId: 'pending' | 'sold' }.
async function dealsFor(db, session) {
  if (!session.sandbox || !session.userId) return {};
  const convs = await db.collection('conversations')
    .find({ sandbox: session.sandbox, buyerId: String(session.userId) }).toArray();
  const deals = {};
  for (const c of convs) {
    if (c.agreedPrice != null) deals[c.listingId] = c.paymentMethod ? 'sold' : 'pending';
  }
  return deals;
}

// A listing's status as this visitor sees it.
function statusOf(listing, deals) {
  if (listing.sandbox) return STATUSES.includes(listing.status) ? listing.status : 'available';
  return deals[String(listing._id)] || 'available';
}

const withStatus = (listings, deals) => listings.map(l => ({ ...l, status: statusOf(l, deals) }));

// Narrow a listings filter to what is still for sale for this visitor.
function forSale(filter, deals) {
  const soldSeeds = Object.keys(deals).filter(id => deals[id] === 'sold' && ObjectId.isValid(id));
  const narrowed = { ...filter, status: { $ne: 'sold' } };
  if (soldSeeds.length) narrowed._id = { $nin: soldSeeds.map(id => new ObjectId(id)) };
  return narrowed;
}

module.exports = { STATUSES, setStatusFromDeal, conversationListingSold, dealsFor, statusOf, withStatus, forSale };
