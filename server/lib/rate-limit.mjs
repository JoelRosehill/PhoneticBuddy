/**
 * A fixed-window request limiter keyed by client IP. The site is public and
 * every turn spends DeepSeek credit, so the routes that call the model are
 * capped per client. In memory on purpose: one process, no shared store.
 */
const LOOPBACK = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

export function rateLimit({ windowMs = 60_000, max = 40 } = {}) {
  const hits = new Map();

  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits) if (now >= entry.reset) hits.delete(key);
  }, windowMs);
  sweep.unref();

  return function limiter(req, res, next) {
    const key = req.ip || "unknown";
    // Local scripts (eval, merge-check) hit the port directly and run fast.
    // Proxied players never look like loopback: trust proxy resolves their IP.
    if (max <= 0 || LOOPBACK.has(key)) return next();

    const now = Date.now();
    let entry = hits.get(key);
    if (!entry || now >= entry.reset) {
      entry = { count: 0, reset: now + windowMs };
      hits.set(key, entry);
    }
    entry.count += 1;

    if (entry.count > max) {
      const retry = Math.ceil((entry.reset - now) / 1000);
      res.setHeader("Retry-After", String(retry));
      return res
        .status(429)
        .json({ error: "too many transmissions, wait and try again", retryAfter: retry });
    }
    next();
  };
}
