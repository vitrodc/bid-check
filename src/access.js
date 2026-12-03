/* Cloudflare Access token verification.

   Access sits in front of the Worker and adds a signed JWT to every request it lets
   through (Cf-Access-Jwt-Assertion). This module checks that token against the team's
   published keys, the issuer, the application audience (AUD) tag and its lifetime, and
   returns the signed-in email. Nothing else in the Worker trusts an email header.

   Fails closed: with no team domain or AUD configured, every request is refused. */

const KEY_TTL = 60 * 60 * 1000; // refresh signing keys hourly
const SKEW = 60; // seconds of clock tolerance
let cache = { team: "", at: 0, keys: new Map() };

export function teamHost(v) {
  return String(v || "").trim().replace(/^https?:\/\//i, "").replace(/\/+$/, "").toLowerCase();
}

function b64urlBytes(s) {
  const b = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}
const b64urlJson = (s) => JSON.parse(new TextDecoder().decode(b64urlBytes(s)));

async function loadKeys(team, fetcher) {
  const r = await fetcher(`https://${team}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error(`certs ${r.status}`);
  const j = await r.json();
  const keys = new Map();
  for (const k of j.keys || []) {
    if (k.kty !== "RSA" || !k.kid) continue;
    const key = await crypto.subtle.importKey(
      "jwk",
      { kty: "RSA", n: k.n, e: k.e, alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    keys.set(k.kid, key);
  }
  cache = { team, at: Date.now(), keys };
}

async function keyFor(team, kid, fetcher) {
  if (cache.team !== team || Date.now() - cache.at > KEY_TTL) await loadKeys(team, fetcher);
  if (!cache.keys.has(kid) && Date.now() - cache.at > 30_000) await loadKeys(team, fetcher); // rotation
  return cache.keys.get(kid);
}

export function tokenFrom(req) {
  const h = req.headers.get("cf-access-jwt-assertion");
  if (h) return h;
  const m = (req.headers.get("cookie") || "").match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  return m ? m[1] : "";
}

/* Returns { email } or { error, status }. `fetcher` is injectable for tests. */
export async function verifyAccess(req, env, fetcher = fetch, now = Date.now()) {
  const team = teamHost(env.ACCESS_TEAM_DOMAIN);
  const aud = String(env.ACCESS_AUD || "").trim();
  if (!team || !aud) return { error: "not-configured", status: 503 };

  const token = tokenFrom(req);
  if (!token) return { error: "no-token", status: 401 };
  const parts = token.split(".");
  if (parts.length !== 3) return { error: "malformed", status: 401 };

  let header, payload;
  try {
    header = b64urlJson(parts[0]);
    payload = b64urlJson(parts[1]);
  } catch {
    return { error: "malformed", status: 401 };
  }
  if (header.alg !== "RS256" || !header.kid) return { error: "bad-alg", status: 401 };

  let key;
  try {
    key = await keyFor(team, header.kid, fetcher);
  } catch {
    return { error: "keys-unavailable", status: 503 };
  }
  if (!key) return { error: "unknown-key", status: 401 };

  const ok = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    b64urlBytes(parts[2]),
    new TextEncoder().encode(parts[0] + "." + parts[1]),
  );
  if (!ok) return { error: "bad-signature", status: 401 };

  const t = Math.floor(now / 1000);
  if (payload.iss !== `https://${team}`) return { error: "bad-issuer", status: 401 };
  const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!auds.includes(aud)) return { error: "bad-audience", status: 401 };
  if (typeof payload.exp !== "number" || payload.exp + SKEW < t) return { error: "expired", status: 401 };
  if (typeof payload.nbf === "number" && payload.nbf - SKEW > t) return { error: "not-yet-valid", status: 401 };

  const email = String(payload.email || "").trim().toLowerCase();
  if (!email) return { error: "no-email", status: 403 }; // service tokens carry no email
  return { email };
}

/* Local development only: `wrangler dev` with DEV_USER_EMAIL in .dev.vars, and only for
   requests addressed to localhost, so a stray variable in production cannot open the app. */
export function devIdentity(req, env) {
  const host = new URL(req.url).hostname;
  if (!env.DEV_USER_EMAIL || !(host === "localhost" || host === "127.0.0.1")) return null;
  return { email: String(env.DEV_USER_EMAIL).toLowerCase() };
}

export function _resetKeyCache() {
  cache = { team: "", at: 0, keys: new Map() };
}
