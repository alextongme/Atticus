// Demo user + starter listings. Idempotent, so it is safe to run on every boot
// and again when someone hits the demo login.
const bcrypt = require('bcryptjs');
const { photosFor } = require('./listingPhotos');
const { withLocation } = require('./geo');

const DEMO_USERNAME = 'demo';
const DEMO_NAME = 'Mike Demo';
const SALT_ROUNDS = 10;

const demoListings = sellerId => [
  {
    sellerId,
    username: DEMO_USERNAME,
    title: 'Korilakkuma Plush Collectible',
    condition: 'like-new',
    price: 28,
    quantity: 1,
    description: 'Pink Korilakkuma plush from San-X, about 6 inches long, lying on its tummy. Kept on a shelf and never played with: no stains, no loose seams.',
    category: 'other',
    latitude: 40.7128,
    longitude: -74.006,
    ...photosFor('korilakkuma-plush'),
    favoriteUsers: [],
    createdAt: new Date(),
  },
  {
    sellerId,
    username: DEMO_USERNAME,
    title: 'MacBook Pro 15" — Like New, Box Included',
    condition: 'like-new',
    price: 450,
    quantity: 1,
    description: '15-inch aluminum unibody MacBook Pro, barely used and kept in a sleeve. Comes in the original box with the charger, cables and cleaning cloth. Screen and keyboard are spotless.',
    category: 'electronics',
    latitude: 40.7282,
    longitude: -73.7949,
    ...photosFor('macbook'),
    favoriteUsers: [],
    createdAt: new Date(Date.now() - 86400000),
  },
  {
    sellerId,
    username: DEMO_USERNAME,
    title: 'Mid-Century Danish Modern Armchairs (Set of 2)',
    condition: 'good',
    price: 320,
    quantity: 2,
    description: 'Pair of 1960s Danish modern armchairs with dark wood frames, orange velvet seat cushions and patterned backs. Sturdy, no wobble, fabric is clean. Photos show one; the second is identical.',
    category: 'home',
    latitude: 40.7589,
    longitude: -73.9851,
    ...photosFor('danish-armchairs'),
    favoriteUsers: [],
    createdAt: new Date(Date.now() - 172800000),
  },
];

async function ensureDemoData(db) {
  let user = await db.collection('users').findOne({ username: DEMO_USERNAME });
  if (!user) {
    const result = await db.collection('users').insertOne({
      name: DEMO_NAME,
      username: DEMO_USERNAME,
      email: 'demo@example.com',
      tel: '555-0100',
      password: bcrypt.hashSync('demo', SALT_ROUNDS),
      favoriteListings: [],
      memberSince: new Date('2024-02-03'),
      pastSales: 4,
    });
    user = await db.collection('users').findOne({ _id: result.insertedId });
  } else if (user.name !== DEMO_NAME) {
    // A demo user seeded under an older name keeps its record; only the name moves.
    await db.collection('users').updateOne({ _id: user._id }, { $set: { name: DEMO_NAME } });
    user = { ...user, name: DEMO_NAME };
  }

  const sellerId = String(user._id);
  const existing = await db.collection('listings').countDocuments({ sellerId });
  if (existing === 0) {
    await db.collection('listings').insertMany(demoListings(sellerId).map(withLocation));
  }

  return user;
}

module.exports = { ensureDemoData, DEMO_USERNAME };
