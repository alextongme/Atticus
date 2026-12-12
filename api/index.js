// Vercel runs every /api and /uploads request through this one function
// (vercel.json rewrites them here, keeping the original path); the pages and
// their files come straight from public/ on Vercel's CDN.
module.exports = require('../server');
