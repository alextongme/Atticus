// Security headers on every response, written out by hand (the handful helmet
// would set, with no new package). On Vercel the pages and their files never
// pass through Express, so vercel.json sets the same headers for them; a test
// keeps the two the same.
//
// The Content Security Policy names every outside source the page uses:
// Leaflet and MapLibre from unpkg, Google Fonts, OpenFreeMap's vector map
// tiles (fetched), and OpenStreetMap's tiles (the fallback base map). Scripts
// come only from those files, never inline; MapLibre's worker is our own file. Styles may be inline, because the
// front end builds its markup as strings with style attributes in it.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://unpkg.com",
  "style-src 'self' 'unsafe-inline' https://unpkg.com https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  // blob: is the photo preview on the sell form; unpkg serves Leaflet's own images.
  "img-src 'self' data: blob: https://tile.openstreetmap.org https://unpkg.com",
  "media-src 'self'",
  // OpenFreeMap: the map's tiles, fonts and icons.
  "connect-src 'self' https://tiles.openfreemap.org",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const HEADERS = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

function securityHeaders(req, res, next) {
  res.set(HEADERS);
  next();
}

module.exports = { securityHeaders, CONTENT_SECURITY_POLICY, HEADERS };
