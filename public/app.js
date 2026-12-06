/* CUENTAS CABALES — client shell: identity, routing, and the landing page. */

import {
  state, api, esc, render, setRenderer,
  brandBlock, fileToResizedDataURL, stopPolling,
} from "./core.js";
import { S } from "./strings.js";
import { createTab, createManualTab, joinTab, loadTab, refreshTab, tabView, tabBar, bindTab } from "./tab.js";
import { accountView, bindAccount } from "./account.js";
import { tabBarView, bindTabBar, tripsView, bindTrips, activityView, bindActivity, screenHead } from "./native-ui.js";
import { isNative, initNativeShell, registerForPush, bindDeepLinks, bindPushTaps } from "./bridge.js";
import { signInWithApple, signInWithGoogle, signInAvailable } from "./signin.js";
import { ACCOUNTS_ENABLED } from "./account.js";
import {
  createTrip, joinTrip, loadTrip, refreshTrip, addReceipt,
  tripView, tripBar, bindTrip, currencyOptions,
} from "./trip.js";

const app = document.getElementById("app");
const dock = document.getElementById("dock");
const photoInput = document.getElementById("photo-input");

// ---------- routing ----------
/** `/t/CODE` is one check; `/tr/CODE` is a whole trip. */
function route() {
  if (location.pathname === "/you") return { kind: "account", id: null };
  if (location.pathname === "/trips") return { kind: "trips", id: null };
  const trip = location.pathname.match(/^\/tr\/([A-Za-z0-9]+)/);
  if (trip) return { kind: "trip", id: trip[1].toUpperCase() };
  const tab = location.pathname.match(/^\/t\/([A-Za-z0-9]+)/);
  if (tab) return { kind: "tab", id: tab[1].toUpperCase() };
  return { kind: "home", id: null };
}

function goHome() {
  stopPolling();
  state.tab = null;
  state.trip = null;
  state.summary = null;
  state.openReceipt = null;
  state.error = "";
  state.notFound = null;
  history.pushState(null, "", "/");
  render();
}

// ---------- identity ----------
/**
 * The name is asked for when it's needed, not on arrival.
 *
 * Gating the whole app on identity meant a first-time visitor to `/` saw one
 * text field and nothing else — no explanation, no demo, and no sign of the
 * "no accounts · no app · just a code" promise, which is the entire pitch. A
 * link to a tab or trip is different: there the visitor already has intent, so
 * the gate is the right first screen.
 */
let gatePending = null; // an action waiting on a name

function needsName() {
  if (!state.meLoaded || state.me) return false;
  return Boolean(gatePending) || route().kind !== "home";
}

/** Run `action` now if we know who this is, otherwise ask first. */
function withName(action) {
  if (state.me) { action(); return; }
  gatePending = action;
  render();
  document.getElementById("name-input")?.focus();
}

async function loadMe() {
  try {
    const me = await api("/api/me");
    state.me = me.name || "";
    state.returning = me.returning;
    state.ocrAvailable = Boolean(me.ocr);
    state.user = me.user || null;
    state.pushAvailable = Boolean(me.push);
    state.myTrips = me.trips || [];
    if (me.env) showEnvBadge(me.env);
  } catch { /* offline — gate will re-ask */ }
  state.meLoaded = true;
}

// A small fixed ribbon so testers always know they're on a non-production build.
function showEnvBadge(env) {
  if (document.getElementById("env-badge")) return;
  const b = document.createElement("div");
  b.id = "env-badge";
  b.textContent = env;
  b.title = S.envBadgeTitle;
  document.body.appendChild(b);
}

async function saveName(name) {
  const clean = String(name || "").trim();
  if (!clean) {
    state.error = S.needAName;
    return false;
  }
  if (clean === state.me) return true;
  const previous = state.me;
  try {
    const { name: saved } = await api("/api/me", { method: "POST", body: JSON.stringify({ name: clean }) });
    state.me = saved;
    state.error = "";
    // Claiming is keyed on your name, so a rename inside an open trip has to
    // carry your claims and payments across — otherwise you fork in two and
    // the money stays with the version of you that no longer exists.
    if (state.trip) {
      if (previous) await renameInTrip(previous, saved);
      await refreshTrip();
    }
    return true;
  } catch (err) {
    state.error = err.message;
    return false;
  }
}

async function renameInTrip(from, to) {
  try {
    await api(`/api/trips/${state.trip.id}/members/${encodeURIComponent(from)}`, {
      method: "PATCH",
      body: JSON.stringify({ name: to }),
    });
  } catch (err) {
    // You may simply not have been on this trip under the old name, which is
    // fine. A name clash is worth saying out loud.
    if (!/isn't on this trip/i.test(err.message)) state.error = err.message;
  }
}

// ---------- shared bits ----------
const busyOn = (id) => Boolean(state.busy) && state.busyId === id;
const spinner = (id, label) => (busyOn(id) ? `<span class="spin">◴</span> ${esc(state.busy)}` : label);
const halted = () => (state.busy ? "disabled" : "");

/** The error for one control, rendered next to it rather than at the top. */
const inlineError = (id) =>
  state.error && state.errorAt === id ? `<p class="error-inline" role="alert">${esc(state.error)}</p>` : "";

/** Pull a tab/trip code out of whatever got pasted — a bare code or a full link. */
function readCode(raw) {
  const text = String(raw || "").trim();
  const link = text.match(/\/(?:t|tr)\/([A-Za-z0-9]{4,6})/i);
  if (link) return link[1].toUpperCase();
  return text.replace(/[^A-Za-z0-9]/g, "").toUpperCase();
}

// ---------- views ----------
function nameGateView() {
  const { kind, id } = route();
  // We have already fetched whatever they're joining, so name it. "JOINING TAB
  // TS4P" asked a stranger to identify themselves into an anonymous money
  // context while the restaurant, the item count and the total sat in memory.
  const joining = state.tab
    ? {
        title: state.tab.restaurant || "a tab",
        meta: S.itemCount(state.tab.items.length),
      }
    : state.trip
      ? { title: state.trip.name || S.aTrip, meta: S.receiptCount((state.trip.receipts || []).length) }
      : null;

  const heading = joining
    ? `<div class="join-context">
         <div class="jc-name">${esc(joining.title)}</div>
         <div class="jc-meta">${esc(joining.meta)} · ${S.codeIs(esc(id || ""))}</div>
         <div class="jc-safe">${S.nobodyPays}</div>
       </div>`
    : `<p class="center upper small">${kind === "home" ? S.beforeWeStart : S.welcome}</p>`;

  // If a host already built a roster, offer those names so a friend adopts
  // their existing entry instead of free-typing a variant and splitting the
  // bill in two.
  const roster = (state.tab && state.tab.roster) || [];
  const adopt = roster.length ? `
    <hr class="rule faint" />
    <p class="center small" style="margin-top:12px;"><b>${S.whichOneAreYou}</b></p>
    <div class="adopt-chips">
      ${roster.map((n) => `<button class="adopt-chip" data-adopt="${esc(n)}">${esc(n)}</button>`).join("")}
    </div>
    <p class="center small" style="margin:12px 0 2px;">${S.gateNotListed}</p>
  ` : "";

  return `
    ${brandBlock()}
    <p class="tagline">${S.tagline}</p>
    <hr class="rule" />
    ${heading}

    ${state.error ? `<p class="error-note" role="alert">${esc(state.error)}</p>` : ""}
    ${adopt}
    <form id="name-form" style="margin-top:16px;">
      <label class="sr-only" for="name-input">${S.gateNameLabel}</label>
      <div class="name-sticker">
        <div class="ns-band">${S.gateAsk}</div>
        <div class="ns-body">
          <input class="ns-input" id="name-input" placeholder="${S.gateNamePlaceholder}" maxlength="24"
                 autocomplete="given-name" enterkeyhint="go" required />
        </div>
      </div>
      <p class="center small" style="margin-top:14px;">${S.gateWhy}</p>
      <button class="btn stamp" type="submit" style="margin-top:10px;">${S.gateSubmit}</button>
    </form>
    <p class="footer-note">${S.gateFootnote}</p>
  `;
}

/** A dead link keeps its URL, so refreshing or re-tapping it can still work. */
function notFoundView() {
  const { kind, code } = state.notFound;
  const what = kind === "trip" ? S.notFoundTrip : S.notFoundTab;
  return `
    ${brandBlock()}
    <p class="tagline">${S.tagline}</p>
    <hr class="rule" />
    <p class="center upper small">${S.notFoundTitle}</p>
    <p class="center" style="margin:10px 0;">${S.notFoundBody(what, esc(code))}</p>
    <p class="center small">${S.notFoundHint}</p>
    ${state.error ? `<p class="error-note" role="alert">${esc(state.error)}</p>` : ""}
    <button class="btn stamp" id="retry-btn" ${halted()} style="margin-top:14px;">
      ${spinner("retry-btn", S.retry)}
    </button>
    <div class="join-row" style="margin-top:12px;">
      <label class="sr-only" for="join-code">${S.codeLabel}</label>
      <input class="field code wide" id="join-code" maxlength="40" placeholder="${S.codePlaceholder}"
             value="${esc(state.joinCode || code || "")}" autocapitalize="characters" autocomplete="off" />
      <button class="btn ghost" id="join-btn" ${halted()}>${spinner("join-btn", S.join)}</button>
    </div>
    ${inlineError("join-btn")}
    <hr class="rule faint" />
    <button class="btn ghost" id="home-btn">${S.startSomethingNew}</button>
  `;
}

/**
 * The app's home.
 *
 * The website's landing page is a conversion page: a 56px wordmark, chips
 * reading "NO ACCOUNTS · NO DOWNLOAD · JUST A CODE", two sample tabs and a
 * footer tagline. Shown inside a downloaded app that is roughly half a screen
 * of marketing aimed at someone who has already bought in — and it tells them
 * there is no download while they hold the download. The app gets the actions
 * and nothing else; trips live in the Viajes tab, so they are not repeated here.
 */
function nativeHomeView() {
  return `
    ${screenHead(S.navHome.toUpperCase())}
    <p class="small upper center">${S.sharedACode}</p>
    <div class="join-row">
      <label class="sr-only" for="join-code">${S.codeLabel}</label>
      <input class="field code wide" id="join-code" maxlength="40" placeholder="${S.codePlaceholder}"
             value="${esc(state.joinCode)}" autocapitalize="characters" autocomplete="off" inputmode="text" />
      <button class="btn ghost" id="join-btn" ${halted()}>${spinner("join-btn", S.join)}</button>
    </div>
    ${inlineError("join-btn")}
    <hr class="rule" />
    ${state.error && !state.errorAt ? `<p class="error-note" role="alert">${esc(state.error)}</p>` : ""}
    <button class="btn stamp" id="scan-btn" ${halted()}>
      ${spinner("scan-btn", state.ocrAvailable ? S.scan : S.scanSample)}
    </button>
    <button class="btn ghost" id="manual-btn" ${halted()} style="margin-top:10px;">${S.manual}</button>
    <button class="btn ghost" id="trip-btn" ${halted()} style="margin-top:10px;">${S.startTrip}</button>
    ${state.tripFormOpen ? `
      <form class="trip-form" id="trip-form">
        <label class="sr-only" for="trip-name-input">${S.tripNameLabel}</label>
        <input class="field" id="trip-name-input" placeholder="${S.tripNamePlaceholder}" maxlength="40" autofocus />
        <label class="small upper" for="trip-base-input">${S.tripTotalIn}</label>
        <select class="field" id="trip-base-input">${currencyOptions("USD")}</select>
        <button class="btn stamp" type="submit" ${halted()} style="margin-top:10px;">${spinner("trip-submit", S.tripSubmit)}</button>
        <button class="copy-btn" type="button" id="trip-cancel" style="margin-top:8px;">${S.cancel}</button>
      </form>` : ""}
  `;
}

function landingView() {
  const mine = state.myTrips.length
    ? `
      <hr class="rule faint" />
      <p class="small upper center">${S.yourTrips}</p>
      <div class="trip-list">
        ${state.myTrips.map((t) => `
          <button class="trip-link" data-trip="${esc(t.id)}">
            <span class="t-name">✈ ${esc(t.name || S.tripFallbackName)}</span>
            <span class="t-code">${esc(t.id)}</span>
          </button>`).join("")}
      </div>`
    : "";

  return `
    ${brandBlock()}
    <p class="tagline">${S.tagline}</p>
    <div class="promise">
      <span>${S.promiseNoAccounts}</span><span>${S.promiseNoDownload}</span><span>${S.promiseJustACode}</span>
    </div>
    <hr class="rule" />

    <p class="small upper center">${S.sharedACode}</p>
    <div class="join-row">
      <label class="sr-only" for="join-code">${S.codeLabel}</label>
      <input class="field code wide" id="join-code" maxlength="40" placeholder="${S.codePlaceholder}"
             value="${esc(state.joinCode)}" autocapitalize="characters" autocomplete="off" inputmode="text" />
      <button class="btn ghost" id="join-btn" ${halted()}>${spinner("join-btn", S.join)}</button>
    </div>
    ${inlineError("join-btn")}
    <p class="small center">${S.joinHint}</p>

    <hr class="rule" />
    <p class="center small upper">${S.orStartOne}</p>
    ${state.error && !state.errorAt ? `<p class="error-note" role="alert">${esc(state.error)}</p>` : ""}
    <button class="btn stamp" id="scan-btn" ${halted()}>
      ${spinner("scan-btn", state.ocrAvailable ? S.scan : S.scanSample)}
    </button>
    <button class="btn ghost" id="manual-btn" ${halted()} style="margin-top:10px;">${S.manual}</button>

    <hr class="rule faint" />
    <p class="small upper center">${S.onATrip}</p>
    <p class="center small">${S.tripPitch}</p>
    ${state.tripFormOpen ? `
      <form class="trip-form" id="trip-form">
        <label class="sr-only" for="trip-name-input">${S.tripNameLabel}</label>
        <input class="field" id="trip-name-input" placeholder="${S.tripNamePlaceholder}" maxlength="40" autofocus />
        <label class="small upper" for="trip-base-input">${S.tripTotalIn}</label>
        <select class="field" id="trip-base-input">${currencyOptions("USD")}</select>
        <button class="btn stamp" type="submit" ${halted()} style="margin-top:10px;">${spinner("trip-submit", S.tripSubmit)}</button>
        <button class="copy-btn" type="button" id="trip-cancel" style="margin-top:8px;">${S.cancel}</button>
        <p class="small center">${S.autoConverts}</p>
      </form>`
      : `<button class="btn ghost" id="trip-btn" ${halted()} style="margin-top:10px;">${S.startTrip}</button>`}
    ${mine}

    <hr class="rule" />
    <div class="demo-row">
      <button class="copy-btn" id="demo-btn" ${halted()}>${S.seeSampleTab}</button>
      <button class="copy-btn" id="demo-trip-btn" ${halted()}>${S.seeSampleTrip}</button>
    </div>
    <p class="footer-note">${S.footer}</p>
  `;
}

// ---------- render ----------
function doRender() {
  if (needsName()) app.innerHTML = nameGateView();
  // The account screen IS the activity screen in the app: history and what's
  // happened are the two things the app gives you that the website can't.
  else if (route().kind === "account") {
    app.innerHTML = (isNative ? screenHead(S.navYou.toUpperCase(), { account: false }) : "") + accountView()
      + (isNative ? activityView({ bare: true }) : "");
  }
  else if (route().kind === "trips") app.innerHTML = tripsView();
  else if (state.notFound) app.innerHTML = notFoundView();
  else if (state.trip) app.innerHTML = tripView();
  else if (state.tab) app.innerHTML = tabView();
  else app.innerHTML = isNative ? nativeHomeView() : landingView();

  // The bars live outside the receipt — inside it, a transform and a clip-path
  // meant `position: fixed` was neither fixed nor visible.
  const showBars = !needsName() && !state.notFound;
  const money = showBars ? (state.trip ? tripBar() : state.tab ? tabBar() : "") : "";
  // The tab bar is app-only (tabBarView returns "" on the web) and renders after
  // the money bar, which the stylesheet lifts to sit above it.
  const k = route().kind;
  const activeTab = k === "trips" || k === "trip" ? "trips"
    : k === "account" ? "you"
    : "home";
  dock.innerHTML = money + (needsName() ? "" : tabBarView(activeTab));

  bind();
}
setRenderer(doRender);

// ---------- event wiring ----------
const onName = async (value) => {
  await saveName(value);
  render();
};

/** Join whatever the code points at; length is the discriminator. */
function joinByCode(raw) {
  const code = readCode(raw);
  state.joinCode = code;
  if (code.length === 4) joinTab(code);
  else if (code.length === 6) joinTrip(code);
  else {
    state.error = code
      ? S.codeLooksWrong
      : S.enterTheCode;
    state.errorAt = "join-btn";
    render();
    // Keep them in the field with the bad code selected, rather than repainting
    // the page and throwing away what they typed.
    const input = document.getElementById("join-code");
    input?.focus();
    input?.select();
  }
}

function bindJoin() {
  const input = document.getElementById("join-code");
  const joinBtn = document.getElementById("join-btn");
  if (!input || !joinBtn) return;
  input.addEventListener("input", () => { state.joinCode = input.value; });
  joinBtn.addEventListener("click", () => withName(() => joinByCode(input.value)));
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); joinBtn.click(); }
  });
}

function bindLanding() {
  bindJoin();

  document.getElementById("scan-btn")?.addEventListener("click", () => withName(() => photoInput.click()));
  document.getElementById("manual-btn")?.addEventListener("click", () => withName(() => createManualTab()));
  document.getElementById("demo-btn")?.addEventListener("click", () => withName(() => createTab(null, true)));
  document.getElementById("demo-trip-btn")?.addEventListener("click", () =>
    withName(() => createTrip({ name: "Demo · Guatemala", baseCurrency: "USD", demo: true }))
  );

  document.getElementById("trip-btn")?.addEventListener("click", () => {
    state.tripFormOpen = true;
    render();
    document.getElementById("trip-name-input")?.focus();
  });
  document.getElementById("trip-cancel")?.addEventListener("click", () => {
    state.tripFormOpen = false;
    render();
  });
  document.getElementById("trip-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = document.getElementById("trip-name-input").value.trim();
    const baseCurrency = document.getElementById("trip-base-input").value;
    withName(() => createTrip({ name, baseCurrency }));
  });

  document.querySelectorAll("[data-trip]").forEach((btn) => {
    btn.addEventListener("click", () => withName(() => joinTrip(btn.dataset.trip)));
  });
}

function bindNotFound() {
  bindJoin();
  document.getElementById("retry-btn")?.addEventListener("click", async () => {
    const { kind, code } = state.notFound;
    state.notFound = null;
    state.error = "";
    render();
    await openRoute(kind, code);
    render();
  });
  document.getElementById("home-btn")?.addEventListener("click", goHome);
}

function bind() {
  const nameForm = document.getElementById("name-form");
  if (nameForm) {
    const useName = async (value) => {
      const button = nameForm.querySelector("button");
      button.disabled = true;
      if (await saveName(value)) {
        // Now that we have a name, pick up whatever they were trying to do.
        const next = gatePending;
        gatePending = null;
        if (state.trip) await loadTrip(state.trip.id);
        else if (state.tab) await loadTab(state.tab.id);
        render();
        if (next) next();
        return;
      }
      button.disabled = false;
      render();
    };
    nameForm.addEventListener("submit", (e) => {
      e.preventDefault();
      useName(document.getElementById("name-input").value);
    });
    document.querySelectorAll(".adopt-chip").forEach((btn) => {
      btn.addEventListener("click", () => useName(btn.dataset.adopt));
    });
    document.getElementById("name-input")?.focus();
    return; // gate view has nothing else to bind
  }

  document.getElementById("go-account")?.addEventListener("click", () => {
    history.pushState(null, "", "/you");
    init();
  });
  bindTabBar((tabId) => {
    const path = tabId === "home" ? "/" : tabId === "you" ? "/you" : `/${tabId}`;
    history.pushState(null, "", path);
    init();
  });
  const openTrip = (id) => { history.pushState(null, "", `/tr/${id}`); init(); };
  if (route().kind === "trips") bindTrips({
    onOpen: openTrip,
    onNew: () => { state.tripFormOpen = true; history.pushState(null, "", "/"); init(); },
  });
  else if (route().kind === "account") {
    bindAccount({ onLeave: goHome });
    bindActivity({ onOpen: openTrip });
    askForPush();
  }
  else if (state.notFound) bindNotFound();
  else if (state.trip) bindTrip({ onName, onLeave: goHome, onScan: () => photoInput.click() });
  else if (state.tab) bindTab({ onName, onLeave: goHome });
  else bindLanding();
}

// ---------- photo capture ----------
// One file input serves both flows: inside a trip the photo becomes another
// receipt on it, otherwise it starts a fresh tab.
photoInput.addEventListener("change", async () => {
  const file = photoInput.files[0];
  photoInput.value = "";
  if (!file) return;

  let dataUrl;
  state.busy = S.readingPhoto;
  state.busyId = state.trip ? "scan-receipt" : "scan-btn";
  state.error = "";
  render();
  try {
    dataUrl = await fileToResizedDataURL(file);
  } catch (err) {
    state.error = err.message;
    state.busy = "";
    state.busyId = "";
    render();
    return;
  }
  state.busy = "";
  state.busyId = "";

  if (state.trip) await addReceipt({ image: dataUrl }, S.readingReceipt);
  else await createTab(dataUrl, false);
});

// ---------- lifecycle ----------
window.addEventListener("popstate", init);

// Refresh immediately when the user comes back (polling pauses while hidden).
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  if (state.trip) refreshTrip().catch(() => {});
  else if (state.tab) refreshTab().catch(() => {});
});

/** Open a tab or trip, recording a miss instead of destroying the address. */
async function openRoute(kind, id) {
  try {
    if (kind === "trip") await loadTrip(id);
    else await loadTab(id);
    state.notFound = null;
  } catch (err) {
    // A 404 is a dead code; anything else is probably the network. Either way,
    // keep the URL so the page can simply be reloaded once it's working.
    const missing = /no (tab|trip) with that code|expired/i.test(err.message);
    state.notFound = { kind, code: id };
    state.error = missing ? "" : err.message;
    state.joinCode = id;
  }
}

/**
 * Everything that only exists inside the app. On the web this returns
 * immediately and nothing below it ever runs.
 */
async function initApp() {
  if (!isNative) return;
  await initNativeShell();

  const openThing = (kind, id) => {
    history.pushState(null, "", kind === "trip" ? `/tr/${id}` : `/t/${id}`);
    init();
  };
  // Both attach unconditionally: a link tap or a notification tap can be the
  // very reason the app launched.
  bindPushTaps(openThing);
  await bindDeepLinks((path) => { history.pushState(null, "", path); init(); });

  // Notifications are NOT requested here. A permission sheet on the very first
  // launch, before anyone has seen what the app does, is the fastest way to get
  // a permanent "Don't Allow". `askForPush()` below is
  // called from the account screen instead, where the reason is on screen.
  // Sign in with Apple. Assigned ONLY when the native sheet actually exists —
  // the account screen checks for this function to decide whether to offer the
  // native path, so leaving it undefined on the web keeps its honest "this is a
  // native sheet" note instead of a button that can't work.
  // Accounts are off by default (see ACCOUNTS_ENABLED in account.js), so the
  // native sheet is never wired up — nothing can open a flow that cannot finish.
  if (ACCOUNTS_ENABLED && signInAvailable().apple) {
    globalThis.CC = globalThis.CC || {};
    globalThis.CC.signIn = async (provider) => {
      const r = provider === "apple" ? await signInWithApple() : await signInWithGoogle();
      if (r.ok) {
        state.user = r.user;
        // Apple only hands over a name on the very first authorization and its
        // token carries no name claim, so a brand-new account can arrive
        // nameless. The gate asks for one rather than inventing it.
        if (!state.me && r.user?.name) state.me = r.user.name;
        state.error = "";
      } else if (r.reason === "not-configured") {
        state.error = S.googleNotReady;
      } else if (r.reason !== "cancelled") {
        // Carry the reason. The sheet can open, the token can be sent, and
        // the sign-in can still fail; without this nobody can say why.
        state.error = r.reason && r.reason !== "failed"
          ? `${S.signInFailed} (${r.reason})`
          : S.signInFailed;
      }
      render();
    };
  }
}

let pushAsked = false;
/** Ask for notifications at a moment where the value is visible. */
async function askForPush() {
  // No prompt when the backend has no APNs key — asking for a permission we
  // cannot act on spends the one chance iOS gives us.
  if (!isNative || pushAsked || !state.pushAvailable) return;
  pushAsked = true;
  await registerForPush(
    async (token) => {
      try { await api("/api/devices", { method: "POST", body: JSON.stringify({ token, platform: "ios" }) }); }
      catch { /* the app is fully usable without notifications */ }
    },
    (kind, id) => {
      history.pushState(null, "", kind === "trip" ? `/tr/${id}` : `/t/${id}`);
      init().then(initApp);
    }
  );
}

async function init() {
  if (!state.meLoaded) await loadMe();
  const { kind, id } = route();
  state.tab = null;
  state.trip = null;
  state.summary = null;
  state.notFound = null;
  gatePending = null;
  stopPolling();

  if (kind !== "home") await openRoute(kind, id);
  render();
}

init().then(initApp);
