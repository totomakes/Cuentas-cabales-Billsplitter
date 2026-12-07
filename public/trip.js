/* Trips — many receipts, many days, one settle-up. */

import { S } from "./strings.js";
import { webBase } from "./bridge.js";
import {
  state, api, esc, m, render, attempt, withBusy, parseAmount,
  brandBlock, startPolling, stopPolling, shareUrl, copyToClipboard, confirmAction, takeItemDraft,
} from "./core.js";
import { CURRENCIES, nameFor } from "./currency.js";
import { lower, toMinor, fromMinor } from "./split.js";

const DAY = 24 * 60 * 60 * 1000;

// ---------- actions ----------
function absorb(payload) {
  state.trip = payload.trip;
  state.summary = payload.summary;
  // Keep the device's "your trips" list current — otherwise a trip you just
  // created is missing from the landing page, and a renamed one keeps its old
  // name, until a full page reload.
  const rest = state.myTrips.filter((t) => t.id !== payload.trip.id);
  state.myTrips = [{ id: payload.trip.id, name: payload.trip.name, at: Date.now() }, ...rest].slice(0, 8);
}

export async function createTrip({ name, baseCurrency, demo }) {
  await withBusy(demo ? S.buildingSampleTrip : S.startingTheTrip, async () => {
    const payload = await api("/api/trips", {
      method: "POST",
      body: JSON.stringify({ name, baseCurrency, demo }),
    });
    absorb(payload);
    state.tab = null;
    state.tripFormOpen = false;
    history.pushState(null, "", `/tr/${payload.trip.id}`);
    pollTrip();
  }, "trip-submit");
}

export async function joinTrip(code) {
  await withBusy(S.findingTheTrip, async () => {
    const payload = await api(`/api/trips/${code}`);
    absorb(payload);
    state.tab = null;
    state.joinCode = "";
    state.notFound = null;
    history.pushState(null, "", `/tr/${payload.trip.id}`);
    pollTrip();
  }, "join-btn");
}

export async function loadTrip(id) {
  absorb(await api(`/api/trips/${id}`));
  if (state.me) pollTrip();
}

export async function refreshTrip() {
  if (!state.trip) return;
  const payload = await api(`/api/trips/${state.trip.id}`);
  if (payload.trip.version !== state.trip.version) {
    absorb(payload);
    render();
  }
}

export function pollTrip() {
  startPolling(refreshTrip);
}

const url = () => `${webBase()}/tr/${state.trip.id}`;

export async function addReceipt(body, label) {
  await withBusy(label, async () => {
    const payload = await api(`/api/trips/${state.trip.id}/receipts`, {
      method: "POST",
      body: JSON.stringify(body),
    });
    absorb(payload);
    state.openReceipt = payload.receiptId; // land on the receipt you just added
    state.addOpen = Boolean(body.manual);
  }, "scan-receipt");
}

const patchTrip = (body) =>
  attempt(async () => {
    absorb(await api(`/api/trips/${state.trip.id}`, { method: "PATCH", body: JSON.stringify(body) }));
  });

const patchReceipt = (rid, body) =>
  attempt(async () => {
    absorb(await api(`/api/trips/${state.trip.id}/receipts/${rid}`, { method: "PATCH", body: JSON.stringify(body) }));
  });

const send = (path, opts) =>
  attempt(async () => {
    absorb(await api(`/api/trips/${state.trip.id}${path}`, opts));
  });

function receipt(rid) {
  return state.trip.receipts.find((r) => r.id === rid);
}

/** How many transfers are still outstanding, for the close-trip warning. */
function tripSummaryTransfers() {
  return (state.summary?.transfers || []).length;
}

/** Record that money actually changed hands, then collapse the form. */
async function recordPayment(from, to, amount) {
  const value = parseAmount(amount);
  if (!(value > 0)) {
    state.error = S.enterHowMuch;
    render();
    return;
  }
  if (lower(from) === lower(to)) {
    state.error = S.pickTwoPeople;
    render();
    return;
  }

  // An extra zero used to sail straight through and invert the debt — paying
  // 5000 against a 419.52 balance left the payer owed 4580, and the settle-up
  // then told the other person to send it back. Warn, don't block: paying a bit
  // extra on purpose is legitimate.
  const base = state.summary.base;
  const payer = state.summary.people.find((p) => lower(p.name) === lower(from));
  const owes = payer ? Math.max(0, -payer.net) : 0;
  const units = toMinor(value, base);
  if (units > owes) {
    const over = m(units - owes, base);
    const ok = await confirmAction({
      title: owes > 0 ? S.overpayTitle(over, from) : S.owesNothingTitle(from),
      body: owes > 0
        ? S.overpayBody(from, m(owes, base), m(units, base), over)
        : S.owesNothingBody(from, over),
      confirm: S.recordAnyway,
      cancel: S.goBack,
    });
    if (!ok) return;
  }

  await send("/settlements", { method: "POST", body: JSON.stringify({ from, to, amount: value }) });
  // Only collapse once it actually landed — closing first threw away the typed
  // amount whenever the server said no.
  if (!state.error) {
    state.payOpen = false;
    render();
  }
}

async function toggleClaim(rid, itemId) {
  if (!state.me) { render(); return; }
  const item = receipt(rid)?.items.find((i) => i.id === itemId);
  if (!item) return;
  const before = [...(item.claimedBy || [])];
  const mine = before.some((n) => lower(n) === lower(state.me));
  // optimistic update; the server's recomputed summary lands a moment later
  if (mine) item.claimedBy = before.filter((n) => lower(n) !== lower(state.me));
  else item.claimedBy = [...before, state.me];
  render();
  await attempt(
    async () => {
      absorb(await api(`/api/trips/${state.trip.id}/receipts/${rid}/claim`, {
        method: "POST",
        body: JSON.stringify({ itemId, claimed: !mine }),
      }));
    },
    () => {
      // A refused write (a closed trip, a lost race) never bumps the version the
      // poll compares, so without this the tick stays on screen indefinitely.
      const live = receipt(rid)?.items.find((i) => i.id === itemId);
      if (live) live.claimedBy = before;
    }
  );
}

function toggleEvenMember(rid, name) {
  const r = receipt(rid);
  const has = (r.evenAmong || []).some((n) => lower(n) === lower(name));
  const next = has
    ? r.evenAmong.filter((n) => lower(n) !== lower(name))
    : [...(r.evenAmong || []), name];
  return patchReceipt(rid, { evenAmong: next });
}

// ---------- formatting ----------
function shortDate(ts) {
  if (!ts) return "";
  return new Date(ts).toLocaleDateString(S.locale, { month: "short", day: "numeric" });
}

function daysLeft(trip) {
  if (!trip.expiresAt) return null;
  return Math.max(0, Math.ceil((trip.expiresAt - Date.now()) / DAY));
}

export function currencyOptions(selected) {
  const seen = new Set();
  const list = CURRENCIES.filter((c) => !seen.has(c.code) && seen.add(c.code));
  // The picker is a shortlist, but a receipt can legitimately be in any of the
  // ~160 currencies we can price. Keep whatever it actually is in the list,
  // otherwise the select would silently display — and then apply — the wrong one.
  if (selected && !seen.has(selected)) list.unshift({ code: selected, name: nameFor(selected) });
  return list
    .map((c) => {
      const label = c.name && c.name !== c.code ? `${c.code} — ${esc(c.name)}` : c.code;
      return `<option value="${c.code}" ${c.code === selected ? "selected" : ""}>${label}</option>`;
    })
    .join("");
}

/**
 * The rate as typed into the editor, at full precision.
 *
 * Prefilling `.toFixed(4)` meant simply opening the editor and pressing Set
 * rewrote a 6-decimal market rate with a rounded one — silently moving the trip
 * total and relabelling the rate as hand-entered.
 */
function perBaseExact(sr) {
  return String(Number((1 / sr.rate).toPrecision(10)));
}

/**
 * One initial in a coloured circle, matching the tab screen's people colours so
 * the same person looks the same everywhere in the app.
 */
const TRIP_HUES = ["#c9862e", "#2e7d4f", "#1565c0", "#8e44ad", "#00838f", "#b23425", "#ad1457", "#4527a0"];
function hueFor(name) {
  if (lower(name) === lower(state.me)) return "#1c1a16"; // you are always ink
  const members = (state.trip?.members || []).map((x) => lower(x.name)).filter((n) => n !== lower(state.me));
  const i = members.indexOf(lower(name));
  return TRIP_HUES[(i < 0 ? 0 : i) % TRIP_HUES.length];
}
function face(name) {
  const letter = (String(name || "").trim()[0] || "?").toUpperCase();
  return `<span class="face" style="--hue:${hueFor(name)}">${esc(letter)}</span>`;
}

/**
 * "You pay Beto" / "Ana pays you" / "Ana pays Beto".
 *
 * A bare `Ana → Beto` makes the reader work out which way the money goes, and
 * never says which one is them. `verb` is "pays" for a suggestion, "paid" for
 * something already recorded.
 */
function who(from, to, verb) {
  const say = S.pay[verb];
  if (lower(from) === lower(state.me)) return say.fromMe(esc(to));
  if (lower(to) === lower(state.me)) return say.toMe(esc(from));
  return say.other(esc(from), esc(to));
}

/** "1 USD = 7.6312 GTQ" — the direction travellers actually quote. */
function rateLine(sr, base) {
  if (sr.currency === base) return "";
  if (sr.needsRate) return `<span class="fx-warn">${S.noRateYet}</span>`;
  const perBase = 1 / sr.rate;
  const digits = perBase >= 100 ? 0 : perBase >= 1 ? 4 : 6;
  return `1 ${base} = ${perBase.toFixed(digits)} ${sr.currency}`;
}

// ---------- receipt card ----------
function itemRows(r, inert) {
  const meLower = lower(state.me);
  return r.items.map((item) => {
    const claimers = item.claimedBy || [];
    const mine = claimers.some((n) => lower(n) === meLower);
    const taken = claimers.length > 0;
    const price = m(toMinor(item.price, r.currency), r.currency);
    // The sub-line always renders, so a row's height never changes when someone
    // claims it — same rule as the tab screen, same silhouette.
    const sub = taken
      ? (claimers.length > 1 ? `${claimers.join(" + ")} · ÷${claimers.length}` : claimers[0])
      : inert ? "—" : "tap if it's yours";
    const facesHtml = taken
      ? `<span class="faces" aria-hidden="true">${claimers.slice(0, 4).map(face).join("")}${
          claimers.length > 4 ? `<span class="face" style="--hue:var(--ink-faint)">+${claimers.length - 4}</span>` : ""
        }</span>`
      : "";
    const main = `
        <span class="item-main">
          <span class="item-name">${esc(item.name)}</span>
          <span class="item-sub">${facesHtml}<span class="sub-text">${esc(sub)}</span></span>
        </span>`;

    // Reference only — the receipt is split evenly, or the trip is closed.
    // Leaving these tappable saved claims that changed nobody's total, and then
    // became real money the moment the split mode flipped back.
    if (inert) {
      return `
        <div class="item-row inert ${taken ? "taken" : ""}">
          <span class="tick" aria-hidden="true">[${taken ? "X" : "&nbsp;"}]</span>
          ${main}
          <span class="item-right"><span class="item-price">${price}</span></span>
        </div>`;
    }
    // aria-checked can only say whether *you* claimed it, so the label carries
    // the rest — otherwise a screen reader cannot tell "nobody has this" from
    // "someone else already took it".
    const label = `${item.name}, ${price}${
      S.claimedByLabel(claimers)
    }`;
    return `
      <div class="item-row ${mine ? "mine" : ""} ${taken && !mine ? "taken" : ""}"
           data-receipt="${r.id}" data-item="${item.id}" role="checkbox" aria-checked="${mine}"
           aria-label="${esc(label)}" tabindex="0">
        <span class="tick" aria-hidden="true">[${taken ? "X" : "&nbsp;"}]</span>
        ${main}
        <span class="item-right">
          <span class="item-price">${price}</span>
          <button class="item-del" data-del-item="${item.id}" data-receipt="${r.id}" title="${S.removeItem}" aria-label="${S.removeNamed(esc(item.name))}">✕</button>
        </span>
      </div>`;
  }).join("");
}

function receiptCard(r, sr, base, closed) {
  const open = state.openReceipt === r.id;
  const even = r.splitMode === "even";
  const title = r.merchant || (r.manual ? S.untitledReceipt : S.receiptWord);
  const converted = !sr.needsRate;
  const foreign = sr.currency !== base;
  // What this receipt cost *you*, in the trip currency. Computed all along and
  // never shown, so working it out meant diffing the ledger.
  const myShare = (sr.baseShares || []).find((x) => lower(x.name) === lower(state.me));
  // The receipt's own printed total against what the lines add up to.
  const printedMinor = toMinor(Number(r.printedTotal) || 0, sr.currency);
  const linesMinor = sr.local.itemsTotal + sr.local.tax;
  const linesMismatch = printedMinor > 0 && Math.abs(printedMinor - linesMinor) >= 1;

  const head = `
    <button class="receipt-head ${open ? "open" : ""}" data-open="${r.id}" aria-expanded="${open}">
      <span class="r-caret">${open ? "▾" : "▸"}</span>
      <span class="r-main">
        <span class="r-name">${esc(title)}</span>
        <span class="r-meta small">
          ${shortDate(r.createdAt)}
          ${foreign ? ` · ${m(sr.local.total, sr.currency)}` : ""}
          ${r.paidBy ? S.paidByShort(esc(r.paidBy)) : ` · <span class="warn-text">${S.noPayerShort}</span>`}
          ${even ? ` · ${S.splitWaysShort((r.evenAmong || []).length)}` : ` · ${S.percentClaimedShort(sr.percentClaimed)}`}
        </span>
      </span>
      <span class="r-amt">${converted ? m(sr.baseTotal, base) : "—"}</span>
    </button>`;

  if (!open) return `<div class="trip-receipt">${head}</div>`;

  // A closed trip used to leave every control live — merchant, currency, tax,
  // tip, claims, even "Remove this receipt" — each one 409ing with the error
  // printed a screen away from the tap. Read-only means read-only.
  if (closed) {
    return `
      <div class="trip-receipt open">
        ${head}
        <div class="receipt-body">
          ${foreign ? `<p class="small center">${rateLine(sr, base)}</p>` : ""}
          <p class="small upper center">${even ? S.splitNWays((r.evenAmong || []).length) : S.linesOnThisReceipt}</p>
          ${itemRows(r, true)}
          <hr class="rule faint" />
          <div class="line"><span>${S.items}</span><span class="amount">${m(sr.local.itemsTotal, sr.currency)}</span></div>
          <div class="line"><span>${S.tax}</span><span class="amount">${m(sr.local.tax, sr.currency)}</span></div>
          <div class="line"><span>${S.tipWith(r.tipPercent)}</span><span class="amount">${m(sr.local.tip, sr.currency)}</span></div>
          <div class="line big"><span>${S.total}</span><span class="amount">${m(sr.local.total, sr.currency)}</span></div>
          ${myShare ? `<div class="line"><span>${S.yourShare}</span><span class="amount">${m(myShare.units, base)}</span></div>` : ""}
          <p class="small center">${r.paidBy ? S.frontedBy(esc(r.paidBy)) : S.noPayerRecorded}</p>
        </div>
      </div>`;
  }

  const memberChips = (attr, isOn) =>
    state.trip.members
      .map((mem) =>
        `<button class="pick ${isOn(mem.name) ? "on" : ""}" ${attr}="${esc(mem.name)}" data-receipt="${r.id}"
                 data-fk="${attr}-${r.id}-${esc(mem.name)}" aria-pressed="${isOn(mem.name)}">${esc(mem.name)}</button>`
      )
      .join("") || `<span class="small">${S.nobodyOnTripYet}</span>`;

  const tipOptions = [0, 10, 15, 20]
    .map((p) => `<button class="tip-btn ${r.tipPercent === p ? "active" : ""}" data-tip="${p}" data-receipt="${r.id}"
                   data-fk="tip-${r.id}-${p}" aria-pressed="${r.tipPercent === p}" aria-label="${S.tipPercentLabel(p)}">${p}%</button>`)
    .join("");

  const fxBlock = !foreign
    ? ""
    : state.editingRate === r.id
      ? `<form class="fx-form" data-rate-form="${r.id}">
           <label class="small" for="rate-input">1 ${base} =</label>
           <input class="field" id="rate-input" inputmode="decimal" placeholder="0.00"
                  value="${sr.needsRate ? "" : perBaseExact(sr)}" />
           <span class="small">${sr.currency}</span>
           <button class="btn" type="submit">${S.set}</button>
         </form>`
      : `<div class="fx-line small">
           <span>${rateLine(sr, base)}</span>
           ${r.fxSource === "manual"
             ? `<span class="small fx-src">${S.typedIn}</span>`
             : `<span class="small fx-src">${S.marketRate(r.fxAsOf ? shortDate(r.fxAsOf) : "")}</span>`}
           <button class="copy-btn" data-edit-rate="${r.id}">${sr.needsRate ? S.addRate : S.edit}</button>
         </div>`;

  return `
    <div class="trip-receipt open">
      ${head}
      <div class="receipt-body">
        <div class="r-fields">
          <input class="field" data-merchant="${r.id}" value="${esc(r.merchant)}" placeholder="${S.whereWasThis}" aria-label="${S.merchantName}" maxlength="60" />
          <select class="field" data-currency="${r.id}" aria-label="${S.receiptCurrency}">
            ${currencyOptions(sr.currency)}
          </select>
        </div>
        ${fxBlock}
        ${sr.needsRate ? `<p class="banner">${S.needsRateBanner(sr.currency)}</p>` : ""}

        <div class="mode-row">
          <button class="mode-btn ${!even ? "active" : ""}" data-mode="items" data-receipt="${r.id}"
                  data-fk="mode-items-${r.id}" aria-pressed="${!even}">${S.byItem}</button>
          <button class="mode-btn ${even ? "active" : ""}" data-mode="even" data-receipt="${r.id}"
                  data-fk="mode-even-${r.id}" aria-pressed="${even}">${S.inEqualParts}</button>
        </div>

        ${even ? `
          <p class="small upper center" style="margin-top:10px;">${S.splitThisOneBetween}</p>
          <div class="pick-row">${memberChips("data-even-toggle", (n) => (r.evenAmong || []).some((x) => lower(x) === lower(n)))}</div>
          ${(r.evenAmong || []).length
            ? `<div class="even-each small center">${m(Math.round(sr.baseTotal / r.evenAmong.length), base)} ${S.each}</div>`
            : `<p class="small center warn-text">${S.nobodySelected}</p>`}
          <hr class="rule faint" />
          <p class="small upper center">${S.linesOnThisReceipt} <span class="small">${S.linesReference}</span></p>
          ${itemRows(r, true)}
        ` : `
          <p class="small upper center" style="margin-top:10px;">${r.items.length ? S.tapWhatYouHad : S.addEachLine}</p>
          ${itemRows(r)}
        `}

        <button class="copy-btn" data-add-toggle="${r.id}">${S.addLineToggle}</button>
        <form class="add-item-form ${state.addOpen || !r.items.length ? "open" : ""}" data-add-form="${r.id}">
          <input class="field name" id="new-item-name" data-live="${r.id}" data-keep="${r.id}" placeholder="${S.lineItem}" aria-label="${S.lineItemName}" maxlength="60" />
          <input class="field price" id="new-item-price" data-live="${r.id}" data-keep="${r.id}" placeholder="0.00" aria-label="${S.lineItemPrice}" inputmode="decimal" />
          <button class="btn" type="submit">${S.add}</button>
        </form>

        <hr class="rule faint" />
        <div class="line"><span>${S.items}</span><span class="amount">${m(sr.local.itemsTotal, sr.currency)}</span></div>
        <div class="line">
          <span>${S.tax}</span>
          <span class="amount"><input class="field mini" data-tax="${r.id}" inputmode="decimal"
            aria-label="${S.taxOnThisReceipt(sr.currency)}" value="${r.tax}" /></span>
        </div>
        <div class="line"><span>${S.tipWith(r.tipPercent)}</span><span class="amount">${m(sr.local.tip, sr.currency)}</span></div>
        <div class="tip-row"><span class="small">${S.onPreTaxSubtotal}</span><div class="tip-controls">${tipOptions}</div></div>
        <div class="line big"><span>${S.total}</span><span class="amount">${m(sr.local.total, sr.currency)}</span></div>
        ${linesMismatch ? `<p class="small center warn-text">${S.linesMismatchTrip(m(printedMinor, sr.currency), m(linesMinor, sr.currency))}</p>` : ""}
        ${foreign && converted ? `<div class="line small"><span>${S.inBase(base)}</span><span class="amount">${m(sr.baseTotal, base)}</span></div>` : ""}
        ${myShare && myShare.units ? `<div class="line"><span>${S.yourShare}</span><span class="amount">${m(myShare.units, base)}</span></div>` : ""}

        <p class="small upper center" style="margin-top:12px;">${S.whoFrontedThis}</p>
        <div class="pick-row">
          ${memberChips("data-payer", (n) => lower(n) === lower(r.paidBy))}
          ${r.paidBy ? `<button class="pick clear" data-payer="" data-receipt="${r.id}">${S.nobodyLower}</button>` : ""}
        </div>

        <button class="copy-btn danger" data-del-receipt="${r.id}">${S.removeThisReceipt}</button>
      </div>
    </div>`;
}

// ---------- view ----------
export function tripView() {
  const trip = state.trip;
  const s = state.summary;
  const base = s.base;
  const meRow = s.people.find((p) => lower(p.name) === lower(state.me));
  const left = daysLeft(trip);
  const noRate = s.needsRate.length;

  const closed = Boolean(trip.closedAt);

  const receipts = trip.receipts.length
    ? trip.receipts
        .map((r) => receiptCard(r, s.receipts.find((x) => x.id === r.id), base, closed))
        .join("")
    : `<p class="small center" style="margin:14px 0;">${S.noReceiptsYet}</p>`;

  // Net already counts money that changed hands (paid − owed + out − in), so
  // hiding the settled leg made rows contradict themselves: "consumed 419.53,
  // paid 0.00, net 0.00" is nonsense to the person who just handed over cash.
  // Two lines per person rather than five numeric columns: the receipt is only
  // ~440px wide at its widest, so a five-column money table never had room —
  // the last column simply wrapped onto a second grid row and the whole ledger
  // looked broken. Name and the bottom line first, the workings underneath.
  //
  // The labels reuse the words the product already uses ("who fronted this
  // one?") and name the *direction* of money that moved between people. A
  // column headed "settled" showing a negative number for the person who was
  // paid explained nothing.
  const ledger = s.people.length
    ? s.people.map((p) => {
        const moved = (p.settledOut || 0) - (p.settledIn || 0);
        const mine = lower(p.name) === lower(state.me);
        return `
        <div class="ledger-row ${mine ? "strong" : ""}">
          <span class="l-name">${mine ? S.youWord : esc(p.name)}</span>
          <span class="l-net ${p.net > 0 ? "pos" : p.net < 0 ? "neg" : ""}">${p.net > 0 ? "+" : ""}${m(p.net, base)}</span>
          <span class="l-meta">
            <span data-l="${mine ? S.yourShareShort : S.theirShare}">${m(p.owed, base)}</span>
            <span data-l="${S.fronted}">${m(p.paid, base)}</span>
            ${moved ? `<span data-l="${moved > 0 ? S.paidBack : S.gotBack}">${m(Math.abs(moved), base)}</span>` : ""}
          </span>
        </div>`;
      }).join("")
    : `<p class="small center">${S.nobodyClaimedAnything}</p>`;

  // "Square" has to mean nobody is out of pocket — outstanding transfers OR
  // value nobody claimed both leave someone holding the bill.
  const loose = s.transfers.length > 0 || s.unassigned > 0;
  // Both selects used to default to you, so the form opened on "Ana paid Ana"
  // and the first submit was always an error.
  const payToDefault = (s.people.find((p) => lower(p.name) !== lower(state.me)) || s.people[0] || {}).name || "";

  const settle = s.transfers.length
    ? s.transfers.map((t) => `
        <div class="settle-row ${lower(t.from) === lower(state.me) || lower(t.to) === lower(state.me) ? "strong" : ""}">
          <div class="s-head">
            <span class="faces" aria-hidden="true">${face(t.from)}${face(t.to)}</span>
            <span class="s-txt">${who(t.from, t.to, "pays")}</span>
            <span class="s-amt">${m(t.units, base)}</span>
          </div>
          ${closed ? "" : `<button class="pay-btn" data-pay-from="${esc(t.from)}" data-pay-to="${esc(t.to)}" data-pay-amount="${fromMinor(t.units, base)}">${S.markPaid}</button>`}
        </div>`).join("")
    : !s.billed
      ? `<p class="small center">${S.nothingToSettle}</p>`
      : s.unassigned > 0
        // Unclaimed value sits outside the split, so the transfers can balance
        // while whoever fronted that money is still down. Never call that square.
        ? `<p class="small center warn-text">${S.unassignedWarn(m(s.unassigned, base))}</p>`
        // The payoff card from the native design: this is the moment the trip is
        // actually over, so it gets to feel like one.
        : `<div class="all-square">
             <div class="as-mark">${S.everyoneSquareMark}</div>
             <div class="small">${m(s.billed, base)} · ${s.people.length} ${s.people.length === 1 ? S.person : S.people} · ${esc(trip.name)}</div>
           </div>`;

  // Payments already recorded — the receipt of the settle-up itself.
  const paidLog = (trip.settlements || []).length
    ? `<div class="paid-log">
        ${trip.settlements.slice().sort((a, b) => b.at - a.at).map((p) => `
          <div class="paid-row">
            <span class="faces" aria-hidden="true">${face(p.from)}${face(p.to)}</span>
            <span class="p-txt">${who(p.from, p.to, "paid")}</span>
            <span class="p-amt">${m(p.units, base)}</span>
            ${closed ? "" : `<button class="undo-pay" data-undo-pay="${p.id}" title="${S.undoThisPayment}">✕</button>`}
          </div>`).join("")}
      </div>`
    : "";

  return `
    ${brandBlock()}
    <p class="tagline">✈ ${esc(trip.name)}</p>
    ${closed ? `<p class="banner">${S.tripClosedBanner}</p>` : ""}
    ${trip.demo ? `<p class="small center" style="margin:8px 0;color:var(--ink-faint);">${S.sampleTrip}</p>` : ""}
    <div class="code-block">
      <div class="barcode" aria-hidden="true"></div>
      <div class="code-big trip">${trip.id}</div>
      <button class="btn stamp share-btn" id="share-btn">${S.shareThisTrip}</button>
      <p class="small">${S.rejoinWithCode(trip.id)}</p>
      <p class="share-link">${esc(url())}</p>
      <button class="copy-btn" id="copy-link">${S.copyLink}</button>
      ${closed || left === null ? "" : `<p class="small" style="margin-top:6px;">${S.staysOpen30Days}</p>`}
    </div>
    <hr class="rule" />
    <div class="who-bar">
      <label for="who">${S.youAre}</label>
      <input class="field" id="who" placeholder="${S.gateNamePlaceholder}" value="${esc(state.me)}" maxlength="24" autocomplete="off" />
    </div>
    ${state.error ? `<p class="error-note">${esc(state.error)}</p>` : ""}

    <div class="trip-card">
      <div class="upper small">${S.tripTotal}</div>
      <div class="trip-total">${m(s.billed, base)}</div>
      <div class="small">${trip.receipts.length} ${S.receiptWordPlural(trip.receipts.length)} · ${s.people.length} ${s.people.length === 1 ? S.person : S.people} · ${S.inBase(base)}</div>
      <div class="meter" role="img" aria-label="${S.percentAssigned(s.percentClaimed)}">
        <span style="width:${s.percentClaimed}%"></span>
      </div>
      <div class="small">
        ${s.unassigned > 0
          ? S.stillUnassigned(m(s.unassigned, base))
          : s.billed > 0 ? S.everyLineSpokenFor : S.nothingOnTripYet}
      </div>
    </div>
    ${noRate ? `<p class="banner">${S.ratesNeeded(noRate)}</p>` : ""}
    ${s.unpaid > 0 ? `<p class="small center warn-text">${S.unpaidWarn(m(s.unpaid, base))}</p>` : ""}

    <hr class="rule" />
    <p class="small upper center">${S.receiptsOnThisTrip}</p>
    <hr class="rule faint" />
    ${receipts}
    ${closed ? "" : `
    <div class="add-receipt-row">
      <button class="btn stamp" id="scan-receipt" ${state.busy ? "disabled" : ""}>
        ${state.busy ? '<span class="spin">◴</span> ' + esc(state.busy) : S.addReceipt}
      </button>
      <button class="btn ghost" id="manual-receipt" ${state.busy ? "disabled" : ""}>${S.addByHand}</button>
    </div>`}

    <hr class="rule" />
    <p class="small upper center">${S.whoOwesWhat}</p>
    <div class="ledger">
      <p class="ledger-key small">${S.ledgerKey}</p>
      ${ledger}
    </div>

    <hr class="rule" />
    <p class="small upper center">${S.settleUp}</p>
    ${settle}
    ${closed || !s.people.length ? "" : `
      <button class="copy-btn" id="record-pay-toggle">${state.payOpen ? "▾" : "▸"} ${S.recordAPayment}</button>
      ${state.payOpen ? `
        <form class="pay-form" id="pay-form">
          <label class="sr-only" for="pay-from">${S.whoPaid}</label>
          <select class="field" id="pay-from">${s.people.map((p) => `<option ${lower(p.name) === lower(state.me) ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>
          <span class="pay-arrow">${S.paidArrow}</span>
          <label class="sr-only" for="pay-to">${S.whoWasPaid}</label>
          <select class="field" id="pay-to">${s.people.map((p) => `<option ${lower(p.name) === lower(payToDefault) ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>
          <label class="sr-only" for="pay-amount">${S.amountIn(esc(base))}</label>
          <input class="field" id="pay-amount" placeholder="0.00" inputmode="decimal" aria-describedby="pay-cur" />
          <span class="small" id="pay-cur">${esc(base)}</span>
          <button class="btn" type="submit">${S.record}</button>
        </form>` : ""}
    `}
    ${paidLog ? `<p class="small upper center" style="margin-top:12px;">${S.paymentsRecorded}</p>${paidLog}` : ""}
    ${meRow && meRow.net !== 0 ? `
      <div class="your-total ${meRow.net > 0 ? "owed" : ""}">
        <div class="label">${esc(meRow.name)} — ${meRow.net > 0 ? S.youreOwedLower : S.youOweLower}</div>
        <div class="value">${m(Math.abs(meRow.net), base)}</div>
        <div class="small">${S.consumedPaid(m(meRow.owed, base), m(meRow.paid, base))}</div>
      </div>` : ""}

    ${closed ? `
      <div class="closed-stamp">
        <div class="cs-mark">${S.tripClosedMark}</div>
        <div class="small">${new Date(trip.closedAt).toLocaleDateString(S.locale)}${trip.closedBy ? `${S.closedByShort(esc(trip.closedBy))}` : ""}</div>
        <div class="small">${m(s.billed, base)} ${S.totalWord} · ${s.people.length} ${s.people.length === 1 ? S.person : S.people}</div>
        <button class="copy-btn" id="reopen-trip">${S.reopenTrip}</button>
      </div>
    ` : (s.billed > 0 ? `
      <button class="btn ${loose ? "ghost" : "stamp"}" id="close-trip" style="margin-top:14px;">
        ${loose ? S.finishAnyway : S.finishTrip}
      </button>
      <p class="small center">${
        s.transfers.length
          ? S.paymentsOutstanding(s.transfers.length)
          : s.unassigned > 0
            ? `${S.unclaimedStays(m(s.unassigned, base))}.`
            : S.everyoneSquare}</p>
    ` : "")}

    <hr class="rule" />
    <button class="copy-btn" id="settings-toggle">${state.settingsOpen ? "▾" : "▸"} ${S.tripSettings}</button>
    ${state.settingsOpen ? (closed ? `
      <div class="settings">
        <p class="small upper">${S.tripNameSetting}</p>
        <p><b>${esc(trip.name)}</b></p>
        <p class="small upper">${S.everythingTotalsIn}</p>
        <p><b>${esc(base)}</b></p>
        <hr class="rule faint" />
        <p class="small upper">${S.onThisTrip}</p>
        <div class="pick-row">
          ${trip.members.map((mem) => `<span class="pick static">${esc(mem.name)}</span>`).join("") || `<span class="small">${S.nobodyPeriod}</span>`}
        </div>
        <p class="small">${S.tripClosedReopen}</p>
      </div>` : `
      <div class="settings">
        <form id="trip-name-form">
          <label class="small upper" for="trip-name">${S.tripNameSetting}</label>
          <input class="field" id="trip-name" value="${esc(trip.name)}" maxlength="40" />
        </form>
        <label class="small upper" for="trip-base">${S.everythingTotalsIn}</label>
        <select class="field" id="trip-base">${currencyOptions(base)}</select>
        <p class="small">${S.changingRePrices}</p>
        <hr class="rule faint" />
        <label class="small upper">${S.onThisTrip}</label>
        <div class="pick-row">
          ${trip.members.map((mem) => `
            <span class="pick static">${esc(mem.name)}
              <button class="pick-x" data-del-member="${esc(mem.name)}" title="${S.removeNamed(esc(mem.name))}" aria-label="${S.removeNamed(esc(mem.name))}">✕</button>
            </span>`).join("") || `<span class="small">${S.justYouSoFar}</span>`}
        </div>
        <form id="add-member-form" class="add-item-form open">
          <input class="field name" id="new-member" placeholder="${S.addSomeone}" aria-label="${S.addSomeoneToTrip}" maxlength="24" />
          <button class="btn" type="submit">${S.add}</button>
        </form>
        <p class="small">${S.addPeopleWhoHaventOpened}</p>
      </div>`) : ""}

    <hr class="rule faint" />
    <button class="btn ghost" id="leave-trip">${S.backToStart}</button>
    <p class="footer-note">${S.tripFooter(trip.id, closed)}</p>
  `;
}

/**
 * The trip's bottom bar, rendered into #dock rather than inside the receipt —
 * see tabBar() for why a `position: fixed` bar inside .receipt is neither.
 */
export function tripBar() {
  const s = state.summary;
  if (!state.trip || !s) return "";
  const base = s.base;
  const meRow = s.people.find((p) => lower(p.name) === lower(state.me));
  if (!meRow) return "";
  // "You're square" and "nothing is assigned to you yet" are different facts;
  // showing the tick for both told bystanders they had settled up.
  const untouched = meRow.owed === 0 && meRow.paid === 0 && !meRow.settledOut && !meRow.settledIn;
  return `
    <div class="sticky-bar" role="status">
      <div class="sticky-cell ${meRow.net === 0 && !untouched ? "ok" : ""}">
        <span class="k">${untouched ? S.nothingAssignedToYou : meRow.net === 0 ? S.youreSquareShort : meRow.net > 0 ? S.youreOwedShort : S.youOweShort}</span>
        <span class="v">${untouched ? "—" : meRow.net === 0 ? "✓" : m(Math.abs(meRow.net), base)}</span>
      </div>
      <div class="sticky-cell right total">
        <span class="k">${S.tripTotal}</span>
        <span class="v">${m(s.billed, base)}</span>
      </div>
    </div>`;
}

// ---------- event wiring ----------
export function bindTrip({ onName, onLeave, onScan }) {
  const who = document.getElementById("who");
  who?.addEventListener("change", () => onName(who.value));

  document.querySelectorAll("[data-open]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const id = btn.dataset.open;
      state.openReceipt = state.openReceipt === id ? null : id;
      state.editingRate = null;
      state.addOpen = false;
      render();
    });
  });

  document.querySelectorAll(".item-row").forEach((row) => {
    const activate = (e) => {
      if (e.target.closest(".item-del")) return;
      toggleClaim(row.dataset.receipt, row.dataset.item);
    };
    row.addEventListener("click", activate);
    row.addEventListener("keydown", (e) => {
      if (e.key === " " || e.key === "Enter") { e.preventDefault(); activate(e); }
    });
  });

  document.querySelectorAll("[data-del-item]").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const line = receipt(btn.dataset.receipt)?.items.find((i) => i.id === btn.dataset.delItem);
      const ok = await confirmAction({
        title: S.removeLineTitle(line ? line.name : ""),
        body: S.removeLineBody,
        confirm: S.removeIt, cancel: S.keepIt, danger: true,
      });
      if (ok) send(`/receipts/${btn.dataset.receipt}/items/${btn.dataset.delItem}`, { method: "DELETE" });
    });
  });

  document.querySelectorAll("[data-mode]").forEach((btn) => {
    btn.addEventListener("click", () => patchReceipt(btn.dataset.receipt, { splitMode: btn.dataset.mode }));
  });

  // ---- settling up ----
  document.querySelectorAll("[data-pay-from]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      // The design gives closing a debt an actual moment: a stamp lands on the
      // card. Play it first, then write — the row vanishes on the next render.
      const card = btn.closest(".settle-row");
      const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
      if (card && !still) {
        card.classList.add("done");
        card.insertAdjacentHTML("beforeend", `<div class="paid-stamp"><span>${S.paidStamp}</span></div>`);
        navigator.vibrate?.(12);
        await new Promise((r) => setTimeout(r, 520));
      }
      recordPayment(btn.dataset.payFrom, btn.dataset.payTo, btn.dataset.payAmount);
    });
  });

  document.querySelectorAll("[data-undo-pay]").forEach((btn) => {
    btn.addEventListener("click", () => {
      confirmAction({
        title: S.undoPaymentTitle,
        body: S.undoPaymentBody,
        confirm: S.undoPaymentConfirm, cancel: S.leaveIt, danger: true,
      }).then((ok) => { if (ok) send(`/settlements/${btn.dataset.undoPay}`, { method: "DELETE" }); });
    });
  });

  document.getElementById("record-pay-toggle")?.addEventListener("click", () => {
    state.payOpen = !state.payOpen;
    render();
  });

  document.getElementById("pay-form")?.addEventListener("submit", (e) => {
    e.preventDefault();
    recordPayment(
      document.getElementById("pay-from").value,
      document.getElementById("pay-to").value,
      document.getElementById("pay-amount").value,
    );
  });

  document.getElementById("close-trip")?.addEventListener("click", () => {
    const left = tripSummaryTransfers();
    const s = state.summary;
    const loose = [];
    if (left) loose.push(S.paymentsOutstanding(left));
    // Unclaimed value never becomes a transfer, so it can't show up in the count
    // above — but somebody is still down that money.
    if (s.unassigned > 0) loose.push(S.unclaimedStays(m(s.unassigned, s.base)));
    confirmAction({
      title: loose.length ? S.finishAnywayTitle : S.finishTripTitle,
      body: loose.length
        ? S.finishLooseBody(loose)
        : S.everyoneSquareBody,
      confirm: loose.length ? S.finishAnywayConfirm : S.finishTripConfirm,
      cancel: S.notYet,
    }).then((ok) => { if (ok) send("/close", { method: "POST" }); });
  });

  document.getElementById("reopen-trip")?.addEventListener("click", () => send("/reopen", { method: "POST" }));

  document.querySelectorAll("[data-even-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => toggleEvenMember(btn.dataset.receipt, btn.dataset.evenToggle));
  });

  document.querySelectorAll("[data-payer]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const current = receipt(btn.dataset.receipt).paidBy;
      const picked = btn.dataset.payer;
      // Tapping the current payer clears it, so you can undo a mis-tap.
      patchReceipt(btn.dataset.receipt, { paidBy: lower(picked) === lower(current) ? "" : picked });
    });
  });

  document.querySelectorAll("[data-tip]").forEach((btn) => {
    btn.addEventListener("click", () => patchReceipt(btn.dataset.receipt, { tipPercent: Number(btn.dataset.tip) }));
  });

  document.querySelectorAll("[data-merchant]").forEach((input) => {
    input.addEventListener("change", () => patchReceipt(input.dataset.merchant, { merchant: input.value }));
  });

  document.querySelectorAll("[data-tax]").forEach((input) => {
    input.addEventListener("change", () => {
      const value = parseAmount(input.value);
      // A typo used to be read as "tax is now zero" and quietly rewrite the
      // bill. Say so and put the real figure back instead.
      if (!Number.isFinite(value) || value < 0) {
        state.error = S.taxNeedsNumber;
        render();
        return;
      }
      patchReceipt(input.dataset.tax, { tax: value });
    });
  });

  document.querySelectorAll("[data-currency]").forEach((sel) => {
    const rid = sel.dataset.currency;
    const before = state.summary.receipts.find((x) => x.id === rid)?.currency || sel.value;
    sel.addEventListener("change", async () => {
      const next = sel.value;
      if (next === before) return;
      // Switching currency re-reads the same numbers in another denomination —
      // it does not convert them. On one tap this took a trip from Q165 to
      // Q1258 with nothing on screen to explain it.
      const ok = await confirmAction({
        title: S.rereadTitle(next),
        body: S.rereadBody(next),
        confirm: S.rereadConfirm(next),
        cancel: S.keepCurrency(before),
      });
      if (!ok) { sel.value = before; return; }
      patchReceipt(rid, { currency: next });
    });
  });

  document.querySelectorAll("[data-edit-rate]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.editingRate = btn.dataset.editRate;
      render();
      document.getElementById("rate-input")?.focus();
    });
  });

  document.querySelectorAll("[data-rate-form]").forEach((form) => {
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const rid = form.dataset.rateForm;
      const perBase = parseAmount(document.getElementById("rate-input").value);
      if (!(perBase > 0)) {
        state.error = S.rateHelp;
        render();
        return;
      }
      state.editingRate = null;
      const sr = state.summary.receipts.find((x) => x.id === rid);
      // Opening the editor and pressing Set without typing must change nothing —
      // otherwise it converts a market quote into a hand-entered rate and nudges
      // the trip total by a rounding error.
      if (sr && !sr.needsRate && perBaseExact(sr) === String(perBase)) {
        render();
        return;
      }
      // Typed as "how many local units per 1 base unit"; stored the other way.
      patchReceipt(rid, { fxRate: 1 / perBase });
    });
  });

  document.querySelectorAll("[data-add-toggle]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.addOpen = !state.addOpen;
      render();
      if (state.addOpen) document.getElementById("new-item-name")?.focus();
    });
  });

  document.querySelectorAll("[data-add-form]").forEach((form) => {
    // Once in use it stays open, even when someone else adds the first line.
    form.querySelectorAll("input").forEach((el) => { el.onfocus = () => { state.addOpen = true; }; });
    form.onsubmit = async (e) => {
      e.preventDefault();
      const name = document.getElementById("new-item-name").value.trim();
      const price = parseAmount(document.getElementById("new-item-price").value);
      // Silently doing nothing reads as a dead button — say what's wrong.
      if (!name || !(price > 0)) {
        state.error = !name ? S.giveLineName : S.lineNeedsPrice;
        render();
        return;
      }
      state.addOpen = true;
      const putBack = takeItemDraft();
      await send(`/receipts/${form.dataset.addForm}/items`, {
        method: "POST",
        body: JSON.stringify({ name, price }),
      });
      if (state.error) putBack();
      document.getElementById("new-item-name")?.focus();
    };
  });

  document.querySelectorAll("[data-del-receipt]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const r = receipt(btn.dataset.delReceipt);
      const ok = await confirmAction({
        title: S.removeReceiptTitle(r && r.merchant ? r.merchant : ""),
        body: S.removeReceiptBody,
        confirm: S.removeIt, cancel: S.keepIt, danger: true,
      });
      if (!ok) return;
      state.openReceipt = null;
      send(`/receipts/${btn.dataset.delReceipt}`, { method: "DELETE" });
    });
  });

  document.getElementById("scan-receipt")?.addEventListener("click", onScan);
  document.getElementById("manual-receipt")?.addEventListener("click", () =>
    addReceipt({ manual: true, currency: state.summary.base }, S.adding)
  );

  document.getElementById("share-btn")?.addEventListener("click", () =>
    shareUrl(url(), S.shareTripText(state.trip.id), "share-btn")
  );
  document.getElementById("copy-link")?.addEventListener("click", () => copyToClipboard(url(), "copy-link"));

  document.getElementById("settings-toggle")?.addEventListener("click", () => {
    state.settingsOpen = !state.settingsOpen;
    render();
  });

  const nameForm = document.getElementById("trip-name-form");
  nameForm?.addEventListener("submit", (e) => {
    e.preventDefault();
    document.getElementById("trip-name").blur();
  });
  document.getElementById("trip-name")?.addEventListener("change", (e) => {
    if (e.target.value.trim()) patchTrip({ name: e.target.value });
  });

  const baseSel = document.getElementById("trip-base");
  if (baseSel) {
    const before = state.summary.base;
    baseSel.addEventListener("change", async () => {
      const next = baseSel.value;
      if (next === before) return;
      // Re-pricing throws away every hand-typed rate. That used to happen on one
      // <select> change, with no warning and no way back.
      const typed = (state.trip.receipts || []).filter((r) => r.fxSource === "manual").length;
      const ok = await confirmAction({
        title: S.rebaseTitle(next),
        body: typed
          ? S.rebaseTyped(typed)
          : S.rePricedBody,
        confirm: S.useCurrency(next),
        cancel: S.keepCurrency(before),
        danger: Boolean(typed),
      });
      if (!ok) { baseSel.value = before; return; }
      patchTrip({ baseCurrency: next });
    });
  }

  document.getElementById("add-member-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = document.getElementById("new-member");
    const name = input.value.trim();
    if (!name) {
      state.error = S.typeANameToAdd;
      render();
      return;
    }
    input.value = "";
    await send("/members", { method: "POST", body: JSON.stringify({ name }) });
    document.getElementById("new-member")?.focus();
  });

  document.querySelectorAll("[data-del-member]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const name = btn.dataset.delMember;
      // An 11×15px control that deleted a person instantly, with no undo.
      const ok = await confirmAction({
        title: S.removeMemberTitle(name),
        body: S.removeMemberBody,
        confirm: S.removeThem, cancel: S.keepThem, danger: true,
      });
      if (!ok) return;
      send(`/members/${encodeURIComponent(name)}`, { method: "DELETE" });
    });
  });

  document.getElementById("leave-trip")?.addEventListener("click", () => {
    stopPolling();
    onLeave();
  });
}
