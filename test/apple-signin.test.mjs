/**
 * Integration test for the half of Sign in with Apple a simulator cannot reach:
 * everything after Apple's signature checks out.
 *
 * A real identity token cannot be forged, so this stands up a local JWKS, mints
 * tokens with Apple-shaped claims, and points the verifier at it. Audience,
 * issuer, expiry, subject and signature handling are then the real code path.
 */
import http from "node:http";
import crypto from "node:crypto";

const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const KID = "test-key-1";
const jwk = { ...publicKey.export({ format: "jwk" }), kid: KID, alg: "RS256", use: "sig" };

const jwks = http.createServer((_, res) => {
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ keys: [jwk] }));
});
await new Promise((r) => jwks.listen(0, "127.0.0.1", r));
const jwksUrl = `http://127.0.0.1:${jwks.address().port}/keys`;

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
function mint(claims) {
  const h = b64({ alg: "RS256", kid: KID, typ: "JWT" });
  const p = b64(claims);
  const sig = crypto.sign("sha256", Buffer.from(`${h}.${p}`), privateKey).toString("base64url");
  return `${h}.${p}.${sig}`;
}

process.env.APPLE_BUNDLE_ID = "com.example.cuentascabales";
const { verifyIdentityToken, PROVIDERS } = await import("../lib/auth.js");
PROVIDERS.apple.jwksUrl = jwksUrl;

const now = Math.floor(Date.now() / 1000);
const good = {
  iss: "https://appleid.apple.com",
  aud: "com.example.cuentascabales",
  sub: "001234.abcdef0123456789.1234",
  email: "tester@privaterelay.appleid.com",
  email_verified: "true",
  iat: now, exp: now + 600,
};

let pass = 0, fail = 0;
const t = (label, ok, detail = "") => {
  console.log((ok ? "PASS  " : "FAIL  ") + label + (ok ? "" : "   " + detail));
  ok ? pass++ : fail++;
};

const v = await verifyIdentityToken(mint(good), PROVIDERS.apple);
t("accepts a valid token", !!v.claims, "reason=" + v.reason);
t("keeps the subject", v.claims?.sub === good.sub);

for (const [label, claims, want] of [
  ["a token for another app", { ...good, aud: "com.other.app" }, "audience"],
  ["another issuer",    { ...good, iss: "https://evil.example" }, "issuer"],
  ["an expired token",             { ...good, exp: now - 3600 }, "expired"],
  ["a missing subject",          { ...good, sub: "" }, "subject"],
]) {
  const r = await verifyIdentityToken(mint(claims), PROVIDERS.apple);
  t("refuses " + label, !r.claims && r.reason === want, "got=" + r.reason);
}

const parts = mint(good).split(".");
parts[1] = b64({ ...good, sub: "another-user" });
const r2 = await verifyIdentityToken(parts.join("."), PROVIDERS.apple);
t("refuses a tampered token", !r2.claims && r2.reason === "signature", "got=" + r2.reason);

// A provider with no configured audience (Google without GOOGLE_CLIENT_ID) must
// refuse even a correctly signed token, or any other app's token would work.
const r3 = await verifyIdentityToken(mint(good), { ...PROVIDERS.apple, audience: () => "" });
t("refuses everything when no audience is configured", !r3.claims && r3.reason === "audience", "got=" + r3.reason);

jwks.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
