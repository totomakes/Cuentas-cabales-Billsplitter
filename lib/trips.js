/**
 * Trips — one long-running session that collects many receipts.
 *
 * A tab is one check at one table. A trip is a week in Guatemala: fifteen
 * receipts in two currencies, somebody different fronting the money each time,
 * and a settle-up at the end. Same claiming mechanic, bigger container.
 *
 * The whole trip is a single stored document. Receipts keep their own printed
 * currency and carry a *pinned* exchange rate into the trip's base currency, so
 * yesterday's dinner doesn't change value overnight.
 */
import express from "express";
import crypto from "crypto";
import { countScan } from "./limits.js";
import { store, TRIP_TTL_MS } from "./store.js";
import { getRate, knownCodes } from "./fx.js";
import { toCode, isCurrencyCode } from "../public/currency.js";
import { tripSummary, lower, minorFactor } from "../public/split.js";
import { notifyPayment, notifyTripClosed, deviceKey } from "./push.js";
import {
  PROVIDER,
  HAS_KEY,
  DEMO_PARSE,
  buildItems,
  readCharges,
  decodeDataUrl,
  parseReceiptImage,
} from "./receipts.js";

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const MAX_RECEIPTS = 200;
const MAX_MEMBERS = 40;
// The whole trip document is returned on every poll, so an unbounded receipt
// would make every client's 2.5s refresh heavier and heavier.
const MAX_ITEMS = 300;
// High enough for any real line on any receipt in any currency, low enough that
// the integer money math stays exact.
const MAX_PRICE = 1e9;

// Trip codes are 6 characters where a tab's are 4: a trip lives for weeks and
// gets typed in from memory, so it earns the extra entropy — and the length
// alone tells the join box which kind of session it is looking at.
/**
 * Claim a fresh code by writing the trip only if that key is still free.
 * An exists-check followed by a blind save would let two simultaneous creates
 * draw the same code and have the second quietly overwrite the first.
 */
async function createTrip(trip) {
  for (let attempt = 0; attempt < 30; attempt++) {
    let id = "";
    for (let i = 0; i < 6; i++) id += CODE_ALPHABET[crypto.randomInt(CODE_ALPHABET.length)];
    trip.id = id;
    trip.updatedAt = Date.now();
    trip.version = 1;
    trip.expiresAt = Date.now() + TRIP_TTL_MS;
    if (await store.casTrip(trip, null)) return trip;
  }
  throw new Error("No pudimos crear el código del viaje. Intenta de nuevo.");
}

function cleanName(v, max = 24) {
  return String(v || "").trim().slice(0, max);
}

/** Add someone to the roster, keeping the first spelling of their name. */
function addMember(trip, name) {
  const clean = cleanName(name);
  if (!clean) return null;
  const existing = (trip.members || []).find((m) => lower(m.name) === lower(clean));
  if (existing) return existing;
  if (trip.members.length >= MAX_MEMBERS) return null;
  const member = { name: clean, joinedAt: Date.now() };
  trip.members.push(member);
  return member;
}

/**
 * Note that this device opened the trip as `name`, so notifications for that
 * person reach it and nobody else's. Returns true only if something changed. At
 * the cap it ignores new devices rather than evicting old ones, because eviction
 * would make every poll from a sixth device a write.
 */
const MAX_DEVICES_PER_MEMBER = 5;
function bindDevice(trip, req) {
  const member = trip.members.find((m) => lower(m.name) === lower(cleanName(req.session.name)));
  if (!member) return false;
  let changed = false;
  const key = deviceKey(req.sid);
  const known = member.devices || [];
  if (key && !known.includes(key) && known.length < MAX_DEVICES_PER_MEMBER) {
    member.devices = [...known, key];
    changed = true;
  }
  const userId = req.session.userId;
  if (userId && !member.userId) {
    member.userId = userId;
    changed = true;
  }
  return changed;
}

/** Remember this trip on the device, so "your trips" survives a closed tab. */
function rememberTrip(session, trip) {
  const list = (session.trips || []).filter((t) => t.id !== trip.id);
  list.unshift({ id: trip.id, name: trip.name, at: Date.now() });
  session.trips = list.slice(0, 8);
}

/**
 * Validate a requested base currency. Returns the ISO code, `fallback` when
 * nothing was asked for, or null when what was asked for isn't a currency.
 *
 * Leaving it out and asking for nonsense are different things: the first means
 * "use the default", the second deserves an error rather than a trip that
 * quietly totals in the wrong money.
 */
async function resolveBase(raw, fallback = "USD") {
  if (raw === undefined || raw === null || raw === "") return fallback;
  if (typeof raw !== "string") return null;
  const code = raw.trim().toUpperCase();
  if (!code) return fallback;
  if (!isCurrencyCode(code)) return null;
  const known = await knownCodes();
  // If the rate service is unreachable we can't validate — accept the code and
  // let per-receipt rates be entered by hand.
  if (known.length && !known.includes(code)) return null;
  return code;
}

/**
 * Price a receipt into the trip's base currency at the moment it is added.
 * A failure is not fatal: the receipt is stored rateless and the UI asks
 * someone to type the rate in.
 */
async function pinRate(receipt, base) {
  if (receipt.currency === base) {
    receipt.fxRate = 1;
    receipt.fxSource = "same";
    receipt.fxAsOf = Date.now();
    return;
  }
  const quote = await getRate(receipt.currency, base);
  if (quote) {
    receipt.fxRate = quote.rate;
    receipt.fxSource = quote.source;
    receipt.fxAsOf = quote.asOf;
  } else {
    receipt.fxRate = 0;
    receipt.fxSource = "missing";
    receipt.fxAsOf = 0;
  }
}

function nextId(list, prefix) {
  const max = list.reduce((m, x) => Math.max(m, Number(String(x.id).slice(prefix.length)) || 0), 0);
  return `${prefix}${max + 1}`;
}

function newReceipt(trip, parsed, { currency, demo = false, manual = false }) {
  const items = buildItems(parsed.items || [], currency);
  const itemSum = items.reduce((s, i) => s + i.price, 0);
  // Round to the currency's own precision, not always to cents: a dinar has
  // three decimals, a yen has none.
  const f = minorFactor(currency);
  const charges = readCharges(parsed, items, currency);
  return {
    id: nextId(trip.receipts, "r"),
    createdAt: Date.now(),
    demo,
    manual,
    merchant: cleanName(parsed.restaurant, 60),
    currency,
    fxRate: 0,
    fxSource: "missing",
    fxAsOf: 0,
    items,
    subtotal: parsed.subtotal > 0 ? parsed.subtotal : Math.round(itemSum * f) / f,
    tax: charges.tipInTotal ? charges.taxAndTip : charges.tax,
    printedTotal: parsed.total || 0,
    // Trips collect hotels, taxis and groceries as well as restaurants, so a
    // receipt starts at the printed amount. Tip is opt-in, per receipt.
    tipPercent: 0,
    splitMode: "items",
    evenAmong: [],
    paidBy: "",
  };
}

// A trip you can poke at without a receipt in hand: three stops, two currencies,
// two different people fronting the money.
const DEMO_RECEIPTS = [
  {
    merchant: "COMEDOR LA ANTIGUA",
    currency: "GTQ",
    tax: 27.5,
    paidBy: "Sofi",
    items: [
      { name: "Pepián", quantity: 2, total_price: 130 },
      { name: "Tamales", quantity: 1, total_price: 45 },
      { name: "Gallo cerveza", quantity: 3, total_price: 75 },
      { name: "Café de Huehue", quantity: 2, total_price: 40 },
    ],
  },
  {
    merchant: "LANCHA A SAN PEDRO",
    currency: "GTQ",
    tax: 0,
    paidBy: "Beto",
    splitMode: "even",
    items: [{ name: "Cruce del lago (4 pax)", quantity: 1, total_price: 200 }],
  },
  {
    merchant: "HOTEL ATITLAN",
    currency: "USD",
    tax: 18.4,
    paidBy: "Sofi",
    splitMode: "even",
    items: [{ name: "Doble, 2 noches", quantity: 1, total_price: 160 }],
  },
];

async function seedDemo(trip) {
  trip.members = [
    { name: "Sofi", joinedAt: Date.now() },
    { name: "Beto", joinedAt: Date.now() },
    { name: "Lupe", joinedAt: Date.now() },
  ];
  for (const spec of DEMO_RECEIPTS) {
    const receipt = newReceipt(
      trip,
      { restaurant: spec.merchant, items: spec.items, tax: spec.tax, subtotal: 0, total: 0 },
      { currency: spec.currency, demo: true }
    );
    receipt.paidBy = spec.paidBy;
    if (spec.splitMode === "even") {
      receipt.splitMode = "even";
      receipt.evenAmong = trip.members.map((m) => m.name);
    } else {
      // Pre-claim a couple of lines so the settle-up has something to show.
      receipt.items[0].claimedBy = ["Sofi"];
      receipt.items[1].claimedBy = ["Beto"];
      receipt.items[2].claimedBy = ["Lupe"];
      receipt.items[3].claimedBy = ["Sofi", "Beto"];
    }
    await pinRate(receipt, trip.baseCurrency);
    trip.receipts.push(receipt);
  }
}

export const trips = express.Router();

// Codes become storage keys (and, in local dev, file names), so anything that
// isn't shaped like one stops here.
trips.param("id", (req, res, next, id) => {
  if (/^[A-Za-z0-9]{6}$/.test(id)) return next();
  res.status(404).json({ error: "No trip with that code — it may have expired." });
});

/**
 * Express 4 does not catch rejections from async handlers: a throw inside one
 * leaves the request hanging open forever rather than erroring. Every route
 * below is async and does I/O, so each one goes through here.
 */
const wrap = (handler) => (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);

async function requireTrip(req, res) {
  const id = String(req.params.id || "").toUpperCase();
  const trip = await store.getTrip(id);
  if (!trip) {
    res.status(404).json({ error: "No trip with that code — it may have expired." });
    return null;
  }
  return trip;
}

const MAX_ATTEMPTS = 12;

/**
 * Wait a random moment before retrying a lost race. Without this every losing
 * writer retries in lockstep and collides again; the jitter spreads them out so
 * they queue instead of fighting.
 */
const backoff = (attempt) =>
  new Promise((r) => setTimeout(r, Math.round(Math.random() * (25 + attempt * 45))));

/**
 * Read → change → write, where the write only lands if nothing else changed
 * the trip in between; otherwise we re-read and re-apply.
 *
 * The whole trip is one document, so without this two friends tapping items at
 * the same moment would each save their own copy and the second would erase
 * the first — silently, with both getting a 200 and a body showing their claim
 * applied. That is the app's most ordinary moment, so it has to be safe.
 *
 * `apply(trip)` mutates the trip and may return:
 *   { error, status }  — abort and send that error
 *   { skipWrite: true} — nothing actually changed; respond without writing
 *   { extra }          — merged into the success response
 */
async function updateTrip(req, res, apply, opts = {}) {
  const id = String(req.params.id || "").toUpperCase();
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const { doc: trip, raw } = await store.readTrip(id);
    if (!trip) return res.status(404).json({ error: "No trip with that code — it may have expired." });

    // A closed trip is a finished record: the numbers stop moving until
    // someone deliberately reopens it.
    if (trip.closedAt && !opts.allowClosed) {
      return res.status(409).json({ error: "This trip is closed. Reopen it to make changes." });
    }

    const outcome = (await apply(trip)) || {};
    if (outcome.error) return res.status(outcome.status || 400).json({ error: outcome.error });
    if (outcome.skipWrite) return res.json(view(trip));

    trip.updatedAt = Date.now();
    trip.version = (trip.version || 0) + 1;
    // Rolling expiry: the clock restarts on every change, so an active trip
    // never expires under you and an abandoned one still clears out.
    trip.expiresAt = Date.now() + TRIP_TTL_MS;

    if (await store.casTrip(trip, raw)) {
      return res.json({ ...view(trip), ...(outcome.extra || {}) });
    }
    // Someone else got there first. Re-read and re-apply to their state.
    await backoff(attempt);
  }
  res.status(409).json({ error: "Too many people are editing this trip at once. Try that again." });
}

/**
 * What the client gets: the document plus the derived money. Device bindings and
 * account ids stay on the server — everyone on the trip receives this.
 */
function view(trip) {
  const members = (trip.members || []).map(({ name, joinedAt }) => ({ name, joinedAt }));
  return { trip: { ...trip, members }, summary: tripSummary(trip) };
}

// ---------- create ----------
trips.post("/", wrap(async (req, res) => {
  try {
    const { name, baseCurrency, demo } = req.body || {};
    const base = await resolveBase(baseCurrency, "USD");
    if (!base) return res.status(400).json({ error: "We don't have exchange rates for that currency." });

    const trip = {
      id: "",
      createdAt: Date.now(),
      name: cleanName(name, 40) || "Our trip",
      baseCurrency: base,
      members: [],
      receipts: [],
      demo: Boolean(demo),
      version: 0,
    };
    if (demo) await seedDemo(trip);
    if (req.session.name) addMember(trip, req.session.name);
    bindDevice(trip, req);
    await createTrip(trip);

    rememberTrip(req.session, trip);
    await store.saveSession(req.sid, req.session);
    res.json({ ...view(trip), provider: PROVIDER });
  } catch (err) {
    console.error("create trip failed:", err);
    res.status(err.status || 500).json({ error: err.message || "Failed to start the trip." });
  }
}));

// ---------- read / rejoin ----------
trips.get("/:id", wrap(async (req, res) => {
  // Opening a trip with your name set is what joins you to it, so even a read
  // can write — through the same guarded path as everything else.
  await updateTrip(req, res, (trip) => {
    if (!(req.session.trips || []).some((t) => t.id === trip.id)) {
      rememberTrip(req.session, trip);
      req.sessionDirty = true;
    }
    // A closed trip still opens for anyone holding the link — it just stops
    // accepting changes, and joining it is a change.
    if (trip.closedAt) return { skipWrite: true };
    if (!req.session.name) return { skipWrite: true };
    // On a full trip addMember is a no-op, and writing anyway would turn every
    // poll into a write, a version bump, and a push of the expiry.
    const before = trip.members.length;
    addMember(trip, req.session.name);
    const bound = bindDevice(trip, req);
    if (trip.members.length === before && !bound) return { skipWrite: true };
    return undefined;
  }, { allowClosed: true });
  if (req.sessionDirty) await store.saveSession(req.sid, req.session);
}));

// ---------- trip settings ----------
trips.patch("/:id", wrap(async (req, res) => {
  const { name, baseCurrency } = req.body || {};
  await updateTrip(req, res, async (trip) => {
    if (typeof name === "string") {
      const clean = cleanName(name, 40);
      if (!clean) return { error: "Give the trip a name." };
      trip.name = clean;
      // Keep the device's "your trips" list showing the current name.
      if ((req.session.trips || []).some((t) => t.id === trip.id)) {
        rememberTrip(req.session, trip);
        req.sessionDirty = true;
      }
    }

    if (baseCurrency) {
      const base = await resolveBase(baseCurrency, null);
      if (!base) return { error: "We don't have exchange rates for that currency." };
      if (base !== trip.baseCurrency) {
        trip.baseCurrency = base;
        // Every pinned rate pointed at the old base, so they are all now wrong.
        // Re-price the whole trip; anything we can't quote asks for a manual rate.
        for (const receipt of trip.receipts) await pinRate(receipt, base);
      }
    }
    return undefined;
  });
  if (req.sessionDirty) await store.saveSession(req.sid, req.session);
}));

trips.post("/:id/members", wrap(async (req, res) => {
  const name = cleanName(req.body?.name);
  if (!name) return res.status(400).json({ error: "A name is required." });
  await updateTrip(req, res, (trip) => {
    const before = trip.members.length;
    if (!addMember(trip, name)) return { error: `A trip tops out at ${MAX_MEMBERS} people.` };
    // Already on the roster: nothing to write, and no reason to make every
    // other client repaint.
    if (trip.members.length === before) return { skipWrite: true };
    return undefined;
  });
}));

/**
 * Rename someone everywhere they appear.
 *
 * Claiming is keyed on your session name, so changing it mid-trip used to fork
 * you in two: the old name kept the claims and the debt, the new one arrived
 * with nothing, and the app cheerfully told you you were square while the
 * settle-up still listed money against your former self — which you could
 * neither unclaim (claims follow your current name) nor remove (they are on a
 * receipt). Carrying the name across every reference is what keeps one human
 * as one person.
 */
trips.patch("/:id/members/:name", wrap(async (req, res) => {
  const from = lower(req.params.name);
  const to = cleanName(req.body?.name);
  if (!to) return res.status(400).json({ error: "A name is required." });

  await updateTrip(req, res, (trip) => {
    if (lower(to) === from) return { skipWrite: true };
    const onRoster = trip.members.some((mem) => lower(mem.name) === from);
    const clash = trip.members.some((mem) => lower(mem.name) === lower(to));
    if (!onRoster) return { status: 404, error: "That person isn't on this trip." };
    // Merging into someone who already exists would silently pool two people's
    // money; that is a different operation and not one to guess at.
    if (clash) return { error: `Someone on this trip is already called ${to}.` };

    for (const mem of trip.members) if (lower(mem.name) === from) mem.name = to;
    for (const r of trip.receipts) {
      if (lower(r.paidBy) === from) r.paidBy = to;
      r.evenAmong = (r.evenAmong || []).map((n) => (lower(n) === from ? to : n));
      for (const item of r.items || []) {
        item.claimedBy = (item.claimedBy || []).map((n) => (lower(n) === from ? to : n));
      }
    }
    // Recorded payments name people too. Missing them would leave the old name
    // holding the payment and the new one still owing it.
    for (const s of trip.settlements || []) {
      if (lower(s.from) === from) s.from = to;
      if (lower(s.to) === from) s.to = to;
      if (lower(s.by) === from) s.by = to;
    }
    return undefined;
  });
}));

trips.delete("/:id/members/:name", wrap(async (req, res) => {
  // Express has already percent-decoded the param; decoding it again throws a
  // URIError on any surviving "%" — which a name like "100% Ana" really has.
  const target = lower(req.params.name);
  await updateTrip(req, res, (trip) => {
    // Someone who has claimed something or paid for something is load-bearing.
    // evenAmong only counts on a receipt actually split that way — a leftover
    // name on an items-mode receipt is inert, and blocking on it would strand
    // that person on the roster with no way for the UI to clear them.
    const involved = trip.receipts.some(
      (r) =>
        lower(r.paidBy) === target ||
        (r.splitMode === "even" && (r.evenAmong || []).some((n) => lower(n) === target)) ||
        (r.items || []).some((i) => (i.claimedBy || []).some((n) => lower(n) === target))
    );
    if (involved) return { error: "That person is on a receipt already — unclaim their items first." };
    const before = trip.members.length;
    trip.members = trip.members.filter((m) => lower(m.name) !== target);
    // Also clear them from any inert evenAmong list. Leaving the name there
    // meant a later switch to even mode resurrected it, and the settle-up then
    // demanded money from someone the roster says isn't on the trip — with no
    // roster row left to remove them from.
    let strippedName = false;
    for (const r of trip.receipts) {
      const kept = (r.evenAmong || []).filter((n) => lower(n) !== target);
      if (kept.length !== (r.evenAmong || []).length) {
        r.evenAmong = kept;
        strippedName = true;
      }
    }
    if (trip.members.length === before && !strippedName) return { skipWrite: true };
    return undefined;
  });
}));

// ---------- receipts ----------
trips.post("/:id/receipts", wrap(async (req, res) => {
  const { image, demo, manual, merchant, currency } = req.body || {};
  const existing = await requireTrip(req, res);
  if (!existing) return;
  if (existing.receipts.length >= MAX_RECEIPTS) {
    return res.status(400).json({ error: `A trip tops out at ${MAX_RECEIPTS} receipts.` });
  }

  // Transcribe BEFORE taking the trip lock. OCR is slow and costs a request;
  // re-running it on every lost race would be wasteful and slow.
  let parsed;
  let usedDemo = false;
  if (manual) {
    parsed = { restaurant: merchant, items: [] };
  } else {
    try {
      if (demo || !HAS_KEY || !image) {
        parsed = DEMO_PARSE;
        usedDemo = true;
      } else {
        const { data, mediaType } = decodeDataUrl(image);
        await countScan(req);
        parsed = await parseReceiptImage(data, mediaType);
      }
    } catch (err) {
      console.error("add receipt failed:", err);
      // Errors we wrote are safe to show; an upstream provider's complaint is
      // neither useful to the person holding the phone nor ours to leak.
      return res.status(err.expose ? err.status : 500).json({
        error: err.expose ? err.message : "Couldn't read that receipt just now. Give it a moment and try again.",
      });
    }
  }

  // The trip's base currency is the tiebreaker for an ambiguous "$".
  const code = manual
    ? toCode(currency, existing.baseCurrency)
    : toCode(parsed.currency, existing.baseCurrency, parsed.currency_code);

  await updateTrip(req, res, async (trip) => {
    if (trip.receipts.length >= MAX_RECEIPTS) {
      return { error: `A trip tops out at ${MAX_RECEIPTS} receipts.` };
    }
    const receipt = newReceipt(trip, parsed, { currency: code, demo: usedDemo, manual: Boolean(manual) });
    if (!manual && receipt.items.length === 0) {
      return { status: 422, error: "No line items found on that photo. Try a straighter, closer shot of the receipt." };
    }
    await pinRate(receipt, trip.baseCurrency);
    trip.receipts.push(receipt);
    if (req.session.name) addMember(trip, req.session.name);
    return { extra: { receiptId: receipt.id, demoUsed: usedDemo, provider: PROVIDER } };
  });
}));

trips.patch("/:id/receipts/:rid", wrap(async (req, res) => {
  const { merchant, tipPercent, splitMode, evenAmong, paidBy, tax, fxRate, currency } = req.body || {};
  await updateTrip(req, res, async (trip) => {
  const receipt = trip.receipts.find((r) => r.id === req.params.rid);
  if (!receipt) return { status: 404, error: "That receipt is no longer on this trip." };

  if (typeof merchant === "string") receipt.merchant = cleanName(merchant, 60);

  if (typeof tipPercent === "number" && tipPercent >= 0 && tipPercent <= 100) {
    receipt.tipPercent = Math.round(tipPercent);
  }

  if (typeof tax === "number" && tax >= 0) {
    const f = minorFactor(receipt.currency);
    receipt.tax = Math.round(tax * f) / f;
  }

  if (splitMode === "items" || splitMode === "even") {
    receipt.splitMode = splitMode;
    // Falling into even mode with nobody named would split the bill among
    // no one, so default it to everybody on the trip.
    if (splitMode === "even" && !(receipt.evenAmong || []).length) {
      receipt.evenAmong = trip.members.map((m) => m.name);
    }
  }

  // Putting someone on a receipt is what makes them owe or be owed money, so
  // these paths have to respect the roster cap too — otherwise the settle-up
  // ends up naming people who can be neither added nor removed.
  if (Array.isArray(evenAmong)) {
    const seen = new Set();
    const wanted = evenAmong
      .map((n) => cleanName(n))
      .filter((n) => n && !seen.has(lower(n)) && seen.add(lower(n)))
      .slice(0, MAX_MEMBERS);
    for (const n of wanted) {
      if (!addMember(trip, n)) return { error: `A trip tops out at ${MAX_MEMBERS} people.` };
    }
    receipt.evenAmong = wanted;
  }

  if (typeof paidBy === "string") {
    const payer = cleanName(paidBy);
    if (payer && !addMember(trip, payer)) return { error: `A trip tops out at ${MAX_MEMBERS} people.` };
    receipt.paidBy = payer;
  }

  // Changing the currency after the fact (the model misread "Q" as "$")
  // re-prices the receipt against the trip base. Only on an actual change:
  // re-pinning on a no-op PATCH would throw away a hand-typed rate.
  if (typeof currency === "string" && isCurrencyCode(currency)) {
    const next = currency.trim().toUpperCase();
    if (next !== receipt.currency) {
      receipt.currency = next;
      await pinRate(receipt, trip.baseCurrency);
    }
  }

  // A hand-typed rate always wins over the pinned one.
  if (fxRate !== undefined) {
    if (receipt.currency === trip.baseCurrency) {
      return { error: `This receipt is already in ${trip.baseCurrency} — it needs no exchange rate.` };
    }
    // Bounded because the rate feeds integer money math: a wild value pushes
    // totals past the safe integer range and the arithmetic stops being exact.
    // The widest real-world pair sits far inside this.
    if (typeof fxRate !== "number" || !Number.isFinite(fxRate) || fxRate < 1e-6 || fxRate > 1e6) {
      return { error: "That exchange rate doesn't look right." };
    }
    receipt.fxRate = fxRate;
    receipt.fxSource = "manual";
    receipt.fxAsOf = Date.now();
  }
  return undefined;
  });
}));

trips.delete("/:id/receipts/:rid", wrap(async (req, res) => {
  await updateTrip(req, res, (trip) => {
    const idx = trip.receipts.findIndex((r) => r.id === req.params.rid);
    if (idx === -1) return { status: 404, error: "That receipt is no longer on this trip." };
    trip.receipts.splice(idx, 1);
    return undefined;
  });
}));

// ---------- claiming ----------
trips.post("/:id/receipts/:rid/claim", wrap(async (req, res) => {
  const person = req.session.name; // identity is server-side
  if (!person) return res.status(400).json({ error: "Set your name first." });
  const { itemId, claimed } = req.body || {};

  await updateTrip(req, res, (trip) => {
    const receipt = trip.receipts.find((r) => r.id === req.params.rid);
    if (!receipt) return { status: 404, error: "That receipt is no longer on this trip." };
    const item = (receipt.items || []).find((i) => i.id === itemId);
    if (!item) return { status: 404, error: "Item not found." };

    const has = (item.claimedBy || []).some((n) => lower(n) === lower(person));
    // Re-claiming something you already have (or releasing what you never had)
    // changes nothing — don't write, and don't make every other client repaint.
    // This has to come BEFORE addMember: on a skipWrite we return the in-memory
    // trip without saving it, so any mutation above would be handed to the
    // caller as if it had been stored, leaving them holding a document that
    // disagrees with the server under the same version number.
    if (Boolean(claimed) === has) return { skipWrite: true };
    // Claiming puts you on the hook for money, so it has to respect the cap.
    if (!addMember(trip, person)) return { error: `A trip tops out at ${MAX_MEMBERS} people.` };

    if (claimed) item.claimedBy.push(person);
    else item.claimedBy = item.claimedBy.filter((n) => lower(n) !== lower(person));
    return undefined;
  });
}));

trips.post("/:id/receipts/:rid/items", wrap(async (req, res) => {
  const name = cleanName(req.body?.name, 60);
  await updateTrip(req, res, (trip) => {
    const receipt = trip.receipts.find((r) => r.id === req.params.rid);
    if (!receipt) return { status: 404, error: "That receipt is no longer on this trip." };
    if (receipt.items.length >= MAX_ITEMS) return { error: `A receipt tops out at ${MAX_ITEMS} lines.` };

    // Quantize to the receipt currency's own precision — three decimals for a
    // dinar, none for a yen — rather than assuming everything has cents.
    const f = minorFactor(receipt.currency);
    const price = Math.round(Number(req.body?.price) * f) / f;
    // The ceiling is not pedantry: an enormous price rounds to Infinity, which
    // JSON.stringify writes as null, permanently corrupting the stored receipt.
    if (!name || !(price > 0) || !Number.isFinite(price) || price > MAX_PRICE) {
      return { error: "Item needs a name and a sensible price." };
    }

    // nextId reads the freshly-loaded receipt, so a retry cannot hand two
    // callers the same item id.
    receipt.items.push({ id: nextId(receipt.items, "i"), name, price, claimedBy: [] });
    receipt.subtotal = Math.round((receipt.subtotal + price) * f) / f;
    return undefined;
  });
}));

trips.delete("/:id/receipts/:rid/items/:itemId", wrap(async (req, res) => {
  await updateTrip(req, res, (trip) => {
    const receipt = trip.receipts.find((r) => r.id === req.params.rid);
    if (!receipt) return { status: 404, error: "That receipt is no longer on this trip." };
    const idx = receipt.items.findIndex((i) => i.id === req.params.itemId);
    if (idx === -1) return { status: 404, error: "Item not found." };
    const [removed] = receipt.items.splice(idx, 1);
    const f = minorFactor(receipt.currency);
    receipt.subtotal = Math.round((receipt.subtotal - removed.price) * f) / f;
    return undefined;
  });
}));

// ---------- settling up ----------
// Recording a payment is the one write that says "money actually changed
// hands." It never edits a receipt; it just cancels that much of the debt.

/** Someone who is on the trip at all — you can only settle with those. */
function knownName(trip, raw) {
  const want = lower(cleanName(raw));
  if (!want) return "";
  const s = tripSummary(trip);
  const hit = s.people.find((p) => lower(p.name) === want)
    || (trip.members || []).find((m) => lower(m.name) === want);
  return hit ? hit.name : "";
}

trips.post("/:id/settlements", wrap(async (req, res) => {
  const { from, to, amount } = req.body || {};
  let notify = null;
  await updateTrip(req, res, (trip) => {
    const payer = knownName(trip, from);
    const payee = knownName(trip, to);
    if (!payer || !payee) return { error: "Both people need to be on this trip." };
    if (lower(payer) === lower(payee)) return { error: "That's the same person." };

    const factor = minorFactor(trip.baseCurrency || "USD");
    const units = Math.round(Number(amount) * factor);
    if (!Number.isFinite(units) || units <= 0) return { error: "Enter how much was paid." };

    const seq = (trip.settlements || []).reduce((n, s) => Math.max(n, Number(String(s.id).slice(1)) || 0), 0);
    (trip.settlements ||= []).push({
      id: `s${seq + 1}`,
      from: payer,
      to: payee,
      units,
      at: Date.now(),
      by: req.session.name || "",
    });
    notify = { from: payer, to: payee, units };
    return undefined;
  });
  // Deliberately after updateTrip resolves: a notification must never be the
  // reason recording a payment fails, and it must never fire for a write that
  // lost its compare-and-set race.
  if (notify) {
    const trip = await store.getTrip(String(req.params.id || "").toUpperCase());
    if (trip) notifyPayment({ trip, ...notify }).catch(() => {});
  }
}));

trips.delete("/:id/settlements/:sid", wrap(async (req, res) => {
  await updateTrip(req, res, (trip) => {
    const list = trip.settlements || [];
    const i = list.findIndex((s) => s.id === req.params.sid);
    if (i === -1) return { error: "That payment is already gone.", status: 404 };
    list.splice(i, 1);
    return undefined;
  });
}));

// ---------- closing ----------
trips.post("/:id/close", wrap(async (req, res) => {
  let closedTrip = null;
  await updateTrip(req, res, (trip) => {
    if (trip.closedAt) return { skipWrite: true };
    trip.closedAt = Date.now();
    trip.closedBy = req.session.name || "";
    closedTrip = trip;
    return undefined;
  }, { allowClosed: true });
  if (closedTrip) notifyTripClosed({ trip: closedTrip, by: closedTrip.closedBy || "" }).catch(() => {});
}));

trips.post("/:id/reopen", wrap(async (req, res) => {
  await updateTrip(req, res, (trip) => {
    if (!trip.closedAt) return { skipWrite: true };
    trip.closedAt = null;
    trip.closedBy = "";
    return undefined;
  }, { allowClosed: true });
}));

export default trips;
