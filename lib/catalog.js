// The categories and conditions a listing can have, by key. The page keeps
// the same keys with their labels (CATEGORIES and CONDITIONS in
// public/js/app.js); a test checks the two agree.
const CATEGORIES = ['electronics', 'cars', 'sports', 'home', 'media', 'fashion', 'baby', 'other'];
const CONDITIONS = ['new', 'like-new', 'good', 'fair', 'parts'];
// Why a visitor reports a listing (REPORT_REASONS in app.js has the labels).
const REPORT_REASONS = ['prohibited', 'scam', 'offensive', 'wrong-category', 'sold', 'other'];

module.exports = { CATEGORIES, CONDITIONS, REPORT_REASONS };
