import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { verifyAccess, devIdentity, _resetKeyCache, teamHost } from "../src/access.js";

const TEAM = "vitro.cloudflareaccess.com";
const AUD = "aud-123";
const env = { ACCESS_TEAM_DOMAIN: "https://" + TEAM + "/", ACCESS_AUD: AUD };

const { privateKey, publicKey } = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"],
);
const jwk = { ...(await crypto.subtle.exportKey("jwk", publicKey)), kid: "k1" };
const other = await crypto.subtle.generateKey(
  { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
  true,
  ["sign", "verify"],
);

let fetches = 0;
const fetcher = async (url) => {
  fetches++;
  assert.equal(url, `https://${TEAM}/cdn-cgi/access/certs`);
  return new Response(JSON.stringify({ keys: [jwk] }));
};

const b64 = (o) => Buffer.from(typeof o === "string" ? o : JSON.stringify(o)).toString("base64url");
async function sign(payload, { kid = "k1", key = privateKey, alg = "RS256" } = {}) {
  const head = b64({ alg, kid, typ: "JWT" }) + "." + b64(payload);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(head));
  return head + "." + Buffer.from(sig).toString("base64url");
}
const now = Date.now();
const t = Math.floor(now / 1000);
const good = { iss: `https://${TEAM}`, aud: [AUD], email: "A.Person@vitrodc.com", exp: t + 600, iat: t, nbf: t - 5 };
const req = (token, viaCookie = false) =>
  new Request("https://bid-check.example.workers.dev/", {
    headers: viaCookie ? { cookie: `x=1; CF_Authorization=${token}` } : { "cf-access-jwt-assertion": token },
  });

beforeEach(() => { _resetKeyCache(); fetches = 0; });

test("accepts a valid token and lower-cases the email", async () => {
  assert.deepEqual(await verifyAccess(req(await sign(good)), env, fetcher, now), { email: "a.person@vitrodc.com" });
});
test("accepts the token from the CF_Authorization cookie", async () => {
  assert.equal((await verifyAccess(req(await sign(good), true), env, fetcher, now)).email, "a.person@vitrodc.com");
});
test("caches signing keys", async () => {
  await verifyAccess(req(await sign(good)), env, fetcher, now);
  await verifyAccess(req(await sign(good)), env, fetcher, now);
  assert.equal(fetches, 1);
});
test("fails closed when not configured", async () => {
  assert.equal((await verifyAccess(req(await sign(good)), { ACCESS_AUD: AUD }, fetcher, now)).error, "not-configured");
  assert.equal((await verifyAccess(req(await sign(good)), { ACCESS_TEAM_DOMAIN: TEAM }, fetcher, now)).error, "not-configured");
});
test("rejects missing, malformed and forged tokens", async () => {
  assert.equal((await verifyAccess(new Request("https://x/"), env, fetcher, now)).error, "no-token");
  assert.equal((await verifyAccess(req("abc"), env, fetcher, now)).error, "malformed");
  assert.equal((await verifyAccess(req(await sign(good, { key: other.privateKey })), env, fetcher, now)).error, "bad-signature");
  assert.equal((await verifyAccess(req(await sign(good, { kid: "nope" })), env, fetcher, now)).error, "unknown-key");
  assert.equal((await verifyAccess(req(await sign(good, { alg: "HS256" })), env, fetcher, now)).error, "bad-alg");
  const [h, p] = (await sign(good)).split(".");
  const tampered = h + "." + b64({ ...good, email: "boss@vitrodc.com" }) + "." + (await sign(good)).split(".")[2];
  assert.equal((await verifyAccess(req(tampered), env, fetcher, now)).error, "bad-signature");
  void p;
});
test("checks issuer, audience, lifetime and email", async () => {
  assert.equal((await verifyAccess(req(await sign({ ...good, iss: "https://evil.cloudflareaccess.com" })), env, fetcher, now)).error, "bad-issuer");
  assert.equal((await verifyAccess(req(await sign({ ...good, aud: ["other"] })), env, fetcher, now)).error, "bad-audience");
  assert.equal((await verifyAccess(req(await sign({ ...good, exp: t - 120 })), env, fetcher, now)).error, "expired");
  assert.equal((await verifyAccess(req(await sign({ ...good, nbf: t + 600 })), env, fetcher, now)).error, "not-yet-valid");
  assert.equal((await verifyAccess(req(await sign({ ...good, email: undefined })), env, fetcher, now)).error, "no-email");
  assert.equal((await verifyAccess(req(await sign({ ...good, aud: AUD })), env, fetcher, now)).email, "a.person@vitrodc.com");
});
test("dev identity only on localhost", () => {
  const e = { DEV_USER_EMAIL: "Dev@vitrodc.com" };
  assert.deepEqual(devIdentity(new Request("http://localhost:8787/"), e), { email: "dev@vitrodc.com" });
  assert.equal(devIdentity(new Request("https://bid-check.x.workers.dev/"), e), null);
  assert.equal(devIdentity(new Request("http://localhost:8787/"), {}), null);
});
test("teamHost normalises", () => {
  assert.equal(teamHost(" https://Vitro.cloudflareaccess.com/ "), "vitro.cloudflareaccess.com");
});
