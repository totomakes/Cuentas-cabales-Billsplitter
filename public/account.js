/* Your account — optional by design, and where you say how to be paid back. */

import { S } from "./strings.js";
import { state, api, esc, render, attempt, brandBlock, confirmAction, copyToClipboard } from "./core.js";
import { shareNative } from "./bridge.js";

// ---------- screen state ----------
// Kept here rather than in `state`: nothing outside this screen reads any of it,
// and the view is replaced wholesale on every render, so it has to live
// somewhere that survives the repaint.
let trips = null;        // history, once fetched; [] also means "asked and got none"
let tripsError = "";
let loadingTrips = false;
let revealNumber = false; // is the account number unmasked right now?
let draft = null;        // typed-but-unsaved bank details — see the submit handler
let savedNote = "";
let signInNote = "";

/**
 * Accounts are optional, and off by default.
 *
 * Splitting a bill never needs one. Turning this on shows Sign in with Apple in
 * the iOS app, and with it trip history across devices and saved bank details —
 * all three routes require a signed-in user. The server side is always present.
 *
 * Before flipping it, configure Sign in with Apple for your own bundle id and
 * complete one sign-in on a real device. See docs/ios.md.
 */
export const ACCOUNTS_ENABLED = false;

function reset() {
  trips = null;
  tripsError = "";
  loadingTrips = false;
  revealNumber = false;
  draft = null;
  savedNote = "";
  signInNote = "";
}

const PROVIDERS = { apple: "Apple", google: "Google" };
const providerName = (p) => PROVIDERS[String(p || "").toLowerCase()] || p || "";

/** Is the iOS shell present? Sign-in is native SDK work, so only it can do it. */
const nativeSignIn = () => typeof window.CC?.signIn === "function";

function when(ts) {
  if (!ts) return "";
  return new Date(ts).toLocaleDateString(S.locale, { month: "short", day: "numeric", year: "numeric" });
}

// ---------- actions ----------
async function loadHistory() {
  loadingTrips = true;
  try {
    const body = await api("/api/auth/history");
    trips = body.trips || [];
    tripsError = "";
  } catch (err) {
    // Deliberately not routed through `state.error`: a history that wouldn't
    // load must not print a complaint over the bank form, which is the part of
    // this screen people actually came for.
    trips = [];
    tripsError = err.message;
  }
  loadingTrips = false;
  render();
}

const fieldValue = (id) => (document.getElementById(id)?.value || "").trim();

/** Whatever is on screen right now, so a repaint never eats what was typed. */
function readForm() {
  return {
    bank: fieldValue("bank-name"),
    accountNumber: fieldValue("bank-number"),
    holderName: fieldValue("bank-holder"),
    type: document.getElementById("bank-type")?.value || "checking",
  };
}

async function saveBank() {
  // Held in `draft` before the write, the same way a failed join keeps its code:
  // a rejected save used to repaint the form from the last *saved* details and
  // silently throw away everything just typed.
  draft = readForm();
  if (!draft.bank || !draft.accountNumber || !draft.holderName) {
    state.error = S.bankIncomplete;
    render();
    return;
  }
  const details = { ...draft };
  await attempt(async () => {
    const res = await api("/api/auth/bank", { method: "PATCH", body: JSON.stringify(details) });
    state.user = res && res.user ? res.user : { ...state.user, bankDetails: details };
    draft = null;
    savedNote = S.bankSaved;
  });
}

/**
 * The account number's use today: hand it to whoever owes you.
 *
 * The holder's name always travels with the number — an account number on its
 * own is how money lands in the wrong person's account.
 */
async function shareBank() {
  const b = state.user?.bankDetails;
  if (!b) return;
  const text = `${b.holderName} · ${b.bank} · ${b.accountNumber}${b.type ? ` (${b.type})` : ""}`;
  const sent = await shareNative(S.whereToSendIt, text, "");
  if (!sent) {
    await copyToClipboard(text, "bank-share", S.copied);
  }
}

async function removeBank() {
  const ok = await confirmAction({
    ...S.confirmRemoveBank,
    danger: true,
  });
  if (!ok) return;
  await attempt(async () => {
    await api("/api/auth/bank", { method: "PATCH", body: JSON.stringify({ clear: true }) });
    state.user = { ...state.user, bankDetails: null };
    draft = null;
    revealNumber = false;
    savedNote = "";
  });
}

async function deleteAccount() {
  const ok = await confirmAction({
    ...S.confirmDeleteAccount,
    danger: true,
  });
  if (!ok) return;
  await attempt(async () => {
    await api("/api/auth/account", { method: "DELETE" });
    state.user = null;
    reset();
  });
}

async function signOut() {
  const ok = await confirmAction({
    ...S.confirmSignOut,
  });
  if (!ok) return;
  await attempt(async () => {
    await api("/api/auth/signout", { method: "POST" });
    state.user = null;
    reset();
  });
}

function signIn(provider) {
  if (nativeSignIn()) {
    window.CC.signIn(provider);
    return;
  }
  // No fake login. The buttons stay visible because they're part of what this
  // screen offers — they just can't be honoured in a browser tab.
  signInNote = S.signInIsNative;
  render();
}

// ---------- views ----------
function signedOutView() {
  return `
    ${brandBlock()}
    <p class="tagline">${S.accountTagline}</p>
    <hr class="rule" />
    <p class="center upper small">${S.optionalAlways}</p>
    <p class="center" style="margin:10px 0 4px;font-size:15px;">
      ${S.accountPitch}
    </p>
    <p class="center small">
      ${S.accountNeverRequired}
    </p>
    <div class="promise">
      <span>${S.noAccountToJoin}</span><span>${S.noAccountToSplit}</span>
    </div>
    <hr class="rule" />
    <p class="small upper center">${S.signIn}</p>
    <div class="signin-row">
      <button class="btn" id="signin-apple"> ${S.continueWithApple}</button>
    </div>
    ${signInNote ? `<p class="small center acct-note" role="status">${esc(signInNote)}</p>` : ""}
    ${nativeSignIn() ? "" : `
      <p class="small center acct-note">${S.signInIsNative}</p>`}
    ${state.error ? `<p class="error-note" role="alert">${esc(state.error)}</p>` : ""}
    <hr class="rule faint" />
    <button class="btn ghost" id="leave-account">${S.backToStart}</button>
    <p class="footer-note">${S.footer}</p>
  `;
}

function historyBlock() {
  if (loadingTrips || trips === null) return `<p class="small center">${S.lookingUpTrips}</p>`;
  if (tripsError) return `<p class="small center warn-text">${esc(tripsError)}</p>`;
  if (!trips.length) {
    return `<p class="small center">${S.noHistoryYet}</p>`;
  }
  // Plain links, so a trip opens through the app's own routing without this
  // screen needing to know anything about it.
  return `
    <div class="trip-list">
      ${trips.map((t) => `
        <a class="trip-link" href="/tr/${esc(t.id)}">
          <span class="t-name">✈ ${esc(t.name || S.tripFallbackName)} <span class="small">${esc(when(t.at))}</span></span>
          <span class="t-code">${esc(t.id)}</span>
        </a>`).join("")}
    </div>`;
}

function bankBlock() {
  const b = draft || state.user.bankDetails || {};
  const type = b.type || "checking";
  const saved = Boolean(state.user.bankDetails);
  return `
    <p class="small upper center">${S.gettingPaidBack}</p>
    <p class="center small">
      ${S.bankBlurb}
    </p>
    <form id="bank-form" class="bank-form">
      <label class="small upper" for="bank-name">${S.bank}</label>
      <input class="field" id="bank-name" value="${esc(b.bank || "")}" maxlength="40"
             placeholder="${S.whichBank}" autocomplete="off" />

      <label class="small upper" for="bank-holder">${S.accountHolder}</label>
      <input class="field" id="bank-holder" value="${esc(b.holderName || "")}" maxlength="60"
             placeholder="${S.nameOnAccount}" autocomplete="off" />

      <label class="small upper" for="bank-number">${S.accountNumber}</label>
      <div class="bank-num">
        <input class="field" id="bank-number" type="${revealNumber ? "text" : "password"}"
               value="${esc(b.accountNumber || "")}" maxlength="34" inputmode="numeric"
               autocomplete="off" spellcheck="false" aria-describedby="bank-number-note" />
        <button class="copy-btn" type="button" id="bank-reveal" aria-pressed="${revealNumber}"
                aria-controls="bank-number">${revealNumber ? S.hide : S.show}</button>
      </div>
      <p class="small" id="bank-number-note">${S.bankNumberNote}</p>

      <label class="small upper" for="bank-type">${S.accountType}</label>
      <select class="field" id="bank-type">
        <option value="checking" ${type === "checking" ? "selected" : ""}>${S.checking}</option>
        <option value="savings" ${type === "savings" ? "selected" : ""}>${S.savings}</option>
      </select>

      <button class="btn stamp" type="submit">${saved ? S.updateBank : S.saveBank}</button>
    </form>
    ${savedNote ? `<p class="small center acct-note" role="status">${esc(savedNote)}</p>` : ""}
    ${saved ? `<button class="btn ghost" id="bank-share">${S.sendBank}</button>` : ""}
    ${saved ? `<button class="copy-btn danger" id="bank-remove">${S.removeBank}</button>` : ""}
  `;
}

function signedInView() {
  const u = state.user;
  const provider = providerName(u.provider);
  return `
    ${brandBlock()}
    <p class="tagline">${S.accountTagline}</p>
    <hr class="rule" />
    <div class="acct-id">
      <span class="acct-name">${esc(u.name || S.youWord)}</span>
      <span class="small">${provider ? S.signedInWith(esc(provider)) : S.signedIn}${u.email ? ` · ${esc(u.email)}` : ""}</span>
    </div>
    ${state.error ? `<p class="error-note" role="alert">${esc(state.error)}</p>` : ""}

    <hr class="rule" />
    <p class="small upper center">${S.yourTrips}</p>
    ${historyBlock()}

    <hr class="rule" />
    ${bankBlock()}

    <hr class="rule faint" />
    <button class="btn ghost" id="leave-account">${S.backToStart}</button>
    <button class="copy-btn" id="signout-btn">${S.signOut}</button>
    <button class="copy-btn danger" id="delete-account-btn">${S.deleteAccount}</button>
    <p class="footer-note">${S.accountFooter}</p>
  `;
}

/**
 * With accounts off the tab is what it can actually deliver: what this device
 * has been part of. No sign-in button, and no promise of one — a "coming soon"
 * is exactly the kind of unfinished surface a reader would take for a bug.
 */
function noAccountsView() {
  return `
    ${brandBlock()}
    <p class="tagline">${S.tagline}</p>
    <hr class="rule" />
    <p class="center small">${S.deviceOnlyNote}</p>
  `;
}

export function accountView() {
  if (!ACCOUNTS_ENABLED) return noAccountsView();
  return state.user ? signedInView() : signedOutView();
}

// ---------- event wiring ----------
export function bindAccount({ onLeave }) {
  document.getElementById("leave-account")?.addEventListener("click", () => onLeave?.());

  document.getElementById("signin-apple")?.addEventListener("click", () => signIn("apple"));

  document.getElementById("bank-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    saveBank();
  });

  // Masked by default: this screen gets opened at the table, phone flat, four
  // people looking at it. The typed values ride along in `draft` so unmasking
  // mid-edit doesn't repaint the form back to what was last saved.
  document.getElementById("bank-reveal")?.addEventListener("click", () => {
    draft = readForm();
    revealNumber = !revealNumber;
    render();
  });

  document.getElementById("bank-remove")?.addEventListener("click", removeBank);
  document.getElementById("bank-share")?.addEventListener("click", shareBank);
  document.getElementById("signout-btn")?.addEventListener("click", signOut);
  document.getElementById("delete-account-btn")?.addEventListener("click", deleteAccount);

  // Fetched on first bind rather than from the view, so a repaint (a save, an
  // unmask) doesn't re-request the history on every keystroke's worth of state.
  // (signing out clears the cache itself, so the next account never inherits
  // the previous one's trips.)
  if (state.user && trips === null && !loadingTrips) loadHistory();
}
