/**
 * Push notifications — device registry + the APNs sender.
 *
 * Two rules shape everything here.
 *
 * First: a notification is never load-bearing. Somebody handing over cash at a
 * table is the real event; telling their friend's phone about it is a courtesy.
 * So nothing in this module is allowed to throw into a request path — every
 * send swallows its own failures and reports a count instead. A dead APNs, an
 * expired key, a malformed token: the payment is still recorded.
 *
 * Second: it has to be inert without configuration, the same way receipt OCR
 * falls back to demo mode when no key is set. Importing this file with no APNs
 * credentials configures nothing, opens nothing, and every send quietly
 * no-ops — so local dev and preview deploys behave normally.
 *
 * We speak the APNs HTTP/2 provider API directly with token-based auth rather
 * than pulling in a provider library. Vercel gives us a process that may vanish
 * between requests, so the usual "hold a long-lived connection" model that
 * those libraries are built around buys us nothing, and Node 22 already has
 * everything the protocol needs.
 */
import "./env.js";
import express from "express";
import crypto from "crypto";
import http2 from "http2";
import { store } from "./store.js";
import { lower, fromMinor, tripSummary } from "../public/split.js";
import { formatMoney } from "../public/currency.js";

const KEY_ID = process.env.APNS_KEY_ID || "";
const TEAM_ID = process.env.APNS_TEAM_ID || "";
// Vercel's env editor turns a pasted .p8 into a single line with literal "\n",
// which the crypto layer rejects as an unparseable key. Put the newlines back.
const KEY_PEM = (process.env.APNS_KEY || "").replace(/\\n/g, "\n").trim();
const TOPIC = process.env.APNS_BUNDLE_ID || "com.example.cuentascabales";
const SANDBOX = (process.env.APNS_ENV || "sandbox").toLowerCase() !== "production";
const HOST = SANDBOX ? "api.sandbox.push.apple.com" : "api.push.apple.com";

/** Whether we can actually deliver anything. Callers report it; /api/me exposes it. */
export const PUSH_ENABLED = Boolean(KEY_ID && TEAM_ID && KEY_PEM);

export const pushNote = () =>
  PUSH_ENABLED
    ? `Push: ENABLED via APNs (${SANDBOX ? "sandbox" : "production"}, ${TOPIC})`
    : "Push: OFF — set APNS_KEY_ID, APNS_TEAM_ID and APNS_KEY to enable";

// A device that stops checking in has either been wiped or had the app deleted;
// APNs will tell us eventually, but a TTL means an abandoned token clears itself
// even if we never try to send to it again.
const DEVICE_TTL_S = 180 * 24 * 60 * 60;

// APNs tokens are hex. Length has crept up over the years, so we bound it
// loosely rather than pinning the 64 characters today's devices happen to emit.
const TOKEN_RE = /^[a-fA-F0-9]{32,200}$/;

// ---------- provider token (ES256 JWT) ----------
// Apple asks providers to *reuse* one token rather than mint one per push, and
// enforces it: minting faster than once every 20 minutes earns
// TooManyProviderTokenUpdates, and a token older than an hour is rejected.
// Fifty minutes sits comfortably between the two. The cache hangs off
// globalThis because a warm serverless instance handles many requests and
// module state is the only thing that survives between them.
const JWT_TTL_MS = 50 * 60 * 1000;
const b64u = (input) => Buffer.from(input).toString("base64url");

function providerToken() {
  const cache = (globalThis.__cc_apns ||= { jwt: "", madeAt: 0, h2Only: false });
  const now = Date.now();
  if (cache.jwt && now - cache.madeAt < JWT_TTL_MS) return cache.jwt;

  const header = b64u(JSON.stringify({ alg: "ES256", kid: KEY_ID, typ: "JWT" }));
  const claims = b64u(JSON.stringify({ iss: TEAM_ID, iat: Math.floor(now / 1000) }));
  // JOSE wants the raw r||s pair; Node's default for EC keys is DER, which APNs
  // reads as a malformed signature.
  const sig = crypto.sign("sha256", Buffer.from(`${header}.${claims}`), {
    key: KEY_PEM,
    dsaEncoding: "ieee-p1363",
  });
  cache.jwt = `${header}.${claims}.${b64u(sig)}`;
  cache.madeAt = now;
  return cache.jwt;
}

/** Force the next send to mint a fresh JWT (Apple says ours has expired). */
function dropProviderToken() {
  const cache = (globalThis.__cc_apns ||= { jwt: "", madeAt: 0, h2Only: false });
  cache.jwt = "";
  cache.madeAt = 0;
}

// ---------- transport ----------
/**
 * APNs is HTTP/2-only. Node's global fetch negotiates h2 on some runtimes and
 * refuses the connection outright on others, and which one we get depends on
 * the deployment rather than on anything we control — so we try fetch first and
 * fall back to node:http2, which is unambiguous. The fallback is remembered per
 * instance so we pay the failed handshake once, not once per notification.
 */
async function deliver(path, headers, body) {
  const cache = (globalThis.__cc_apns ||= { jwt: "", madeAt: 0, h2Only: false });
  if (!cache.h2Only) {
    try {
      const res = await fetch(`https://${HOST}${path}`, { method: "POST", headers, body });
      return { status: res.status, text: await res.text() };
    } catch {
      cache.h2Only = true;
    }
  }
  return deliverH2(path, headers, body);
}

function deliverH2(path, headers, body) {
  return new Promise((resolve, reject) => {
    const session = http2.connect(`https://${HOST}`);
    // Without this a stalled connection holds the serverless invocation open
    // until the platform kills it, taking the request that triggered us with it.
    const timer = setTimeout(() => {
      session.destroy();
      reject(new Error("APNs timed out"));
    }, 10000);
    const done = (fn, arg) => {
      clearTimeout(timer);
      session.close();
      fn(arg);
    };
    session.on("error", (err) => done(reject, err));
    const req = session.request({ ":method": "POST", ":path": path, ...headers });
    let status = 0;
    let text = "";
    req.setEncoding("utf8");
    req.on("response", (h) => { status = Number(h[":status"]) || 0; });
    req.on("data", (chunk) => { text += chunk; });
    req.on("error", (err) => done(reject, err));
    req.on("end", () => done(resolve, { status, text }));
    req.end(body);
  });
}

/**
 * Push one payload to one token. Resolves true on delivery, false otherwise —
 * it never rejects, because the caller is inside somebody's payment request.
 */
async function sendToToken(token, apsBody) {
  const body = JSON.stringify(apsBody);
  for (let attempt = 0; attempt < 2; attempt++) {
    let res;
    try {
      res = await deliver(`/3/device/${token}`, {
        authorization: `bearer ${providerToken()}`,
        "apns-topic": TOPIC,
        "apns-push-type": "alert",
        "apns-priority": "10",
        "content-type": "application/json",
      }, body);
    } catch (err) {
      console.error("apns send failed:", err.message);
      return false;
    }

    if (res.status === 200) return true;

    let reason = "";
    try { reason = JSON.parse(res.text || "{}").reason || ""; } catch { /* not JSON */ }

    // Our JWT aged out mid-flight (or the instance woke with a stale cached
    // one). Mint a new one and try this push once more.
    if (res.status === 403 && reason === "ExpiredProviderToken" && attempt === 0) {
      dropProviderToken();
      continue;
    }

    // The app is gone from that device, or the token was never valid. Dead
    // tokens are permanent, and left alone they accumulate forever — every
    // future notification would spend a request learning the same thing.
    if (res.status === 410 || (res.status === 400 && reason === "BadDeviceToken")) {
      try {
        await store.deleteDoc("device", token);
      } catch (err) {
        console.error("apns token cleanup failed:", err.message);
      }
      return false;
    }

    console.error(`apns rejected a push: ${res.status} ${reason || "(no reason)"}`);
    return false;
  }
  return false;
}

// ---------- device registry ----------
// Devices are plain documents keyed by their APNs token, so a re-register from
// the same device overwrites its own row instead of growing the table.
const DEVICE_KIND = "device";

async function upsertDevice(token, { sid, userId, name, platform }) {
  const existing = await store.getDoc(DEVICE_KIND, token);
  const now = Date.now();
  const doc = {
    token,
    sid,
    userId: userId || null,
    platform: platform || "ios",
    // For display only. Targeting goes through the trip's member row.
    name: name || existing?.name || "",
    createdAt: existing?.createdAt || now,
    lastSeenAt: now,
  };
  await store.saveDoc(DEVICE_KIND, token, doc, DEVICE_TTL_S);
  return doc;
}

export const push = express.Router();

// Express 4 leaves a rejected async handler hanging instead of erroring, so
// every async route goes through here — same as the other routers.
const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

/**
 * Register (or refresh) this device. iOS hands us the same token every launch,
 * so this is called constantly and has to be idempotent — it only ever moves
 * the binding and lastSeenAt forward.
 */
push.post("/", wrap(async (req, res) => {
  const token = String(req.body?.token || "").trim();
  if (!TOKEN_RE.test(token)) return res.status(400).json({ error: "That device token doesn't look right." });
  const platform = String(req.body?.platform || "ios").trim().slice(0, 16) || "ios";

  const device = await upsertDevice(token, {
    sid: req.sid,
    userId: req.session?.userId || null,
    name: req.session?.name || "",
    platform,
  });
  // The token is the secret half of this exchange; echoing it back into logs,
  // proxies and browser tooling for no reason is how it leaks.
  res.json({ registered: true, push: PUSH_ENABLED, name: device.name });
}));

/** Unregister — sign-out, or notifications switched off in the app. */
push.delete("/:token", wrap(async (req, res) => {
  const token = String(req.params.token || "").trim();
  if (!TOKEN_RE.test(token)) return res.status(400).json({ error: "That device token doesn't look right." });
  await store.deleteDoc(DEVICE_KIND, token);
  res.json({ registered: false });
}));

// ---------- targeting ----------
/**
 * A one-way stand-in for a session id, safe to keep on a shared trip document.
 * The session id itself is the login cookie and must never be stored there.
 */
export const deviceKey = (sid) =>
  sid ? crypto.createHash("sha256").update(`push:${sid}`).digest("hex").slice(0, 32) : "";

/**
 * Devices belonging to the named people **on this trip**.
 *
 * Two people called Ana on two different trips are different people, so a name
 * alone never selects a device. It selects a member row, and the row lists the
 * devices and account that have opened this trip under that name (bindDevice in
 * trips.js). Someone the host typed in, who never opened the link, has no device
 * to reach.
 */
export function devicesFor(devices, trip, names) {
  const wantNames = new Set(names.map((n) => lower(n)).filter(Boolean));
  const members = (trip.members || []).filter((m) => wantNames.has(lower(m.name)));
  const wantIds = new Set(members.map((m) => m.userId).filter(Boolean));
  const wantKeys = new Set(members.flatMap((m) => m.devices || []));
  return devices.filter(
    (d) => d && d.token && ((d.userId && wantIds.has(d.userId)) || (d.sid && wantKeys.has(deviceKey(d.sid))))
  );
}

/**
 * Send one alert to everyone on `names`.
 *
 * `payload` is `{ title, body }` — callers describe the notification, not the
 * APNs envelope. `tripId` rides along as custom data so tapping the banner
 * opens the trip it is about rather than the app's front door.
 */
export async function sendToPeople(trip, names, payload) {
  if (!PUSH_ENABLED) return { sent: 0, failed: 0, skipped: true };
  try {
    const wanted = (names || []).filter(Boolean);
    if (!wanted.length || !payload?.title) return { sent: 0, failed: 0 };

    // One flat list of devices; this app's scale is a few hundred phones, and a
    // per-person index would be another thing to keep in sync with renames.
    const devices = await store.listDocs(DEVICE_KIND);
    const targets = devicesFor(devices || [], trip, wanted);
    if (!targets.length) return { sent: 0, failed: 0 };

    const aps = {
      aps: {
        alert: { title: payload.title, body: payload.body || "" },
        sound: "default",
      },
      tripId: trip.id,
    };

    const results = await Promise.all(targets.map((d) => sendToToken(d.token, aps)));
    const sent = results.filter(Boolean).length;
    return { sent, failed: results.length - sent };
  } catch (err) {
    // Reaching here means the registry itself failed, not a single push. Still
    // not the caller's problem: they are in the middle of recording money.
    console.error("push fan-out failed:", err);
    return { sent: 0, failed: 0 };
  }
}

// ---------- the notifications themselves ----------
/** Money as the trip states it, so a notification and the settle-up screen agree. */
function baseMoney(trip, units) {
  const base = trip.baseCurrency || "USD";
  return formatMoney(fromMinor(units, base), base);
}

/** Everyone on the trip except one person, by name. */
function othersOnTrip(trip, actor) {
  const skip = lower(actor || "");
  return (trip.members || []).map((m) => m.name).filter((n) => n && lower(n) !== skip);
}

/**
 * Someone recorded a payment. Only the payee hears about it: the payer just
 * tapped the button, and a phone buzzing to report your own action is noise.
 * Call this *after* the settlement has been written, never before — the whole
 * point is that a failed notification can't take the payment down with it.
 */
export async function notifyPayment({ trip, from, to, units }) {
  if (!PUSH_ENABLED) return { sent: 0, failed: 0, skipped: true };
  try {
    const money = baseMoney(trip, units);
    // The trip passed in already includes this settlement, so "square" here is
    // the state the payee will actually see when they open it.
    const square = tripSummary(trip).transfers.length === 0;
    const tripName = trip.name || "el viaje";
    return await sendToPeople(trip, [to], {
      title: `${from} te pagó`,
      body: square ? `${money} — todos a mano en ${tripName}.` : `${money} para ${tripName}.`,
    });
  } catch (err) {
    console.error("notifyPayment failed:", err);
    return { sent: 0, failed: 0 };
  }
}

/**
 * A trip was closed. Everyone but the person who closed it gets told, because
 * closing stops the numbers moving and that is news to the rest of the table.
 */
export async function notifyTripClosed({ trip, by }) {
  if (!PUSH_ENABLED) return { sent: 0, failed: 0, skipped: true };
  try {
    const summary = tripSummary(trip);
    const money = baseMoney(trip, summary.billed);
    const count = (trip.receipts || []).length;
    const tripName = trip.name || "El viaje";
    const tally = `${money} en ${count} ${count === 1 ? "cuenta" : "cuentas"}`;
    // Whoever closed it went unnamed (they never set a name on their device), so
    // say what closing means instead of repeating the title back at people.
    return await sendToPeople(trip, othersOnTrip(trip, by), {
      title: `Se cerró ${tripName}`,
      body: by ? `Lo cerró ${by} — ${tally}.` : `${tally} — los números ya no cambian.`,
    });
  } catch (err) {
    console.error("notifyTripClosed failed:", err);
    return { sent: 0, failed: 0 };
  }
}

export default push;
