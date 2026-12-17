/* ============================
   Atticus — SPA Application
   ============================ */

// --- Helpers ---
var $ = function(s) { return document.querySelector(s); };
var $$ = function(s) { return document.querySelectorAll(s); };

// Safe in text and in quoted attributes (textContent/innerHTML leaves quotes alone).
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function showToast(msg, type) {
  var old = document.querySelector('.toast');
  if (old) old.remove();
  var el = document.createElement('div');
  el.className = 'toast' + (type === 'error' ? ' toast-error' : '');
  el.setAttribute('role', type === 'error' ? 'alert' : 'status');
  document.body.appendChild(el);
  // Text goes in after the live region exists, so screen readers announce it.
  requestAnimationFrame(function() { el.textContent = msg; el.classList.add('show'); });
  setTimeout(function() { el.classList.remove('show'); setTimeout(function() { el.remove(); }, 250); }, 3000);
}

// --- State ---
var state = { user: null };

function formatPrice(price) {
  var n = Number(price);
  return '$' + (Number.isFinite(n) ? n.toLocaleString('en-US', { maximumFractionDigits: 2 }) : String(price));
}

// A price on a white paper tag with a folded corner. The outer span carries the
// shadow: the clip-path that cuts the corner would cut off a shadow on the face.
function priceTag(price, cls) {
  return '<span class="price-tag' + (cls ? ' ' + cls : '') + '"><span class="price-tag-face folded">' + escapeHtml(formatPrice(price)) + '</span></span>';
}

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

// A burst of square paper scraps from `el` when an offer is sent
// (canvas-confetti, vendored in /js/vendor). It draws on its own canvas with
// useWorker off: the library's default makes a worker from a blob URL, which
// the site's Content-Security-Policy does not allow. Skipped under reduced
// motion; the canvas goes once the scraps have landed. The canvas sits on
// <body>, so it keeps falling while the router moves on to the conversation.
function paperBurst(el) {
  if (!window.confetti || prefersReducedMotion()) return;
  var canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9999';
  document.body.appendChild(canvas);
  var r = el.getBoundingClientRect();
  var fire = window.confetti.create(canvas, { resize: true, useWorker: false });
  var done = fire({
    particleCount: 90, spread: 75, startVelocity: 38, ticks: 220, scalar: 1.1,
    shapes: ['square'],
    colors: ['#F48FAA', '#D2637F', '#DCE8D2', '#8DBE74', '#2B1F2E', '#FFFFFF'],
    origin: { x: (r.left + r.width / 2) / window.innerWidth, y: (r.top + r.height / 2) / window.innerHeight },
    disableForReducedMotion: true
  });
  Promise.resolve(done).then(function() { canvas.remove(); });
}

// Escape hides the tooltips (WCAG 1.4.13) until the pointer moves or focus moves on.
document.addEventListener('keydown', function(e) {
  if (e.key === 'Escape') document.documentElement.classList.add('tips-off');
});
['pointermove', 'focusin'].forEach(function(type) {
  document.addEventListener(type, function() { document.documentElement.classList.remove('tips-off'); });
});

// --- Map ---
var NYC = { lat: 40.7128, lng: -74.006 };
var currentMap = null;
function destroyMap() { if (currentMap) { currentMap.remove(); currentMap = null; } }

// The base map is OpenFreeMap's vector tiles (free, no key) in the site's own
// colours: /map-style.json, written by map-style-gen.py. MapLibre GL draws them
// inside Leaflet through MapLibre's Leaflet layer, so the price tags, circles
// and pins stay Leaflet. MapLibre is fetched only when a page first shows a
// map; its CSP build runs its worker from our own origin, because the Content
// Security Policy refuses the blob worker the default build makes. Without
// WebGL, or if MapLibre fails to load, OpenStreetMap's own tiles stand in.
var MAPLIBRE_FILES = [
  ['https://unpkg.com/maplibre-gl@5.24.2/dist/maplibre-gl.css', 'sha384-uTttxo/aOKbdE5RlD/SPzSDoDmNvGlUYPjONi2MN/b7c9HPSvW07OIuyP7uL6jxK'],
  ['https://unpkg.com/maplibre-gl@5.24.2/dist/maplibre-gl-csp.js', 'sha384-F6/1wM9d/3JIfP0V/KiOfX2G+aMWTo7I3vxwyiyk2ODjb3kmCzDn+q+cBieUbRYX'],
  ['https://unpkg.com/@maplibre/maplibre-gl-leaflet@0.1.4/dist/leaflet-maplibre-gl.js', 'sha384-tXYNKOHx4T02jMP7YYCtBxPIv1B5gaA5mcVPBzqMp6d7VzWzxJgI2aWF/nJLrQdS'],
];
var maplibreLoad = null;

function loadPinned(url, integrity) {
  return new Promise(function(resolve, reject) {
    var css = /\.css$/.test(url);
    var el = document.createElement(css ? 'link' : 'script');
    if (css) { el.rel = 'stylesheet'; el.href = url; } else { el.src = url; }
    el.integrity = integrity;
    el.crossOrigin = 'anonymous';
    el.addEventListener('load', resolve);
    el.addEventListener('error', reject);
    document.head.appendChild(el);
  });
}

function loadMaplibre() {
  if (!maplibreLoad) {
    // The Leaflet layer reads the maplibregl global, so it loads last.
    maplibreLoad = Promise.all([loadPinned.apply(null, MAPLIBRE_FILES[0]), loadPinned.apply(null, MAPLIBRE_FILES[1])])
      .then(function() {
        maplibregl.setWorkerUrl('/js/vendor/maplibre-gl-csp-worker-5.24.2.js');
        return loadPinned.apply(null, MAPLIBRE_FILES[2]);
      });
    maplibreLoad.catch(function() { maplibreLoad = null; });
  }
  return maplibreLoad;
}

function hasWebGL() {
  try {
    var canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') || canvas.getContext('webgl'));
  } catch (err) { return false; }
}

function addBaseLayer(map) {
  function osmTiles() {
    if (currentMap !== map) return;
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '\u00a9 <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);
  }
  if (!hasWebGL()) { osmTiles(); return; }
  loadMaplibre().then(function() {
    // The page may have moved on (and removed this map) while MapLibre loaded.
    if (currentMap !== map) return;
    L.maplibreGL({ style: '/map-style.json' }).addTo(map);
  }).catch(osmTiles);
}

function baseMap(id, options) {
  var motion = prefersReducedMotion()
    ? { zoomAnimation: false, fadeAnimation: false, markerZoomAnimation: false }
    : {};
  var map = L.map(id, Object.assign({ attributionControl: false }, motion, options));
  // Bottom left, so the corner links at the bottom right never cover it.
  L.control.attribution({ position: 'bottomleft', prefix: false }).addTo(map);
  currentMap = map;
  addBaseLayer(map);
  return map;
}

function hasCoords(l) {
  return l.latitude != null && l.longitude != null && l.latitude !== '' && l.longitude !== '';
}

// Leaflet 1.9 gives markers role="button" and a tab stop, but Enter never
// reaches their click handler. Enter and Space press the pill here.
function pressable(marker) {
  return marker.on('add', function() {
    var el = marker.getElement();
    if (!el || el.dataset.pressable) return;
    el.dataset.pressable = 'true';
    el.addEventListener('keydown', function(e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      marker.fire('click');
    });
  });
}

// A map marker as in the hero picture: a paper diamond pin standing on the
// point, and a white folded tag beside it with the price. The icon is zero-size
// at the point; CSS puts the pin's tip there.
function mapTag(inner) {
  return '<span class="map-tag"><span class="map-pin"></span><span class="map-tag-face folded">' + inner + '</span></span>';
}

function priceMarker(l) {
  return pressable(L.marker([+l.latitude, +l.longitude], {
    icon: L.divIcon({
      className: 'price-marker',
      html: mapTag(escapeHtml(formatPrice(l.price))),
      iconSize: [0, 0],
    }),
    title: l.title,
    riseOnHover: true,
  }));
}

// Two tags whose points are closer than this (screen pixels) would overlap,
// so they merge. A tag reaches about 70px right of its point and 28px up.
// From GROUP_MAX_ZOOM in, nothing merges: a merged tag's click zooms in at
// most that far, and tags at the very same spot never come apart.
var PILL_W = 72;
var PILL_H = 30;
var GROUP_MAX_ZOOM = 16;

// Once the person's location is known, the results map zooms to them and the
// few listings nearest them, if any are within this distance. The server
// finds those (?near on the listing routes).
var NEAR_METERS = 5000;
// Anyone but the seller sees a listing's point moved up to this far (the
// server's SHIFT_MAX_METERS in lib/geo.js).
var APPROX_METERS = 150;
var NEAR_COUNT = 6;

// Several listings too close to tell apart at this zoom: one pill with the
// lowest price and how many more there are. It sits on the first listing's
// spot, the one the others were measured from, so it clears every other pill.
function groupMarker(group, latlng) {
  var cheapest = group.reduce(function(a, b) { return Number(b.price) < Number(a.price) ? b : a; });
  return pressable(L.marker(latlng, {
    icon: L.divIcon({
      className: 'price-marker',
      html: mapTag(escapeHtml(formatPrice(cheapest.price)) +
        ' <span class="map-tag-more">+' + (group.length - 1) + '</span>'),
      iconSize: [0, 0],
    }),
    title: group.length + ' listings here, from ' + formatPrice(cheapest.price) + '. Zoom in',
    riseOnHover: true,
  }));
}

function fitToMarkers(map, markers) {
  if (!markers.length) { map.setView([NYC.lat, NYC.lng], 11); return; }
  var bounds = L.latLngBounds(markers.map(function(m) { return m.getLatLng(); }));
  // In the split view the corner links sit over the map's bottom right corner,
  // so leave pills more room there.
  var split = window.matchMedia('(min-width: 1024px)').matches;
  map.fitBounds(bounds, { paddingTopLeft: [40, 40], paddingBottomRight: [40, split ? 88 : 24], maxZoom: 14, animate: false });
}

// --- Geolocation ---
// Resolves with `fallback: true` when there is no fix. The browser's own timeout
// only starts once the person answers the prompt, so an ignored prompt would
// otherwise leave this pending forever.
function getLocation() {
  return new Promise(function(resolve) {
    var fallback = { lat: NYC.lat, lng: NYC.lng, fallback: true };
    if (!navigator.geolocation) { resolve(fallback); return; }
    var timer = setTimeout(function() { resolve(fallback); }, 10000);
    navigator.geolocation.getCurrentPosition(
      function(p) { clearTimeout(timer); resolve({ lat: p.coords.latitude, lng: p.coords.longitude }); },
      function() { clearTimeout(timer); resolve(fallback); },
      { enableHighAccuracy: true, timeout: 8000 }
    );
  });
}

// --- Categories ---
var CATEGORIES = {
  electronics: 'Electronics',
  cars: 'Cars & Motors',
  sports: 'Sports & Games',
  home: 'Home & Garden',
  media: 'Books & Music',
  fashion: 'Fashion',
  baby: 'Baby & Child',
  other: 'Other',
};
// The same keys as lib/catalog.js on the server.
var CONDITIONS = {
  'new': 'New',
  'like-new': 'Like new',
  good: 'Good',
  fair: 'Fair',
  parts: 'For parts',
};
// Why a listing is reported: the same keys as REPORT_REASONS in lib/catalog.js.
var REPORT_REASONS = {
  prohibited: 'It is not allowed for sale',
  scam: 'It looks like a scam',
  offensive: 'It is offensive',
  'wrong-category': 'It is in the wrong category',
  sold: 'It has already sold',
  other: 'Something else',
};

// --- Router ---
function Router() {
  this.routes = [];
  var self = this;
  window.addEventListener('hashchange', function() { self.resolve(); });
}
Router.prototype.on = function(pattern, handler, title) { this.routes.push({ pattern: pattern, handler: handler, title: title }); return this; };
Router.prototype.navigate = function(path) { location.hash = path; };
Router.prototype.resolve = function() {
  destroyMap();
  // Every page lives under / with its route in the hash. The server answers
  // any other path with this page and a 404 status: show the missing page,
  // and send a link that only changed the hash back to /.
  if (location.pathname !== '/' && location.pathname !== '/index.html') {
    if (location.hash) { location.replace('/' + location.hash); return; }
    setTitle('Page not found');
    notFoundPage();
    return;
  }
  var hash = location.hash.slice(1) || '/';
  var parts = hash.split('?');
  var path = parts[0];
  var query = {};
  if (parts[1]) {
    var sp = new URLSearchParams(parts[1]);
    sp.forEach(function(v, k) { query[k] = v; });
  }
  for (var i = 0; i < this.routes.length; i++) {
    var params = this._match(this.routes[i].pattern, path);
    if (params) { setTitle(this.routes[i].title); this.routes[i].handler(params, query); return; }
  }
  setTitle('Page not found');
  notFoundPage();
};
// The tab title names the page, so a screen reader and the history list can tell pages apart.
function setTitle(page) {
  document.title = page ? page + ' — Atticus' : 'Atticus — The Marketplace Around You';
}
Router.prototype._match = function(pattern, path) {
  var pp = pattern.split('/'), hp = path.split('/');
  if (pp.length !== hp.length) return null;
  var params = {};
  for (var i = 0; i < pp.length; i++) {
    if (pp[i].charAt(0) === ':') params[pp[i].slice(1)] = hp[i];
    else if (pp[i] !== hp[i]) return null;
  }
  return params;
};

// --- Footer ---
// On every page. The last three links are the author's: the rhino goes to
// alextong.me.
var footerHtml =
  '<footer class="site-footer"><div class="site-footer-inner">' +
    '<div class="footer-brand">' +
      '<a href="#/" class="footer-logo"><img src="/images/atticus-head-live.svg" alt="" width="36" height="36">Atticus</a>' +
      '<p class="footer-line">Meet in public. Pay when it is in your hands.</p>' +
    '</div>' +
    '<nav class="footer-links" aria-label="Footer">' +
      '<a href="#/browse">Browse</a>' +
      '<a href="#/sell">Sell something</a>' +
      '<a href="#/about">About</a>' +
    '</nav>' +
    '<div class="footer-social">' +
      '<a href="https://alextong.me/?utm_source=github&amp;utm_medium=bio&amp;utm_campaign=evergreen&amp;utm_content=footer" target="_blank" rel="noopener" aria-label="Alex Tong" data-tip="alextong.me" class="rhino-link">' +
        '<svg width="28" height="28" viewBox="-20 -117 450 450" aria-hidden="true" focusable="false"><path fill="#EF5B2A" fill-rule="evenodd" d="M156 4C97 13 35 60 9 115Q1 131 20 127C16 153 20 185 26 202Q29 212 35 212H96Q103 212 103 205C103 178 123 156 149 156C175 156 195 178 195 205Q195 212 202 212H264Q270 212 270 206V168C296 179 334 193 352 191Q356 191 360 186C396 146 413 117 397 84Q388 71 386 82C385 97 375 112 360 116L350 119L335 105V99C335 88 329 80 317 82L311 83L298 71C298 56 301 38 301 33Q301 25 294 29L269 45C229 16 190-1 156 4ZM314 112.5A9.5 9.5 0 1 0 295 112.5A9.5 9.5 0 1 0 314 112.5Z"><animate attributeName="d" dur="1.6s" begin="indefinite" calcMode="spline" keyTimes="0;.25;.37;.49;.61;.73;1" keySplines=".4 0 .2 1;.4 0 .2 1;.4 0 .2 1;.4 0 .2 1;.4 0 .2 1;.4 0 .2 1" values="M156 4C97 13 35 60 9 115Q1 131 20 127C16 153 20 185 26 202Q29 212 35 212H96Q103 212 103 205C103 178 123 156 149 156C175 156 195 178 195 205Q195 212 202 212H264Q270 212 270 206V168C296 179 334 193 352 191Q356 191 360 186C396 146 413 117 397 84Q388 71 386 82C385 97 375 112 360 116L350 119L335 105V99C335 88 329 80 317 82L311 83L298 71C298 56 301 38 301 33Q301 25 294 29L269 45C229 16 190-1 156 4ZM314 112.5A9.5 9.5 0 1 0 295 112.5A9.5 9.5 0 1 0 314 112.5Z;M156 4C97 13 35 60 9 115Q1 131 20 127C16 153 20 185 26 202Q29 212 35 212H96Q103 212 103 205C103 178 123 156 149 156C175 156 195 178 195 205Q195 212 202 212H264Q270 212 270 206V168C287.4 181.65 306.54 208.23 323.85 211.91Q327.66 213.11 332.98 209.55C379.34 182.22 404.28 159.68 398.94 123.39Q394.27 108.29 389.05 118.18C383.59 132.18 369.54 143.48 354.03 142.79L343.59 142.64L333.5 124.78V119.05C338.61 108.56 334.96 97.29 321.99 92.98L315.41 91.35L302.87 75.01C304.84 60.14 311.12 43.26 311.85 38.32Q313.01 30.4 302.96 32.22L269 45C229 16 190-1 156 4ZM313.14 118.04A9.5 9.5 0 1 0 294.14 118.04A9.5 9.5 0 1 0 313.14 118.04Z;M156 4C97 13 35 60 9 115Q1 131 20 127C16 153 20 185 26 202Q29 212 35 212H96Q103 212 103 205C103 178 123 156 149 156C175 156 195 178 195 205Q195 212 202 212H264Q270 212 270 206V168C288.65 181.34 310.73 206.57 328.24 209.46Q332.11 210.5 337.26 206.7C382.39 177.38 406.32 153.77 399.4 117.76Q394.07 102.87 389.29 112.98C384.45 127.21 370.9 139.11 355.38 139.09L344.94 139.4L334.08 121.99V116.2C338.48 105.57 334.4 94.73 321.43 91.34L314.88 90.11L302.21 74.4C303.9 59.49 309.73 42.42 310.35 37.46Q311.34 29.52 301.71 31.69L269 45C229 16 190-1 156 4ZM313.32 117.25A9.5 9.5 0 1 0 294.32 117.25A9.5 9.5 0 1 0 313.32 117.25Z;M156 4C97 13 35 60 9 115Q1 131 20 127C16 153 20 185 26 202Q29 212 35 212H96Q103 212 103 205C103 178 123 156 149 156C175 156 195 178 195 205Q195 212 202 212H264Q270 212 270 206V168C287.4 181.65 306.54 208.23 323.85 211.91Q327.66 213.11 332.98 209.55C379.34 182.22 404.28 159.68 398.94 123.39Q394.27 108.29 389.05 118.18C383.59 132.18 369.54 143.48 354.03 142.79L343.59 142.64L333.5 124.78V119.05C338.61 108.56 334.96 97.29 321.99 92.98L315.41 91.35L302.87 75.01C304.84 60.14 311.12 43.26 311.85 38.32Q313.01 30.4 302.96 32.22L269 45C229 16 190-1 156 4ZM313.14 118.04A9.5 9.5 0 1 0 294.14 118.04A9.5 9.5 0 1 0 313.14 118.04Z;M156 4C97 13 35 60 9 115Q1 131 20 127C16 153 20 185 26 202Q29 212 35 212H96Q103 212 103 205C103 178 123 156 149 156C175 156 195 178 195 205Q195 212 202 212H264Q270 212 270 206V168C288.65 181.34 310.73 206.57 328.24 209.46Q332.11 210.5 337.26 206.7C382.39 177.38 406.32 153.77 399.4 117.76Q394.07 102.87 389.29 112.98C384.45 127.21 370.9 139.11 355.38 139.09L344.94 139.4L334.08 121.99V116.2C338.48 105.57 334.4 94.73 321.43 91.34L314.88 90.11L302.21 74.4C303.9 59.49 309.73 42.42 310.35 37.46Q311.34 29.52 301.71 31.69L269 45C229 16 190-1 156 4ZM313.32 117.25A9.5 9.5 0 1 0 294.32 117.25A9.5 9.5 0 1 0 313.32 117.25Z;M156 4C97 13 35 60 9 115Q1 131 20 127C16 153 20 185 26 202Q29 212 35 212H96Q103 212 103 205C103 178 123 156 149 156C175 156 195 178 195 205Q195 212 202 212H264Q270 212 270 206V168C287.4 181.65 306.54 208.23 323.85 211.91Q327.66 213.11 332.98 209.55C379.34 182.22 404.28 159.68 398.94 123.39Q394.27 108.29 389.05 118.18C383.59 132.18 369.54 143.48 354.03 142.79L343.59 142.64L333.5 124.78V119.05C338.61 108.56 334.96 97.29 321.99 92.98L315.41 91.35L302.87 75.01C304.84 60.14 311.12 43.26 311.85 38.32Q313.01 30.4 302.96 32.22L269 45C229 16 190-1 156 4ZM313.14 118.04A9.5 9.5 0 1 0 294.14 118.04A9.5 9.5 0 1 0 313.14 118.04Z;M156 4C97 13 35 60 9 115Q1 131 20 127C16 153 20 185 26 202Q29 212 35 212H96Q103 212 103 205C103 178 123 156 149 156C175 156 195 178 195 205Q195 212 202 212H264Q270 212 270 206V168C296 179 334 193 352 191Q356 191 360 186C396 146 413 117 397 84Q388 71 386 82C385 97 375 112 360 116L350 119L335 105V99C335 88 329 80 317 82L311 83L298 71C298 56 301 38 301 33Q301 25 294 29L269 45C229 16 190-1 156 4ZM314 112.5A9.5 9.5 0 1 0 295 112.5A9.5 9.5 0 1 0 314 112.5Z"/></path></svg>' +
      '</a>' +
      '<a href="https://www.linkedin.com/in/alextongme" target="_blank" rel="noopener" aria-label="LinkedIn" data-tip="LinkedIn">' +
        '<svg width="28" height="28" viewBox="-2 -2 28 28" fill="currentColor" aria-hidden="true" focusable="false"><path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 4.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z"/></svg>' +
      '</a>' +
      '<a href="https://github.com/alextongme" target="_blank" rel="noopener" aria-label="GitHub" data-tip="GitHub">' +
        '<svg width="28" height="28" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0 0 24 12c0-6.63-5.37-12-12-12z"/></svg>' +
      '</a>' +
    '</div>' +
  '</div></footer>';

// --- Render ---
function render(html, onMount) {
  $('#app').innerHTML = html + footerHtml;
  // 'instant': the page's smooth scrolling would otherwise slide every new page up from wherever the last one was left
  window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
  refreshUnread();
  if (onMount) requestAnimationFrame(function() { requestAnimationFrame(onMount); });
}

// The count beside Messages in the navbar: conversations with something new from the other person.
function refreshUnread() {
  if (!state.user || !$('#navUnread')) return;
  API.unreadCount().then(function(r) {
    var badge = $('#navUnread');
    if (!badge) return;
    badge.innerHTML = r.count + '<span class="visually-hidden"> unread</span>';
    badge.hidden = !r.count;
  }).catch(function() {});
}

// In place of confirm(): a modal <dialog> in the page's own style. The
// browser keeps focus inside it and Escape cancels. Resolves true or false.
function confirmDialog(message, confirmLabel) {
  return new Promise(function(resolve) {
    var dialog = document.createElement('dialog');
    dialog.className = 'confirm-dialog';
    dialog.setAttribute('aria-labelledby', 'confirmText');
    dialog.innerHTML = '<p id="confirmText">' + escapeHtml(message) + '</p>' +
      '<div class="confirm-actions">' +
        '<button type="button" class="btn btn-outline btn-sm" value="cancel">Cancel</button>' +
        '<button type="button" class="btn btn-danger" value="confirm">' + escapeHtml(confirmLabel) + '</button>' +
      '</div>';
    dialog.addEventListener('click', function(e) {
      var button = e.target.closest('button');
      if (button) dialog.close(button.value);
    });
    dialog.addEventListener('close', function() {
      dialog.remove();
      resolve(dialog.returnValue === 'confirm');
    });
    document.body.appendChild(dialog);
    dialog.showModal();
    dialog.querySelector('[value="cancel"]').focus();
  });
}

// The report form, as a modal <dialog> like confirmDialog. Resolves
// { reason, note }, or null when cancelled.
function reportDialog(title) {
  return new Promise(function(resolve) {
    var dialog = document.createElement('dialog');
    dialog.className = 'confirm-dialog report-dialog';
    dialog.setAttribute('aria-labelledby', 'reportHead');
    dialog.innerHTML = '<form method="dialog">' +
      '<h2 id="reportHead">Report this listing</h2>' +
      '<p class="report-title">' + escapeHtml(title) + '</p>' +
      '<fieldset class="report-reasons"><legend>What is wrong with it?</legend>' +
        Object.keys(REPORT_REASONS).map(function(key) {
          return '<label class="report-reason"><input type="radio" name="reason" value="' + key + '" required> ' + REPORT_REASONS[key] + '</label>';
        }).join('') +
      '</fieldset>' +
      '<label class="form-label" for="reportNote">Anything to add? <span class="form-optional">(optional)</span></label>' +
      '<textarea class="form-input form-textarea" id="reportNote" name="note" rows="2" maxlength="500"></textarea>' +
      '<p class="report-fine">Once you report it, you will not see this listing again.</p>' +
      '<div class="confirm-actions">' +
        '<button type="button" class="btn btn-outline btn-sm" value="cancel">Cancel</button>' +
        '<button type="submit" class="btn btn-danger" value="report">Report</button>' +
      '</div>' +
    '</form>';
    var form = dialog.querySelector('form');
    dialog.querySelector('[value="cancel"]').addEventListener('click', function() { dialog.close('cancel'); });
    dialog.addEventListener('close', function() {
      var reason = form.reason.value;
      var note = form.note.value;
      dialog.remove();
      resolve(dialog.returnValue === 'report' && reason ? { reason: reason, note: note } : null);
    });
    document.body.appendChild(dialog);
    dialog.showModal();
    dialog.querySelector('input[name="reason"]').focus();
  });
}

// What to call a person in a sentence: their first name.
function firstName(name) { return String(name || '').split(' ')[0]; }

// Log in, then come back to `next` (a path in this app, like /listing/abc).
function loginPath(next) { return '/login?next=' + encodeURIComponent(next); }

// Where to go after logging in: the page that sent the person, if it is one
// of ours, else browse.
function nextPath(query) {
  var next = query && query.next;
  return typeof next === 'string' && /^\/(?![\/\\])/.test(next) ? next : '/browse';
}

function requireAuth(fn) {
  return function() {
    var args = arguments;
    if (!state.user) {
      showToast('Please log in first', 'error');
      router.navigate(loginPath(location.hash.slice(1) || '/'));
      return;
    }
    fn.apply(null, args);
  };
}

// --- Components ---
var PIN_ICON = '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>';

// The header and the category bar under it. `cat` marks a category in the bar:
// a category key, '' for All, or nothing to mark none (any page but browse).
function navbar(active, cat) {
  var u = state.user;
  function link(href, key, html) {
    return '<li><a href="' + href + '"' + (active === key ? ' class="active" aria-current="page"' : '') + '>' + html + '</a></li>';
  }
  return '<header class="nav">' +
    '<a href="#/" class="nav-logo"><img src="/images/atticus-head-live.svg" alt="" width="36" height="36">Atticus</a>' +
    '<form class="nav-search" role="search">' +
      '<label class="visually-hidden" for="navSearch">Search listings</label>' +
      '<svg class="nav-search-icon" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="7"/><path d="M16.5 16.5 21 21"/></svg>' +
      '<input class="nav-search-input" id="navSearch" name="q" type="text" placeholder="Search for sale near you">' +
      // Every sample listing is in New York, so that is the area. It opens the
      // choice of how far from you to look, which browse and search follow.
      radiusControl() +
    '</form>' +
    '<a href="#/sell" class="btn btn-coral nav-sell folded"' + (active === 'sell' ? ' aria-current="page"' : '') + '>' +
      '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M12 5v14M5 12h14"/></svg>Sell</a>' +
    '<button class="nav-toggle" type="button" aria-label="Menu" aria-expanded="false">' +
      '<span></span><span></span><span></span>' +
    '</button>' +
    '<ul class="nav-links">' +
      (u ? link('#/messages', 'messages', 'Messages <span class="nav-badge" id="navUnread" hidden></span>') +
           link('#/profile', 'profile', 'Account')
         : '<li><a href="#/login" class="nav-login">Log in</a></li>') +
    '</ul>' +
  '</header>' + categoryBar(cat);
}

function categoryBar(cat) {
  var items = [['', 'All']].concat(Object.keys(CATEGORIES).map(function(k) { return [k, CATEGORIES[k]]; }));
  return '<nav class="cat-bar" aria-label="Categories"><ul>' + items.map(function(it) {
    return '<li><a href="#/browse' + (it[0] ? '?cat=' + it[0] : '') + '" data-cat="' + it[0] + '"' +
      (cat === it[0] ? ' aria-current="page"' : '') + '>' + escapeHtml(it[1]) + '</a></li>';
  }).join('') + '</ul></nav>';
}

// --- How far to look ---
// 1, 3, 5 or 10 miles from the person (New York's centre if their location is
// unknown), or anywhere. Kept in the browser.
var METERS_PER_MILE = 1609.344;
var RADII = [1, 3, 5, 10];
var RADIUS_KEY = 'atticus-radius';

function readRadius() {
  try {
    var r = Number(localStorage.getItem(RADIUS_KEY));
    return RADII.indexOf(r) >= 0 ? r : 0;
  } catch (e) { return 0; }
}

function saveRadius(r) {
  try {
    if (r) localStorage.setItem(RADIUS_KEY, String(r));
    else localStorage.removeItem(RADIUS_KEY);
  } catch (e) { /* private mode: the choice lasts for this page only */ }
}

function radiusLabel(r) { return r ? 'Within ' + r + ' mi' : 'New York'; }

function radiusControl() {
  var current = readRadius();
  return '<div class="nav-area-wrap">' +
    '<button type="button" class="nav-area" aria-expanded="false" aria-controls="radiusMenu">' + PIN_ICON +
      '<span class="visually-hidden">How far to look: </span><span class="nav-area-name">' + radiusLabel(current) + '</span></button>' +
    '<div class="radius-menu" id="radiusMenu" hidden>' +
      '<p class="radius-title" id="radiusTitle">How far to look</p>' +
      '<div class="radius-choices" role="group" aria-labelledby="radiusTitle">' +
        RADII.concat(0).map(function(r) {
          return '<button type="button" data-radius="' + r + '" aria-pressed="' + (r === current) + '">' +
            (r ? r + (r === 1 ? ' mile' : ' miles') : 'Anywhere') + '</button>';
        }).join('') +
      '</div>' +
    '</div>' +
  '</div>';
}

function setRadiusMenu(open, returnFocus) {
  var menu = $('#radiusMenu');
  var button = $('.nav-area');
  if (!menu || !button) return;
  menu.hidden = !open;
  button.setAttribute('aria-expanded', String(open));
  if (open) (menu.querySelector('[aria-pressed="true"]') || menu.querySelector('button')).focus();
  else if (returnFocus) button.focus();
}

// A new distance reloads browse or search where they are; from any other
// page it opens browse.
function chooseRadius(r) {
  saveRadius(r);
  setRadiusMenu(false);
  var path = (location.hash.slice(1) || '/').split('?')[0];
  if (path === '/browse' || path === '/search') router.resolve();
  else router.navigate('/browse');
}

document.addEventListener('click', function(e) {
  if (!e.target.closest) return;
  if (e.target.closest('.nav-area')) { setRadiusMenu($('#radiusMenu').hidden); return; }
  var pick = e.target.closest('[data-radius]');
  if (pick) { chooseRadius(Number(pick.dataset.radius)); return; }
  var menu = $('#radiusMenu');
  if (menu && !menu.hidden && !e.target.closest('.radius-menu')) setRadiusMenu(false);
});
document.addEventListener('keydown', function(e) {
  var menu = $('#radiusMenu');
  if (e.key === 'Escape' && menu && !menu.hidden) setRadiusMenu(false, true);
});
document.addEventListener('focusout', function(e) {
  var wrap = e.target.closest && e.target.closest('.nav-area-wrap');
  if (wrap && !wrap.contains(e.relatedTarget) && $('#radiusMenu') && !$('#radiusMenu').hidden) setRadiusMenu(false);
});

// The navbar's menu button and search box. Every page draws its own navbar,
// so the listeners sit on the document; the Content Security Policy allows no
// inline onclick or onsubmit.
document.addEventListener('click', function(e) {
  var toggle = e.target.closest && e.target.closest('.nav-toggle');
  if (!toggle) return;
  toggle.setAttribute('aria-expanded', String(toggle.closest('.nav').classList.toggle('open')));
});
document.addEventListener('submit', function(e) {
  var form = e.target.closest && e.target.closest('.nav-search');
  if (!form) return;
  e.preventDefault();
  location.hash = '/search?q=' + encodeURIComponent(form.q.value);
});

// Atticus, the mascot, sits in every "nothing here yet" state and on not-found.
function emptyState(text, actionHtml) {
  return '<div class="empty"><img class="empty-cat" src="/images/atticus-cat-live.svg" alt="" width="96" height="120">' +
    '<p>' + text + '</p>' + (actionHtml || '') + '</div>';
}

var NO_IMAGE_ICON = '<svg width="32" height="32" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>';

function categoryLabel(key) { return CATEGORIES[key] || key || 'Other'; }

// Where a listing is: its neighbourhood, or its category when it has none
// (outside New York, or no location).
function placeLabel(l) { return l.neighborhood || categoryLabel(l.category); }

// A save is kept on the person (favoriteListings). Sample listings never record
// who saved them, so their favoriteUsers cannot say.
function isSaved(l) {
  return !!(state.user && (state.user.favoriteListings || []).indexOf(l._id) >= 0);
}

// A card is a white sheet with its top-right corner folded. The title's link
// stretches over the whole sheet (.card-link::after), so the save heart can be
// a real button beside it rather than a button inside a link.
// "Pending" once a price is agreed, "Sold" once the buyer has paid or the
// seller marked it; nothing while it is for sale.
var STATUS_LABELS = { pending: 'Pending', sold: 'Sold' };
function statusBadge(l) {
  var label = STATUS_LABELS[l.status];
  return label ? '<span class="status-badge is-' + l.status + '">' + label + '</span>' : '';
}

// The pink tag on a listing its seller pays to feature, while it is still for
// sale (a pending or sold badge takes the same corner).
function featuredTag(l, className) {
  return l.featured && (!l.status || l.status === 'available')
    ? '<span class="' + className + '">Featured</span>' : '';
}

// The plans on the feature page: days, and the price in dollars. The server
// keeps the same list (FEATURE_PLANS in routes/api.js).
var FEATURE_PLANS = [{ days: 1, price: 2 }, { days: 7, price: 5 }, { days: 30, price: 15 }];

function shortDate(d) {
  return new Date(d).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

// "was $750" after a price that has dropped.
function wasPrice(l) {
  return l.previousPrice ? ' <span class="price-was">was <s>' + escapeHtml(formatPrice(l.previousPrice)) + '</s></span>' : '';
}

// Five stars, filled to `value` (0 to 5). The label is what a screen reader hears.
function starsHtml(value, label) {
  var filled = Math.max(0, Math.min(5, Number(value) || 0)) / 5 * 100;
  return '<span class="stars" role="img" aria-label="' + escapeHtml(label || value + ' out of 5 stars') + '">' +
    '<span class="stars-fill" style="width:' + filled + '%"></span></span>';
}

// "★★★★½ 4.7 · 3 ratings", or "No ratings yet".
function ratingLine(r) {
  if (!r || !r.count) return '<span class="rating-none">No ratings yet</span>';
  return starsHtml(r.average, r.average.toFixed(1) + ' out of 5 stars') +
    '<span class="rating-text">' + r.average.toFixed(1) + ' &middot; ' + plural(r.count, 'rating') + '</span>';
}

function sellerHref(username) { return '#/u/' + encodeURIComponent(username); }

function listingCard(l) {
  var imgHtml = (l.images && l.images.length)
    ? '<img class="card-image" src="' + escapeHtml(l.images[0]) + '" alt="" loading="lazy">'
    : '<div class="card-no-image">' + NO_IMAGE_ICON + '</div>';

  return '<article class="listing-card paper" data-id="' + l._id + '" data-cat="' + escapeHtml(l.category) + '">' +
    '<div class="card-sheet folded">' +
      '<div class="card-media">' + imgHtml + statusBadge(l) + featuredTag(l, 'card-featured') +
        (CONDITIONS[l.condition] ? '<span class="card-condition">' + CONDITIONS[l.condition] + '</span>' : '') +
      '</div>' +
      '<div class="card-body">' +
        '<div class="card-top">' +
          '<span class="card-price">' + escapeHtml(formatPrice(l.price)) + wasPrice(l) + '</span>' +
          '<button type="button" class="card-save" aria-pressed="' + isSaved(l) + '" data-tip="' + (isSaved(l) ? 'Saved' : 'Save') + '" aria-label="Save ' + escapeHtml(l.title) + '">' +
            '<svg width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true">' + HEART_PATH + '</svg>' +
          '</button>' +
        '</div>' +
        '<h3 class="card-title"><a href="#/listing/' + l._id + '" class="card-link">' + escapeHtml(l.title) + '</a></h3>' +
        '<p class="card-meta">' + escapeHtml(placeLabel(l)) + '</p>' +
      '</div>' +
    '</div>' +
  '</article>';
}

// The hearts on every card inside `root`. Signed out, a heart sends the person
// to log in. Signed in, it turns on at once and turns back if the save fails.
function bindSaveButtons(root) {
  root.addEventListener('click', async function(e) {
    var btn = e.target.closest('.card-save');
    if (!btn || btn.dataset.busy) return;
    if (!state.user) { showToast('Log in to save listings', 'error'); router.navigate('/login'); return; }
    var id = btn.closest('.listing-card').dataset.id;
    var on = btn.getAttribute('aria-pressed') !== 'true';
    btn.setAttribute('aria-pressed', String(on));
    btn.dataset.tip = on ? 'Saved' : 'Save';
    if (on) {
      // Restart the pop even on a quick second save (reading offsetWidth makes
      // the browser drop the old animation before the class goes back on).
      btn.classList.remove('pop');
      void btn.offsetWidth;
      btn.classList.add('pop');
      btn.addEventListener('animationend', function done(ev) {
        if (ev.animationName !== 'heartBurst') return; // the burst ends last
        btn.classList.remove('pop'); btn.removeEventListener('animationend', done);
      });
    }
    btn.dataset.busy = 'true';
    try {
      await (on ? API.addFavorite(id) : API.removeFavorite(id));
      var favs = (state.user.favoriteListings || []).filter(function(f) { return f !== id; });
      if (on) favs.push(id);
      state.user.favoriteListings = favs;
      showToast(on ? 'Added to favorites' : 'Removed from favorites');
    } catch (err) {
      btn.setAttribute('aria-pressed', String(!on));
      btn.dataset.tip = on ? 'Save' : 'Saved';
      showToast(err.message, 'error');
    } finally {
      delete btn.dataset.busy;
    }
  });
}

// --- Distance: how far a listing is from the person, as a walk ---
var WALK_M_PER_MIN = 80;
var WALK_MAX_MIN = 30;   // past this, miles
var NEAR_MAX_MILES = 50; // past this, no distance: someone in another city sees none

function metersBetween(a, b) {
  var rad = Math.PI / 180;
  var dLat = (b.lat - a.lat) * rad;
  var dLng = (b.lng - a.lng) * rad;
  var h = Math.pow(Math.sin(dLat / 2), 2) +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.pow(Math.sin(dLng / 2), 2);
  return 2 * 6371000 * Math.asin(Math.sqrt(h));
}

// "6 min walk", "4.2 mi", or '' when too far to be "near".
function walkText(meters) {
  var minutes = Math.max(1, Math.round(meters / WALK_M_PER_MIN));
  if (minutes <= WALK_MAX_MIN) return minutes + ' min walk';
  var miles = Math.round(meters / 1609.344 * 10) / 10;
  if (miles > NEAR_MAX_MILES) return '';
  return (miles < 10 ? miles.toFixed(1) : Math.round(miles)) + ' mi';
}

// Once the person's location is known, each card's last line leads with the walk.
function showWalks(root, listings, loc) {
  listings.forEach(function(l) {
    if (!hasCoords(l)) return;
    var walk = walkText(metersBetween(loc, { lat: Number(l.latitude), lng: Number(l.longitude) }));
    if (!walk) return;
    // A listing can sit in more than one row (the home page).
    root.querySelectorAll('[data-id="' + l._id + '"] .card-meta').forEach(function(meta) {
      meta.textContent = walk + ' \u00b7 ' + placeLabel(l);
    });
  });
}

// --- Loading skeletons: the page's shape, pulsing, while data loads ---
var LOADING_TEXT = '<span class="visually-hidden">Loading…</span>';

function skeletonCards(n) {
  var card = '<div class="skeleton-card paper" aria-hidden="true"><div class="card-sheet folded">' +
    '<span class="skeleton skeleton-media"></span>' +
    '<div class="card-body">' +
      '<span class="skeleton skeleton-line is-price"></span>' +
      '<span class="skeleton skeleton-line is-lg"></span>' +
      '<span class="skeleton skeleton-line is-sm"></span>' +
    '</div>' +
  '</div></div>';
  return LOADING_TEXT + new Array(n + 1).join(card);
}

function skeletonDetail() {
  return LOADING_TEXT +
    '<div class="detail-grid" aria-hidden="true">' +
      '<div class="detail-gallery"><span class="skeleton skeleton-gallery"></span></div>' +
      '<div class="buy-box-wrap"><div class="buy-box">' +
        '<span class="skeleton skeleton-line is-sm"></span>' +
        '<span class="skeleton skeleton-line is-xl"></span>' +
        '<span class="skeleton skeleton-line is-price"></span>' +
        '<span class="skeleton skeleton-button"></span>' +
        '<span class="skeleton skeleton-line is-lg"></span>' +
        '<span class="skeleton skeleton-line is-md"></span>' +
      '</div></div>' +
    '</div>';
}

function skeletonProfile() {
  return LOADING_TEXT +
    '<div aria-hidden="true">' +
      '<div class="skeleton-header">' +
        '<span class="skeleton skeleton-line is-xl"></span>' +
        '<span class="skeleton skeleton-line is-md"></span>' +
      '</div>' +
      '<span class="skeleton skeleton-tabs"></span>' +
      '<span class="skeleton skeleton-row"></span>' +
      '<span class="skeleton skeleton-row"></span>' +
      '<span class="skeleton skeleton-row"></span>' +
    '</div>';
}

// The "$" sits inside the field, so the label drops it; screen readers still hear "in dollars".
var PRICE_LABEL = 'Price<span class="visually-hidden"> in dollars</span>';

function priceInput(id, attrs) {
  return '<div class="input-prefix">' +
    '<span class="input-prefix-sign" aria-hidden="true">$</span>' +
    '<input class="form-input" id="' + id + '" name="price" type="number" min="0" step="0.01" ' + attrs + ' required>' +
  '</div>';
}

function selectOptions(labels, prompt, selected) {
  return '<option value="">' + prompt + '</option>' +
    Object.keys(labels).map(function(key) {
      return '<option value="' + key + '"' + (selected === key ? ' selected' : '') + '>' + labels[key] + '</option>';
    }).join('');
}
function categoryOptions(selected) { return selectOptions(CATEGORIES, 'Select a category', selected); }
function conditionOptions(selected) { return selectOptions(CONDITIONS, 'Select a condition', selected); }

// Category and condition, side by side on the sell and edit forms.
function categoryConditionRow(prefix, l) {
  return '<div class="form-row">' +
    '<div class="form-group"><label class="form-label" for="' + prefix + 'Category">Category</label>' +
      '<select class="form-select" id="' + prefix + 'Category" name="category" required>' + categoryOptions(l && l.category) + '</select></div>' +
    '<div class="form-group"><label class="form-label" for="' + prefix + 'Condition">Condition</label>' +
      '<select class="form-select" id="' + prefix + 'Condition" name="condition" required>' + conditionOptions(l && l.condition) + '</select></div>' +
  '</div>';
}

// =====================
//       PAGES
// =====================

// --- Home ---
// The marketplace itself, for everyone: the origami map, the newest listings,
// one listing open to offers, and the cheap ones.

// The location, only if the person already allowed it: the home page never
// asks (the map pages do).
function knownLocation() {
  if (!navigator.permissions || !navigator.geolocation) return Promise.resolve(null);
  return navigator.permissions.query({ name: 'geolocation' }).then(function(p) {
    if (p.state !== 'granted') return null;
    return getLocation().then(function(loc) { return loc.fallback ? null : loc; });
  }).catch(function() { return null; });
}

function receiptMoney(n) {
  return '$' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

// "Brown Leather Chesterfield Sofa, 4-Seater" -> "Brown Leather Chesterfield Sofa"
function shortTitle(title) {
  return String(title).split(/\s*[,(—–]\s*/)[0];
}

// Atticus on the hero reacts: hovering him swishes his tail fast and flicks his
// ear, clicking makes him hop (see .home-hero-cat in styles.css). The <img>
// shows at once; the same SVG is then put inline so the page CSS can reach his
// parts (.tail, .ear, .eyes). Everything but his shadow goes in one group,
// .cat-body, so he hops off the shadow instead of taking it with him.
function petCat(button) {
  if (!button) return;
  fetch('/images/atticus-cat-live.svg')
    .then(function(res) { return res.ok ? res.text() : null; })
    .then(function(text) {
      if (!text || !button.isConnected) return;
      var svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement;
      if (svg.nodeName !== 'svg') return;
      svg.removeAttribute('role');
      svg.removeAttribute('aria-label');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('focusable', 'false');
      var body = document.createElementNS('http://www.w3.org/2000/svg', 'g');
      body.setAttribute('class', 'cat-body');
      Array.from(svg.children).forEach(function(child) {
        if (child.nodeName !== 'style' && child.nodeName !== 'ellipse') body.appendChild(child);
      });
      svg.appendChild(body);
      button.replaceChildren(document.importNode(svg, true));
    })
    .catch(function() {});
  button.addEventListener('click', function() {
    // Taking the class off and reading layout restarts the hop on every click.
    button.classList.remove('is-petted');
    void button.offsetWidth;
    button.classList.add('is-petted');
  });
  button.addEventListener('animationend', function(e) {
    if (e.animationName === 'catHop') button.classList.remove('is-petted');
  });
}

// The banner's listing: one a seller is paying to feature, picked at random so
// they take turns (the seed keeps the Chesterfield sofa, the hero picture's
// $650, featured). With none, the most watched listing with a photo. Never the
// person's own, since the banner asks for an offer on it.
function offerListing(listings, featured) {
  function others(list) {
    return list.filter(function(l) {
      return l.images && l.images.length && (!l.status || l.status === 'available') &&
        !(state.user && l.sellerId === state.user._id);
    });
  }
  var paid = others(featured);
  if (paid.length) return paid[Math.floor(Math.random() * paid.length)];
  return others(listings).sort(function(a, b) {
    return (b.favoriteUsers || []).length - (a.favoriteUsers || []).length;
  })[0];
}

function offerBanner(l) {
  var suggested = Math.max(1, Math.round(Number(l.price) * 0.885 / 5) * 5);
  return '<div class="offer-banner-wrap"><div class="offer-banner folded">' +
    '<img class="offer-banner-photo" src="' + escapeHtml(l.images[0]) + '" alt="" width="300" height="224" loading="lazy">' +
    '<div class="offer-banner-text">' +
      (l.featured
        ? '<p class="offer-banner-kicker"><span class="status-badge is-featured">Featured</span> Open to offers</p>'
        : '<p class="offer-banner-kicker">Open to offers</p>') +
      '<h2 id="offerTitle">Make an offer</h2>' +
      '<a class="offer-banner-title" href="#/listing/' + l._id + '">' + escapeHtml(l.title) + '</a>' +
      '<p class="offer-banner-meta" data-walk-for="' + l._id + '">' + escapeHtml(placeLabel(l)) + '</p>' +
      '<p class="offer-banner-note">The seller is open to less than the asking price. Name your number and they can say yes, pass, or meet you in the middle.</p>' +
    '</div>' +
    '<form class="receipt" id="offerForm" data-id="' + l._id + '" novalidate>' +
      '<div class="receipt-body">' +
        '<p class="receipt-title">YOUR OFFER</p>' +
        '<hr class="receipt-rule">' +
        '<p class="receipt-row"><span>ITEM</span><span class="receipt-item">' + escapeHtml(shortTitle(l.title)) + '</span></p>' +
        '<p class="receipt-row"><span>ASKING</span><span>' + receiptMoney(l.price) + '</span></p>' +
        '<p class="receipt-row receipt-pay"><label for="offerAmount">YOU PAY</label>' +
          '<span class="receipt-input">$<input id="offerAmount" name="amount" inputmode="decimal" autocomplete="off" placeholder="' + suggested + '.00"></span></p>' +
        '<hr class="receipt-rule">' +
        '<button type="submit" class="receipt-send folded">SEND OFFER</button>' +
        '<p class="receipt-foot" data-pickup-for="' + l._id + '">PICK UP IN PERSON</p>' +
      '</div>' +
      '<div class="receipt-tear" aria-hidden="true"></div>' +
    '</form>' +
  '</div></div>';
}

// Each home row shows ten; "Under $50" is a price of $49.99 or less.
var HOME_ROW = 10;
var UNDER_FIFTY = 49.99;

function homeRow(id, title, seeAll) {
  return '<section class="home-row" aria-labelledby="' + id + 'Title">' +
    '<div class="home-row-head"><h2 id="' + id + 'Title">' + title + '</h2>' +
      '<a href="' + seeAll + '">See all<span class="visually-hidden"> ' + title.toLowerCase() + '</span></a></div>' +
    '<div class="listings-grid" id="' + id + '" aria-busy="true">' + skeletonCards(5) + '</div>' +
  '</section>';
}

function homePage() {
  render(
    '<div class="page">' + navbar('home') +
      '<div class="home">' +
        '<section class="home-hero">' +
          '<div class="home-hero-text">' +
            // The last word turns over (closet, garage, neighborhood) once; see .hero-word.
            '<h1><span class="visually-hidden">Unfold your neighborhood.</span>' +
              '<span aria-hidden="true">Unfold your<br><span class="hero-word"><span>closet.</span><span>garage.</span><span>neighborhood.</span></span></span></h1>' +
            '<p class="home-hero-sub">Buy and sell with people a short walk away.</p>' +
            '<a class="home-hero-link" href="#/browse">Open the map' +
              '<svg width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>' +
            (state.user ? '' : '<button type="button" class="demo-btn" id="heroDemo">or look around with a sample account</button>') +
          '</div>' +
          // TODO(graphics): a more realistic hero from an image model; see "Graphics to do" in docs/plan/README.md.
          // Atticus is a separate, moving picture laid over the map (see .home-hero-cat).
          '<div class="home-hero-art">' +
            '<img class="home-hero-map" src="/images/hero-map.webp" width="1440" height="560" fetchpriority="high" ' +
              'alt="A folded paper map of the neighborhood with origami houses, a paper plane, price tags of $70, $110, $650 and $180, and Atticus, a black paper cat, sitting on it">' +
            '<button type="button" class="home-hero-cat" id="heroCat" aria-label="Pet Atticus">' +
              '<img src="/images/atticus-cat-live.svg" alt="" width="240" height="300"></button>' +
          '</div>' +
        '</section>' +
        homeRow('justListed', 'Just listed near you', '#/browse') +
        '<div id="offerSlot"></div>' +
        homeRow('underFifty', 'Under $50', '#/browse?max=' + UNDER_FIFTY + '&sort=price-asc') +
      '</div>' +
    '</div>',
    async function() {
      petCat($('#heroCat'));
      var demo = $('#heroDemo');
      if (demo) {
        demo.addEventListener('click', async function() {
          this.textContent = 'Signing in...'; this.disabled = true;
          try {
            state.user = await API.demo();
            showToast('Welcome, ' + firstName(state.user.name || state.user.username) + '!');
            homePage();
          } catch (err) { showToast(err.message, 'error'); this.textContent = 'or look around with a sample account'; this.disabled = false; }
        });
      }

      var latest, under, paid;
      try {
        var found = await Promise.all([
          API.searchListings({ sort: 'newest' }),
          API.searchListings({ max: UNDER_FIFTY, sort: 'price-asc' }),
          // The banner does without featured listings if they fail to load.
          API.searchListings({ featured: 1 }).catch(function() { return { listings: [] }; }),
        ]);
        latest = found[0].listings; under = found[1].listings; paid = found[2].listings;
      } catch (err) {
        $('#justListed').innerHTML = '<div class="empty"><p>Could not load listings.</p></div>';
        $('#justListed').removeAttribute('aria-busy');
        $('#underFifty').closest('.home-row').remove();
        return;
      }

      var newest = latest.slice(0, HOME_ROW);
      var cheap = under.slice(0, HOME_ROW);
      var listings = newest.concat(cheap);

      function fill(id, items, emptyText) {
        var grid = $('#' + id);
        grid.removeAttribute('aria-busy');
        if (!items.length) { grid.innerHTML = emptyState(emptyText); return; }
        grid.innerHTML = items.map(listingCard).join('');
        bindSaveButtons(grid);
      }
      fill('justListed', newest, 'No listings yet. Be the first to sell something!');
      if (cheap.length) fill('underFifty', cheap);
      else $('#underFifty').closest('.home-row').remove();

      var featured = offerListing(latest, paid);
      if (featured) {
        $('#offerSlot').outerHTML = '<section class="home-offer" aria-labelledby="offerTitle">' + offerBanner(featured) + '</section>';
        // Signed in, the offer goes straight to the seller and opens the
        // conversation. Signed out, it waits on the listing page, filled in,
        // for after logging in.
        $('#offerForm').addEventListener('submit', async function(e) {
          e.preventDefault();
          var amount = priceParam(this.amount.value.replace(/[$,\s]/g, ''));
          var listingPath = '/listing/' + this.dataset.id + (amount ? '?offer=' + encodeURIComponent(amount) : '');
          if (!state.user) { router.navigate(loginPath(listingPath)); return; }
          if (!amount) { router.navigate(listingPath); return; }
          var btn = this.querySelector('[type="submit"]');
          btn.disabled = true; btn.textContent = 'SENDING...';
          try {
            var thread = await API.offerOnListing(this.dataset.id, amount);
            paperBurst(btn);
            router.navigate('/messages/' + thread._id);
          } catch (err) {
            showToast(err.message, 'error');
            btn.disabled = false; btn.textContent = 'SEND OFFER';
          }
        });
      }

      var loc = await knownLocation();
      if (!loc || !$('.home')) return;
      showWalks($('.home'), listings, loc);
      if (featured && hasCoords(featured)) {
        var walk = walkText(metersBetween(loc, { lat: Number(featured.latitude), lng: Number(featured.longitude) }));
        if (walk) {
          $('[data-walk-for]').textContent = walk + ' \u00b7 ' + placeLabel(featured);
          $('[data-pickup-for]').textContent = 'PICK UP: ' + walk.toUpperCase();
        }
      }
    }
  );
}

function loginPage(params, query) {
  var next = nextPath(query);
  var carry = query && query.next ? '?next=' + encodeURIComponent(next) : '';
  render(
    '<div class="page auth-page">' +
      '<div class="auth-sheet paper"><div class="auth-card folded">' +
        '<img class="auth-cat" src="/images/atticus-head-live.svg" alt="" width="52" height="52">' +
        '<h1>Welcome back</h1>' +
        '<p class="subtitle">Log in to your Atticus account</p>' +
        '<div class="auth-error" id="authError"></div>' +
        '<form id="loginForm">' +
          '<div class="form-group">' +
            '<label class="form-label" for="loginUsername">Username</label>' +
            '<input class="form-input" id="loginUsername" name="username" type="text" placeholder="Enter your username" required>' +
          '</div>' +
          '<div class="form-group">' +
            '<label class="form-label" for="loginPassword">Password</label>' +
            '<input class="form-input" id="loginPassword" name="password" type="password" placeholder="Enter your password" required>' +
          '</div>' +
          '<button class="btn btn-coral" type="submit" style="width:100%">Log In</button>' +
        '</form>' +
        '<button class="btn btn-outline btn-sm" id="loginDemo" style="width:100%;margin-top:0.75rem">Try Demo Account</button>' +
        '<p class="auth-footer">Don\'t have an account? <a href="#/signup' + carry + '">Sign up</a></p>' +
      '</div></div>' +
    '</div>',
    function() {
      $('#loginDemo').addEventListener('click', async function() {
        this.textContent = 'Logging in...'; this.disabled = true;
        try {
          state.user = await API.demo();
          showToast('Welcome, ' + firstName(state.user.name || state.user.username) + '!');
          router.navigate(next);
        } catch (err) { showToast(err.message, 'error'); this.textContent = 'Try Demo Account'; this.disabled = false; }
      });
      $('#loginForm').addEventListener('submit', async function(e) {
        e.preventDefault();
        var btn = this.querySelector('button[type="submit"]');
        btn.textContent = 'Logging in...'; btn.disabled = true;
        try {
          state.user = await API.login(this.username.value, this.password.value);
          showToast('Welcome back, ' + state.user.username + '!');
          router.navigate(next);
        } catch (err) {
          var el = $('#authError'); el.textContent = err.message; el.classList.add('show');
          btn.textContent = 'Log In'; btn.disabled = false;
        }
      });
    }
  );
}

function signupPage(params, query) {
  var carry = query && query.next ? '?next=' + encodeURIComponent(nextPath(query)) : '';
  render(
    '<div class="page auth-page">' +
      '<div class="auth-sheet paper"><div class="auth-card folded">' +
        '<img class="auth-cat" src="/images/atticus-head-live.svg" alt="" width="52" height="52">' +
        '<h1>Create your account</h1>' +
        '<p class="subtitle">Join Atticus to buy and sell near you. It is free.</p>' +
        '<div class="auth-error" id="authError"></div>' +
        '<form id="signupForm">' +
          '<div class="form-group"><label class="form-label" for="signupFullname">Full Name</label>' +
            '<input class="form-input" id="signupFullname" name="fullname" type="text" placeholder="Your full name" required maxlength="100"></div>' +
          '<div class="form-group"><label class="form-label" for="signupUsername">Username</label>' +
            '<input class="form-input" id="signupUsername" name="username" type="text" placeholder="Choose a username" required minlength="3" maxlength="30"></div>' +
          '<div class="form-group"><label class="form-label" for="signupEmail">Email</label>' +
            '<input class="form-input" id="signupEmail" name="email" type="email" placeholder="your@email.com" required maxlength="254"></div>' +
          '<div class="form-group"><label class="form-label" for="signupTel">Phone</label>' +
            '<input class="form-input" id="signupTel" name="tel" type="tel" placeholder="Your phone number" maxlength="30"></div>' +
          '<div class="form-group"><label class="form-label" for="signupPassword">Password</label>' +
            '<input class="form-input" id="signupPassword" name="password" type="password" placeholder="At least 8 characters" required minlength="8" maxlength="72"></div>' +
          '<button class="btn btn-coral" type="submit" style="width:100%">Create Account</button>' +
        '</form>' +
        '<p class="auth-footer">Already have an account? <a href="#/login' + carry + '">Log in</a></p>' +
      '</div></div>' +
    '</div>',
    function() {
      $('#signupForm').addEventListener('submit', async function(e) {
        e.preventDefault();
        var btn = this.querySelector('button');
        btn.textContent = 'Creating account...'; btn.disabled = true;
        try {
          await API.signup({
            fullname: this.fullname.value, username: this.username.value,
            email: this.email.value, tel: this.tel.value, password: this.password.value,
          });
          showToast('Account created! Please log in.');
          router.navigate('/login' + carry);
        } catch (err) {
          var el = $('#authError'); el.textContent = err.message; el.classList.add('show');
          btn.textContent = 'Create Account'; btn.disabled = false;
        }
      });
    }
  );
}

// --- Filters (browse and search) ---
var SORT_LABELS = {
  newest: 'Newest',
  nearest: 'Nearest',
  'price-asc': 'Price: low to high',
  'price-desc': 'Price: high to low',
};

function priceParam(value) {
  var n = Number(value);
  return value !== undefined && value !== null && String(value).trim() !== '' && isFinite(n) && n >= 0 ? String(n) : '';
}

// The filters in the address (?cat=home&max=50&sort=price-asc), checked.
function readFilters(query) {
  var f = {
    cat: CATEGORIES[query.cat] ? query.cat : '',
    condition: CONDITIONS[query.condition] ? query.condition : '',
    min: priceParam(query.min),
    max: priceParam(query.max),
    sort: SORT_LABELS[query.sort] ? query.sort : 'newest',
  };
  if (f.min && f.max && Number(f.min) > Number(f.max)) f.max = '';
  return f;
}

function filtersSet(f) { return !!(f.cat || f.condition || f.min || f.max); }

// The address for a results page: the search word, then the filters. Newest
// is the default sort, so it stays out of the address.
function resultsHash(path, f, q) {
  var sp = new URLSearchParams();
  if (q !== undefined) sp.set('q', q);
  ['cat', 'min', 'max', 'condition', 'sort'].forEach(function(k) {
    if (f[k] && !(k === 'sort' && f[k] === 'newest')) sp.set(k, f[k]);
  });
  var tail = sp.toString();
  return '#' + path + (tail ? '?' + tail : '');
}

// Price from and to, condition and sort; search adds the category, which on
// browse is the category bar.
function filtersHtml(f, withCategory) {
  return '<form class="filters" id="filters" aria-label="Filter and sort">' +
    (withCategory
      ? '<label class="filter"><span class="filter-label">Category</span>' +
          '<select class="form-select" name="cat">' + selectOptions(CATEGORIES, 'All', f.cat) + '</select></label>'
      : '') +
    '<fieldset class="filter filter-price"><legend class="filter-label">Price</legend>' +
      '<input class="form-input" name="min" type="number" min="0" step="any" inputmode="decimal" placeholder="From" aria-label="Lowest price" value="' + escapeHtml(f.min) + '">' +
      '<span aria-hidden="true">to</span>' +
      '<input class="form-input" name="max" type="number" min="0" step="any" inputmode="decimal" placeholder="To" aria-label="Highest price" value="' + escapeHtml(f.max) + '">' +
    '</fieldset>' +
    '<label class="filter"><span class="filter-label">Condition</span>' +
      '<select class="form-select" name="condition">' + selectOptions(CONDITIONS, 'Any', f.condition) + '</select></label>' +
    '<label class="filter"><span class="filter-label">Sort</span>' +
      '<select class="form-select" name="sort">' +
        Object.keys(SORT_LABELS).map(function(k) {
          return '<option value="' + k + '"' + (f.sort === k ? ' selected' : '') + '>' + SORT_LABELS[k] + '</option>';
        }).join('') +
      '</select></label>' +
    '<button type="submit" class="visually-hidden">Apply</button>' +
  '</form>';
}

// Browse and search share one layout: cards in a column, the map beside them
// (stacked above them on narrow screens), pills on the map tied to the cards.
// The server filters, sorts and pages; "Load more" adds the next page of cards
// and their pills.
// opts: active, path ('/browse' or '/search'), q (search only), query (the
// address's filters), navCat (browse only: the category bar is the filter),
// loadingTitle, title(total, categoryLabel), emptyHtml, errorText
function resultsPage(opts) {
  var f = readFilters(opts.query || {});
  var onBrowse = opts.navCat !== undefined;
  render(
    '<div class="page">' + navbar(opts.active, onBrowse ? f.cat : undefined) +
      '<div class="results-layout">' +
        '<section class="results-list" aria-labelledby="resultsTitle">' +
          '<h1 id="resultsTitle" class="results-title" aria-live="polite">' + opts.loadingTitle + '</h1>' +
          filtersHtml(f, !onBrowse) +
          '<div id="grid" class="listings-grid" aria-busy="true">' + skeletonCards(6) + '</div>' +
          '<div id="more" class="load-more"></div>' +
        '</section>' +
        '<div class="results-map"><div id="map" class="map-container"></div></div>' +
      '</div>' +
    '</div>',
    function() {
      var grid = $('#grid');
      var title = $('#resultsTitle');
      var more = $('#more');
      var form = $('#filters');

      // Map: one price pill per listing loaded, fitted to wherever they are.
      // Pills that would land on top of each other merge into one ("$85 +3"),
      // worked out again on every zoom; clicking a merged pill zooms in on it.
      var map = baseMap('map', { scrollWheelZoom: true });
      var markers = {};
      var byId = {};
      var groupOf = {}; // listing id -> the merged pill it is inside, if any
      var activeId = null; // the listing whose pill was clicked, kept coral through regroups
      var groups = L.layerGroup().addTo(map);

      var loaded = [];   // the cards on the page, in order
      var total = 0;     // how many match in all
      var page = 1;
      var loc = null;    // the person's location, once known
      var request = 0;   // the newest load; an older answer that comes late is dropped
      var radius = readRadius(); // miles, or 0 for anywhere
      var radiusCircle = null;
      var locating = getLocation();

      // Any move the person makes (a drag, a zoom, a pill) stops the location
      // fix from moving the map; the page's own fits don't count.
      var moved = false;
      var fitting = false;
      map.on('movestart', function() { if (!fitting) moved = true; });
      function fit(run) { fitting = true; try { run(); } finally { fitting = false; } }

      function searchParams(extra) {
        var p = { q: opts.q, category: f.cat, condition: f.condition, min: f.min, max: f.max, sort: f.sort, page: page };
        if (f.sort === 'nearest' || radius) {
          p.near = { lat: loc.lat, lng: loc.lng, within: radius ? Math.round(radius * METERS_PER_MILE) : undefined };
        }
        for (var k in extra) p[k] = extra[k];
        return p;
      }

      function addMarkers(list) {
        list.forEach(function(l) {
          if (!hasCoords(l) || markers[l._id]) return;
          byId[l._id] = l;
          markers[l._id] = priceMarker(l).on('click', function() { markCard(l._id); });
        });
      }

      function resetMarkers(list) {
        Object.keys(markers).forEach(function(id) { map.removeLayer(markers[id]); });
        groups.clearLayers();
        markers = {}; byId = {}; groupOf = {}; activeId = null;
        addMarkers(list);
      }

      function regroup() {
        // A merged pill opened from the keyboard is about to be removed: hand focus to the map.
        var hadFocus = map.getContainer().contains(document.activeElement);
        groups.clearLayers();
        groupOf = {};
        var ids = Object.keys(markers);
        var points = {};
        ids.forEach(function(id) { points[id] = map.latLngToLayerPoint(markers[id].getLatLng()); });
        var merge = map.getZoom() < GROUP_MAX_ZOOM;
        var taken = {};
        ids.forEach(function(id) {
          if (taken[id]) return;
          taken[id] = true;
          var members = [id];
          if (merge) {
            ids.forEach(function(other) {
              if (taken[other]) return;
              var dx = Math.abs(points[id].x - points[other].x);
              var dy = Math.abs(points[id].y - points[other].y);
              if (dx < PILL_W && dy < PILL_H) { taken[other] = true; members.push(other); }
            });
          }
          if (members.length === 1) { markers[id].addTo(map); return; }

          var group = groupMarker(members.map(function(m) { return byId[m]; }), markers[id].getLatLng())
            .on('click', function() { openGroup(members); });
          groups.addLayer(group);
          members.forEach(function(m) { map.removeLayer(markers[m]); groupOf[m] = group; });
        });
        var active = activeId && pillFor(activeId);
        if (active) active.classList.add('is-active');
        if (hadFocus && !map.getContainer().contains(document.activeElement)) map.getContainer().focus();
      }
      map.on('zoomend', regroup);

      // Zoom in on a merged pill: as far as it takes for its pills to come apart,
      // but never so far that some of them leave the map. A group spread wide
      // comes apart in two or three clicks, like clusters on any map.
      function openGroup(members) {
        var latlngs = members.map(function(m) { return markers[m].getLatLng(); });
        var zoom = map.getZoom() + 1;
        for (; zoom < GROUP_MAX_ZOOM; zoom++) {
          var pts = latlngs.map(function(ll) { return map.project(ll, zoom); });
          var close = pts.some(function(a, i) {
            return pts.slice(i + 1).some(function(b) {
              return Math.abs(a.x - b.x) < PILL_W && Math.abs(a.y - b.y) < PILL_H;
            });
          });
          if (!close) break;
        }
        map.fitBounds(L.latLngBounds(latlngs), { padding: [60, 60], maxZoom: zoom });
      }

      function showTitle() {
        title.textContent = opts.title(total, f.cat ? categoryLabel(f.cat) : '') +
          (radius ? ' within ' + radius + (radius === 1 ? ' mile' : ' miles') : '');
      }

      // The distance being searched, drawn on the map round its centre.
      function showRadius() {
        if (!radius || !loc || radiusCircle) return;
        radiusCircle = L.circle([loc.lat, loc.lng], {
          radius: radius * METERS_PER_MILE, color: '#2B1F2E', weight: 1.5, dashArray: '6 6',
          fill: true, fillColor: '#2B1F2E', fillOpacity: 0.04, interactive: false,
        }).addTo(map);
      }

      function showMore() {
        more.innerHTML = loaded.length < total
          ? '<p class="load-more-count">Showing ' + loaded.length + ' of ' + total + '</p>' +
            '<button type="button" class="btn btn-outline" id="loadMore">Load more</button>'
          : '';
      }

      function walks(list) { if (loc && !loc.fallback) showWalks(grid, list, loc); }

      // The first page for the filters as they stand. Replaces the cards and pills.
      async function load() {
        var mine = ++request;
        page = 1;
        grid.setAttribute('aria-busy', 'true');
        grid.innerHTML = skeletonCards(6);
        more.innerHTML = '';
        var res;
        try {
          if ((f.sort === 'nearest' || radius) && !loc) loc = await locating;
          res = await API.searchListings(searchParams());
        } catch (err) {
          if (mine !== request) return;
          grid.innerHTML = '<div class="empty"><p>' + opts.errorText + '</p></div>';
          grid.removeAttribute('aria-busy');
          return;
        }
        if (mine !== request || currentMap !== map) return;
        loaded = res.listings;
        total = res.total;
        var clearButton = filtersSet(f) ? '<button type="button" class="btn btn-outline" id="clearFilters">Clear filters</button>' : '';
        grid.innerHTML = loaded.length
          ? loaded.map(listingCard).join('')
          : radius
            ? emptyState('Nothing ' + (filtersSet(f) ? 'that matches these filters ' : '') + 'within ' + radius +
                (radius === 1 ? ' mile' : ' miles') + '.', '<button type="button" class="btn btn-coral" id="widenRadius">Look anywhere</button>' + clearButton)
            : filtersSet(f)
              ? emptyState('Nothing here matches these filters.', clearButton)
              : opts.emptyHtml;
        grid.removeAttribute('aria-busy');
        resetMarkers(loaded);
        fit(function() {
          if (radius && loc) {
            var area = L.latLng(loc.lat, loc.lng).toBounds(2 * radius * METERS_PER_MILE);
            map.fitBounds(area, { padding: [24, 24], animate: false });
          } else {
            fitToMarkers(map, Object.keys(markers).map(function(id) { return markers[id]; }));
          }
        });
        showRadius();
        regroup();
        showTitle();
        showMore();
        walks(loaded);
      }

      // The next page, added under the cards already there.
      async function loadMore() {
        var mine = request;
        var btn = $('#loadMore');
        btn.disabled = true; btn.textContent = 'Loading...';
        var res;
        try { res = await API.searchListings(searchParams({ page: page + 1 })); }
        catch (err) {
          showToast(err.message, 'error');
          btn.disabled = false; btn.textContent = 'Load more';
          return;
        }
        if (mine !== request || currentMap !== map) return;
        page++;
        total = res.total;
        // A listing posted meanwhile shifts the pages by one: skip any repeat.
        var seen = {};
        loaded.forEach(function(l) { seen[l._id] = true; });
        var fresh = res.listings.filter(function(l) { return !seen[l._id]; });
        loaded = loaded.concat(fresh);
        grid.insertAdjacentHTML('beforeend', fresh.map(listingCard).join(''));
        addMarkers(fresh);
        regroup();
        showTitle();
        showMore();
        walks(fresh);
        var first = fresh[0] && grid.querySelector('[data-id="' + fresh[0]._id + '"] .card-link');
        if (first) first.focus();
      }

      // A change to any filter: the address follows (so a reload or a shared
      // link keeps it), then the first page loads again.
      function apply() {
        history.replaceState(null, '', resultsHash(opts.path, f, opts.q));
        load();
      }

      function readForm() {
        if (form.cat) f.cat = form.cat.value;
        f.condition = form.condition.value;
        f.sort = form.sort.value;
        f.min = priceParam(form.min.value);
        f.max = priceParam(form.max.value);
        if (f.min && f.max && Number(f.min) > Number(f.max)) {
          var low = f.max; f.max = f.min; f.min = low;
          form.min.value = f.min; form.max.value = f.max;
        }
      }

      function markBar() {
        $$('.cat-bar a').forEach(function(link) {
          if (onBrowse && link.dataset.cat === f.cat) link.setAttribute('aria-current', 'page');
          else link.removeAttribute('aria-current');
        });
      }

      form.addEventListener('change', function() { readForm(); apply(); });
      form.addEventListener('submit', function(e) { e.preventDefault(); readForm(); apply(); });

      grid.addEventListener('click', function(e) {
        if (e.target.closest('#widenRadius')) { chooseRadius(0); return; }
        if (!e.target.closest('#clearFilters')) return;
        f.cat = ''; f.condition = ''; f.min = ''; f.max = '';
        form.reset();
        if (form.cat) form.cat.value = '';
        form.condition.value = ''; form.min.value = ''; form.max.value = '';
        form.sort.value = f.sort;
        markBar();
        apply();
      });
      more.addEventListener('click', function(e) { if (e.target.closest('#loadMore')) loadMore(); });

      // Browse: the category bar is the filter. A click filters in place and
      // keeps the map. A click meant for a new tab goes through.
      if (onBrowse) {
        $('.cat-bar').addEventListener('click', function(e) {
          var a = e.target.closest('a[data-cat]');
          if (!a || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
          e.preventDefault();
          f.cat = a.dataset.cat;
          markBar();
          apply();
        });
      }

      // A listing's pill is its own, or the merged pill it is inside.
      function pillMarker(id) { return groupOf[id] || markers[id]; }
      function pillFor(id) { var m = pillMarker(id); return m && m.getElement(); }

      function setHover(id, on) {
        var el = pillFor(id);
        if (!el) return;
        el.classList.toggle('is-hover', on);
        pillMarker(id).setZIndexOffset(on ? 1000 : 0);
      }

      function markCard(id) {
        $$('.listing-card.is-marked').forEach(function(c) { c.classList.remove('is-marked'); });
        $$('.price-marker.is-active').forEach(function(p) { p.classList.remove('is-active'); });
        var card = grid.querySelector('[data-id="' + id + '"]');
        if (!card) return;
        card.classList.add('is-marked');
        activeId = id;
        var pill = pillFor(id);
        if (pill) pill.classList.add('is-active');
        card.scrollIntoView({ behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'center' });
        card.querySelector('.card-link').focus({ preventScroll: true });
      }

      // Hovering or focusing a card lights its pill. Delegated, so cards added
      // by "Load more" work too; focus moves between a card's link and heart.
      function cardHover(e, on) {
        var card = e.target.closest('.listing-card');
        if (card && !card.contains(e.relatedTarget)) setHover(card.dataset.id, on);
      }
      grid.addEventListener('mouseover', function(e) { cardHover(e, true); });
      grid.addEventListener('mouseout', function(e) { cardHover(e, false); });
      grid.addEventListener('focusin', function(e) { cardHover(e, true); });
      grid.addEventListener('focusout', function(e) { cardHover(e, false); });
      bindSaveButtons(grid);

      load();

      // Location never blocks the first paint (unless sorting by nearest).
      // When it arrives, show it and walk times, and zoom in on the listings
      // nearest it. Someone far from every listing keeps the full view.
      locating.then(function(where) {
        if (currentMap !== map) return;
        if (!loc) loc = where;
        if (where.fallback) return;
        walks(loaded);
        L.circleMarker([where.lat, where.lng], {
          radius: 6, weight: 2, color: '#FFFFFF', fillColor: '#2F6BF0', fillOpacity: 1, interactive: false,
        }).addTo(map);
        // With a distance set, the map already shows its circle round them.
        if (moved || radius) return;
        if (!Object.keys(markers).length) { fit(function() { map.setView([where.lat, where.lng], 12); }); return; }
        return API.searchListings(searchParams({
          near: { lat: where.lat, lng: where.lng, within: NEAR_METERS }, sort: 'nearest', page: 1,
        })).then(function(res) {
          if (moved || currentMap !== map) return;
          var near = res.listings.slice(0, NEAR_COUNT)
            .filter(function(l) { return markers[l._id]; })
            .map(function(l) { return markers[l._id].getLatLng(); });
          if (!near.length) return;
          var split = window.matchMedia('(min-width: 1024px)').matches;
          fit(function() {
            map.fitBounds(L.latLngBounds([L.latLng(where.lat, where.lng)].concat(near)), {
              paddingTopLeft: [40, 40], paddingBottomRight: [40, split ? 88 : 24], maxZoom: 15,
            });
          });
        });
      }).catch(function() {
        // No nearby list: the map keeps the full view.
      });
    }
  );
}

function plural(n, word) { return n + ' ' + word + (n === 1 ? '' : 's'); }

function browsePage(params, query) {
  // An unknown category in the address shows everything.
  var cat = query && CATEGORIES[query.cat] ? query.cat : '';
  resultsPage({
    active: 'browse',
    path: '/browse',
    query: query || {},
    navCat: cat,
    loadingTitle: 'Listings',
    title: function(n, cat) { return plural(n, 'listing') + (cat ? ' in ' + cat : ''); },
    emptyHtml: emptyState('No listings yet. Be the first to sell something!', '<a href="#/sell" class="btn btn-coral">Sell something</a>'),
    errorText: 'Could not load listings.',
  });
}

function searchPage(params, query) {
  var q = query.q || '';
  resultsPage({
    active: 'browse',
    path: '/search',
    q: q,
    query: query,
    loadingTitle: 'Results for “' + escapeHtml(q) + '”',
    title: function(n, cat) { return plural(n, 'result') + ' for “' + q + '”' + (cat ? ' in ' + cat : ''); },
    emptyHtml: emptyState('No results for “' + escapeHtml(q) + '”. Try another word, or browse everything.', '<a href="#/browse" class="btn btn-outline">Browse listings</a>'),
    errorText: 'Search failed. Please try again.',
  });
}

var HEART_PATH = '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>';

function galleryHtml(l) {
  var images = l.images || [];
  if (!images.length) {
    return '<div class="gallery-main gallery-empty">' + NO_IMAGE_ICON + '<span>No photos yet</span></div>';
  }
  var alt = escapeHtml(l.title);
  var credits = l.photoCredits || [];
  return '<div class="gallery-main"><img id="galleryMain" src="' + escapeHtml(images[0]) + '" alt="' + alt + '"></div>' +
    (images.length > 1
      ? '<div class="gallery-thumbs" role="group" aria-label="Photos">' + images.map(function(src, i) {
          return '<button type="button" class="gallery-thumb" data-index="' + i + '" data-src="' + escapeHtml(src) + '" aria-label="Photo ' + (i + 1) + ' of ' + images.length + '" aria-pressed="' + (i === 0) + '">' +
            '<img src="' + escapeHtml(src) + '" alt=""></button>';
        }).join('') + '</div>'
      : '') +
    (credits.length ? '<p class="gallery-credit" id="galleryCredit">' + photoCreditHtml(credits[0]) + '</p>' : '');
}

// The sample photos are Creative Commons, so the one on screen is credited.
function photoCreditHtml(c) {
  if (!c) return '';
  var link = function(href, text) {
    return href ? '<a href="' + escapeHtml(href) + '" target="_blank" rel="noopener">' + escapeHtml(text) + '</a>' : escapeHtml(text);
  };
  return 'Photo: ' + link(c.sourceUrl, c.creator) + ' on Flickr · ' + link(c.licenseUrl, c.license) +
    (c.changes ? ' · ' + escapeHtml(c.changes) : '');
}

function listingDetailPage(params, query) {
  var preset = priceParam(query && query.offer);
  render(
    '<div class="page">' + navbar() +
      '<section class="detail-page"><div class="container" id="detail" aria-busy="true">' + skeletonDetail() + '</div></section>' +
    '</div>',
    async function() {
      try {
        var l = await API.getListing(params.id);
        setTitle(l.title);
        var watching = l.favoriteUsers ? l.favoriteUsers.length : 0;
        var located = hasCoords(l);
        var sellerName = l.sellerName || l.username;
        var mine = state.user && state.user._id === l.sellerId;
        var sold = l.status === 'sold';
        var ownNote = {
          available: 'This is your listing.',
          pending: 'This is your listing. A price is agreed, so it shows as pending until the buyer pays.',
          sold: 'This is your listing. It has sold, and it no longer shows in browse or search.',
        };
        var contact = mine
          ? '<p class="ask-own">' + (ownNote[l.status] || ownNote.available) +
              (l.featured && !sold ? ' It is featured until ' + escapeHtml(shortDate(l.featuredUntil)) + '.' : '') + '</p>' +
            (sold ? '' : '<a href="#/feature/' + l._id + '" class="btn btn-coral btn-block">' + (l.featured ? 'Feature it for longer' : 'Feature this listing') + '</a>') +
            '<a href="#/edit/' + l._id + '" class="btn btn-outline btn-block">Edit listing</a>' +
            (sold
              ? '<button type="button" class="btn btn-outline btn-block" id="statusBtn" data-status="available">Put back on sale</button>'
              : '<button type="button" class="btn btn-outline btn-block" id="statusBtn" data-status="sold">Mark as sold</button>')
          : sold
            ? '<p class="ask-own">This has sold. Anything you said to the seller is still in <a href="#/messages">Messages</a>.</p>' +
              '<a href="#/browse" class="btn btn-outline btn-block">Browse what is for sale</a>'
          : !state.user
            ? '<a href="#' + loginPath('/listing/' + l._id + (preset ? '?offer=' + preset : '')) + '" class="btn btn-coral btn-block">Log in to message, offer or save</a>'
            : '<form class="ask-seller" id="askForm">' +
                '<label class="form-label" for="askBody">Message ' + escapeHtml(firstName(sellerName)) + '</label>' +
                '<textarea class="form-input form-textarea" id="askBody" name="body" rows="3" maxlength="1000" required>Hi! Is this still available?</textarea>' +
                '<button class="btn btn-coral btn-block" type="submit">Send message</button>' +
              '</form>' +
              (l.status === 'pending' ? '' :
                '<form class="ask-offer" id="offerAsk">' +
                  '<label class="form-label" for="offerAskAmount">Make an offer</label>' +
                  '<div class="ask-offer-row">' +
                    '<div class="input-prefix"><span class="input-prefix-sign" aria-hidden="true">$</span>' +
                      '<input class="form-input" id="offerAskAmount" name="amount" type="number" min="0.01" step="0.01" inputmode="decimal" required ' +
                        'placeholder="' + escapeHtml(String(l.price)) + '" value="' + escapeHtml(preset) + '"></div>' +
                    '<button class="btn btn-outline" type="submit">Send offer</button>' +
                  '</div>' +
                '</form>') +
              '<button class="btn btn-outline btn-block" id="favBtn"><svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true">' + HEART_PATH + '</svg> Save</button>';

        $('#detail').innerHTML =
          '<a href="#/browse" class="detail-back"><svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg> Back to listings</a>' +
          '<div class="detail-grid">' +
            '<div class="detail-gallery">' + galleryHtml(l) + '</div>' +
            '<div class="buy-box-wrap paper"><aside class="buy-box folded" aria-label="Listing summary">' +
              '<span class="detail-category">' + escapeHtml(categoryLabel(l.category)) +
                (CONDITIONS[l.condition] ? ' &middot; ' + CONDITIONS[l.condition] : '') + '</span>' +
              '<h1 class="detail-title">' + escapeHtml(l.title) + '</h1>' +
              '<p class="detail-price">' + escapeHtml(formatPrice(l.price)) + wasPrice(l) + statusBadge(l) + featuredTag(l, 'status-badge is-featured') + '</p>' +
              '<p class="detail-place" id="detailPlace"' + (l.neighborhood ? '' : ' hidden') + '>' + PIN_ICON +
                '<span>' + escapeHtml(l.neighborhood || '') + '</span></p>' +
              contact +
              '<dl class="seller">' +
                '<div><dt>Seller</dt><dd><a class="seller-link" href="' + sellerHref(l.username) + '">' + escapeHtml(sellerName) + '</a>' +
                  '<span class="seller-rating">' + ratingLine(l.sellerRating) + '</span></dd></div>' +
              '</dl>' +
              (mine ? '' : '<p class="seller-note">Email and phone stay private: you talk in messages.</p>') +
              '<p class="detail-watchers"><svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg> ' + watching + (watching === 1 ? ' person' : ' people') + ' watching</p>' +
              (located ? '<div id="detailMap" class="detail-map"></div>' +
                (l.approximate ? '<p class="detail-map-note">Approximate location: the item is somewhere in this circle.</p>' : '') : '') +
              (mine ? '' : '<button type="button" class="report-link" id="reportBtn">' +
                '<svg width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 21V4h11l-1.5 4L16 12H5"/></svg>Report this listing</button>') +
            '</aside></div>' +
            '<div class="detail-info">' +
              '<h2 class="detail-subhead">Description</h2>' +
              '<p class="detail-desc">' + escapeHtml(l.description) + '</p>' +
              '<h2 class="detail-subhead">Details</h2>' +
              '<dl class="detail-meta">' +
                (CONDITIONS[l.condition] ? '<div><dt>Condition</dt><dd>' + CONDITIONS[l.condition] + '</dd></div>' : '') +
                '<div><dt>Quantity</dt><dd>' + escapeHtml(String(l.quantity || 1)) + '</dd></div>' +
              '</dl>' +
            '</div>' +
          '</div>' +
          '<section class="similar" id="similar" aria-labelledby="similarTitle" hidden>' +
            '<div class="home-row-head"><h2 id="similarTitle">More in ' + escapeHtml(categoryLabel(l.category)) + '</h2>' +
              '<a href="#/browse?cat=' + encodeURIComponent(l.category || 'other') + '">See all<span class="visually-hidden"> in ' + escapeHtml(categoryLabel(l.category)) + '</span></a></div>' +
            '<div class="listings-grid" id="similarGrid"></div>' +
          '</section>';
        $('#detail').removeAttribute('aria-busy');

        if (located) {
          var map = baseMap('detailMap', { scrollWheelZoom: false });
          if (l.approximate) {
            // The point is moved up to APPROX_METERS from the real one, so the
            // circle round it always holds the real spot. No pin: a pin would
            // say "here" about a place that is not it.
            map.setView([+l.latitude, +l.longitude], 15);
            L.circle([+l.latitude, +l.longitude], {
              radius: APPROX_METERS, color: '#D2637F', weight: 2, fillColor: '#F48FAA', fillOpacity: 0.18, interactive: false,
            }).addTo(map);
          } else {
            map.setView([+l.latitude, +l.longitude], 14);
            priceMarker(l).addTo(map);
          }
        }

        $$('.gallery-thumb').forEach(function(thumb) {
          thumb.addEventListener('click', function() {
            $('#galleryMain').src = thumb.dataset.src;
            $$('.gallery-thumb').forEach(function(t) { t.setAttribute('aria-pressed', String(t === thumb)); });
            var credit = $('#galleryCredit');
            if (credit) credit.innerHTML = photoCreditHtml((l.photoCredits || [])[+thumb.dataset.index]);
          });
        });

        var offerAsk = $('#offerAsk');
        if (offerAsk) {
          offerAsk.addEventListener('submit', async function(e) {
            e.preventDefault();
            var btn = this.querySelector('button[type="submit"]');
            btn.disabled = true; btn.textContent = 'Sending...';
            try {
              var thread = await API.offerOnListing(l._id, this.amount.value);
              paperBurst(btn);
              router.navigate('/messages/' + thread._id);
            } catch (err) {
              showToast(err.message, 'error');
              btn.disabled = false; btn.textContent = 'Send offer';
            }
          });
          // From the home page's offer: the amount is filled in, ready to send.
          if (preset) {
            offerAsk.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
            offerAsk.amount.focus({ preventScroll: true });
          }
        }

        var askForm = $('#askForm');
        if (askForm) {
          askForm.addEventListener('submit', async function(e) {
            e.preventDefault();
            var btn = this.querySelector('button[type="submit"]');
            btn.disabled = true; btn.textContent = 'Sending...';
            try {
              var thread = await API.messageSeller(l._id, this.body.value);
              router.navigate('/messages/' + thread._id + '?sent=1');
            } catch (err) {
              showToast(err.message, 'error');
              btn.disabled = false; btn.textContent = 'Send message';
            }
          });
        }

        // Walk time, only if the location is already allowed: this page never asks.
        if (located) {
          knownLocation().then(function(loc) {
            var place = $('#detailPlace');
            if (!loc || !place) return;
            var walk = walkText(metersBetween(loc, { lat: Number(l.latitude), lng: Number(l.longitude) }));
            if (!walk) return;
            place.querySelector('span').textContent = walk + (l.neighborhood ? ' \u00b7 ' + l.neighborhood : '');
            place.hidden = false;
          });
        }

        // Report: the listing is gone for this visitor from then on, so leave it.
        var reportBtn = $('#reportBtn');
        if (reportBtn) {
          reportBtn.addEventListener('click', async function() {
            if (!state.user) { showToast('Log in to report a listing', 'error'); router.navigate(loginPath('/listing/' + l._id)); return; }
            var report = await reportDialog(l.title);
            if (!report) return;
            try {
              await API.reportListing(l._id, report.reason, report.note);
              showToast('Thanks. You will not see this listing again.');
              router.navigate('/browse');
            } catch (err) { showToast(err.message, 'error'); }
          });
        }

        // Similar listings: same category, nearest this one first.
        API.getSimilar(l._id).then(function(similar) {
          var section = $('#similar');
          if (!similar.length || !section) return;
          var grid = $('#similarGrid');
          grid.innerHTML = similar.map(listingCard).join('');
          bindSaveButtons(grid);
          section.hidden = false;
          knownLocation().then(function(loc) { if (loc && $('#similar')) showWalks(grid, similar, loc); });
        }).catch(function() {});

        var statusBtn = $('#statusBtn');
        if (statusBtn) {
          statusBtn.addEventListener('click', async function() {
            var next = this.dataset.status;
            this.disabled = true;
            try {
              await API.setListingStatus(l._id, next);
              showToast(next === 'sold' ? 'Marked as sold' : 'Back on sale');
              listingDetailPage(params);
            } catch (err) {
              showToast(err.message, 'error');
              this.disabled = false;
            }
          });
        }

        var favBtn = $('#favBtn');
        if (favBtn) {
          favBtn.addEventListener('click', async function() {
            try {
              await API.addFavorite(l._id);
              if (!isSaved(l)) state.user.favoriteListings = (state.user.favoriteListings || []).concat(l._id);
              this.innerHTML = '<svg width="16" height="16" fill="currentColor" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true">' + HEART_PATH + '</svg> Saved';
              this.disabled = true;
              showToast('Added to favorites');
            } catch (err) { showToast(err.message, 'error'); }
          });
        }
      } catch (err) {
        $('#detail').innerHTML = '<div class="empty"><p>Could not load listing.</p></div>';
        $('#detail').removeAttribute('aria-busy');
      }
    }
  );
}

var MAX_PHOTOS = 5;
var DROPZONE_HINT = 'Drag them here or click to choose. Up to 5 images. Large photos are shrunk before upload.';
// The server takes photos up to 800 kB, so five fit under the 4.5 MB request
// limit of the host. A larger photo is redrawn as a JPEG, 1600 px on its long
// side, before upload.
var MAX_PHOTO_BYTES = 800 * 1024;
var MAX_PHOTO_SIDE = 1600;

function loadImage(file) {
  return new Promise(function(resolve, reject) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function() { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = function() { URL.revokeObjectURL(url); reject(new Error('Could not read the photo')); };
    img.src = url;
  });
}

// Resolves to the photo to send: the file itself when it is small enough, or
// it cannot be redrawn (the server's limit then answers), else a smaller JPEG.
async function shrinkPhoto(file) {
  if (file.size <= MAX_PHOTO_BYTES) return file;
  try {
    var img = await loadImage(file);
    var scale = Math.min(1, MAX_PHOTO_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    var canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * scale);
    canvas.height = Math.round(img.naturalHeight * scale);
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; // a transparent PNG gets white behind it, not black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    var toJpeg = function(quality) {
      return new Promise(function(resolve) { canvas.toBlob(resolve, 'image/jpeg', quality); });
    };
    var blob = await toJpeg(0.85);
    if (blob && blob.size > MAX_PHOTO_BYTES) blob = await toJpeg(0.7);
    if (!blob) return file;
    return new File([blob], file.name.replace(/\.[^.]*$/, '') + '.jpg', { type: 'image/jpeg' });
  } catch (err) {
    return file;
  }
}
var PIN_ICON = '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0z"/><circle cx="12" cy="10" r="3"/></svg>';

var sellPage = requireAuth(function() {
  render(
    '<div class="page">' + navbar('sell') +
      '<section class="form-page"><div class="container paper"><div class="card form-card folded">' +
        '<h1>Create Listing</h1>' +
        '<p class="subtitle">What are you selling today?</p>' +
        '<p id="locInfo" class="form-location" role="status">' + PIN_ICON + '<span><strong>Finding your location…</strong></span></p>' +
        '<form id="sellForm">' +
          '<input type="hidden" name="latitude" id="lat"><input type="hidden" name="longitude" id="lng">' +
          '<div class="form-group"><label class="form-label" for="sellTitle">Title</label>' +
            '<input class="form-input" id="sellTitle" name="title" type="text" placeholder="What are you selling?" required></div>' +
          '<div class="form-row">' +
            '<div class="form-group"><label class="form-label" for="sellPrice">' + PRICE_LABEL + '</label>' +
              priceInput('sellPrice', 'placeholder="0.00"') + '</div>' +
            '<div class="form-group"><label class="form-label" for="sellQuantity">Quantity</label>' +
              '<input class="form-input" id="sellQuantity" name="quantity" type="number" min="1" value="1" required></div>' +
          '</div>' +
          '<div class="form-group"><label class="form-label" for="sellDescription">Description</label>' +
            '<textarea class="form-textarea" id="sellDescription" name="description" placeholder="Describe your item in detail..." required></textarea></div>' +
          categoryConditionRow('sell') +
          '<div class="form-group">' +
            '<span class="form-label-text">Photos (up to 5)</span>' +
            '<input class="dropzone-input" type="file" id="images" name="images" accept="image/*" multiple aria-describedby="dropzoneHint">' +
            '<label for="images" class="dropzone-label" id="dropzone">' +
              '<svg width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.5" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>' +
              '<span class="dropzone-title">Add photos</span>' +
              '<span class="dropzone-hint" id="dropzoneHint">' + DROPZONE_HINT + '</span>' +
            '</label>' +
            '<div id="imagePreview" class="image-preview"></div>' +
          '</div>' +
          '<button class="btn btn-coral" type="submit" style="width:100%">Publish Listing</button>' +
        '</form>' +
      '</div></div></section>' +
    '</div>',
    function() {
      // Handlers go on first. They used to wait for the location, and until then
      // the form did a plain browser submit. The location arrives in the background.
      // Held now, not looked up later: the person may have left the page by then.
      var latInput = $('#lat'), lngInput = $('#lng'), info = $('#locInfo');
      var locating = getLocation().then(function(loc) {
        latInput.value = loc.lat; lngInput.value = loc.lng;
        info.innerHTML = PIN_ICON + (loc.fallback
          ? '<span><strong>Couldn’t get your location.</strong> The listing will be placed in New York City. To place it where you are, allow location for this site in your browser’s settings.</span>'
          : '<span><strong>Location found:</strong> ' + loc.lat.toFixed(4) + ', ' + loc.lng.toFixed(4) + '</span>');
        return loc;
      });

      var fileInput = $('#images');
      var dropzone = $('#dropzone');
      var hint = $('#dropzoneHint');

      // Keep image files only, the first five, and show them.
      function setFiles(list) {
        var images = Array.from(list).filter(function(f) { return f.type.indexOf('image/') === 0; });
        var kept = images.slice(0, MAX_PHOTOS);
        var dt = new DataTransfer();
        kept.forEach(function(f) { dt.items.add(f); });
        fileInput.files = dt.files;

        var preview = $('#imagePreview');
        preview.innerHTML = '';
        kept.forEach(function(file) {
          var img = document.createElement('img');
          img.className = 'preview-thumb';
          img.alt = '';
          img.src = URL.createObjectURL(file);
          img.onload = function() { URL.revokeObjectURL(img.src); };
          preview.appendChild(img);
        });
        hint.textContent = kept.length
          ? kept.length + ' of ' + MAX_PHOTOS + ' photos added' + (images.length > MAX_PHOTOS ? ' (only the first 5 are kept)' : '') + '.'
          : DROPZONE_HINT;
      }

      fileInput.addEventListener('change', function() { setFiles(fileInput.files); });
      ['dragenter', 'dragover'].forEach(function(type) {
        dropzone.addEventListener(type, function(e) { e.preventDefault(); dropzone.classList.add('is-dragover'); });
      });
      dropzone.addEventListener('dragleave', function(e) {
        if (!dropzone.contains(e.relatedTarget)) dropzone.classList.remove('is-dragover');
      });
      dropzone.addEventListener('drop', function(e) {
        e.preventDefault();
        dropzone.classList.remove('is-dragover');
        setFiles(e.dataTransfer.files);
      });

      $('#sellForm').addEventListener('submit', async function(e) {
        e.preventDefault();
        var btn = this.querySelector('button[type="submit"]');
        btn.textContent = 'Publishing...'; btn.disabled = true;
        try {
          await locating;
          var fd = new FormData();
          fd.append('title', this.title.value);
          fd.append('price', this.price.value);
          fd.append('quantity', this.quantity.value);
          fd.append('description', this.description.value);
          fd.append('category', this.category.value);
          fd.append('condition', this.condition.value);
          fd.append('latitude', this.latitude.value);
          fd.append('longitude', this.longitude.value);
          var photos = await Promise.all(Array.from(fileInput.files).map(shrinkPhoto));
          photos.forEach(function(f) { fd.append('images', f); });
          await API.createListing(fd);
          showToast('Listing published!');
          router.navigate('/browse');
        } catch (err) {
          showToast(err.message, 'error');
          btn.textContent = 'Publish Listing'; btn.disabled = false;
        }
      });
    }
  );
});

// The photos on the edit form: a row of tiles the seller can reorder, remove
// and add to. Each tile is a photo the listing has ({ src }) or a new file
// ({ file, url }).
function photoTilesHtml(photos) {
  return photos.map(function(p, i) {
    var n = i + 1;
    return '<li class="photo-tile">' +
      '<img src="' + escapeHtml(p.src || p.url) + '" alt="Photo ' + n + (i === 0 ? ', the cover' : '') + '">' +
      (i === 0 ? '<span class="photo-tile-cover">Cover</span>' : '') +
      '<span class="photo-tile-actions">' +
        '<button type="button" data-photo-move="-1" data-index="' + i + '" aria-label="Move photo ' + n + ' earlier" data-tip="Move earlier"' + (i === 0 ? ' disabled' : '') + '>' +
          '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg></button>' +
        '<button type="button" data-photo-move="1" data-index="' + i + '" aria-label="Move photo ' + n + ' later" data-tip="Move later"' + (i === photos.length - 1 ? ' disabled' : '') + '>' +
          '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg></button>' +
        '<button type="button" data-photo-remove data-index="' + i + '" aria-label="Remove photo ' + n + '" data-tip="Remove">' +
          '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>' +
      '</span>' +
    '</li>';
  }).join('');
}

// Featuring a listing: the seller picks how long and "pays" on a receipt. It
// is a demo, so there is no card to enter and nothing is charged; the receipt
// says so. Paying throws paper scraps and goes back to the listing.
var featurePage = requireAuth(function(params) {
  render(
    '<div class="page">' + navbar() +
      '<section class="form-page"><div class="container paper"><div class="feature-page" id="featureContent">' +
        '<div class="loader" role="status"><span class="visually-hidden">Loading the listing</span></div>' +
      '</div></div></section>' +
    '</div>',
    async function() {
      var box = $('#featureContent');
      var l;
      try { l = await API.getListing(params.id); } catch (err) {
        box.innerHTML = emptyState('Could not load this listing.'); return;
      }
      if (l.sellerId !== state.user._id || l.status === 'sold') {
        box.innerHTML = emptyState(l.status === 'sold' ? 'A sold listing cannot be featured.' : 'Only the seller can feature a listing.');
        return;
      }
      var chosen = 7;
      box.innerHTML =
        '<div class="feature-intro">' +
          '<h1>Feature your listing</h1>' +
          '<p class="subtitle">A featured listing wears a pink Featured tag wherever it shows, and takes turns in the big banner on the home page.</p>' +
          (l.featured ? '<p class="feature-now">Featured until ' + escapeHtml(shortDate(l.featuredUntil)) + '. More days add on from then.</p>' : '') +
          '<a class="feature-item" href="#/listing/' + l._id + '">' +
            (l.images && l.images.length ? '<img src="' + escapeHtml(l.images[0]) + '" alt="" width="96" height="72">' : '') +
            '<span><strong>' + escapeHtml(l.title) + '</strong><br>' + escapeHtml(formatPrice(l.price)) + '</span></a>' +
        '</div>' +
        '<form class="receipt" id="featureForm" novalidate>' +
          '<div class="receipt-body">' +
            '<h2 class="receipt-title">FEATURE IT</h2>' +
            '<hr class="receipt-rule">' +
            '<p class="receipt-row"><span>ITEM</span><span class="receipt-item">' + escapeHtml(shortTitle(l.title)) + '</span></p>' +
            '<fieldset class="feature-plans"><legend>HOW LONG</legend>' +
              FEATURE_PLANS.map(function(p) {
                return '<label class="feature-plan"><input type="radio" name="days" value="' + p.days + '"' + (p.days === chosen ? ' checked' : '') + '>' +
                  '<span>' + plural(p.days, 'day').toUpperCase() + '</span><span>' + receiptMoney(p.price) + '</span></label>';
              }).join('') +
            '</fieldset>' +
            '<hr class="receipt-rule">' +
            '<p class="receipt-row receipt-total"><span>TOTAL</span><span id="featureTotal"></span></p>' +
            '<button type="submit" class="receipt-send folded" id="featurePay"></button>' +
            '<p class="receipt-foot">DEMO: NO CARD, NOTHING IS CHARGED</p>' +
          '</div>' +
          '<div class="receipt-tear" aria-hidden="true"></div>' +
        '</form>';

      var form = $('#featureForm');
      var pay = $('#featurePay');
      function showTotal() {
        var plan = FEATURE_PLANS.find(function(p) { return p.days === chosen; });
        $('#featureTotal').textContent = receiptMoney(plan.price);
        pay.textContent = 'PAY ' + receiptMoney(plan.price);
      }
      showTotal();
      form.addEventListener('change', function(e) {
        if (e.target.name === 'days') { chosen = Number(e.target.value); showTotal(); }
      });
      form.addEventListener('submit', async function(e) {
        e.preventDefault();
        pay.disabled = true;
        try {
          var done = await API.featureListing(l._id, chosen);
          paperBurst(pay);
          showToast('Featured until ' + shortDate(done.listing.featuredUntil));
          setTimeout(function() { router.navigate('/listing/' + l._id); }, 900);
        } catch (err) {
          showToast(err.message, 'error');
          pay.disabled = false;
        }
      });
    }
  );
});

var editPage = requireAuth(function(params) {
  render(
    '<div class="page">' + navbar() +
      '<section class="form-page"><div class="container paper"><div class="card form-card folded" id="editContent">' +
        '<div class="loader" role="status"><span class="visually-hidden">Loading the listing</span></div>' +
      '</div></div></section>' +
    '</div>',
    async function() {
      try {
        var l = await API.getListing(params.id);
        var located = hasCoords(l);
        $('#editContent').innerHTML =
          '<h1>Edit Listing</h1><p class="subtitle">Update your listing details</p>' +
          '<form id="editForm">' +
            '<div class="form-group"><label class="form-label" for="editTitle">Title</label>' +
              '<input class="form-input" id="editTitle" name="title" type="text" value="' + escapeHtml(l.title) + '" required></div>' +
            '<div class="form-row">' +
              '<div class="form-group"><label class="form-label" for="editPrice">' + PRICE_LABEL + '</label>' +
                priceInput('editPrice', 'value="' + escapeHtml(String(l.price)) + '" aria-describedby="editPriceHint"') +
                '<p class="form-hint" id="editPriceHint">Lower it and buyers see the old price crossed out.</p></div>' +
              '<div class="form-group"><label class="form-label" for="editQuantity">Quantity</label>' +
                '<input class="form-input" id="editQuantity" name="quantity" type="number" min="1" value="' + (l.quantity || 1) + '" required></div>' +
            '</div>' +
            '<div class="form-group"><label class="form-label" for="editDescription">Description</label>' +
              '<textarea class="form-textarea" id="editDescription" name="description" required>' + escapeHtml(l.description) + '</textarea></div>' +
            categoryConditionRow('edit', l) +
            '<div class="form-group">' +
              '<span class="form-label-text" id="photosLabel">Photos (up to 5)</span>' +
              '<ul class="photo-tiles" id="photoTiles" aria-labelledby="photosLabel"></ul>' +
              '<input class="dropzone-input" type="file" id="editImages" accept="image/*" multiple aria-describedby="photoHint">' +
              '<label for="editImages" class="dropzone-label dropzone-compact" id="editDropzone">' +
                '<span class="dropzone-title">Add photos</span>' +
                '<span class="dropzone-hint" id="photoHint" aria-live="polite"></span>' +
              '</label>' +
            '</div>' +
            '<div class="form-group">' +
              '<span class="form-label-text">Where it is</span>' +
              '<div id="editMap" class="edit-map" role="application" aria-label="Map: drag the pin or click to move it"></div>' +
              '<div class="edit-map-actions">' +
                '<button type="button" class="btn btn-outline btn-sm" id="useMyLocation">' + PIN_ICON + 'Use my location</button>' +
                '<p class="form-hint" id="pinHint" role="status">' + (located
                  ? 'Drag the pin, or click the map, to move it. Buyers see a circle around it, never the exact spot.'
                  : 'This listing has no place yet. Click the map to put it somewhere.') + '</p>' +
              '</div>' +
            '</div>' +
            '<div class="form-actions">' +
              '<button class="btn btn-coral" type="submit" style="flex:1">Update Listing</button>' +
              '<a href="#/profile" class="btn btn-outline">Cancel</a>' +
            '</div>' +
          '</form>';

        // --- Photos ---
        var original = (l.images || []).slice();
        var photos = original.map(function(src) { return { src: src }; });
        var tiles = $('#photoTiles');
        var hint = $('#photoHint');
        var fileInput = $('#editImages');
        function drawPhotos(focusAt) {
          tiles.innerHTML = photoTilesHtml(photos);
          var left = MAX_PHOTOS - photos.length;
          hint.textContent = photos.length + ' of ' + MAX_PHOTOS + ' photos. ' +
            (left ? 'Drag more here or click to choose. The first is the cover.' : 'Remove one to add another.');
          fileInput.disabled = !left;
          $('#editDropzone').classList.toggle('is-full', !left);
          // Keep focus on the photo that moved, or near the one removed.
          if (focusAt) {
            var target = tiles.querySelector(focusAt);
            if (target) target.focus();
          }
        }
        function addFiles(list) {
          Array.from(list).filter(function(f) { return f.type.indexOf('image/') === 0; })
            .slice(0, MAX_PHOTOS - photos.length)
            .forEach(function(file) { photos.push({ file: file, url: URL.createObjectURL(file) }); });
          fileInput.value = '';
          drawPhotos();
        }
        tiles.addEventListener('click', function(e) {
          var btn = e.target.closest('button');
          if (!btn) return;
          var i = +btn.dataset.index;
          if (btn.hasAttribute('data-photo-remove')) {
            var gone = photos.splice(i, 1)[0];
            if (gone.url) URL.revokeObjectURL(gone.url);
            drawPhotos(photos.length ? '[data-photo-remove][data-index="' + Math.min(i, photos.length - 1) + '"]' : null);
            return;
          }
          var j = i + Number(btn.dataset.photoMove);
          if (j < 0 || j >= photos.length) return;
          var moved = photos.splice(i, 1)[0];
          photos.splice(j, 0, moved);
          // Focus stays on the photo: the same button, or the other arrow once at an end.
          var same = '[data-photo-move="' + btn.dataset.photoMove + '"][data-index="' + j + '"]';
          drawPhotos(same);
          if (document.activeElement !== tiles.querySelector(same)) {
            var other = tiles.querySelector('[data-photo-move][data-index="' + j + '"]:not([disabled])');
            if (other) other.focus();
          }
        });
        fileInput.addEventListener('change', function() { addFiles(fileInput.files); });
        var dropzone = $('#editDropzone');
        ['dragenter', 'dragover'].forEach(function(type) {
          dropzone.addEventListener(type, function(e) { e.preventDefault(); dropzone.classList.add('is-dragover'); });
        });
        dropzone.addEventListener('dragleave', function(e) {
          if (!dropzone.contains(e.relatedTarget)) dropzone.classList.remove('is-dragover');
        });
        dropzone.addEventListener('drop', function(e) {
          e.preventDefault();
          dropzone.classList.remove('is-dragover');
          addFiles(e.dataTransfer.files);
        });
        drawPhotos();

        // --- The pin ---
        // The seller sees the exact point. A drag or a click moves it; nothing
        // is saved until the form is.
        var spot = located ? { lat: +l.latitude, lng: +l.longitude } : null;
        var movedTo = null;
        var map = baseMap('editMap', { scrollWheelZoom: false });
        var marker = null;
        function placePin(latlng, note) {
          movedTo = { lat: Math.round(latlng.lat * 1e6) / 1e6, lng: Math.round(latlng.lng * 1e6) / 1e6 };
          if (!marker) {
            marker = priceMarker({ latitude: movedTo.lat, longitude: movedTo.lng, price: $('#editPrice').value || l.price, title: l.title }).addTo(map);
            marker.dragging.enable();
            marker.on('dragend', function() { placePin(marker.getLatLng(), 'Moved. Save to keep the new spot.'); });
          } else {
            marker.setLatLng([movedTo.lat, movedTo.lng]);
          }
          $('#pinHint').textContent = note;
        }
        if (spot) {
          map.setView([spot.lat, spot.lng], 15);
          placePin(spot, $('#pinHint').textContent);
          movedTo = null; // where it already is
        } else {
          map.setView([NYC.lat, NYC.lng], 12);
        }
        map.on('click', function(e) { placePin(e.latlng, 'Moved. Save to keep the new spot.'); });
        $('#useMyLocation').addEventListener('click', async function() {
          this.disabled = true;
          var loc = await getLocation();
          this.disabled = false;
          if (loc.fallback) { showToast('Could not get your location. Allow it in your browser\u2019s settings.', 'error'); return; }
          placePin(loc, 'Moved to where you are. Save to keep it.');
          map.setView([loc.lat, loc.lng], 16);
        });

        $('#editForm').addEventListener('submit', async function(e) {
          e.preventDefault();
          var btn = this.querySelector('button[type="submit"]');
          btn.textContent = 'Updating...'; btn.disabled = true;
          try {
            var changes = {
              title: this.title.value, price: this.price.value, quantity: this.quantity.value,
              description: this.description.value, category: this.category.value,
              condition: this.condition.value,
            };
            if (movedTo) { changes.latitude = movedTo.lat; changes.longitude = movedTo.lng; }
            await API.updateListing(params.id, changes);
            var order = [];
            var uploads = [];
            photos.forEach(function(p) {
              if (p.src) { order.push(p.src); return; }
              order.push('new:' + uploads.length);
              uploads.push(p.file);
            });
            if (uploads.length || order.join('\n') !== original.join('\n')) {
              var fd = new FormData();
              fd.append('order', JSON.stringify(order));
              (await Promise.all(uploads.map(shrinkPhoto))).forEach(function(f) { fd.append('images', f); });
              await API.updatePhotos(params.id, fd);
            }
            showToast('Listing updated!');
            router.navigate('/profile');
          } catch (err) {
            showToast(err.message, 'error');
            btn.textContent = 'Update Listing'; btn.disabled = false;
          }
        });
      } catch (err) {
        $('#editContent').innerHTML = '<div class="empty"><p>Could not load listing.</p></div>';
      }
    }
  );
});

var profilePage = requireAuth(function() {
  render(
    '<div class="page">' + navbar('profile') +
      '<div class="container profile-page" id="profileContent" aria-busy="true">' + skeletonProfile() + '</div>' +
    '</div>',
    async function() {
      try {
        var data = await API.getProfile();
        var u = data.user, listings = data.listings, favs = data.favorites;
        var dropped = favs.filter(function(f) { return f && f.previousPrice; }).length;
        if (state.user) state.user.favoriteListings = u.favoriteListings || [];
        $('#profileContent').innerHTML =
          '<div class="profile-header">' +
            '<div class="profile-greeting"><h1>Hello, ' + escapeHtml(firstName(u.name || u.username)) + '</h1><p>' + escapeHtml(u.email || '') + '</p></div>' +
            '<div class="profile-header-actions">' +
              '<a href="' + sellerHref(u.username) + '" class="btn btn-outline btn-sm">Your seller page</a>' +
              '<button class="btn btn-outline btn-sm" id="logoutBtn">Log out</button>' +
            '</div>' +
          '</div>' +
          '<div class="profile-tabs" role="tablist" aria-label="Your listings and favorites">' +
            '<button type="button" class="profile-tab active" role="tab" id="tabbtn-listings" aria-selected="true" aria-controls="tab-listings" data-tab="listings">My Listings (' + listings.length + ')</button>' +
            '<button type="button" class="profile-tab" role="tab" id="tabbtn-favorites" aria-selected="false" aria-controls="tab-favorites" tabindex="-1" data-tab="favorites">Favorites (' + favs.length + ')' +
              (dropped ? '<span class="tab-dot" title="A price dropped"><span class="visually-hidden">, a price dropped</span></span>' : '') + '</button>' +
          '</div>' +
          '<div id="tabContent">' +
            '<div id="tab-listings" role="tabpanel" aria-labelledby="tabbtn-listings">' +
              (listings.length === 0
                ? emptyState('You haven\'t listed anything yet.', '<a href="#/sell" class="btn btn-coral">Sell something</a>')
                : listings.map(function(l) {
                    return '<div class="profile-listing-card"><div class="profile-listing-info">' +
                      '<h3>' + escapeHtml(l.title) + '</h3>' +
                      '<p class="price">' + escapeHtml(formatPrice(l.price)) + wasPrice(l) + statusBadge(l) + '</p>' +
                      '<p>' + escapeHtml(CATEGORIES[l.category] || l.category) + ' &middot; ' + (l.favoriteUsers ? l.favoriteUsers.length : 0) + ' watching</p>' +
                    '</div><div class="profile-listing-actions">' +
                      '<a href="#/listing/' + l._id + '" class="btn btn-outline btn-sm">View</a>' +
                      '<a href="#/edit/' + l._id + '" class="btn btn-outline btn-sm">Edit</a>' +
                      '<button type="button" class="btn btn-danger" data-delete="' + l._id + '" data-title="' + escapeHtml(l.title) + '">Delete</button>' +
                    '</div></div>';
                  }).join('')) +
            '</div>' +
            '<div id="tab-favorites" role="tabpanel" aria-labelledby="tabbtn-favorites" hidden>' +
              (dropped ? '<p class="drop-note">' + (dropped === 1 ? 'A listing you saved has' : dropped + ' listings you saved have') + ' dropped in price.</p>' : '') +
              (favs.length === 0
                ? emptyState('No favorites yet. Tap the heart on anything you like.', '<a href="#/browse" class="btn btn-coral">Browse listings</a>')
                : favs.map(function(f) {
                    var isObj = typeof f === 'object' && f;
                    return '<div class="profile-listing-card"><div class="profile-listing-info">' +
                      '<h3>' + (isObj ? escapeHtml(f.title) : escapeHtml(String(f))) + '</h3>' +
                      (isObj && f.price ? '<p class="price">' + escapeHtml(formatPrice(f.price)) + wasPrice(f) +
                        (f.previousPrice ? '<span class="drop-badge">Price dropped</span>' : '') + '</p>' : '') +
                    '</div><div class="profile-listing-actions">' +
                      (isObj && f._id ? '<a href="#/listing/' + f._id + '" class="btn btn-outline btn-sm">View</a>' : '') +
                      '<button class="btn btn-danger" data-unfav="' + (isObj ? f._id : f) + '">Remove</button>' +
                    '</div></div>';
                  }).join('')) +
            '</div>' +
          '</div>';
        $('#profileContent').removeAttribute('aria-busy');

        // Logout
        $('#logoutBtn').addEventListener('click', async function() {
          await API.logout(); state.user = null;
          showToast('Logged out'); router.navigate('/');
        });

        // Tabs: a click, or the arrow keys, Home and End once a tab has focus.
        var tabs = $$('.profile-tab');
        function selectTab(tab) {
          tabs.forEach(function(t) {
            var on = t === tab;
            t.classList.toggle('active', on);
            t.setAttribute('aria-selected', String(on));
            t.tabIndex = on ? 0 : -1;
            $('#' + t.getAttribute('aria-controls')).hidden = !on;
          });
        }
        tabs.forEach(function(tab, i) {
          tab.addEventListener('click', function() { selectTab(tab); });
          tab.addEventListener('keydown', function(e) {
            var next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: tabs.length - 1 }[e.key];
            if (next === undefined) return;
            e.preventDefault();
            var target = tabs[(next + tabs.length) % tabs.length];
            selectTab(target);
            target.focus();
          });
        });

        // Delete listing
        $$('[data-delete]').forEach(function(btn) {
          btn.addEventListener('click', async function() {
            if (!(await confirmDialog('Delete “' + btn.dataset.title + '”? This cannot be undone.', 'Delete listing'))) return;
            try { await API.deleteListing(btn.dataset.delete); showToast('Listing deleted'); profilePage(); }
            catch (err) { showToast(err.message, 'error'); }
          });
        });

        // Remove favorite
        $$('[data-unfav]').forEach(function(btn) {
          btn.addEventListener('click', async function() {
            try { await API.removeFavorite(btn.dataset.unfav); showToast('Removed from favorites'); profilePage(); }
            catch (err) { showToast(err.message, 'error'); }
          });
        });
      } catch (err) {
        $('#profileContent').innerHTML = '<div class="empty"><p>Could not load profile.</p></div>';
        $('#profileContent').removeAttribute('aria-busy');
      }
    }
  );
});

// =====================
//   MESSAGES
// =====================

// Ways to pay. For show only: choosing one records it in the conversation, and no money moves.
var PAY_METHODS = [
  { key: 'venmo', label: 'Venmo', icon: '<rect width="32" height="32" rx="8" fill="#008CFF"/><path d="M9.5 9h4.2l2 9.6L20.4 9h4.1l-7.3 14h-4.6z" fill="#fff"/>' },
  { key: 'paypal', label: 'PayPal', icon: '<rect width="32" height="32" rx="8" fill="#003087"/><path fill="#fff" fill-rule="evenodd" d="M11.5 8h6.8a4.6 4.6 0 0 1 0 9.2h-3.4L14 23h-4zm3.9 3.2-.6 2.9h3.1a1.45 1.45 0 0 0 0-2.9z"/>' },
  { key: 'cashapp', label: 'Cash App', icon: '<rect width="32" height="32" rx="8" fill="#00C244"/><text x="16" y="23" text-anchor="middle" font-size="19" font-weight="800" font-family="system-ui, sans-serif" fill="#fff">$</text>' },
  { key: 'applepay', label: 'Apple Pay', icon: '<rect width="32" height="32" rx="8" fill="#111"/><text x="16" y="20.5" text-anchor="middle" font-size="10.5" font-weight="700" font-family="system-ui, sans-serif" fill="#fff">Pay</text>' },
  { key: 'card', label: 'Card', icon: '<rect width="32" height="32" rx="8" fill="#231942"/><rect x="7" y="10" width="18" height="12" rx="2" fill="none" stroke="#fff" stroke-width="1.8"/><path d="M7 14h18" stroke="#fff" stroke-width="2.4"/>' },
  { key: 'cash', label: 'Cash at pickup', icon: '<rect width="32" height="32" rx="8" fill="#FFD23F"/><rect x="6.5" y="10.5" width="19" height="11" rx="1.5" fill="none" stroke="#231942" stroke-width="1.8"/><circle cx="16" cy="16" r="2.6" fill="none" stroke="#231942" stroke-width="1.8"/>' },
];

function payMethod(key) {
  return PAY_METHODS.filter(function(m) { return m.key === key; })[0] || { key: key, label: key, icon: '' };
}

function payIcon(key, size) {
  return '<svg class="pay-icon" width="' + (size || 28) + '" height="' + (size || 28) + '" viewBox="0 0 32 32" aria-hidden="true" focusable="false">' + payMethod(key).icon + '</svg>';
}

function timeAgo(at) {
  var d = new Date(at);
  var minutes = (Date.now() - d.getTime()) / 60000;
  if (minutes < 1) return 'just now';
  if (minutes < 60) return Math.floor(minutes) + ' min ago';
  if (minutes < 24 * 60) return Math.floor(minutes / 60) + ' h ago';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function clockTime(at) {
  return new Date(at).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

// One line about a message, for the inbox.
function messagePreview(m, otherName) {
  if (!m) return '';
  var who = m.mine ? 'You' : firstName(otherName);
  if (m.kind === 'text') return (m.mine ? 'You: ' : '') + m.body;
  if (m.kind === 'offer') return who + ' offered ' + formatPrice(m.amount);
  if (m.kind === 'event') return who + (m.event === 'accepted' ? ' accepted ' : ' declined ') + formatPrice(m.amount);
  if (m.kind === 'payment') return who + ' will pay with ' + payMethod(m.method).label;
  if (m.kind === 'pickup') return who + (m.event === 'confirmed' ? ' confirmed the pickup' : ' proposed a pickup');
  if (m.kind === 'review') return who + ' rated ' + (m.mine ? firstName(otherName) : 'you') + ' ' + plural(m.rating, 'star');
  return '';
}

// --- Pickup: a day, a time and a public place ---
// "2026-12-20" and "10:00" -> "Sat, Dec 20 at 10:00 AM". Both are wall-clock
// values for where the two meet, so they are read as they are, not converted.
function pickupWhen(p) {
  var d = p.date.split('-').map(Number);
  var t = p.time.split(':').map(Number);
  var at = new Date(d[0], d[1] - 1, d[2], t[0], t[1]);
  return at.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) + ' at ' +
    at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

// A day in New York as YYYY-MM-DD, `days` from today: the server checks the
// pickup day against the same calendar.
function nyDay(days) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(new Date(Date.now() + (days || 0) * 86400000));
}

var PICKUP_PLACES = ['Police precinct lobby', 'Public library entrance', 'Coffee shop', 'Subway station entrance', 'Park entrance'];
var CALENDAR_ICON = '<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';
// The thread whose pickup the buyer is changing (the form shows again).
var changingPickup = null;

function convThumb(src) {
  return src
    ? '<img class="conv-thumb" src="' + escapeHtml(src) + '" alt="">'
    : '<span class="conv-thumb conv-thumb-empty">' + NO_IMAGE_ICON + '</span>';
}

var messagesPage = requireAuth(function() {
  render(
    '<div class="page">' + navbar('messages') +
      '<div class="container inbox-page" id="inbox" aria-busy="true"><h1>Messages</h1>' + LOADING_TEXT + '</div>' +
    '</div>',
    async function() {
      var box = $('#inbox');
      try {
        var list = await API.getConversations();
        box.innerHTML = '<h1>Messages</h1>' + (list.length === 0
          ? emptyState('No messages yet. Find something you like and message the seller.', '<a href="#/browse" class="btn btn-coral">Browse listings</a>')
          : '<ul class="inbox-list">' + list.map(function(c) {
              return '<li><a class="inbox-row' + (c.unread ? ' unread' : '') + '" href="#/messages/' + c._id + '">' +
                convThumb(c.listingImage) +
                '<span class="inbox-text">' +
                  '<span class="inbox-top"><span class="inbox-name">' + escapeHtml(c.otherName) + '</span>' +
                    '<span class="inbox-time">' + escapeHtml(c.last ? timeAgo(c.last.at) : '') + '</span></span>' +
                  '<span class="inbox-listing">' + (c.role === 'buyer' ? 'Buying ' : 'Selling ') + escapeHtml(c.listingTitle) + '</span>' +
                  '<span class="inbox-preview">' + escapeHtml(messagePreview(c.last, c.otherName)) + '</span>' +
                '</span>' +
                (c.agreedPrice != null ? '<span class="inbox-agreed"><span class="visually-hidden">Agreed price </span>' + priceTag(c.agreedPrice, 'price-tag-sm') + '</span>' : '') +
                (c.unread ? '<span class="unread-dot"><span class="visually-hidden">New</span></span>' : '') +
              '</a></li>';
            }).join('') + '</ul>');
      } catch (err) {
        box.innerHTML = '<h1>Messages</h1><div class="empty"><p>Could not load your messages.</p></div>';
      }
      box.removeAttribute('aria-busy');
    }
  );
});

var threadPage = requireAuth(function(params, query) {
  render(
    '<div class="page">' + navbar('messages') +
      '<div class="container thread-page" id="thread" data-id="' + escapeHtml(params.id) + '" aria-busy="true">' + LOADING_TEXT + '</div>' +
    '</div>',
    async function() {
      try {
        var t = await API.getConversation(params.id);
        if (query && query.sent) {
          // Arrived from "Send message" on a listing: let the seller's answer arrive like a reply.
          history.replaceState(null, '', '#/messages/' + params.id);
          var lastMine = t.messages.map(function(m) { return m.mine; }).lastIndexOf(true);
          revealReply(Object.assign({}, t, { messages: t.messages.slice(0, lastMine + 1) }), t);
        } else {
          drawThread(t);
        }
        refreshUnread();
      } catch (err) {
        $('#thread').innerHTML = '<div class="empty"><p>Could not load this conversation.</p><a href="#/messages" class="btn btn-outline" style="margin-top:1rem">All messages</a></div>';
      }
      $('#thread').removeAttribute('aria-busy');
    }
  );
});

function messageHtml(m, t) {
  var other = firstName(t.otherName);
  var side = m.mine ? ' mine' : '';
  if (m.kind === 'text') {
    return '<li class="msg msg-text' + side + '"><p class="bubble">' + escapeHtml(m.body) + '</p>' +
      '<time datetime="' + escapeHtml(m.at) + '">' + escapeHtml(clockTime(m.at)) + '</time></li>';
  }
  if (m.kind === 'offer') {
    var status = {
      pending: m.mine ? 'Waiting for ' + other : 'Waiting for you',
      accepted: 'Accepted',
      declined: 'Declined',
      replaced: 'Replaced by a newer offer',
    }[m.status] || '';
    var canAnswer = m.status === 'pending' && !m.mine && t.agreedPrice == null;
    return '<li class="msg msg-offer' + side + ' is-' + escapeHtml(m.status) + '">' +
      '<div class="offer-card">' +
        '<p class="offer-who">' + (m.mine ? 'You offered' : escapeHtml(other) + ' offered') + '</p>' +
        priceTag(m.amount) +
        '<p class="offer-status">' + escapeHtml(status) + '</p>' +
        (canAnswer
          ? '<div class="offer-actions">' +
              '<button class="btn btn-coral btn-sm" data-accept="' + m._id + '">Accept ' + escapeHtml(formatPrice(m.amount)) + '</button>' +
              '<button class="btn btn-outline btn-sm" data-decline="' + m._id + '">Decline</button>' +
            '</div>'
          : '') +
      '</div>' +
      '<time datetime="' + escapeHtml(m.at) + '">' + escapeHtml(clockTime(m.at)) + '</time></li>';
  }
  if (m.kind === 'event') {
    var who = m.mine ? 'You' : escapeHtml(other);
    return '<li class="msg msg-event">' + who + (m.event === 'accepted'
      ? ' accepted ' + escapeHtml(formatPrice(m.amount)) + '. The price is set.'
      : ' declined ' + escapeHtml(formatPrice(m.amount)) + '.') + '</li>';
  }
  if (m.kind === 'payment') {
    return '<li class="msg msg-event msg-payment">' + payIcon(m.method, 22) + ' ' +
      (m.mine ? 'You' : escapeHtml(other)) + ' will pay ' + escapeHtml(formatPrice(m.amount)) + ' with ' + escapeHtml(payMethod(m.method).label) + '.</li>';
  }
  if (m.kind === 'pickup') {
    return '<li class="msg msg-event msg-pickup">' + CALENDAR_ICON + '<span>' + (m.mine ? 'You' : escapeHtml(other)) +
      (m.event === 'confirmed' ? ' confirmed pickup: ' : ' proposed pickup: ') +
      escapeHtml(pickupWhen(m)) + ', ' + escapeHtml(m.place) + '.</span></li>';
  }
  if (m.kind === 'review') {
    return '<li class="msg msg-review' + side + '"><div class="review-card">' +
      '<p class="offer-who">' + (m.mine ? 'You rated ' + escapeHtml(other) : escapeHtml(other) + ' rated you') + '</p>' +
      starsHtml(m.rating, m.rating + ' out of 5 stars') +
      (m.body ? '<p class="review-card-note">' + escapeHtml(m.body) + '</p>' : '') +
    '</div><time datetime="' + escapeHtml(m.at) + '">' + escapeHtml(clockTime(m.at)) + '</time></li>';
  }
  return '';
}

// The pickup on the receipt: a form for the buyer until one is set, then
// where and when, and the seller's button to confirm a proposed one.
function pickupHtml(t) {
  var other = firstName(t.otherName);
  var p = t.pickup;
  if (!p || (changingPickup === String(t._id) && t.role === 'buyer')) {
    if (t.role !== 'buyer') return '<p class="receipt-foot">Waiting for ' + escapeHtml(other) + ' to propose a pickup.</p>';
    return '<form id="pickupForm" class="receipt-form">' +
      '<p class="receipt-subtitle">' + (p ? 'CHANGE THE PICKUP' : 'PLAN THE PICKUP') + '</p>' +
      '<p class="receipt-field"><label for="pickupDate">DAY</label>' +
        '<input id="pickupDate" name="date" type="date" min="' + nyDay(0) + '" max="' + nyDay(60) + '" value="' + escapeHtml(p ? p.date : nyDay(1)) + '" required></p>' +
      '<p class="receipt-field"><label for="pickupTime">TIME</label>' +
        '<input id="pickupTime" name="time" type="time" value="' + escapeHtml(p ? p.time : '18:00') + '" required></p>' +
      '<p class="receipt-field receipt-field-wide"><label for="pickupPlace">PUBLIC PLACE</label>' +
        '<input id="pickupPlace" name="place" type="text" list="pickupPlaces" maxlength="100" minlength="3" required ' +
          'placeholder="Library entrance" value="' + escapeHtml(p ? p.place : '') + '"></p>' +
      '<datalist id="pickupPlaces">' + PICKUP_PLACES.map(function(x) { return '<option value="' + x + '">'; }).join('') + '</datalist>' +
      '<button class="receipt-send" type="submit">' + (p ? 'SEND NEW TIME' : 'PROPOSE PICKUP') + '</button>' +
    '</form>';
  }
  var status = p.status === 'confirmed' ? 'CONFIRMED'
    : p.mine ? 'WAITING FOR ' + escapeHtml(other.toUpperCase()) : 'PROPOSED';
  return '<p class="receipt-row"><span>PICKUP</span><span>' + escapeHtml(pickupWhen(p).toUpperCase()) + '</span></p>' +
    '<p class="receipt-row"><span>AT</span><span class="receipt-item">' + escapeHtml(p.place) + '</span></p>' +
    '<p class="receipt-row"><span>STATUS</span><span' + (p.status === 'confirmed' ? ' class="receipt-ok"' : '') + '>' + status + '</span></p>' +
    (p.status === 'proposed' && !p.mine ? '<button type="button" class="receipt-send" data-pickup-confirm>CONFIRM PICKUP</button>' : '') +
    (t.role === 'buyer' ? '<button type="button" class="receipt-link" data-pickup-change>Change day, time or place</button>' : '');
}

// After the buyer pays: each side rates the other once.
function rateHtml(t) {
  var other = firstName(t.otherName);
  var mine = t.myReview
    ? '<p class="receipt-row"><span>YOU RATED</span>' + starsHtml(t.myReview.rating, 'You gave ' + t.myReview.rating + ' out of 5 stars') + '</p>'
    : '<form id="rateForm" class="receipt-form">' +
        '<fieldset class="rate-stars"><legend>RATE ' + escapeHtml(other.toUpperCase()) + '</legend>' +
          '<span class="rate-stars-row">' + [5, 4, 3, 2, 1].map(function(n) {
            return '<input type="radio" name="rating" id="rate' + n + '" value="' + n + '" required>' +
              '<label for="rate' + n + '"><span class="visually-hidden">' + plural(n, 'star') + '</span></label>';
          }).join('') + '</span>' +
        '</fieldset>' +
        '<label class="visually-hidden" for="rateNote">A short note</label>' +
        '<textarea id="rateNote" name="note" class="receipt-note" rows="2" maxlength="280" placeholder="A short note (optional)"></textarea>' +
        '<button class="receipt-send" type="submit">SEND RATING</button>' +
      '</form>';
  var theirs = t.theirReview
    ? '<p class="receipt-row"><span>' + escapeHtml(other.toUpperCase()) + ' RATED YOU</span>' + starsHtml(t.theirReview.rating, other + ' gave you ' + t.theirReview.rating + ' out of 5 stars') + '</p>'
    : '';
  return '<hr class="receipt-rule">' + mine + theirs;
}

// The deal so far, as a receipt: before a price is agreed, a place to propose
// one; after, the agreed price and how the buyer will pay.
function dealHtml(t) {
  var other = firstName(t.otherName);
  var head = '<div class="receipt-body">';
  var item = '<p class="receipt-row"><span>ITEM</span><span class="receipt-item">' + escapeHtml(shortTitle(t.listingTitle)) + '</span></p>' +
    '<p class="receipt-row"><span>ASKING</span><span>' + receiptMoney(t.listingPrice) + '</span></p>';
  var tail = '</div><div class="receipt-tear" aria-hidden="true"></div>';
  if (t.agreedPrice == null) {
    return '<section class="deal receipt" aria-labelledby="dealHead">' + head +
      '<h2 class="receipt-title" id="dealHead">MAKE AN OFFER</h2>' +
      '<hr class="receipt-rule">' + item +
      '<form id="offerForm">' +
        '<p class="receipt-row receipt-pay"><label for="offerAmount">YOU PROPOSE</label>' +
          '<span class="receipt-input">$<input id="offerAmount" name="amount" type="number" min="1" step="any" inputmode="decimal" placeholder="' + escapeHtml(String(t.listingPrice)) + '" required></span></p>' +
        '<hr class="receipt-rule">' +
        '<button class="receipt-send" type="submit">PROPOSE</button>' +
      '</form>' +
      '<p class="receipt-foot">When one of you accepts the other\'s price, it is set here for both of you.</p>' +
    tail + '</section>';
  }
  var payment;
  if (t.paymentMethod) {
    payment = '<p class="deal-paid">' + payIcon(t.paymentMethod, 28) + '<span>' +
      (t.role === 'buyer' ? 'You will pay' : escapeHtml(other) + ' will pay') + ' with <strong>' + escapeHtml(payMethod(t.paymentMethod).label) + '</strong></span></p>';
  } else if (t.role === 'buyer') {
    payment = '<fieldset class="pay-choices"><legend>How will you pay?</legend>' +
      PAY_METHODS.map(function(m) {
        return '<button type="button" class="pay-choice" data-pay="' + m.key + '">' + payIcon(m.key, 28) + '<span>' + escapeHtml(m.label) + '</span></button>';
      }).join('') +
    '</fieldset>';
  } else {
    payment = '<p class="receipt-foot">Waiting for ' + escapeHtml(other) + ' to pick how they will pay.</p>';
  }
  return '<section class="deal receipt is-agreed" aria-labelledby="dealHead">' + head +
    '<h2 class="receipt-title" id="dealHead">DEAL</h2>' +
    '<hr class="receipt-rule">' + item +
    '<p class="receipt-row receipt-total"><span>AGREED</span><span>' + receiptMoney(t.agreedPrice) + '</span></p>' +
    '<p class="receipt-row"><span>SET</span><span>' + escapeHtml(new Date(t.agreedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }).toUpperCase()) + '</span></p>' +
    '<hr class="receipt-rule">' +
    payment +
    '<hr class="receipt-rule">' +
    pickupHtml(t) +
    (t.paymentMethod ? rateHtml(t) : '') +
    '<p class="receipt-foot">Neither of you can change the price now. Atticus is a demo: no money moves.</p>' +
  tail + '</section>';
}

function drawThread(t, typing) {
  var box = $('#thread');
  if (!box || box.dataset.id !== String(t._id)) return;
  var draft = $('#composerBody') ? $('#composerBody').value : '';
  box.innerHTML =
    '<a href="#/messages" class="detail-back"><svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg> All messages</a>' +
    '<div class="thread-grid">' +
      '<aside class="thread-side">' +
        '<a class="thread-listing" href="#/listing/' + escapeHtml(t.listingId) + '">' + convThumb(t.listingImage) +
          '<span><strong>' + escapeHtml(t.listingTitle) + '</strong><span>Asking ' + escapeHtml(formatPrice(t.listingPrice)) + '</span></span></a>' +
        dealHtml(t) +
      '</aside>' +
      '<section class="thread-main" aria-labelledby="threadHead">' +
        '<h1 id="threadHead" class="thread-head">' +
          (t.otherUsername ? '<a href="' + sellerHref(t.otherUsername) + '">' + escapeHtml(t.otherName) + '</a>' : escapeHtml(t.otherName)) +
          '<span>' + (t.role === 'buyer' ? 'Seller' : 'Buyer') + '</span></h1>' +
        '<ol class="thread-messages" id="threadMessages" aria-live="polite">' +
          t.messages.map(function(m) { return messageHtml(m, t); }).join('') +
          (typing ? '<li class="msg typing">' + escapeHtml(firstName(t.otherName)) + ' is typing<span class="dots" aria-hidden="true"><i></i><i></i><i></i></span></li>' : '') +
        '</ol>' +
        '<form class="composer" id="composer">' +
          '<label class="visually-hidden" for="composerBody">Message ' + escapeHtml(t.otherName) + '</label>' +
          '<textarea class="form-input" id="composerBody" name="body" rows="1" maxlength="1000" placeholder="Write a message" required></textarea>' +
          '<button class="btn btn-coral" type="submit">Send</button>' +
        '</form>' +
        '<p class="thread-fine">Everyone else on Atticus is a sample account, so they answer on their own.</p>' +
      '</section>' +
    '</div>';

  var list = $('#threadMessages');
  list.scrollTop = list.scrollHeight;
  var body = $('#composerBody');
  body.value = draft;

  function act(promise) {
    var before = t;
    box.querySelectorAll('button').forEach(function(b) { b.disabled = true; });
    promise.then(function(next) { revealReply(before, next); })
      .catch(function(err) {
        showToast(err.message, 'error');
        box.querySelectorAll('button').forEach(function(b) { b.disabled = false; });
      });
  }

  $('#composer').addEventListener('submit', function(e) {
    e.preventDefault();
    if (!body.value.trim()) return;
    var text = body.value;
    body.value = '';
    act(API.sendMessage(t._id, text));
  });
  body.addEventListener('keydown', function(e) {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#composer').requestSubmit(); }
  });

  var offerForm = $('#offerForm');
  if (offerForm) {
    offerForm.addEventListener('submit', function(e) {
      e.preventDefault();
      act(API.makeOffer(t._id, Number(this.amount.value)));
    });
  }
  box.querySelectorAll('[data-accept]').forEach(function(b) {
    b.addEventListener('click', function() { act(API.answerOffer(t._id, b.dataset.accept, true)); });
  });
  box.querySelectorAll('[data-decline]').forEach(function(b) {
    b.addEventListener('click', function() { act(API.answerOffer(t._id, b.dataset.decline, false)); });
  });
  box.querySelectorAll('[data-pay]').forEach(function(b) {
    b.addEventListener('click', function() { act(API.choosePayment(t._id, b.dataset.pay)); });
  });

  var pickupForm = $('#pickupForm');
  if (pickupForm) {
    pickupForm.addEventListener('submit', function(e) {
      e.preventDefault();
      changingPickup = null;
      act(API.proposePickup(t._id, { date: this.date.value, time: this.time.value, place: this.place.value }));
    });
  }
  var confirmBtn = box.querySelector('[data-pickup-confirm]');
  if (confirmBtn) confirmBtn.addEventListener('click', function() { act(API.confirmPickup(t._id)); });
  var changeBtn = box.querySelector('[data-pickup-change]');
  if (changeBtn) {
    changeBtn.addEventListener('click', function() {
      changingPickup = String(t._id);
      drawThread(t);
      $('#pickupDate').focus();
    });
  }
  var rateForm = $('#rateForm');
  if (rateForm) {
    rateForm.addEventListener('submit', function(e) {
      e.preventDefault();
      act(API.rate(t._id, Number(this.rating.value), this.note.value));
    });
  }
}

// Show the visitor's own move at once, then the other person's answer after a
// short "typing" pause, so the reply reads as a reply.
var revealTimer;
function revealReply(before, next) {
  // A move made during the pause replaces the answer still waiting to be shown.
  clearTimeout(revealTimer);
  var mineUntil = before.messages.length;
  while (mineUntil < next.messages.length && next.messages[mineUntil].mine) mineUntil++;
  if (mineUntil === next.messages.length) { drawThread(next); focusComposer(); return; }

  var mineNew = next.messages.slice(before.messages.length, mineUntil);
  var shown = next.messages.slice(0, mineUntil).map(function(m, i) {
    // Until the answer arrives, the visitor's new offer is still waiting.
    return i >= before.messages.length && m.kind === 'offer' ? Object.assign({}, m, { status: 'pending' }) : m;
  });
  // A price the visitor accepted, or a way to pay they picked, shows at once; one the other person settled waits for the answer.
  var iAgreed = mineNew.some(function(m) { return m.kind === 'event' && m.event === 'accepted'; });
  var iPaid = mineNew.some(function(m) { return m.kind === 'payment'; });
  var iProposed = mineNew.some(function(m) { return m.kind === 'pickup' && m.event === 'proposed'; });
  var iConfirmed = mineNew.some(function(m) { return m.kind === 'pickup' && m.event === 'confirmed'; });
  var iRated = mineNew.some(function(m) { return m.kind === 'review'; });
  drawThread(Object.assign({}, next, {
    agreedPrice: iAgreed ? next.agreedPrice : before.agreedPrice,
    agreedAt: iAgreed ? next.agreedAt : before.agreedAt,
    paymentMethod: iPaid ? next.paymentMethod : before.paymentMethod,
    // A pickup the visitor proposed waits, on the receipt, for the answer.
    pickup: iProposed ? Object.assign({}, next.pickup, { status: 'proposed', mine: true })
      : iConfirmed ? next.pickup : before.pickup,
    myReview: iRated ? next.myReview : before.myReview,
    theirReview: before.theirReview,
    messages: shown,
  }), true);
  focusComposer();
  revealTimer = setTimeout(function() { drawThread(next); focusComposer(); }, prefersReducedMotion() ? 400 : 1200);
}

function focusComposer() {
  var body = $('#composerBody');
  if (body) body.focus({ preventScroll: true });
}

// =====================
//   SELLER PAGES
// =====================

function monthYear(at) {
  return new Date(at).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

function reviewHtml(r) {
  var who = r.authorUsername
    ? '<a href="' + sellerHref(r.authorUsername) + '">' + escapeHtml(r.authorName) + '</a>'
    : escapeHtml(r.authorName);
  return '<li class="review paper"><div class="review-sheet folded">' +
    '<div class="review-top">' + starsHtml(r.rating, r.rating + ' out of 5 stars') +
      '<time datetime="' + escapeHtml(r.createdAt) + '">' + escapeHtml(monthYear(r.createdAt)) + '</time></div>' +
    (r.note ? '<p class="review-note">' + escapeHtml(r.note) + '</p>' : '') +
    '<p class="review-who">' + who + (r.role === 'seller' ? ' sold them ' : ' bought ') + escapeHtml(r.listingTitle) + '</p>' +
  '</div></li>';
}

function sellerPage(params) {
  var username = decodeURIComponent(params.username);
  render(
    '<div class="page">' + navbar() +
      '<div class="container seller-page" id="sellerContent" aria-busy="true">' + skeletonProfile() + '</div>' +
    '</div>',
    async function() {
      var box = $('#sellerContent');
      try {
        var p = await API.getUser(username);
        setTitle(p.name);
        box.innerHTML =
          '<header class="seller-header">' +
            '<span class="seller-avatar folded" aria-hidden="true">' + escapeHtml(p.name.charAt(0).toUpperCase()) + '</span>' +
            '<div class="seller-who">' +
              '<h1>' + escapeHtml(p.name) + '</h1>' +
              '<p class="seller-rating-line">' + ratingLine(p.rating) + '</p>' +
              '<p class="seller-facts">' + (p.memberSince ? 'Member since ' + escapeHtml(monthYear(p.memberSince)) + ' &middot; ' : '') +
                plural(p.itemsSold, 'item') + ' sold</p>' +
            '</div>' +
            (p.own ? '<a href="#/profile" class="btn btn-outline btn-sm seller-own">Your account</a>' : '') +
          '</header>' +
          (p.own ? '<p class="seller-own-note">This is how other people see you. Your ratings come from the people you buy from and sell to.</p>' : '') +
          '<section class="seller-section" aria-labelledby="forSaleTitle">' +
            '<h2 id="forSaleTitle">For sale <span>(' + p.listings.length + ')</span></h2>' +
            (p.listings.length
              ? '<div class="listings-grid" id="sellerGrid">' + p.listings.map(listingCard).join('') + '</div>'
              : emptyState(p.own ? 'You have nothing for sale right now.' : escapeHtml(firstName(p.name)) + ' has nothing for sale right now.',
                  p.own ? '<a href="#/sell" class="btn btn-coral">Sell something</a>' : '')) +
          '</section>' +
          '<section class="seller-section" aria-labelledby="ratingsTitle">' +
            '<h2 id="ratingsTitle">Ratings <span>(' + p.rating.count + ')</span></h2>' +
            (p.reviews.length
              ? '<ul class="reviews">' + p.reviews.map(reviewHtml).join('') + '</ul>'
              : '<p class="seller-empty">No ratings yet. After a sale, the buyer and the seller rate each other.</p>') +
          '</section>';
        box.removeAttribute('aria-busy');
        var grid = $('#sellerGrid');
        if (grid) {
          bindSaveButtons(grid);
          knownLocation().then(function(loc) { if (loc && $('#sellerGrid')) showWalks(grid, p.listings, loc); });
        }
      } catch (err) {
        setTitle('Not found');
        box.innerHTML = emptyState('<strong class="empty-title">No one by that name</strong>There is no seller at this address.',
          '<a href="#/browse" class="btn btn-coral">Browse listings</a>');
        box.removeAttribute('aria-busy');
      }
    }
  );
}

function aboutPage() {
  function step(icon, title, text) {
    return '<div class="paper"><div class="how-step folded">' +
      '<div class="how-step-icon">' + icon + '</div>' +
      '<h2>' + title + '</h2><p>' + text + '</p>' +
    '</div></div>';
  }
  render(
    '<div class="page">' + navbar('about') +
      '<section class="about-page"><div class="container">' +
        '<div class="about-intro">' +
          '<img class="about-cat" src="/images/atticus-cat-live.svg" alt="Atticus, a black cat folded from paper" width="160" height="200">' +
          '<div>' +
            '<h1>About Atticus</h1>' +
            '<p class="lead">Atticus is a marketplace for your neighborhood. Find things for sale a short walk away, ' +
              'message the seller, agree on a price, and meet in public to swap.</p>' +
          '</div>' +
        '</div>' +
        '<div class="how-steps">' +
          step('<svg width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.2 7-11.5a7 7 0 0 0-14 0C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
            'Find it nearby', 'Browse on a map, or search, and see how far a walk each thing is.') +
          step('<svg width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>',
            'Make an offer', 'Name your price. The seller can say yes, pass, or meet you in the middle, and the deal is written on a receipt you both see.') +
          step('<svg width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>',
            'Meet in public', 'Pick it up in person, and pay when it is in your hands.') +
        '</div>' +
        '<p class="about-demo">Atticus is a demo built by Alex Tong. ' +
          'Every other account is a sample that answers by itself, no money moves, and a new account is deleted after a day.</p>' +
        '<p class="about-cta"><a href="#/browse" class="btn btn-coral">Browse listings</a></p>' +
      '</div></section>' +
    '</div>'
  );
}

function notFoundPage() {
  render(
    '<div class="page">' + navbar('') +
      '<section class="about-page"><div class="container">' +
        emptyState('<strong class="empty-title">Page not found</strong>There is nothing at this address. Atticus looked everywhere.',
          '<a href="/#/browse" class="btn btn-coral">Browse listings</a>') +
      '</div></section>' +
    '</div>'
  );
}

// =====================
//       INIT
// =====================
var router = new Router();
router
  .on('/', homePage)
  .on('/login', loginPage, 'Log in')
  .on('/signup', signupPage, 'Sign up')
  .on('/browse', browsePage, 'Browse')
  .on('/search', searchPage, 'Search')
  .on('/listing/:id', listingDetailPage, 'Listing')
  .on('/sell', sellPage, 'Sell')
  .on('/edit/:id', editPage, 'Edit listing')
  .on('/feature/:id', featurePage, 'Feature your listing')
  .on('/messages', messagesPage, 'Messages')
  .on('/messages/:id', threadPage, 'Conversation')
  .on('/profile', profilePage, 'Account')
  .on('/about', aboutPage, 'About')
  .on('/u/:username', sellerPage, 'Seller');

(async function init() {
  try { state.user = await API.me(); } catch (e) { /* not logged in */ }
  router.resolve();
})();

// Rhino home link: a mouse moving onto it starts the graze <animate> in its path.
// Touch and reduced motion get the colour change only.
document.addEventListener('pointerover', function (event) {
  var link = event.target.closest && event.target.closest('.rhino-link');
  if (!link || event.pointerType !== 'mouse' || link.contains(event.relatedTarget)) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var graze = link.querySelector('animate');
  var now = Date.now();
  if (!graze || !graze.beginElement || now - (link.grazedAt || 0) < 1600) return;
  link.grazedAt = now;
  graze.beginElement();
});
