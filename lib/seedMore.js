// More sellers and listings around New York, so the demo marketplace looks
// like people use it. Runs on every boot after the demo seed, because the
// in-memory store starts empty each time. It only ever adds: a seller who
// already has listings is left as they are.
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { DEMO_USERNAME } = require('./seed');
const { photosFor } = require('./listingPhotos');
const { withLocation } = require('./geo');

const SALT_ROUNDS = 10;
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// `photos` names the listing's photo set in listingPhotos.json.
// `watchers` are the usernames that have saved the listing (its "watching"
// count). Each one gets the listing in their own favorites too.
// `memberSince` and `pastSales` (sales before the demo began) show on the
// seller's page. `previousPrice` is the price before a drop, shown as "was".
const SELLERS = [
  {
    name: 'Maya R.',
    username: 'maya_r',
    tel: '555-0101',
    memberSince: '2022-03-08',
    pastSales: 31,
    listings: [
      {
        title: 'Brown Leather Chesterfield Sofa, 4-Seater',
        condition: 'good',
        price: 650,
        previousPrice: 750,
        droppedHoursAgo: 2,
        description: 'Tufted brown leather Chesterfield with four seat cushions, about 95 inches wide. The leather has a worn-in patina but no tears, and every button is still on. Moving out of state, so it needs to go by the end of the month; pickup only.',
        category: 'home',
        latitude: 40.7158,
        longitude: -73.9592,
        photos: 'chesterfield-sofa',
        hoursAgo: 5,
        watchers: ['priya.k', 'sofia.l', 'demo'],
        featured: true,
      },
      {
        title: 'Pioneer PL-200 Turntable',
        condition: 'good',
        price: 110,
        description: 'Pioneer PL-200 direct drive turntable with auto-return. Both speeds work, the dust cover is included, and it comes with RCA cables. Plays clean.',
        category: 'electronics',
        latitude: 40.7121,
        longitude: -73.9541,
        photos: 'pioneer-turntable',
        hoursAgo: 52,
        watchers: ['ben_w', 'kwame_a'],
      },
      {
        title: 'Polaroid OneStep Land Camera (Vintage)',
        condition: 'good',
        price: 70,
        description: 'The original rainbow-stripe OneStep that takes SX-70 film. Clean body, the film door opens and closes properly and the rollers turn. Comes with an unopened pack of Impossible black-and-white SX-70 film.',
        category: 'electronics',
        latitude: 40.7175,
        longitude: -73.9553,
        photos: 'polaroid-onestep',
        hoursAgo: 140,
        watchers: ['sofia.l'],
      },
      {
        title: 'Hens and Chicks Succulent Bowls (2)',
        condition: 'good',
        price: 35,
        description: 'Two wide terracotta bowls packed with hens and chicks; one has a red-tipped aloe in the middle. Well rooted and happy outdoors from spring to fall. The last photo shows them side by side.',
        category: 'home',
        latitude: 40.7132,
        longitude: -73.9608,
        photos: 'succulent-bowls',
        hoursAgo: 310,
        watchers: [],
      },
    ],
  },
  {
    name: 'Javier T.',
    username: 'jtorres',
    tel: '555-0102',
    memberSince: '2021-07-19',
    pastSales: 12,
    listings: [
      {
        title: '1997 Jaguar XJR Supercharged',
        condition: 'good',
        price: 7500,
        description: 'Black XJR with the supercharged V8, grey leather and the wood-and-leather steering wheel. Interior is clean with no rips or stains. Clean title; test drives with proof of license.',
        category: 'cars',
        latitude: 40.7660,
        longitude: -73.9208,
        photos: 'jaguar-xjr',
        hoursAgo: 30,
        watchers: ['ben_w'],
      },
      {
        title: 'Honda Shadow 600 Cruiser',
        condition: 'good',
        price: 2900,
        description: 'Burgundy Honda Shadow 600 with spoked wheels, lots of chrome and a passenger backrest. Runs strong and has always been garage kept. Title in hand.',
        category: 'cars',
        latitude: 40.7629,
        longitude: -73.9261,
        photos: 'honda-shadow',
        hoursAgo: 96,
        watchers: ['kwame_a', 'maya_r'],
      },
      {
        title: 'Titleist Golf Clubs with Bag',
        condition: 'good',
        price: 450,
        description: 'Full set of Titleist clubs with the black and red bag: driver, two fairway woods, a full set of irons and two Vokey 58° wedges. Faces are clean with light wear. Upgrading, so it all goes together.',
        category: 'sports',
        latitude: 40.7671,
        longitude: -73.9249,
        photos: 'golf-clubs',
        hoursAgo: 260,
        watchers: [],
      },
      {
        title: 'Nintendo Switch with Gray Joy-Cons',
        condition: 'like-new',
        price: 200,
        description: 'Original Nintendo Switch with both gray Joy-Cons. The screen has no scratches and both controllers attach and connect fine. Factory reset; charger included.',
        category: 'electronics',
        latitude: 40.7618,
        longitude: -73.9219,
        photos: 'nintendo-switch',
        hoursAgo: 8,
        watchers: ['sofia.l', 'priya.k', 'kwame_a'],
      },
    ],
  },
  {
    name: 'Priya K.',
    username: 'priya.k',
    tel: '555-0103',
    memberSince: '2023-09-02',
    pastSales: 18,
    listings: [
      {
        title: "Levi's Denim Trucker Jacket, Size 38",
        condition: 'like-new',
        price: 65,
        description: "Dark-wash Levi's trucker jacket (style 70505), size 38 on the leather patch. Barely faded, every copper button is there and the stitching is intact.",
        category: 'fashion',
        latitude: 40.6734,
        longitude: -73.9801,
        photos: 'levis-jacket',
        hoursAgo: 20,
        watchers: ['maya_r', 'sofia.l'],
      },
      {
        title: "See Kai Run Girls' Mary Janes, Toddler Size 7",
        condition: 'like-new',
        price: 20,
        description: 'Brown leather Mary Janes with blue suede panels and a little flower on the strap. Worn a handful of times; the soles still have plenty of grip.',
        category: 'baby',
        latitude: 40.6708,
        longitude: -73.9756,
        photos: 'mary-janes',
        hoursAgo: 180,
        watchers: [],
      },
      {
        title: 'Lot of Chess Books (about 100)',
        condition: 'fair',
        price: 75,
        description: 'A whole chess library: openings, endgames, tournament books and a run of old yearbooks. Some covers are worn. Selling as one lot, so bring a car.',
        category: 'media',
        latitude: 40.6745,
        longitude: -73.9769,
        photos: 'chess-books',
        hoursAgo: 75,
        watchers: ['ben_w'],
      },
      {
        title: 'Feasts for All Seasons (1966 Cookbook)',
        condition: 'good',
        price: 8,
        description: "Roy Andries de Groot's seasonal cookbook, the 1966 Knopf edition with Tom Funk's ink drawings. Bright cover, clean pages. Porch pickup.",
        category: 'media',
        latitude: 40.6699,
        longitude: -73.9790,
        photos: 'cookbook',
        hoursAgo: 400,
        watchers: ['maya_r'],
      },
    ],
  },
  {
    name: 'Ben W.',
    username: 'ben_w',
    tel: '555-0104',
    memberSince: '2024-01-27',
    pastSales: 9,
    listings: [
      {
        title: 'Sony NEX-5 Mirrorless Camera + 18-55mm Lens',
        condition: 'good',
        price: 220,
        description: 'Sony NEX-5 body with the 18-55mm kit lens and its hood. The flip screen and the zoom both work smoothly. Battery, charger and strap included.',
        category: 'electronics',
        latitude: 40.7885,
        longitude: -73.9732,
        photos: 'sony-nex5',
        hoursAgo: 14,
        watchers: ['maya_r', 'kwame_a', 'demo'],
      },
      {
        title: 'Sony Trinitron 27" Tube TV',
        condition: 'good',
        price: 60,
        description: 'Sony KV-27FV300 flat-face Trinitron, 27 inches. Sharp picture and great for retro consoles. Heavy, so bring help; TV only, the stand stays.',
        category: 'electronics',
        latitude: 40.7856,
        longitude: -73.9771,
        photos: 'trinitron-tv',
        hoursAgo: 120,
        watchers: ['jtorres'],
      },
      {
        title: 'Lumsing Waterproof Bluetooth Speaker',
        condition: 'like-new',
        price: 25,
        previousPrice: 35,
        droppedHoursAgo: 70,
        description: 'Blue rubberized cube speaker with a carabiner clip, waterproof enough for the shower or the beach. Comes in its box with the charging and aux cables.',
        category: 'electronics',
        latitude: 40.7899,
        longitude: -73.9760,
        photos: 'bluetooth-speaker',
        hoursAgo: 220,
        watchers: ['priya.k'],
      },
      {
        title: 'Gary Fisher Wahoo Mountain Bike',
        condition: 'good',
        price: 180,
        description: 'Gary Fisher Wahoo hardtail with a dark blue aluminium frame and a RockShox Judy front fork. Shifts and brakes work fine; the saddle has a scuffed front edge, shown in the photos. Good for the park or the Hudson River Greenway.',
        category: 'sports',
        latitude: 40.7843,
        longitude: -73.9745,
        photos: 'mountain-bike',
        hoursAgo: 3,
        watchers: ['jtorres', 'sofia.l', 'kwame_a', 'demo'],
      },
    ],
  },
  {
    name: 'Sofia L.',
    username: 'sofia.l',
    tel: '555-0105',
    memberSince: '2022-11-11',
    pastSales: 24,
    listings: [
      {
        title: 'Skagen Titanium Watch, Dark Dial',
        condition: 'good',
        price: 60,
        description: 'Skagen titanium watch with a plain dark dial, a date window and the matching link bracelet. Very light on the wrist, and the bracelet still has all its links.',
        category: 'fashion',
        latitude: 40.7461,
        longitude: -73.9502,
        photos: 'skagen-watch',
        hoursAgo: 330,
        watchers: [],
      },
      {
        title: 'Olympia SM9 Typewriter (1972)',
        condition: 'good',
        price: 140,
        description: 'Cream Olympia SM9 De Luxe portable with black keys, from 1972. Types clean, the carriage returns smoothly and the ribbon is fresh. A heavy, solid machine.',
        category: 'other',
        latitude: 40.7433,
        longitude: -73.9470,
        photos: 'olympia-typewriter',
        hoursAgo: 44,
        watchers: ['maya_r', 'priya.k'],
      },
      {
        title: 'Apple Watch Nike+ Series 4, 44mm',
        condition: 'like-new',
        price: 120,
        description: 'Space gray aluminium Nike+ edition, GPS. Comes in the original box with the black Nike sport band (both sizes) and the charger. Battery health 86%.',
        category: 'electronics',
        latitude: 40.7470,
        longitude: -73.9466,
        photos: 'apple-watch',
        hoursAgo: 160,
        watchers: ['jtorres'],
      },
      {
        title: 'Audio-Technica ATH-M50s Studio Headphones',
        condition: 'good',
        price: 85,
        description: 'Black over-ear studio headphones with the long straight cable. The pads are soft and the headband has no cracks. They fold up to fit in a bag.',
        category: 'electronics',
        latitude: 40.7425,
        longitude: -73.9498,
        photos: 'studio-headphones',
        hoursAgo: 26,
        watchers: ['ben_w', 'demo'],
      },
    ],
  },
  {
    name: 'Kwame A.',
    username: 'kwame_a',
    tel: '555-0106',
    memberSince: '2024-06-30',
    pastSales: 6,
    listings: [
      {
        title: 'DeArmond M-75 Electric Guitar (by Guild)',
        condition: 'fair',
        price: 320,
        description: "Black single-cut with cream binding and two humbuckers. Plays well and stays in tune. There's some wear and scratching on the back, shown in the photos. No case.",
        category: 'media',
        latitude: 40.8131,
        longitude: -73.9441,
        photos: 'electric-guitar',
        hoursAgo: 66,
        watchers: ['maya_r', 'jtorres'],
      },
      {
        title: "Nike Free 7.0 Running Shoes, Men's 10",
        condition: 'like-new',
        price: 55,
        description: "Nike Free 7.0 in yellow and black, men's US 10. About a month on a treadmill and no outdoor wear. Laces and insoles included.",
        category: 'fashion',
        latitude: 40.8102,
        longitude: -73.9487,
        photos: 'nike-free',
        hoursAgo: 200,
        watchers: ['ben_w'],
      },
      {
        title: 'Coffee Table and End Table Set',
        condition: 'good',
        price: 160,
        description: 'Matching espresso-finish coffee table and end table, each with a glass top set into the wood. Solid, no wobble. Selling the two together; pickup only.',
        category: 'home',
        latitude: 40.8145,
        longitude: -73.9472,
        photos: 'coffee-tables',
        hoursAgo: 110,
        watchers: ['sofia.l'],
      },
      {
        title: 'iPhone X, 64GB, Unlocked',
        condition: 'good',
        price: 160,
        description: 'Space gray. Works on any carrier. Battery health 81%, no cracks, always kept in a case. Includes a charging cable.',
        category: 'electronics',
        latitude: 40.8090,
        longitude: -73.9452,
        photos: 'iphone-x',
        hoursAgo: 38,
        watchers: ['priya.k'],
      },
    ],
  },
];

const sellerEmail = seller => `${seller.username}@example.com`;

async function ensureMoreSellers(db) {
  const users = db.collection('users');
  const listings = db.collection('listings');

  // Create every seller first, so each listing's watchers exist by the time
  // their favorites are updated below.
  const sellerIds = {};
  for (const seller of SELLERS) {
    let user = await users.findOne({ username: seller.username });
    if (!user) {
      const result = await users.insertOne({
        name: seller.name,
        username: seller.username,
        email: sellerEmail(seller),
        tel: seller.tel,
        memberSince: new Date(seller.memberSince),
        pastSales: seller.pastSales,
        // A random password that is never kept, so nobody can sign in as a seeded seller.
        password: bcrypt.hashSync(crypto.randomBytes(24).toString('hex'), SALT_ROUNDS),
        favoriteListings: [],
      });
      user = await users.findOne({ _id: result.insertedId });
    }
    // A real account that took one of these usernames is not ours to fill.
    if (user.email === sellerEmail(seller)) sellerIds[seller.username] = String(user._id);
  }

  for (const seller of SELLERS) {
    const sellerId = sellerIds[seller.username];
    if (!sellerId) continue;
    if (await listings.countDocuments({ sellerId }) > 0) continue;

    for (const listing of seller.listings) {
      const watchers = listing.watchers.filter(w => w === DEMO_USERNAME || sellerIds[w]);
      const { insertedId } = await listings.insertOne(withLocation({
        sellerId,
        username: seller.username,
        title: listing.title,
        price: listing.price,
        quantity: 1,
        description: listing.description,
        category: listing.category,
        condition: listing.condition,
        latitude: listing.latitude,
        longitude: listing.longitude,
        ...photosFor(listing.photos),
        favoriteUsers: watchers,
        createdAt: new Date(Date.now() - listing.hoursAgo * HOUR),
        ...(listing.previousPrice ? {
          previousPrice: listing.previousPrice,
          priceDroppedAt: new Date(Date.now() - listing.droppedHoursAgo * HOUR),
        } : {}),
      }));
      for (const watcher of watchers) {
        await users.updateOne(
          { username: watcher },
          { $addToSet: { favoriteListings: String(insertedId) } }
        );
      }
    }
  }

  // A seed listing marked `featured` is one its seller pays to feature (the
  // sofa, so the home page's banner always has one): at each start, a week is
  // bought again for it once less than a day is left.
  for (const seller of SELLERS) {
    const sellerId = sellerIds[seller.username];
    if (!sellerId) continue;
    for (const listing of seller.listings.filter(l => l.featured)) {
      const row = await listings.findOne({ sellerId, title: listing.title });
      if (row && !(row.featuredUntil && new Date(row.featuredUntil) > new Date(Date.now() + DAY))) {
        await listings.updateOne({ _id: row._id }, { $set: { featuredUntil: new Date(Date.now() + 7 * DAY) } });
      }
    }
  }
}

module.exports = { ensureMoreSellers, SELLERS };
