// Security headers on every response, written out by hand (the handful helmet
// would set, with no new package). On Vercel the pages and their files never
// pass through Express, so vercel.json sets the same headers for them; a test
// keeps the two the same.
//
// The Content Security Policy names every outside source the page uses:
// Leaflet from unpkg, Google Fonts, and OpenStreetMap's map tiles. Scripts
// come only from those files, never inline. Styles may be inline, because the
// front end builds its markup as strings with style attributes in it.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self' https://unpkg.com",
  "style-src 'self' 'unsafe-inline' https://unpkg.com https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  // blob: is the photo preview on the sell form; unpkg serves Leaflet's own images.
  "img-src 'self' data: blob: https://tile.openstreetmap.org https://unpkg.com",
  "media-src 'self'",
  "connect-src 'self'",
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
