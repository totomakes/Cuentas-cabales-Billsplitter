import { S } from "./strings.js";
/* Shared client plumbing: state, fetch, formatting, and the render hook. */

import { formatMoney } from "./currency.js";
import { apiBase } from "./bridge.js";
import { fromMinor } from "./split.js";

export const state = {
  // identity
  me: "",              // authoritative name comes from the server session
  meLoaded: false,     // have we heard back from /api/me yet?
  returning: false,    // server recognized this cookie
  ocrAvailable: false, // server has an OCR key configured
  user: null,          // signed-in account (app only); guests stay first-class
  pushAvailable: false,// server can send notifications
  myTrips: [],         // trips opened on this device

  // one check, one sitting
  tab: null,

  // many checks over days
  trip: null,
  summary: null,
  openReceipt: null,   // id of the expanded receipt card
  editingRate: null,   // id of the receipt whose FX rate is being typed
  tripFormOpen: false, // "start a trip" form on the landing page
  settingsOpen: false,

  busy: "",            // a label while a request is in flight; "" is idle
  busyId: "",          // which control started it, so the spinner lands on that button
  error: "",
  errorAt: "",         // id of the control the error belongs to, so it renders inline
  addOpen: false,      // keep the add-item form open for rapid manual entry
  pollTimer: null,
  joinCode: "",        // survives a failed join so a typo isn't retyped from scratch
  notFound: null,      // { kind, code } for a dead link, instead of destroying the URL

  // host-assign ("pass the pen") mode — this device assigns items for a roster
  // of named friends who won't open the link themselves.
  hostMode: false,     // is this device in assign-for-everyone mode?
  brush: "",           // the roster name currently "loaded" — taps assign to them
  undo: [],            // stack of { itemId, name, wasClaimed } for quick undo
  addingFriend: false, // is the add-a-friend panel open?
  addDraft: "",        // in-progress typed name (kept across re-renders so a poll doesn't wipe it)
  justAdded: "",       // name of the chip that should play its entrance animation once
  addNote: "",         // transient hint under the add field (e.g. "already at the table")
};

export function esc(s) {
  // Nullish becomes empty, not the text "null" — every call site is an HTML
  // attribute or a text node, and a stray joinCode of null was rendering the
  // word NULL into the code field.
  return String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
}

/** Format a decimal amount, defaulting to whatever the open tab is priced in. */
export function money(n, cur) {
  return formatMoney(n, cur || (state.tab && state.tab.currency) || "$");
}

/** Format an integer minor-unit amount in the given currency. */
export function m(units, code) {
  return formatMoney(fromMinor(units || 0, code), code);
}

/**
 * The one seam between the website and the iOS app.
 *
 * On the web `apiBase()` is "" and this is the same-origin call it always was.
 * Inside the app the WebView is served from `capacitor://localhost` while the
 * API lives on the real domain, so every call gets an absolute base — and
 * Capacitor's native HTTP layer (enabled in capacitor.config.json) carries it
 * through the iOS cookie jar, which is what keeps `cc_sid` sessions alive
 * across a force-quit without any server change.
 *
 * Because this is the ONLY fetch in the client, that is the entire difference.
 */
export async function api(path, opts) {
  let res;
  try {
    res = await fetch(apiBase() + path, {
      headers: { "Content-Type": "application/json" },
      credentials: "include", // carry the session cookie, cross-origin in the app
      ...opts,
    });
  } catch {
    throw new Error(S.noConnection); // the browser's own words are "Failed to fetch"
  }
  const body = await res.json().catch(() => ({}));
  // `message` is for the screen; code should look at `status`.
  if (!res.ok) throw Object.assign(new Error(serverError(body.error)), { status: res.status });
  return body;
}

/** The API speaks English. Say it in the interface's language. */
export function serverError(text = "") {
  for (const [said, shown] of Object.entries(S.serverErrors)) {
    const [start, end] = said.split("{}");
    if (end === undefined ? text === said : text.startsWith(start) && text.endsWith(end)) {
      return end === undefined ? shown : shown.replace("{}", () => text.slice(start.length, text.length - end.length));
    }
  }
  return S.somethingFailed;
}

/**
 * Read a typed amount strictly. parseFloat happily takes the first number it
 * sees, so "12abc" became 12 and "3,50" became 3 — a typo silently rewriting
 * the bill. Anything that isn't wholly a number is NaN.
 *
 * A comma is a decimal in "3,50" and a thousands mark in "1,000", so three
 * digits after it decide. Reading the second as a decimal charged $1.
 */
export function parseAmount(raw) {
  let s = String(raw ?? "").trim().replace(/\s/g, "");
  if (/^[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replaceAll(",", "");
  else s = s.replace(",", ".");
  if (!/^\d*\.?\d+$/.test(s)) return NaN;
  return Number(s);
}

// app.js owns the view dispatch; everything else just asks for a repaint.
let renderer = () => {};
export function setRenderer(fn) { renderer = fn; }

/**
 * Put new HTML on screen without touching the text box in use.
 *
 * iOS drops keystrokes while a focused input is swapped for its replacement, so
 * the next name typed while the last one was saving lost letters or vanished. An
 * input marked `data-live` keeps its own node, and everything around it is new.
 * Its containers are kept too, so nothing may addEventListener to them or to the
 * input on every repaint: use on* properties, which replace instead of pile up.
 */
export function paint(root, html) {
  const fresh = document.createElement("template");
  fresh.innerHTML = html;
  const box = document.activeElement;
  if (box?.dataset?.live && root.contains(box)) {
    const twin = fresh.content.getElementById(box.id);
    const was = chain(box, root);
    const now = twin && twin.dataset.live === box.dataset.live ? chain(twin, fresh.content) : [];
    if (was.length === now.length && was.every((el, i) => el.tagName === now[i].tagName)) {
      was.forEach((el, i) => {
        while (el.previousSibling) el.previousSibling.remove();
        while (el.nextSibling) el.nextSibling.remove();
        const row = [...now[i].parentNode.childNodes];
        const at = row.indexOf(now[i]);
        el.before(...row.slice(0, at));
        el.after(...row.slice(at + 1));
        for (const a of now[i].attributes) if (a.name !== "value") el.setAttribute(a.name, a.value);
      });
      return;
    }
  }
  root.replaceChildren(fresh.content);
}

/** From the child of `root` down to `el`. */
function chain(el, root) {
  const path = [];
  for (let n = el; n && n !== root; n = n.parentNode) path.unshift(n);
  return path;
}

/**
 * Repaint, putting the keyboard back where it was.
 *
 * The whole view is replaced via innerHTML, so without this every claim drops
 * focus to <body> — a keyboard or screen-reader user loses their place on each
 * tap.
 */
export function render() {
  const active = document.activeElement;
  const key = active && active !== document.body ? focusKey(active) : null;
  const caret = active && typeof active.selectionStart === "number" ? active.selectionStart : null;
  // Someone else marking an item repaints this screen too, and it must not erase
  // the line being typed. `data-keep` names the bill the text belongs to, so a
  // half-written item never follows you into another one.
  const drafts = [...document.querySelectorAll("input[data-keep]")]
    .filter((el) => el.value)
    .map((el) => ({ id: el.id, keep: el.dataset.keep, value: el.value }));

  renderer();

  for (const d of drafts) {
    const el = document.getElementById(d.id);
    if (el && el.dataset.keep === d.keep && el.value !== d.value) el.value = d.value;
  }

  if (!key) return;
  const next = document.querySelector(key);
  if (!next || next === document.activeElement) return;
  next.focus({ preventScroll: true });
  if (caret !== null && typeof next.setSelectionRange === "function") {
    try { next.setSelectionRange(caret, caret); } catch { /* not a text input */ }
  }
}

/**
 * Empty the "add an item" fields the moment they are submitted, so the next one
 * can be typed while this one saves. Returns a function that puts the text back
 * if the save failed, unless something new has been typed since.
 */
export function takeItemDraft() {
  const fields = ["new-item-name", "new-item-price"].map((id) => {
    const el = document.getElementById(id);
    const value = el?.value || "";
    if (el) el.value = "";
    return { id, value };
  });
  return () => {
    const now = fields.map((f) => document.getElementById(f.id));
    if (now.some((el) => !el || el.value)) return;
    now.forEach((el, i) => { el.value = fields[i].value; });
  };
}

/**
 * A selector that will find this element again after the repaint.
 *
 * Tab rows carry only `data-item`; trip rows carry `data-receipt` too. Building
 * the two-attribute selector unconditionally produced
 * `[data-receipt="undefined"]` on every tab row — matching nothing, so the very
 * rows this exists to protect dropped focus to <body> on each claim.
 */
function focusKey(el) {
  const d = el.dataset || {};
  if (d.item) {
    const scope = d.receipt ? `[data-receipt="${CSS.escape(d.receipt)}"]` : "";
    return `.item-row${scope}[data-item="${CSS.escape(d.item)}"]`;
  }
  if (d.open) return `[data-open="${CSS.escape(d.open)}"]`;
  // A generic hook for the many controls keyed by neither an id nor an item —
  // tip buttons, mode toggles, person pickers, mark-paid.
  if (d.fk) return `[data-fk="${CSS.escape(d.fk)}"]`;
  if (el.id) return `#${CSS.escape(el.id)}`;
  return null;
}

/**
 * Say one short thing to a screen reader.
 *
 * Scoped on purpose: the whole view is swapped on every render, so announcing
 * the view itself re-read ~1,900 characters after each tap.
 */
export function announce(message) {
  const node = document.getElementById("status");
  if (!node) return;
  node.textContent = "";
  // Re-setting the same string wouldn't re-announce; the reflow forces it.
  requestAnimationFrame(() => { node.textContent = message; });
}

/**
 * Run an action, showing `label` on the busy button and surfacing failures.
 *
 * `id` names the control that started it, so the spinner appears on the button
 * the user actually pressed — tapping Join used to spin Scan, 300px away, and
 * leave Join live enough to fire the request twice.
 */
export async function withBusy(label, fn, id = "") {
  state.busy = label;
  state.busyId = id;
  state.error = "";
  state.errorAt = "";
  render();
  try {
    await fn();
  } catch (err) {
    state.error = err.message;
    state.errorAt = id;
  }
  state.busy = "";
  state.busyId = "";
  render();
}

/** Same, but for small inline actions that shouldn't blank out the screen. */
export async function attempt(fn, onFail) {
  try {
    await fn();
    // Clear on success too, or one failed action leaves its complaint on
    // screen for the rest of the session.
    state.error = "";
    state.errorAt = "";
  } catch (err) {
    state.error = err.message;
    state.errorAt = "";
    // A rejected write must not leave its optimistic guess on screen — an
    // unrolled-back claim showed someone's name on a line they were never
    // charged for, and the poll can't correct it because a failed write never
    // bumps the version it compares.
    if (onFail) onFail(err);
  }
  render();
}

/**
 * Ask before something irreversible — on paper, in our own voice.
 *
 * `window.confirm` is an OS dialog: it can't be styled, it says "localhost
 * says", it's always in the browser's language, and it drops a grey system box
 * on top of a receipt. Resolves true/false so call sites stay a one-liner.
 *
 * Lives on <body>, not inside #app, because the view is replaced wholesale on
 * every render — and because .receipt clips its own children.
 */
export function confirmAction({ title, body = "", confirm = S.yes, cancel = S.cancelWord, danger = false }) {
  return new Promise((resolve) => {
    const previous = document.activeElement;
    const scrim = document.createElement("div");
    scrim.className = "sheet-scrim";
    scrim.innerHTML = `
      <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <p class="sheet-title" id="sheet-title">${esc(title)}</p>
        ${body ? `<p class="sheet-body">${esc(body).replace(/\n/g, "<br />")}</p>` : ""}
        <div class="sheet-actions">
          <button class="btn ${danger ? "stamp" : ""}" data-yes>${esc(confirm)}</button>
          <button class="btn ghost" data-no>${esc(cancel)}</button>
        </div>
      </div>`;
    document.body.appendChild(scrim);

    const close = (value) => {
      scrim.remove();
      document.removeEventListener("keydown", onKey, true);
      try { previous?.focus?.({ preventScroll: true }); } catch { /* gone after a re-render */ }
      resolve(value);
    };
    const onKey = (e) => {
      if (e.key === "Escape") { e.preventDefault(); close(false); return; }
      if (e.key !== "Tab") return;
      // Keep focus in the dialog rather than letting it wander the page behind.
      const stops = [...scrim.querySelectorAll("button")];
      const next = (stops.indexOf(document.activeElement) + (e.shiftKey ? -1 : 1) + stops.length) % stops.length;
      e.preventDefault();
      stops[next].focus();
    };

    document.addEventListener("keydown", onKey, true);
    scrim.querySelector("[data-yes]").addEventListener("click", () => close(true));
    scrim.querySelector("[data-no]").addEventListener("click", () => close(false));
    scrim.addEventListener("click", (e) => { if (e.target === scrim) close(false); });
    // Land on the safe choice, so Enter never destroys anything.
    scrim.querySelector("[data-no]").focus();
  });
}

export function brandBlock() {
  return `<h1 class="brand"><span class="l1">CUENTAS</span><span class="l2">CABALES<span class="dot">.</span></span></h1>`;
}

// ---------- image handling ----------
/**
 * Downscale before upload, budgeting by total pixels rather than by the longest
 * edge.
 *
 * A supermarket receipt is a metre of paper: capping the long edge at 1800px
 * squeezed a 1:6 photo down to ~300px wide and the print became unreadable — we
 * were handing the reader a picture it had no chance with. A pixel budget keeps
 * a tall receipt's *width* (where the text is) legible, with a hard ceiling so
 * the upload still fits in a request.
 */
export function fileToResizedDataURL(file, maxPixels = 4_000_000, maxEdge = 4000) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(
        1,
        Math.sqrt(maxPixels / (img.width * img.height)),
        maxEdge / Math.max(img.width, img.height)
      );
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      canvas.getContext("2d").drawImage(img, 0, 0, w, h);
      resolve(canvas.toDataURL("image/jpeg", 0.87));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error(S.couldntReadImage)); };
    img.src = url;
  });
}

// ---------- live updates ----------
/**
 * Poll `fetcher` every few seconds and repaint when the version changes.
 * Pauses while the page is hidden; `visibilitychange` catches us back up.
 */
export function startPolling(fetcher) {
  clearInterval(state.pollTimer);
  state.pollTimer = setInterval(() => {
    if (document.hidden) return;
    fetcher().catch(() => {}); // transient network errors: keep polling
  }, 2500);
}

export function stopPolling() {
  clearInterval(state.pollTimer);
  state.pollTimer = null;
}

// ---------- sharing ----------
export async function shareUrl(url, text, buttonId) {
  if (navigator.share) {
    try {
      await navigator.share({ title: "Cuentas Cabales", text, url }); // native sheet on mobile
      return;
    } catch { /* user cancelled — fall through to copy */ }
  }
  await copyToClipboard(url, buttonId, S.linkCopied);
}

export async function copyToClipboard(text, buttonId, done = S.copied) {
  try {
    await navigator.clipboard.writeText(text);
    const btn = buttonId && document.getElementById(buttonId);
    if (btn) {
      const prev = btn.textContent;
      btn.textContent = done;
      setTimeout(() => { btn.textContent = prev; }, 1600);
    }
  } catch { /* clipboard unavailable */ }
}
