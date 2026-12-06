/**
 * Accounts — optional identity on top of the guest session.
 *
 * The app works forever without signing in: a cookie session holds your name
 * and the trips you have opened on this device. An account adds exactly one
 * thing on top — the same person, recognised across devices. So signing in is
 * additive by construction: it binds the session you already have to a user
 * record, and never rewrites the session's name or its trips list.
 *
 * Tokens are verified here rather than taken on trust. Apple and Google both
 * publish their signing keys as a JWKS, and Node can verify against a JWK
 * directly, so this needs no library — which matters, because a JWT library is
 * exactly the kind of dependency you cannot audit at a glance.
 */
import express from "express";
import crypto from "crypto";
import { store } from "./store.js";

const USER_KIND = "user";

// A person signs in on a phone, a tablet, a laptop. Twenty is far past any real
// device count and keeps /history from fanning out into an unbounded read.
const MAX_SESSIONS = 20;

// One message for every verification failure. Which check failed (bad
// signature, wrong audience, expired) is useful to us in the log and useful to
// an attacker in the response, so it only goes in the log.
const BAD_TOKEN = "That sign-in didn't check out — try again.";

// An identity token is ~1KB. Anything past this is not a token and is not worth
// base64-decoding to find out.
const MAX_TOKEN_CHARS = 8192;

export const PROVIDERS = {
  apple: {
    jwksUrl: "https://appleid.apple.com/auth/keys",
    issuers: ["https://appleid.apple.com"],
    // The bundle id is the audience Apple stamps into the token. Defaulted so a
    // dev build works out of the box; override once the real id differs.
    audience: () => process.env.APPLE_BUNDLE_ID || "com.example.cuentascabales",
  },
  google: {
    jwksUrl: "https://www.googleapis.com/oauth2/v3/certs",
    // Google has issued both spellings for years and still does.
    issuers: ["accounts.google.com", "https://accounts.google.com"],
    // Unset means Google sign-in is off: without an audience to compare, a
    // token minted for a different app would pass.
    audience: () => process.env.GOOGLE_CLIENT_ID || "",
  },
};

// ---------- JWKS ----------
// Apple and Google rotate signing keys on the order of months and serve the
// same handful of keys to everyone. Fetching per sign-in would put a
// third-party round trip (and their rate limit) on the critical path of the
// slowest moment in the app. An hour of cache costs nothing but staleness, and
// staleness is handled below.
const JWKS_TTL_MS = 60 * 60 * 1000;
// Floor between forced refetches, so a flood of tokens naming a key that does
// not exist can't be turned into a flood of requests at Apple.
const JWKS_MIN_REFRESH_MS = 60 * 1000;

const jwksCache = new Map(); // url -> { keys, at, pending }

async function fetchJwks(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`JWKS ${res.status}`);
  const body = await res.json();
  const keys = Array.isArray(body?.keys) ? body.keys : [];
  if (!keys.length) throw new Error("JWKS empty");
  return keys;
}

async function refreshJwks(url, entry) {
  try {
    const keys = await fetchJwks(url);
    jwksCache.set(url, { keys, at: Date.now(), pending: null });
    return keys;
  } catch (err) {
    jwksCache.set(url, { keys: entry?.keys || [], at: entry?.at || 0, pending: null });
    // Apple being briefly unreachable should not sign everyone out. Their keys
    // stay valid for months, so a stale set is still a correct answer.
    if (entry?.keys?.length) return entry.keys;
    throw err;
  }
}

async function jwksKeys(url) {
  const entry = jwksCache.get(url);
  if (entry && Date.now() - entry.at < JWKS_TTL_MS) return entry.keys;
  // One in-flight fetch per URL: a burst of sign-ins after a cold start should
  // ask Apple once, not once per request.
  if (entry?.pending) return entry.pending;
  const pending = refreshJwks(url, entry);
  jwksCache.set(url, { keys: entry?.keys || [], at: entry?.at || 0, pending });
  return pending;
}

// RS256 and ES256 are the only algorithms either provider signs with, and both
// are asymmetric. Binding the algorithm to the key type is what closes the
// classic JWT forgery: a token that renames itself to `none`, or to HMAC signed
// with the public key everyone can read, finds no matching key type here.
const KEY_TYPE = { RS256: "RSA", ES256: "EC" };

async function publicKeyFor(url, kid, alg) {
  const wanted = KEY_TYPE[alg];
  if (!wanted || !kid) return null;

  let keys = await jwksKeys(url);
  let jwk = keys.find((k) => k.kid === kid);
  if (!jwk) {
    // An unknown kid almost always means they rotated inside our TTL. Refetch
    // once instead of rejecting every sign-in until the cache ages out.
    const entry = jwksCache.get(url);
    if (!entry || Date.now() - entry.at > JWKS_MIN_REFRESH_MS) {
      keys = await refreshJwks(url, entry);
      jwk = keys.find((k) => k.kid === kid);
    }
  }
  if (!jwk || jwk.kty !== wanted) return null;
  if (jwk.alg && jwk.alg !== alg) return null;

  try {
    return crypto.createPublicKey({ key: jwk, format: "jwk" });
  } catch {
    return null;
  }
}

// ---------- token verification ----------
function decodeSegment(part) {
  return JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
}

/**
 * Verify a provider identity token and return its claims.
 *
 * Returns `{ claims }` on success, `{ reason }` on failure — the reason is a
 * short code for the log and never reaches the caller of the API.
 */
export async function verifyIdentityToken(raw, spec) {
  const token = typeof raw === "string" ? raw : "";
  if (!token || token.length > MAX_TOKEN_CHARS) return { reason: "shape" };

  const parts = token.split(".");
  if (parts.length !== 3) return { reason: "shape" };

  let header, claims, signature;
  try {
    header = decodeSegment(parts[0]);
    claims = decodeSegment(parts[1]);
    signature = Buffer.from(parts[2], "base64url");
  } catch {
    return { reason: "undecodable" };
  }
  if (!signature.length) return { reason: "unsigned" };

  const key = await publicKeyFor(spec.jwksUrl, header?.kid, header?.alg);
  if (!key) return { reason: "no-key" };

  // dsaEncoding matters only for ES256, where the JOSE signature is the raw
  // r‖s pair rather than the DER form Node defaults to. It is ignored for RSA.
  const ok = crypto.verify(
    "sha256",
    Buffer.from(`${parts[0]}.${parts[1]}`),
    { key, dsaEncoding: "ieee-p1363" },
    signature
  );
  if (!ok) return { reason: "signature" };

  if (!spec.issuers.includes(String(claims.iss || ""))) return { reason: "issuer" };

  const audience = spec.audience();
  const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audience || !auds.includes(audience)) return { reason: "audience" };

  // 60s of slack: a phone with a slightly fast clock is a support ticket, not
  // an attack, and the token is minted seconds before it arrives.
  const now = Date.now() / 1000;
  if (!Number.isFinite(claims.exp) || claims.exp + 60 < now) return { reason: "expired" };

  const sub = String(claims.sub || "");
  if (!sub || sub.length > 256) return { reason: "subject" };

  return { claims };
}

// ---------- user records ----------
/**
 * The id is derived from provider + subject, so finding an existing account is
 * a single read with no lookup index to keep consistent.
 *
 * Google subjects are digits; Apple's carry dots. Stripping the dots alone
 * would let two different Apple users land on one id — one account, two
 * people's money — so anything that had to be sanitised also carries a digest
 * of the original, which keeps the mapping one-to-one.
 */
function userIdFor(provider, sub) {
  const clean = sub.replace(/[^A-Za-z0-9_-]/g, "");
  const suffix = clean === sub ? "" : `-${crypto.createHash("sha256").update(sub).digest("hex").slice(0, 10)}`;
  return `${provider}_${clean}${suffix}`;
}

/** Trim a name the same way /api/me does, so both paths store the same thing. */
const cleanName = (v) => String(v || "").trim().slice(0, 24);

/**
 * An email address is only recorded when the provider says it verified it.
 * "email" on its own is a claim about somebody else's inbox, and this one is
 * headed for a settle-up screen next to bank details.
 */
function verifiedEmail(claims) {
  const flag = claims.email_verified;
  const verified = flag === true || flag === "true";
  return verified && typeof claims.email === "string" ? claims.email.slice(0, 160) : "";
}

async function findOrCreateUser(provider, claims) {
  const sub = String(claims.sub);
  const id = userIdFor(provider, sub);
  const now = Date.now();

  const existing = await store.getDoc(USER_KIND, id);
  const user = existing || {
    id,
    provider,
    sub,
    email: "",
    name: "",
    createdAt: now,
    lastSeenAt: now,
    bankDetails: null,
  };

  // Only the token's own claims are allowed to set these — never a field the
  // client sent alongside it.
  const email = verifiedEmail(claims);
  if (email) user.email = email;
  // Apple omits the name from the token entirely; Google includes it. Either
  // way it only fills a blank, so a name someone typed themselves wins.
  if (!user.name && typeof claims.name === "string") user.name = cleanName(claims.name);
  user.lastSeenAt = now;

  return user;
}

/**
 * Attach the device's session to the account. Nothing here is destructive:
 *
 *  • The session keeps its name and its `trips` list untouched. Those were
 *    earned as a guest and signing in is not a reason to lose them.
 *  • A guest name is copied up to a nameless account, and an account name is
 *    copied down to a nameless session — the same "adopt the name already in
 *    play" rule the host-assign flow uses. Neither overwrites the other.
 *  • The session id is recorded on the user, most recent first, because trips
 *    are remembered per device: the account's history is the union of the
 *    sessions it has signed in on.
 */
async function bindSession(req, user) {
  const sessionName = cleanName(req.session.name);
  if (sessionName && !user.name) user.name = sessionName;
  else if (user.name && !sessionName) req.session.name = user.name;

  req.session.userId = user.id;
  req.session.signedInAt = Date.now();
  await store.saveSession(req.sid, req.session);

  user.sessions = [req.sid, ...(user.sessions || []).filter((s) => s !== req.sid)].slice(0, MAX_SESSIONS);
  await store.saveDoc(USER_KIND, user.id, user);
}

/** What the client is allowed to see. `sub`, `sessions` and bank details stay here. */
const publicUser = (user) => ({
  id: user.id,
  provider: user.provider,
  name: user.name || "",
  email: user.email || "",
});

/** The signed-in user for this request, or null. */
export async function currentUser(req) {
  const id = req?.session?.userId;
  if (!id) return null;
  return (await store.getDoc(USER_KIND, id)) || null;
}

// ---------- routes ----------
export const auth = express.Router();

/**
 * Express 4 does not catch rejections from async handlers: a throw inside one
 * leaves the request hanging open forever rather than erroring. Every route
 * below is async and does I/O, so each one goes through here.
 */
const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

function signIn(provider, tokenField) {
  return wrap(async (req, res) => {
    const { claims, reason } = await verifyIdentityToken(req.body?.[tokenField], PROVIDERS[provider]);
    if (!claims) {
      // The reason, never the token — a rejected token is still a credential.
      console.warn(`${provider} sign-in rejected: ${reason}`);
      // The reason is a verification outcome (audience, expired, signature),
      // never any part of the token. Returning it costs nothing an attacker
      // could not already determine by trying, and it is the difference
      // between diagnosing a failed sign-in and guessing at one.
      return res.status(401).json({ error: BAD_TOKEN, reason });
    }
    const user = await findOrCreateUser(provider, claims);
    await bindSession(req, user);
    res.json({ user: publicUser(user) });
  });
}

auth.post("/apple", signIn("apple", "identityToken"));
auth.post("/google", signIn("google", "idToken"));

/**
 * Sign out unbinds the account from the device and stops there. The session,
 * its name and its trips all survive: they belonged to this phone before there
 * was an account, and a signed-out phone is a guest, not a stranger.
 *
 * The session id does come off the user's list, so trips joined after signing
 * out don't keep feeding an account nobody is signed in to. Signing back in on
 * this device puts it straight back.
 */
auth.post("/signout", wrap(async (req, res) => {
  const id = req.session.userId;
  if (id) {
    delete req.session.userId;
    delete req.session.signedInAt;
    await store.saveSession(req.sid, req.session);

    const user = await store.getDoc(USER_KIND, id);
    if (user && (user.sessions || []).includes(req.sid)) {
      user.sessions = user.sessions.filter((s) => s !== req.sid);
      await store.saveDoc(USER_KIND, id, user);
    }
  }
  res.json({ name: req.session.name || "", trips: req.session.trips || [] });
}));

/**
 * Everything this account has been part of, gathered from every device it has
 * signed in on. Trips are remembered on the session rather than the user, so
 * this is a union rather than a lookup — and the same trip seen on two phones
 * collapses to one row, keeping whichever sighting is newer.
 */
auth.get("/history", wrap(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "Sign in to see your history." });

  const sids = [req.sid, ...(user.sessions || []).filter((s) => s !== req.sid)].slice(0, MAX_SESSIONS);
  const sessions = await Promise.all(
    // One unreadable session must not take the whole history down with it.
    sids.map((sid) => Promise.resolve(store.getSession(sid)).catch(() => null))
  );

  const seen = new Map();
  for (const sess of sessions) {
    for (const trip of sess?.trips || []) {
      if (!trip?.id) continue;
      const prev = seen.get(trip.id);
      const at = Number(trip.at) || 0;
      if (!prev || at > prev.at) seen.set(trip.id, { id: trip.id, name: trip.name || "", at });
    }
  }

  res.json({ trips: [...seen.values()].sort((a, b) => b.at - a.at) });
}));

export default auth;

/**
 * Where to send this person their money back.
 *
 * A receive-only account number is not a payment credential — it is printed on
 * every invoice, and it can only ever *receive*. Storing it lets a settle-up row
 * say "send it here" instead of making two friends swap details over WhatsApp,
 * and it keeps the app entirely out of the money path: nothing here moves funds.
 *
 * PATCH with `null` to forget it. Never logged, never returned by /admin.
 */
auth.patch("/bank", wrap(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "Sign in first to save where you get paid back." });

  const body = req.body;
  // `{clear:true}` rather than a literal `null` body: express.json() runs in
  // strict mode and rejects a bare `null` before the route is reached, so the
  // only way to delete a saved account number used to fail with a parser error.
  if (body === null || body?.clear === true) {
    user.bankDetails = null;
  } else {
    const clean = (v, max) => String(v ?? "").trim().slice(0, max);
    const bank = clean(body?.bank, 60);
    const accountNumber = clean(body?.accountNumber, 40);
    const holderName = clean(body?.holderName, 60);
    // The holder's name travels with the number on purpose: an account number
    // alone is how money lands in the wrong person's account.
    if (!bank || !accountNumber || !holderName) {
      return res.status(400).json({ error: "Bank, account number and the account holder's name are all needed." });
    }
    const type = ["checking", "savings"].includes(body?.type) ? body.type : "checking";
    user.bankDetails = { bank, accountNumber, holderName, type, updatedAt: Date.now() };
  }

  await store.saveDoc(USER_KIND, user.id, user);
  res.json({ user: { id: user.id, provider: user.provider, name: user.name || "", email: user.email || "", bankDetails: user.bankDetails } });
}));

/**
 * Delete the account, in the app, without emailing anyone.
 *
 * Guideline 5.1.1(v): offering account creation obliges you to offer deletion
 * from inside the app. This removes the user record and unbinds the session —
 * deliberately WITHOUT touching tabs or trips, because those are shared
 * documents that other people are still using and settling against. Deleting
 * your account must not silently rewrite four other people's bill.
 */
auth.delete("/account", wrap(async (req, res) => {
  const user = await currentUser(req);
  if (!user) return res.status(401).json({ error: "You're not signed in." });

  // Drop any push devices bound to this account, or the phone keeps receiving
  // notifications for an account that no longer exists.
  try {
    const devices = await store.listDocs("device");
    await Promise.all(
      (devices || [])
        .filter((d) => d && d.userId === user.id)
        .map((d) => store.deleteDoc("device", d.token))
    );
  } catch { /* best effort — deletion of the account itself must still happen */ }

  await store.deleteDoc(USER_KIND, user.id);
  req.session.userId = null;
  await store.saveSession(req.sid, req.session);
  res.json({ deleted: true, name: req.session.name || "" });
}));
