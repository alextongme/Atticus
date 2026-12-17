// Listing locations for MongoDB's 2dsphere index, the distance the in-memory
// store works out in its place, and the approximate point other people see.
const crypto = require('crypto');

// The radius MongoDB uses for spherical distances, so both stores agree.
const EARTH_RADIUS_METERS = 6378100;

// A GeoJSON point (longitude first), or null unless both are numbers.
function toPoint(latitude, longitude) {
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return null;
  return { type: 'Point', coordinates: [longitude, latitude] };
}

// A listing with two points added, when it has both coordinates: `location`,
// the exact one, and `approxLocation`, the one anyone but the seller is shown
// (see shiftedPoint). Searches by distance run on `approxLocation`, so asking
// "is it within X meters of here?" over and over can't narrow down the exact
// spot. `latitude` and `longitude` stay exact: only the seller is sent those.
//
// The move is picked at random, once, when the listing is saved. It can't be
// worked out from the exact point, so posting your own listing at a guessed
// spot says nothing about anyone else's. Sandbox copies keep the row's
// approxLocation, so a listing moves the same way for every visitor.
function withLocation(listing) {
  const location = toPoint(listing.latitude, listing.longitude);
  if (!location) return listing;
  const moved = shiftedPoint(listing.latitude, listing.longitude, crypto.randomBytes(16).toString('hex'), LOCATION_KEY);
  return { ...listing, location, approxLocation: toPoint(moved.latitude, moved.longitude) };
}

// Great-circle (haversine) distance between two [longitude, latitude] pairs, in meters.
function distanceMeters([lng1, lat1], [lng2, lat2]) {
  const rad = degrees => degrees * Math.PI / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2
    + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.min(1, Math.sqrt(a)));
}

// The key that picks each point's move. Without it the move can't be undone.
const LOCATION_KEY = process.env.SESSION_SECRET || 'atticus-dev-location-key';

// How far an approximate point sits from the real one: at least MIN, so it is
// never close to exact, and at most MAX.
const SHIFT_MIN_METERS = 40;
const SHIFT_MAX_METERS = 150;
const METERS_PER_DEGREE = 111320;

// A point moved 40 to 150 m in a direction, both picked by an HMAC of `seed`
// under `key`. The same seed always moves the same way, so asking again and
// again and averaging gives nothing away, and without the key nobody can work
// the move back out. Rounded to about a meter.
function shiftedPoint(latitude, longitude, seed, key) {
  const hash = crypto.createHmac('sha256', key).update(String(seed)).digest();
  const angle = (hash.readUInt32BE(0) / 2 ** 32) * 2 * Math.PI;
  const meters = SHIFT_MIN_METERS + (hash.readUInt32BE(4) / 2 ** 32) * (SHIFT_MAX_METERS - SHIFT_MIN_METERS);
  const dLat = (meters * Math.cos(angle)) / METERS_PER_DEGREE;
  const dLng = (meters * Math.sin(angle)) / (METERS_PER_DEGREE * Math.cos((latitude * Math.PI) / 180));
  const round = n => Math.round(n * 1e5) / 1e5;
  return { latitude: round(latitude + dLat), longitude: round(longitude + dLng) };
}

// A listing's approximate point: the stored one. A row saved before
// approxLocation existed (a visitor's, at most a day old when this shipped)
// gets one from its id, which nobody picks, so it is the same on every answer.
function approximatePoint(listing) {
  const stored = listing.approxLocation && listing.approxLocation.coordinates;
  if (stored) return { latitude: stored[1], longitude: stored[0] };
  return shiftedPoint(listing.latitude, listing.longitude, String(listing._id), LOCATION_KEY);
}

module.exports = { toPoint, withLocation, distanceMeters, shiftedPoint, approximatePoint, SHIFT_MAX_METERS };
