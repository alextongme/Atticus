// Neighbourhood names come from a built-in table: the nearest centre, or
// nothing outside New York.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NEIGHBORHOODS, neighborhoodOf } = require('../lib/neighborhoods');
const { SELLERS } = require('../lib/seedMore');

test('a point takes the name of the nearest neighbourhood centre', () => {
  assert.equal(neighborhoodOf(40.7465, -74.0014), 'Chelsea');
  assert.equal(neighborhoodOf(40.6745, -73.9769), 'Park Slope');
  assert.equal(neighborhoodOf(40.7644, -73.9235), 'Astoria');
});

test('a point outside New York, or no point, has no name', () => {
  assert.equal(neighborhoodOf(42.3601, -71.0589), null); // Boston
  assert.equal(neighborhoodOf(null, null), null);
  assert.equal(neighborhoodOf(undefined, -74), null);
});

test('every sample listing is in a named neighbourhood, and every name is used once', () => {
  for (const seller of SELLERS) {
    for (const listing of seller.listings) {
      assert.ok(neighborhoodOf(listing.latitude, listing.longitude), listing.title);
    }
  }
  const names = NEIGHBORHOODS.map(([name]) => name);
  assert.equal(new Set(names).size, names.length);
});
