// How often one address may call a route: at most `max` times per `windowMs`,
// then 429 until the window ends. Counts live in memory: on Vercel each running
// copy of the app keeps its own, so with several copies the limit is looser.
// They reset when a copy restarts.
//
// The address is req.ip, which comes from X-Forwarded-For because server.js
// trusts one proxy hop (the host's).
function rateLimit({ windowMs, max, message }) {
  const hits = new Map(); // address -> { count, resetAt }

  return (req, res, next) => {
    const now = Date.now();
    // Forget finished windows now and then, so the map cannot grow for ever.
    if (hits.size > 10000) {
      for (const [address, hit] of hits) if (hit.resetAt <= now) hits.delete(address);
    }

    let hit = hits.get(req.ip);
    if (!hit || hit.resetAt <= now) {
      hit = { count: 0, resetAt: now + windowMs };
      hits.set(req.ip, hit);
    }
    hit.count += 1;
    if (hit.count > max) {
      res.set('Retry-After', String(Math.ceil((hit.resetAt - now) / 1000)));
      return res.status(429).json({ error: message });
    }
    next();
  };
}

module.exports = { rateLimit };
