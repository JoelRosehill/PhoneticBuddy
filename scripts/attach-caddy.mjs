/**
 * Attaches PhoneticBuddy to the existing Caddy instance through its admin API.
 * Idempotent: safe to run after a Caddy restart, which drops runtime config.
 *
 *   node scripts/attach-caddy.mjs
 *
 * Uses node:http rather than fetch: Node's fetch adds an Origin header, which
 * Caddy's admin endpoint treats as a cross-origin request and rejects with 403.
 */
import http from "node:http";

const ADMIN = "http://localhost:2019";
const HOST = process.env.PUBLIC_HOST || "phonetic.84-15-193-24.sslip.io";
const UPSTREAM = `127.0.0.1:${process.env.PORT || 4321}`;

const route = {
  match: [{ host: [HOST] }],
  handle: [
    {
      handler: "headers",
      response: { set: { "Strict-Transport-Security": ["max-age=31536000"] } },
    },
    { handler: "encode", encodings: { gzip: {} } },
    {
      handler: "reverse_proxy",
      flush_interval: -1,
      upstreams: [{ dial: UPSTREAM }],
    },
  ],
  terminal: true,
};

function request(method, path, body) {
  return new Promise((resolve, reject) => {
    const url = new URL(ADMIN + path);
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method,
        headers: payload
          ? { "Content-Type": "application/json", "Content-Length": payload.length }
          : {},
      },
      (res) => {
        let text = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => (text += chunk));
        res.on("end", () => {
          if (res.statusCode >= 200 && res.statusCode < 300) resolve(text);
          else
            reject(
              new Error(`${method} ${path} -> ${res.statusCode} ${text.slice(0, 200)}`),
            );
        });
      },
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

const get = async (p) => JSON.parse(await request("GET", p));

let config;
try {
  config = await get("/config/");
} catch (err) {
  console.error(`could not read Caddy config: ${err.message}`);
  process.exit(1);
}

const servers = config?.apps?.http?.servers || {};

const existing = Object.entries(servers).find(([, srv]) =>
  (srv.routes || []).some((r) =>
    (r.match || []).some((m) => (m.host || []).includes(HOST)),
  ),
);

if (existing) {
  console.log(`already attached: ${HOST} -> ${UPSTREAM} (server ${existing[0]})`);
  process.exit(0);
}

// Append to the server that terminates TLS, not the http->https redirect one.
const target = Object.entries(servers).find(([, srv]) =>
  (srv.listen || []).some((l) => l === ":443"),
);
if (!target) {
  console.error("no :443 server found in Caddy config");
  process.exit(1);
}

try {
  await request("POST", `/config/apps/http/servers/${target[0]}/routes/`, route);
  console.log(`attached: ${HOST} -> ${UPSTREAM} (server ${target[0]})`);
} catch (err) {
  console.error(`attach failed: ${err.message}`);
  process.exit(1);
}
