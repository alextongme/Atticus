const express = require('express');
const morgan = require('morgan');
const path = require('path');
const session = require('express-session');
const { ObjectId } = require('mongodb');
const apiRouter = require('./routes/api');
const { getDB } = require('./lib/dbConnect');
const { DbSessionStore } = require('./lib/sessionStore');
const { securityHeaders } = require('./lib/securityHeaders');

const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');

app.use(morgan('dev'));
app.use(securityHeaders);

// Once the app has moved, the old host sets REDIRECT_TO to the new address,
// and every page request is sent there, path and all, with a permanent 301 so
// search engines move the old address's standing to the new one. /api stays, so the old
// host's health check and tabs already open keep working. Never set on Vercel.
app.use((req, res, next) => {
  const target = process.env.REDIRECT_TO;
  if (!target || (req.method !== 'GET' && req.method !== 'HEAD')) return next();
  if (req.path === '/api' || req.path.startsWith('/api/')) return next();
  res.redirect(301, target.replace(/\/+$/, '') + req.originalUrl);
});

// JSON only (body-parser underneath): the front end sends nothing else, apart
// from the photo upload, which multer reads. A form-encoded body is left
// unread, so a plain HTML form on another site cannot post to the API.
// express-session reads its cookie itself, so nothing here needs cookie-parser.
app.use(express.json());

app.use(session({
  store: new DbSessionStore(),
  resave: false,
  saveUninitialized: false,
  secret: process.env.SESSION_SECRET || 'bargain-dev-secret',
  proxy: true,
  cookie: {
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    maxAge: 24 * 60 * 60 * 1000,
  },
}));

app.use(express.static(path.join(__dirname, 'public')));
app.use('/api', apiRouter);

// A visitor's photos are private to their sandbox, like their listings. Each
// is a `photos` row (routes/api.js stores them), served only to its sandbox.
app.get('/uploads/:file', async (req, res) => {
  try {
    if (!req.session.sandbox || !ObjectId.isValid(req.params.file)) return res.status(404).end();
    const db = await getDB();
    // promoteBuffers: the driver hands the bytes back as a Buffer, as stored.
    const photo = await db.collection('photos').findOne(
      { _id: new ObjectId(req.params.file), sandbox: req.session.sandbox },
      { promoteBuffers: true }
    );
    if (!photo) return res.status(404).end();
    res.set('Cache-Control', 'private, max-age=86400');
    res.type(photo.type).send(photo.data);
  } catch (err) {
    res.status(500).end();
  }
});

// Every page is / with its route in the hash, so any other path is missing:
// a 404, with the app's own not-found page.
app.use((req, res) => {
  res.status(404).sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Listen only when run directly (node server.js); tests import the app instead.
if (require.main === module) {
  const port = process.env.PORT || 3000;
  app.listen(port, () => {
    console.log(`Atticus running at http://localhost:${port}`);
  });
}

module.exports = app;
