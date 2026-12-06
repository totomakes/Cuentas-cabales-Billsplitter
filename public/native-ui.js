/*
 * The parts of the product that only exist inside the app.
 *
 * The website is one page you arrive at with a code — it has no "sections", so
 * a tab bar there would be four buttons pointing at the screen you're already
 * on. The app is different: it is on the home screen, it is opened cold, and it
 * has to answer "what do I have going on?" before anyone types anything. That
 * is what VIAJES and ACTIVIDAD are for, and why every export here is inert on
 * the web (`tabBarView` returns "" and nothing routes to the two screens).
 *
 * Same rule as bridge.js: nothing in here may throw. A failed fetch degrades to
 * a plainer card, never to a blank screen.
 */

import { S } from "./strings.js";
import { state, api, esc, m, render } from "./core.js";
import { isNative, tap } from "./bridge.js";

// ---------- shared bits ----------
const lower = (s) => String(s || "").trim().toLowerCase();

/**
 * Person colours, copied from trip.js rather than imported because they are
 * module-private there — and duplicating eight hex values is cheaper than
 * widening trip.js's public surface for a cosmetic. You are always ink, so the
 * same face means "you" on every screen in the app.
 */
const TRIP_HUES = ["#c9862e", "#2e7d4f", "#1565c0", "#8e44ad", "#00838f", "#b23425", "#ad1457", "#4527a0"];
function hueFor(name, members) {
  if (lower(name) === lower(state.me)) return "#1c1a16";
  const others = (members || []).map((x) => lower(x.name)).filter((n) => n !== lower(state.me));
  const i = others.indexOf(lower(name));
  return TRIP_HUES[(i < 0 ? 0 : i) % TRIP_HUES.length];
}
function face(name, members) {
  const letter = (String(name || "").trim()[0] || "?").toUpperCase();
  return `<span class="face" style="--hue:${hueFor(name, members)}" aria-hidden="true">${esc(letter)}</span>`;
}

/** "hace 4 min" */
function since(ts) {
  if (!ts) return "";
  const secs = Math.max(0, Math.round((Date.now() - ts) / 1000));
  if (secs < 60) return S.justNow;
  const mins = Math.round(secs / 60);
  if (mins < 60) return S.ago(mins, "min");
  const hours = Math.round(mins / 60);
  if (hours < 24) return S.ago(hours, "h");
  const days = Math.round(hours / 24);
  if (days < 7) return S.ago(days, "d");
  return new Date(ts).toLocaleDateString(S.locale, { month: "short", day: "numeric" });
}

/** "You paid Beto" / "Ana paid you" — mirrors trip.js's who(), which never
 *  leaves the reader working out which direction the money went. */
function who(from, to, tense) {
  const f = S.pay[tense];
  const meFrom = lower(from) === lower(state.me);
  const meTo = lower(to) === lower(state.me);
  if (meFrom) return f.fromMe(esc(to));
  if (meTo) return f.toMe(esc(from));
  return f.other(esc(from), esc(to));
}

// ---------- tab bar ----------
/**
 * Three tabs, not four.
 *
 * "Tú" earns its slot because it is what the app gives you that the free website
 * cannot: history across devices, what has happened since you last looked, and
 * where people should send your money back. Activity lives inside it rather
 * than as a fourth tab — on its own it was one thin screen; here it is the
 * reason to open the tab at all.
 *
 * The glyphs are inline SVG on a shared 24×24 box with one stroke weight. As
 * characters (⌂ ✈ ◉ @) they came from four different type designs and rendered
 * at visibly different cap heights and weights.
 */
const ICON = {
  home: '<path d="M4 11 12 4l8 7v8a1 1 0 0 1-1 1h-4v-6H9v6H5a1 1 0 0 1-1-1z"/>',
  trips: '<path d="M3 13.5 21 7l-2.5 6.5L21 20l-5.5-2.5L11 21l-1-5.5z"/>',
  you: '<path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"/><path d="M4 20a8 8 0 0 1 16 0"/>',
};
const TABS = [
  { id: "home", label: S.navHome },
  { id: "trips", label: S.navTrips },
  { id: "you", label: S.navYou },
];

/**
 * The bottom bar. MUST be rendered into #dock: `.receipt` carries a transform
 * (which makes it the containing block for `position: fixed`) and a clip-path
 * (which clips whatever survives), so a bar rendered inside #app is neither
 * fixed nor visible. This was shipped broken once already.
 */
export function tabBarView(activeTab = "home") {
  if (!isNative) return ""; // the website has no sections to switch between
  return `
    <nav class="nv-tabbar" aria-label="${S.sections}">
      ${TABS.map((t) => {
        const on = t.id === activeTab;
        return `
        <button class="nv-tab" type="button" data-tab="${t.id}" ${on ? 'aria-current="page"' : ""}>
          <svg class="nv-glyph" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true"
               fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">
            ${ICON[t.id]}
          </svg>
          <span class="nv-label">${esc(t.label)}</span>
        </button>`;
      }).join("")}
    </nav>`;
}

/** `onGo(tabId)` — one of home | trips | you. */
export function bindTabBar(onGo) {
  document.querySelectorAll(".nv-tabbar [data-tab]").forEach((btn) => {
    btn.addEventListener("click", () => {
      // A tab switch replaces the whole screen with no other feedback; without
      // the haptic the app feels like it dropped the tap on a slow render.
      tap();
      onGo?.(btn.dataset.tab);
    });
  });
}

// ---------- VIAJES ----------
/**
 * `state.myTrips` carries only `{id, name, at}`, so a list of trips can say
 * nothing about money. The hero card needs a total, and the only way to get one
 * is to ask the server.
 *
 * ONE trip is fetched — the most recent — and the answer is cached for the
 * session. Fetching all of them would turn opening a tab into N requests on a
 * phone connection, for numbers nobody reads past the first card.
 */
const heroCache = new Map(); // tripId -> { trip, summary } | null (we tried, it failed)
let heroPending = "";

function hero(id) {
  if (!id) return null;
  if (heroCache.has(id)) return heroCache.get(id);
  if (heroPending === id) return null; // in flight — render the plain card meanwhile
  heroPending = id;
  (async () => {
    try {
      heroCache.set(id, await api(`/api/trips/${encodeURIComponent(id)}`));
    } catch {
      // Deliberately silent, and NOT routed through attempt(): a decoration
      // that failed to load must not put a red error line above someone's
      // trips. The cached null makes the plain card permanent for this session
      // instead of retrying on every repaint.
      heroCache.set(id, null);
    }
    heroPending = "";
    render(); // the cache is now warm; the repaint is what upgrades the card
  })();
  return null;
}

/** A trip we know only the name and code of. */
function plainRow(t) {
  return `
    <button class="nv-trip" type="button" data-trip-open="${esc(t.id)}">
      <span class="nv-trip-main">
        <span class="nv-trip-name">✈ ${esc(t.name || S.tripFallbackName)}</span>
        <span class="nv-trip-code">${esc(t.id)}</span>
      </span>
      <span class="nv-chev" aria-hidden="true">›</span>
    </button>`;
}

/** The most recent trip, with the numbers, once they've arrived. */
function heroCard(t, data) {
  const { trip, summary } = data;
  const base = summary.base;
  const meRow = summary.people.find((p) => lower(p.name) === lower(state.me));
  const receipts = (trip.receipts || []).length;
  const people = summary.people.length;

  // Three different facts, three different sentences. "You're square" printed
  // for someone who has claimed nothing tells them they've settled up when
  // they haven't started.
  const untouched = !meRow || (meRow.owed === 0 && meRow.paid === 0 && !meRow.settledOut && !meRow.settledIn);
  const stand = untouched
    ? S.nothingAssigned
    : meRow.net === 0
      ? S.square
      : meRow.net > 0
        ? S.youAreOwed(m(meRow.net, base))
        : S.youOwe(m(Math.abs(meRow.net), base));

  return `
    <button class="nv-hero" type="button" data-trip-open="${esc(trip.id)}">
      <span class="nv-hero-top">
        <span class="nv-hero-line">
          <span class="nv-hero-name">✈ ${esc(trip.name || S.tripFallbackName)}</span>
          <span class="nv-hero-code">${esc(trip.id)}</span>
        </span>
        <span class="nv-hero-total">${m(summary.billed, base)}</span>
        <span class="nv-hero-meta">${S.receiptCount(receipts)} · ${people} ${people === 1 ? S.person : S.people} · ${S.inBase(esc(base))}</span>
      </span>
      <span class="nv-hero-foot">
        <span class="nv-hero-stand ${!untouched && meRow.net === 0 ? "ok" : ""}">${esc(stand)}</span>
        <span class="nv-chev" aria-hidden="true">›</span>
      </span>
    </button>`;
}

/**
 * One header for every app screen.
 *
 * Two screens opened with the 56px wordmark and two with a 24px title, so
 * switching tabs moved the header by ~180px — which is what made the tab bar
 * read as bolted onto a website rather than navigation between peers.
 */
export function screenHead(title, { account = true } = {}) {
  if (!isNative) return "";
  return `
    <div class="nv-head">
      <span class="nv-title">${esc(title)}</span>
      ${account ? `<button class="nv-acct" id="go-account" type="button" aria-label="${S.accountLabel}">${esc(initialOf())}</button>` : ""}
    </div>
    <hr class="rule" />`;
}
function initialOf() {
  const n = (state.user && state.user.name) || state.me || "";
  return (n.trim()[0] || "@").toUpperCase();
}

export function tripsView() {
  const trips = state.myTrips || [];
  const newBtn = `<button class="nv-new" type="button" id="new-trip-btn">${S.newTrip}</button>`;

  if (!trips.length) {
    return `
      ${screenHead(S.navTrips.toUpperCase())}
      <p class="nv-empty">${S.noTripsYet}</p>
      <p class="small center">${S.tripsBlurb}</p>
      ${newBtn}`;
  }

  const [first, ...rest] = trips;
  const data = hero(first.id);
  return `
    ${screenHead(S.navTrips.toUpperCase())}
    <div class="nv-trips">
      ${data ? heroCard(first, data) : plainRow(first)}
      ${rest.map(plainRow).join("")}
    </div>
    ${newBtn}`;
}

/** `onOpen(tripId)`. #new-trip-btn is deliberately NOT wired here — starting a
 *  trip is the caller's flow (name, base currency), not this module's. */
export function bindTrips({ onOpen, onNew } = {}) {
  // Shipped unwired once: a dead primary button on the emptiest screen there is.
  document.getElementById("new-trip-btn")?.addEventListener("click", () => { tap(); onNew?.(); });
  document.querySelectorAll("[data-trip-open]").forEach((btn) => {
    btn.addEventListener("click", () => {
      tap();
      onOpen?.(btn.dataset.tripOpen);
    });
  });
}

// ---------- ACTIVIDAD ----------
/**
 * There is no activity API, and inventing one client-side is not the same as
 * inventing events: everything below is a fact already sitting in memory, just
 * sorted by when it happened. Nothing here fabricates a row to fill the screen.
 *
 * The source is whichever trip is loaded — the open one, or the one the VIAJES
 * hero already fetched. No extra request is made for this screen.
 */
function source() {
  if (state.trip && state.summary) return { trip: state.trip, summary: state.summary };
  for (const t of state.myTrips || []) {
    const cached = heroCache.get(t.id);
    if (cached && cached.trip && cached.summary) return cached;
  }
  return null;
}

function events(src) {
  const { trip, summary } = src;
  const base = summary.base;
  const members = trip.members || [];
  const rows = [];

  // Money that actually changed hands.
  for (const p of trip.settlements || []) {
    rows.push({
      at: p.at || 0,
      face: face(p.from, members),
      text: `${who(p.from, p.to, "paid")} ${m(p.units, base)}`,
    });
  }

  // A receipt nobody has claimed paying for. This is the one thing that
  // silently breaks the settle-up, so it warns and it offers the fix.
  for (const r of trip.receipts || []) {
    if (r.paidBy) continue;
    const sr = (summary.receipts || []).find((x) => x.id === r.id);
    const amount = sr ? ` ${m(sr.baseTotal, base)}` : "";
    rows.push({
      at: r.createdAt || 0,
      warn: true,
      face: `<span class="face" style="--hue:var(--ochre)" aria-hidden="true">!</span>`,
      text: `<b>${esc(r.merchant || S.aReceipt)}</b>${amount} ${S.hasNoPayer}`,
      action: { label: S.setPayer, id: trip.id },
    });
  }

  // Value sitting outside the split: the transfers can balance while whoever
  // fronted this is still down.
  if (summary.unassigned > 0) {
    const last = (trip.receipts || []).reduce((max, r) => Math.max(max, r.createdAt || 0), 0);
    rows.push({
      at: last || trip.createdAt || 0,
      warn: true,
      face: `<span class="face" style="--hue:var(--ochre)" aria-hidden="true">?</span>`,
      text: S.stillUnclaimed(m(summary.unassigned, base), esc(trip.name || S.theTrip)),
      action: { label: S.claim, id: trip.id },
    });
  }

  if (trip.closedAt) {
    rows.push({
      at: trip.closedAt,
      face: `<span class="face" style="--hue:var(--ok)" aria-hidden="true">✓</span>`,
      text: S.wasClosed(esc(trip.name || S.theTrip), trip.closedBy ? esc(trip.closedBy) : ""),
    });
  }

  // Newest first, and capped: this is a glance, not an audit log.
  return rows.sort((a, b) => b.at - a.at).slice(0, 20);
}

export function activityView({ bare = false } = {}) {
  const src = source();
  const rows = src ? events(src) : [];

  if (!rows.length) {
    return `
      ${bare ? `<hr class="rule" /><p class="small upper center">${S.activity}</p>` : screenHead(S.activity.toUpperCase())}
      <p class="nv-empty">${S.nothingToReport}</p>
      <p class="small center">${S.activityBlurb}</p>`;
  }

  return `
    ${bare ? `<hr class="rule" /><p class="small upper center">${S.activity}</p>` : screenHead(S.activity.toUpperCase())}
    <div class="nv-feed">
      ${rows.map((e) => `
        <div class="nv-act ${e.warn ? "warn" : ""}">
          ${e.face}
          <span class="nv-act-body">
            <span class="nv-act-text">${e.text}</span>
            <span class="nv-act-when">${esc(since(e.at))}</span>
          </span>
          ${e.action ? `<button class="nv-pill" type="button" data-activity-open="${esc(e.action.id)}">${esc(e.action.label)}</button>` : ""}
        </div>`).join("")}
    </div>`;
}

/** `onOpen(tripId)` — every actionable row leads back into the trip it's about. */
export function bindActivity({ onOpen } = {}) {
  document.querySelectorAll("[data-activity-open]").forEach((btn) => {
    btn.addEventListener("click", () => {
      tap();
      onOpen?.(btn.dataset.activityOpen);
    });
  });
}
