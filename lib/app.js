// env.js first: it populates process.env from .env, and store.js picks its
// backend from process.env the moment it is evaluated.
import { ROOT } from "./env.js";
import express from "express";
import path from "path";
import crypto from "crypto";
import { countScan } from "./limits.js";
import { store, BACKEND } from "./store.js";
import { PROVIDER, HAS_KEY, DEMO_PARSE, buildItems, decodeDataUrl, parseReceiptImage, providerNote, readCharges } from "./receipts.js";
import { tripSummary, fromMinor } from "../public/split.js";
import { cleanSymbol } from "../public/currency.js";
import trips from "./trips.js";
import { auth, currentUser } from "./auth.js";
import { push, PUSH_ENABLED } from "./push.js";

const PUBLIC_DIR = path.join(ROOT, "public");

export const startupNote = () => `Cuentas Cabales · storage: ${BACKEND} · ${providerNote()}`;

const app = express();
app.use(express.json({ limit: "25mb" }));

// Express 4 leaves a rejected async handler hanging instead of erroring, so
// every async route goes through here. Declared before any route is registered
// — the route calls run at module load, and a `const` used above its
// declaration would throw at boot.
const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

/**
 * The iOS app's WebView is served from `capacitor://localhost`, so every call it
 * makes to the API is cross-origin. Only those exact origins are allowed, and
 * only they get credentialed CORS — the public website stays same-origin and is
 * untouched by any of this.
 */
// NOT http://localhost: that would give any page served locally on someone's
// machine credentialed access to the production API with their session cookie,
// and it buys nothing — native requests carry no Origin header at all.
const APP_ORIGINS = new Set(["capacitor://localhost", "ionic://localhost"]);
const fromApp = (req) => APP_ORIGINS.has(req.headers.origin || "");

app.use((req, res, next) => {
  if (fromApp(req)) {
    res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type");
    res.setHeader("Access-Control-Allow-Methods", "GET,POST,PATCH,DELETE,OPTIONS");
    res.setHeader("Vary", "Origin");
    if (req.method === "OPTIONS") return res.sendStatus(204);
  }
  next();
});

// ---------- server-side sessions (cookie-based identity) ----------
function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

app.use(async (req, res, next) => {
  try {
    const cookies = parseCookies(req);
    let sid = cookies.cc_sid;
    let fresh = false;
    if (!sid || !/^[a-f0-9]{32}$/.test(sid)) {
      sid = crypto.randomBytes(16).toString("hex");
      fresh = true;
      // Set unconditionally on HTTPS rather than only when an Origin says "app".
      // Capacitor's native HTTP layer sends NO Origin header, so the app never
      // matched the origin test — it works today only because that layer shares
      // the iOS cookie jar. If it is ever disabled, a Lax cookie could not
      // survive the WebView's cross-origin fetch and every launch would start a
      // fresh session. Harmless for the same-origin website.
      const secure = req.secure || req.headers["x-forwarded-proto"] === "https";
      const scope = secure ? "SameSite=None; Secure" : "SameSite=Lax";
      res.setHeader(
        "Set-Cookie",
        `cc_sid=${sid}; Path=/; Max-Age=${60 * 60 * 24 * 365}; HttpOnly; ${scope}`
      );
    }
    let sess = fresh ? null : await store.getSession(sid);
    if (!sess) {
      sess = { name: "", createdAt: Date.now() };
      await store.saveSession(sid, sess);
    }
    req.sid = sid;
    req.session = sess;
    next();
  } catch (err) {
    next(err);
  }
});

/**
 * Universal links.
 *
 * With this served, a shared `/t/GLDN` opens the app for anyone who has it and
 * the website for everyone else — so the no-download join loop, which is this
 * product's real advantage, survives the app rather than competing with it.
 *
 * Served from a route rather than a static file because `express.static`
 * ignores dot-directories, and Apple requires this exact path, `application/json`,
 * and no redirect.
 */
const TEAM_ID = process.env.APPLE_TEAM_ID || "";
const APP_ID = `${TEAM_ID}.${process.env.APPLE_BUNDLE_ID || "com.example.cuentascabales"}`;
app.get("/.well-known/apple-app-site-association", (req, res) => {
  if (!TEAM_ID) return res.sendStatus(404); // no iOS app configured
  res.type("application/json").json({
    applinks: {
      details: [
        {
          appIDs: [APP_ID],
          // Only the join links. Everything else stays in the browser, so a
          // marketing page or the admin dashboard never hijacks into the app.
          components: [{ "/": "/t/*" }, { "/": "/tr/*" }],
        },
      ],
    },
  });
});

app.use(express.static(PUBLIC_DIR));

// "Who am I" — recurring visitors come back with their name already set.
app.get("/api/me", wrap(async (req, res) => {
  // A signed-in account is additive: the device session (name, trips) is still
  // the source of truth for a guest, and stays valid whether or not `user` is set.
  const user = await currentUser(req);
  res.json({
    name: req.session.name || "",
    returning: Boolean(req.session.name),
    ocr: HAS_KEY,
    push: PUSH_ENABLED,
    user: user
      ? { id: user.id, provider: user.provider, name: user.name || "", email: user.email || "", bankDetails: user.bankDetails || null }
      : null,
    env: process.env.APP_ENV || "", // shown as a small badge, e.g. "beta"; "" in production
    trips: req.session.trips || [], // trips opened on this device, most recent first
  });
}));

app.post("/api/me", wrap(async (req, res) => {
  const name = String(req.body?.name || "").trim().slice(0, 24);
  if (!name) return res.status(400).json({ error: "A name is required." });
  req.session.name = name;
  req.session.seenAt = Date.now();
  await store.saveSession(req.sid, req.session);
  res.json({ name });
}));

// ---------- tab helpers ----------
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function randomCode(length) {
  let id = "";
  for (let i = 0; i < length; i++) id += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
  return id;
}

/**
 * Claim a fresh code by writing the tab only if that key is still free.
 * An exists-check followed by a blind save would let two simultaneous creates
 * draw the same code and have the second quietly overwrite the first.
 */
async function createTab(tab) {
  for (let attempt = 0; attempt < 30; attempt++) {
    tab.id = randomCode(4);
    tab.updatedAt = Date.now();
    tab.version = 1;
    if (await store.casTab(tab, null)) return tab;
  }
  throw new Error("No pudimos crear el código de la cuenta. Intenta de nuevo.");
}
/**
 * The tab code from the URL, or "" if it isn't shaped like one. Codes become
 * storage keys (and, in local dev, file names), so nothing else may reach the
 * store.
 */
function tabCode(req) {
  const id = String(req.params.id || "").toUpperCase();
  return /^[A-Z0-9]{4}$/.test(id) ? id : "";
}

async function requireTab(req, res) {
  const id = tabCode(req);
  const tab = id ? await store.getTab(id) : null;
  if (!tab) {
    res.status(404).json({ error: "No tab with that code." });
    return null;
  }
  return tab;
}

/**
 * Read → change → write, where the write lands only if nothing else changed the
 * tab in between; otherwise re-read and re-apply.
 *
 * A tab is one document, so without this two friends tapping items at the same
 * moment each save their own copy and the second erases the first — silently,
 * both getting a 200 showing their claim applied. That is the ordinary case at
 * a table, so it has to be safe.
 */
async function updateTab(req, res, apply) {
  const id = tabCode(req);
  if (!id) return res.status(404).json({ error: "No tab with that code." });
  for (let attempt = 0; attempt < 12; attempt++) {
    const { doc: tab, raw } = await store.readTab(id);
    if (!tab) return res.status(404).json({ error: "No tab with that code." });

    const outcome = (await apply(tab)) || {};
    if (outcome.error) return res.status(outcome.status || 400).json({ error: outcome.error });
    if (outcome.skipWrite) return res.json({ tab });

    tab.updatedAt = Date.now();
    tab.version = (tab.version || 0) + 1;
    if (await store.casTab(tab, raw)) return res.json({ tab });
    // Someone else got there first. Re-apply against their state, after a
    // random pause so losing writers queue instead of colliding again.
    await new Promise((r) => setTimeout(r, Math.round(Math.random() * (25 + attempt * 45))));
  }
  res.status(409).json({ error: "Too many people are editing this tab at once. Try that again." });
}

// ---------- tab API ----------
app.post("/api/tabs", wrap(async (req, res) => {
  try {
    const { image, demo, manual } = req.body || {};

    // Manual tab: no photo, no OCR — start empty and let people add items by hand.
    if (manual) {
      const tab = {
        id: "",
        createdAt: Date.now(),
        demo: false,
        manual: true,
        restaurant: String(req.body?.restaurant || "").trim().slice(0, 60),
        currency: "$",
        items: [],
        subtotal: 0,
        tax: 0,
        printedTotal: 0,
        tipPercent: 10,
        version: 0,
      };
      await createTab(tab);
      return res.json({ tab, provider: PROVIDER });
    }

    let parsed;
    let usedDemo = false;

    if (demo || !HAS_KEY || !image) {
      parsed = DEMO_PARSE;
      usedDemo = true;
    } else {
      const { data, mediaType } = decodeDataUrl(image);
      await countScan(req);
      parsed = await parseReceiptImage(data, mediaType);
    }

    const items = buildItems(parsed.items || []);
    if (items.length === 0) {
      return res.status(422).json({ error: "No line items found on that photo. Try a straighter, closer shot of the receipt." });
    }
    const itemSum = items.reduce((s, i) => s + i.price, 0);
    const charges = readCharges(parsed, items);
    const oddTip = charges.tip > 0 && charges.tipPercent === null;
    const tab = {
      id: "",
      createdAt: Date.now(),
      demo: usedDemo,
      restaurant: parsed.restaurant || "",
      currency: cleanSymbol(parsed.currency) || "$",
      items,
      subtotal: parsed.subtotal > 0 ? parsed.subtotal : Math.round(itemSum * 100) / 100,
      tax: oddTip ? charges.taxAndTip : charges.tax,
      printedTotal: parsed.total || 0,
      // The tip on the receipt is the tip. 10% is only a guess for when none is printed.
      tipPercent: oddTip ? 0 : charges.tipPercent ?? 10,
      version: 0,
    };
    await createTab(tab);
    res.json({ tab, demoUsed: usedDemo, provider: PROVIDER });
  } catch (err) {
    // Errors we wrote are safe to show; an upstream provider's complaint is
    // neither useful to the person holding the phone nor ours to leak.
    console.error("create tab failed:", err);
    res.status(err.expose ? err.status : 500).json({
      error: err.expose ? err.message : "Couldn't read that receipt just now. Give it a moment and try again.",
    });
  }
}));

app.get("/api/tabs/:id", wrap(async (req, res) => {
  const tab = await requireTab(req, res);
  if (tab) res.json({ tab });
}));

app.post("/api/tabs/:id/claim", wrap(async (req, res) => {
  const { itemId, claimed } = req.body || {};
  const person = req.session.name; // identity is server-side
  if (!person) return res.status(400).json({ error: "Set your name first." });
  await updateTab(req, res, (tab) => {
    const item = tab.items.find((i) => i.id === itemId);
    if (!item) return { status: 404, error: "Item not found." };
    const has = item.claimedBy.some((n) => n.toLowerCase() === person.toLowerCase());
    if (Boolean(claimed) === has) return { skipWrite: true };
    if (claimed) item.claimedBy.push(person);
    else item.claimedBy = item.claimedBy.filter((n) => n.toLowerCase() !== person.toLowerCase());
    return undefined;
  });
}));

app.patch("/api/tabs/:id", wrap(async (req, res) => {
  const { tipPercent, evenSplit } = req.body || {};
  await updateTab(req, res, (tab) => {
    if (typeof tipPercent === "number" && tipPercent >= 0 && tipPercent <= 100) {
      tab.tipPercent = Math.round(tipPercent);
    }
    // evenSplit = number of people to divide the bill among equally; 0 = per-item mode.
    if (typeof evenSplit === "number" && evenSplit >= 0 && evenSplit <= 50) {
      tab.evenSplit = Math.round(evenSplit);
    }
    return undefined;
  });
}));

app.post("/api/tabs/:id/items", wrap(async (req, res) => {
  const { name, price } = req.body || {};
  const cleanName = String(name || "").trim().slice(0, 60);
  const cleanPrice = Math.round(Number(price) * 100) / 100;
  // An enormous price rounds to Infinity, which JSON.stringify writes as null
  // and permanently corrupts the stored tab.
  if (!cleanName || !(cleanPrice > 0) || !Number.isFinite(cleanPrice) || cleanPrice > 1e9) {
    return res.status(400).json({ error: "Item needs a name and a sensible price." });
  }
  await updateTab(req, res, (tab) => {
    const maxSeq = tab.items.reduce((m, i) => Math.max(m, Number(i.id.slice(1)) || 0), 0);
    tab.items.push({ id: `i${maxSeq + 1}`, name: cleanName, price: cleanPrice, claimedBy: [] });
    tab.subtotal = Math.round((tab.subtotal + cleanPrice) * 100) / 100;
    return undefined;
  });
}));

app.delete("/api/tabs/:id/items/:itemId", wrap(async (req, res) => {
  await updateTab(req, res, (tab) => {
    const idx = tab.items.findIndex((i) => i.id === req.params.itemId);
    if (idx === -1) return { status: 404, error: "Item not found." };
    const [removed] = tab.items.splice(idx, 1);
    tab.subtotal = Math.round((tab.subtotal - removed.price) * 100) / 100;
    return undefined;
  });
}));

// ---------- host / proxy assignment ----------
// One attentive person ("the host") adds a roster of friends by name and assigns
// items on their behalf, for the friends who won't open the link. A roster name
// is just a string in `claimedBy`, identical to a self-claim — so the split math
// is untouched. Anyone with the tab may assign (matching the no-login ethos);
// rows record who is assigned, not who did the assigning.
const MAX_ROSTER = 30;
const cleanName = (s) => String(s || "").trim().slice(0, 24);
const hasName = (list, name) => list.some((n) => n.toLowerCase() === name.toLowerCase());

app.post("/api/tabs/:id/roster", wrap(async (req, res) => {
  if (!req.session.name) return res.status(400).json({ error: "Set your name first." });
  const name = cleanName(req.body?.name);
  if (!name) return res.status(400).json({ error: "Give the person a name." });
  await updateTab(req, res, (tab) => {
    tab.roster = tab.roster || [];
    if (hasName(tab.roster, name)) return { skipWrite: true };
    if (tab.roster.length >= MAX_ROSTER) return { status: 400, error: "That's a lot of friends — the roster is full." };
    tab.roster.push(name);
    return undefined;
  });
}));

app.delete("/api/tabs/:id/roster/:name", wrap(async (req, res) => {
  // Express has already percent-decoded the param; decoding twice throws on a
  // name like "100% Ana".
  const name = cleanName(req.params.name);
  await updateTab(req, res, (tab) => {
    tab.roster = (tab.roster || []).filter((n) => n.toLowerCase() !== name.toLowerCase());
    // Drop their claims too, so a removed person stops being charged.
    for (const item of tab.items) {
      item.claimedBy = item.claimedBy.filter((n) => n.toLowerCase() !== name.toLowerCase());
    }
    return undefined;
  });
}));

app.post("/api/tabs/:id/assign", wrap(async (req, res) => {
  const { itemId, name, claimed } = req.body || {};
  if (!req.session.name) return res.status(400).json({ error: "Set your name first." });
  const target = cleanName(name);
  if (!target) return res.status(400).json({ error: "Pick who to assign to." });
  await updateTab(req, res, (tab) => {
    const item = tab.items.find((i) => i.id === itemId);
    if (!item) return { status: 404, error: "Item not found." };
    tab.roster = tab.roster || [];
    let rosterChanged = false;
    if (!hasName(tab.roster, target)) {
      if (tab.roster.length >= MAX_ROSTER) return { status: 400, error: "The roster is full." };
      tab.roster.push(target);
      rosterChanged = true;
    }
    const has = hasName(item.claimedBy, target);
    if (Boolean(claimed) === has) return rosterChanged ? undefined : { skipWrite: true };
    if (claimed) item.claimedBy.push(target);
    else item.claimedBy = item.claimedBy.filter((n) => n.toLowerCase() !== target.toLowerCase());
    return undefined;
  });
}));

// ---------- trip API ----------
app.use("/api/trips", trips);

// ---------- accounts (app only; the web stays loginless) ----------
app.use("/api/auth", auth);

// ---------- push device registry ----------
app.use("/api/devices", push);

// ---------- admin / analytics (gated by ADMIN_KEY) ----------
// Exposes names + spending, so it is disabled unless ADMIN_KEY is set, and
// every request must present the matching key. Never expose this publicly.
const ADMIN_KEY = process.env.ADMIN_KEY || "";
function adminOk(req, res) {
  if (!ADMIN_KEY) { res.status(404).json({ error: "Admin analytics are not enabled." }); return false; }
  // Header only: a key in the query string ends up in access logs. Hashing both
  // sides gives timingSafeEqual the equal lengths it needs.
  const digest = (s) => crypto.createHash("sha256").update(String(s)).digest();
  const key = req.get("x-admin-key") || "";
  if (!crypto.timingSafeEqual(digest(key), digest(ADMIN_KEY))) { res.status(401).json({ error: "Unauthorized." }); return false; }
  return true;
}

function tabBillTotal(t) {
  const base = (t.items || []).reduce((s, i) => s + Math.round((i.price || 0) * 100), 0);
  const tax = Math.round((t.tax || 0) * 100);
  const tip = Math.round((base * (t.tipPercent || 0)) / 100);
  return (base + tax + tip) / 100;
}

// Names people give a trip they are only trying out. Whole-name matches, so a
// real "Demo day in Lima" survives.
const TEST_NAMES = /^(test|testing|prueba|demo|smoke)\s*\d*$/i;
const ABSURD = 1e7; // no restaurant bill is ten million; that's a fuzz value.

function keepTrip(t) {
  if (TEST_NAMES.test(String(t.name || "").trim())) return false;
  const total = (t.receipts || []).reduce((s, r) => s + (r.items || []).reduce((n, i) => n + (i.price || 0), 0), 0);
  return total < ABSURD;
}
function keepTab(t) {
  return (t.subtotal || 0) < ABSURD;
}

/** Tabs store a symbol ("$"); trips store an ISO code. Normalise to a code. */
function tabCurrency(tab) {
  const c = String(tab.currency || "$").trim();
  if (/^[A-Za-z]{3}$/.test(c)) return c.toUpperCase();
  return { $: "USD", "€": "EUR", "£": "GBP", "¥": "JPY" }[c] || "USD";
}

function buildOverview(tabs, tripDocs, sessions) {
  const sorted = tabs.slice().sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const restaurants = new Map();
  const people = new Map();
  // Money is only ever added within a currency — summing USD and GTQ into one
  // number would be a lie, so every total is reported per currency.
  const billedByCcy = new Map();
  // A receipt still waiting on an exchange rate converts to null — skip it
  // rather than letting one unpriced trip void the whole total.
  const addBilled = (ccy, amount) => {
    if (!ccy || !Number.isFinite(amount)) return;
    billedByCcy.set(ccy, (billedByCcy.get(ccy) || 0) + amount);
  };
  /** A person's activity, kept per currency for the same reason. */
  const touchPerson = (name) => {
    const key = String(name).trim();
    if (!key) return null;
    let p = people.get(key);
    if (!p) { p = { name: key, tabs: new Set(), trips: new Set(), claimed: new Map() }; people.set(key, p); }
    return p;
  };
  const addClaim = (p, ccy, amount) => {
    if (!p || !ccy || !Number.isFinite(amount)) return;
    p.claimed.set(ccy, (p.claimed.get(ccy) || 0) + amount);
  };

  let totalBilled = 0, real = 0, demo = 0, manual = 0;

  const rows = sorted.map((t) => {
    const bill = tabBillTotal(t);
    const kind = t.manual ? "manual" : t.demo ? "demo" : "real";
    if (kind === "real") real++; else if (kind === "demo") demo++; else manual++;
    const partSet = new Set();
    for (const i of t.items || []) for (const n of i.claimedBy || []) partSet.add(n);
    if (kind !== "demo") { // don't let sample tabs pollute business metrics
      const ccy = tabCurrency(t);
      totalBilled += bill;
      addBilled(ccy, bill);
      const rname = (t.restaurant || "").trim();
      if (rname) {
        const r = restaurants.get(rname) || { name: rname, tabs: 0, billed: 0, tipSum: 0 };
        r.tabs++; r.billed += bill; r.tipSum += t.tipPercent || 0; restaurants.set(rname, r);
      }
      for (const i of t.items || []) {
        const n = (i.claimedBy || []).length;
        if (!n) continue;
        const share = (i.price || 0) / n;
        for (const name of i.claimedBy) {
          const p = touchPerson(name);
          if (p) { p.tabs.add(t.id); addClaim(p, ccy, share); }
        }
      }
    }
    return {
      id: t.id, createdAt: t.createdAt || null, updatedAt: t.updatedAt || null,
      restaurant: (t.restaurant || "").trim(), kind, currency: t.currency || "$",
      itemCount: (t.items || []).length, participants: [...partSet], participantCount: partSet.size,
      subtotal: t.subtotal || 0, tax: t.tax || 0, tipPercent: t.tipPercent || 0, billTotal: bill,
    };
  });

  // Trips carry most of the real money, so they count toward the same totals as
  // tabs — kept per currency, since a trip is billed in its own base.
  const tripRows = tripDocs
    .slice()
    .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
    .map((t) => {
      const s = tripSummary(t);
      const billed = fromMinor(s.billed, s.base);
      if (!t.demo) {
        addBilled(s.base, billed);
        for (const person of s.people) {
          const p = touchPerson(person.name);
          if (p) { p.trips.add(t.id); addClaim(p, s.base, fromMinor(person.owed, s.base)); }
        }
      }
      return {
        id: t.id, name: t.name || "", createdAt: t.createdAt || null, updatedAt: t.updatedAt || null,
        expiresAt: t.expiresAt || null, demo: Boolean(t.demo), baseCurrency: s.base,
        receipts: (t.receipts || []).length,
        currencies: [...new Set((t.receipts || []).map((r) => r.currency))],
        people: s.people.length,
        billed,
        unassigned: fromMinor(s.unassigned, s.base),
        openTransfers: s.transfers.length,
        settled: fromMinor(s.settledUnits || 0, s.base),
        closedAt: t.closedAt || null,
        status: t.closedAt ? "closed" : s.transfers.length ? "open" : "square",
      };
    });
  const realTrips = tripRows.filter((t) => !t.demo);

  const realCount = real + manual;
  return {
    generatedAt: Date.now(),
    backend: BACKEND,
    totals: {
      tabs: tabs.length, real, demo, manual,
      trips: tripDocs.length,
      realTrips: realTrips.length,
      tripReceipts: realTrips.reduce((s, t) => s + t.receipts, 0),
      sessions: sessions.length,
      namedSessions: sessions.filter((s) => s && s.name).length,
      uniquePeople: people.size,
      restaurants: restaurants.size,
      // Kept for the tab-only view; billedByCurrency is the whole picture.
      tabsBilled: totalBilled,
      totalBilled, avgBill: realCount ? totalBilled / realCount : 0,
      billedByCurrency: [...billedByCcy.entries()]
        .map(([currency, amount]) => ({ currency, amount }))
        .sort((a, b) => b.amount - a.amount),
      openTrips: realTrips.filter((t) => t.status === "open").length,
      closedTrips: realTrips.filter((t) => t.status === "closed").length,
    },
    restaurants: [...restaurants.values()]
      .map((r) => ({ name: r.name, tabs: r.tabs, totalBilled: r.billed, avgBill: r.billed / r.tabs, avgTipPct: r.tipSum / r.tabs }))
      .sort((a, b) => b.tabs - a.tabs || b.totalBilled - a.totalBilled),
    people: [...people.values()]
      .map((p) => {
        const claimed = [...p.claimed.entries()]
          .map(([currency, amount]) => ({ currency, amount }))
          .sort((a, b) => b.amount - a.amount);
        return {
          name: p.name,
          tabs: p.tabs.size,
          trips: p.trips.size,
          claimed,
          // Back-compat for anything reading a single number.
          totalClaimed: claimed[0]?.amount || 0,
        };
      })
      .sort((a, b) => (b.tabs + b.trips) - (a.tabs + a.trips) || b.totalClaimed - a.totalClaimed),
    tabs: rows,
    trips: tripRows,
  };
}

app.get("/api/admin/overview", wrap(async (req, res) => {
  if (!adminOk(req, res)) return;
  try {
    const [tabs, tripDocs, sessions] = await Promise.all([store.listTabs(), store.listTrips(), store.listSessions()]);
    // ?real=1 hides throwaway test data — trips and tabs named like a probe, or
    // priced beyond anything a restaurant could charge — so the numbers reflect
    // actual use rather than whatever was last being stress-tested.
    const overview = req.query.real
      ? buildOverview(tabs.filter(keepTab), tripDocs.filter(keepTrip), sessions)
      : buildOverview(tabs, tripDocs, sessions);
    res.json({ ...overview, filtered: Boolean(req.query.real) });
  } catch (err) {
    console.error("admin overview failed:", err);
    res.status(500).json({ error: "Failed to build overview." });
  }
}));

// Static pages the App Store listing points at. Explicit routes so the URLs
// are clean (/privacidad, not /privacidad.html) and both languages resolve.
for (const [route, file] of [
  ["/privacidad", "privacidad.html"],
  ["/privacy", "privacidad.html"],
  ["/soporte", "soporte.html"],
  ["/support", "soporte.html"],
]) {
  app.get(route, (_req, res) => res.sendFile(path.join(PUBLIC_DIR, file)));
}

app.get("/admin", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "admin.html"));
});

// Client-side routing: /t/CODE is a tab, /tr/CODE is a trip. Both serve the shell.
// The app-only sections are still real URLs: the client routes on
// location.pathname, so opening or reloading one directly has to return the
// shell rather than 404. (Found by opening /trips on a device — "Cannot GET".)
app.get(["/you", "/trips", "/activity"], (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

app.get("/t/:id", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});
app.get("/tr/:id", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

// Surface unexpected errors as JSON instead of an HTML stack page. Errors that
// already know they're the caller's fault (unparseable JSON body, a bad image
// data URL) keep their own status instead of being reported as a server fault.
app.use((err, _req, res, _next) => {
  console.error(err);
  const status = err.status || err.statusCode || 500;
  const clientFault = status >= 400 && status < 500;
  res.status(status).json({
    error: clientFault ? err.message || "That request couldn't be read." : "Something went wrong on the server.",
  });
});

export { app, PROVIDER };
export default app;
