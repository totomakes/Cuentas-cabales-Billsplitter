/* One check, one sitting — the original tab flow. */

import { S } from "./strings.js";
import { webBase } from "./bridge.js";
import {
  state, api, esc, money, render, attempt, withBusy, parseAmount,
  brandBlock, startPolling, stopPolling, shareUrl, copyToClipboard, announce, confirmAction, takeItemDraft,
} from "./core.js";
import { allocate, evenShares } from "./split.js";

// ---------- actions ----------
export async function createTab(image, demo) {
  await withBusy(S.readingReceipt, async () => {
    const { tab } = await api("/api/tabs", { method: "POST", body: JSON.stringify({ image, demo }) });
    openTab(tab);
  }, "scan-btn");
}

export async function createManualTab() {
  await withBusy(S.starting, async () => {
    const { tab } = await api("/api/tabs", { method: "POST", body: JSON.stringify({ manual: true }) });
    openTab(tab);
  }, "manual-btn");
}

export async function joinTab(code) {
  await withBusy(S.joining, async () => {
    const { tab } = await api(`/api/tabs/${code}`);
    state.joinCode = "";
    state.notFound = null;
    openTab(tab);
  }, "join-btn");
}

function openTab(tab) {
  state.tab = tab;
  state.trip = null;
  state.addOpen = false;
  history.pushState(null, "", `/t/${tab.id}`);
  pollTab();
}

export async function loadTab(id) {
  const { tab } = await api(`/api/tabs/${id}`);
  state.tab = tab;
  if (state.me) pollTab();
}

export async function refreshTab() {
  if (!state.tab) return;
  const { tab } = await api(`/api/tabs/${state.tab.id}`);
  if (tab.version !== state.tab.version) {
    state.tab = tab;
    render();
  }
}

export function pollTab() {
  startPolling(refreshTab);
}

/**
 * Put a line back as it was after a refused write. The poll can't do it: a
 * refused write never bumps the version it watches, so the phantom tick would
 * sit there all meal.
 */
function restoreClaims(itemId, before) {
  const live = state.tab?.items.find((i) => i.id === itemId);
  if (live) live.claimedBy = before;
}

async function toggleClaim(itemId) {
  if (!state.me) { render(); return; } // name gate will show
  const item = state.tab.items.find((i) => i.id === itemId);
  if (!item) return;
  const before = [...(item.claimedBy || [])]; // to put back if the write is refused
  const mine = before.some((n) => n.toLowerCase() === state.me.toLowerCase());
  // optimistic update
  if (mine) item.claimedBy = before.filter((n) => n.toLowerCase() !== state.me.toLowerCase());
  else item.claimedBy = [...before, state.me];
  render();
  await attempt(
    async () => {
      const { tab } = await api(`/api/tabs/${state.tab.id}/claim`, {
        method: "POST",
        body: JSON.stringify({ itemId, claimed: !mine }),
      });
      state.tab = tab;
      const { rows } = computeTotals(state.tab);
      const row = rows.find((r) => r.name.toLowerCase() === state.me.toLowerCase());
      announce(S.announceClaim(item.name, mine, money(row ? row.total : 0)));
    },
    () => restoreClaims(itemId, before)
  );
}

const patchTab = (body) =>
  attempt(async () => {
    const { tab } = await api(`/api/tabs/${state.tab.id}`, { method: "PATCH", body: JSON.stringify(body) });
    state.tab = tab;
  });

async function addItem(name, price) {
  const putBack = takeItemDraft();
  await attempt(async () => {
    const { tab } = await api(`/api/tabs/${state.tab.id}/items`, { method: "POST", body: JSON.stringify({ name, price }) });
    state.tab = tab;
    state.addOpen = true; // stay open for the next item
  }, putBack);
  document.getElementById("new-item-name")?.focus();
}

const deleteItem = (itemId) =>
  attempt(async () => {
    const { tab } = await api(`/api/tabs/${state.tab.id}/items/${itemId}`, { method: "DELETE" });
    state.tab = tab;
  });

// ---------- host-assign ("pass the pen") ----------
/**
 * A per-person colour so each friend's claims are glanceable across the list.
 *
 * Drawn from the app's own world (ochre, pine, ink-blue, oxblood…) and starting
 * away from --stamp and --ok: the previous first two hues sat within ~1° of the
 * alert red and shared channels with the "settled" green, so person one wore the
 * error colour and person two wore the paid colour. You are always ink, as in
 * the native design — your own line never reads as an alarm.
 */
const HUES = ["#c9862e", "#2e7d4f", "#1565c0", "#8e44ad", "#00838f", "#b23425", "#ad1457", "#4527a0", "#00695c", "#5d4037"];
const ME_HUE = "#1c1a16";

/** Stacked initials for the people on a line; caps at four with a +N. */
function faces(names, cmap, meLower) {
  if (!names.length) return "";
  const shown = names.slice(0, 4);
  const rest = names.length - shown.length;
  const dots = shown.map((n) => {
    const c = n.toLowerCase() === meLower ? ME_HUE : (cmap.get(n.toLowerCase()) || "#6b6455");
    return `<span class="face" style="--hue:${c}">${esc(initial(n))}</span>`;
  }).join("");
  return rest > 0 ? `${dots}<span class="face" style="--hue:var(--ink-faint)">+${rest}</span>` : dots;
}
function colorMap(tab) {
  const order = [];
  const seen = (n) => order.some((x) => x.toLowerCase() === n.toLowerCase());
  (tab.roster || []).forEach((n) => { if (!seen(n)) order.push(n); });
  tab.items.forEach((it) => it.claimedBy.forEach((n) => { if (!seen(n)) order.push(n); }));
  const map = new Map();
  order.forEach((n, i) => map.set(n.toLowerCase(), HUES[i % HUES.length]));
  return map;
}

function setBrush(name) {
  state.brush = state.brush.toLowerCase() === name.toLowerCase() ? "" : name;
  render();
}

async function assignItem(itemId) {
  const name = state.brush;
  if (!name) return;
  const item = state.tab.items.find((i) => i.id === itemId);
  if (!item) return;
  const before = [...(item.claimedBy || [])]; // to put back if the write is refused
  const has = before.some((n) => n.toLowerCase() === name.toLowerCase());
  // optimistic
  if (has) item.claimedBy = item.claimedBy.filter((n) => n.toLowerCase() !== name.toLowerCase());
  else item.claimedBy.push(name);
  const step = { itemId, name, wasClaimed: has };
  state.undo.push(step);
  if (state.undo.length > 30) state.undo.shift();
  navigator.vibrate?.(8);
  render();
  await attempt(
    async () => {
      const { tab } = await api(`/api/tabs/${state.tab.id}/assign`, {
        method: "POST",
        body: JSON.stringify({ itemId, name, claimed: !has }),
      });
      state.tab = tab;
    },
    () => {
      restoreClaims(itemId, before);
      state.undo = state.undo.filter((s) => s !== step); // it never happened
    }
  );
}

async function undoLast() {
  const last = state.undo.pop();
  if (!last) return;
  const item = state.tab.items.find((i) => i.id === last.itemId);
  const before = [...(item?.claimedBy || [])];
  if (item) {
    const has = item.claimedBy.some((n) => n.toLowerCase() === last.name.toLowerCase());
    if (last.wasClaimed && !has) item.claimedBy.push(last.name);
    else if (!last.wasClaimed && has) item.claimedBy = item.claimedBy.filter((n) => n.toLowerCase() !== last.name.toLowerCase());
  }
  render();
  await attempt(
    async () => {
      const { tab } = await api(`/api/tabs/${state.tab.id}/assign`, {
        method: "POST",
        body: JSON.stringify({ itemId: last.itemId, name: last.name, claimed: last.wasClaimed }),
      });
      state.tab = tab;
    },
    () => {
      restoreClaims(last.itemId, before);
      state.undo.push(last); // still there to undo
    }
  );
}

// Names this device has used before, so a regular group adds each other in one
// tap instead of retyping. Most-recent first, deduped, capped.
function recentNames() {
  try { return JSON.parse(localStorage.getItem("cc:recent") || "[]"); } catch { return []; }
}
function pushRecent(name) {
  const kept = recentNames().filter((n) => n.toLowerCase() !== name.toLowerCase());
  kept.unshift(name);
  try { localStorage.setItem("cc:recent", JSON.stringify(kept.slice(0, 12))); } catch { /* private mode */ }
}
export function initial(name) {
  const c = String(name || "").trim()[0];
  return c ? c.toUpperCase() : "+";
}

function openAdd() {
  state.addingFriend = true;
  state.addDraft = "";
  render();
  requestAnimationFrame(() => document.getElementById("roster-add")?.focus());
}
function closeAdd() {
  state.addingFriend = false;
  state.addDraft = "";
  state.addNote = "";
  render();
}

const reduceMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
const findChip = (name) =>
  [...document.querySelectorAll(".rchip")].find(
    (c) => (c.querySelector(".rchip-select")?.dataset.brush || "").toLowerCase() === name.toLowerCase()
  );

// Bring the newest chip into view, and — unless motion is reduced — fly its
// avatar from the preview slot into its seat, so "the person forming" completes
// as "the person seated." Defensive: any missing piece just skips the flourish.
function revealNewChip(name, from) {
  const chip = findChip(name);
  if (!chip) return;
  const avatar = chip.querySelector(".ravatar");
  if (!avatar || !from || reduceMotion() || !avatar.animate) {
    chip.scrollIntoView({ inline: "end", block: "nearest", behavior: reduceMotion() ? "auto" : "smooth" });
    return;
  }
  // Scroll instantly so the chip's final rect is settled, then read the target
  // and fly on the next frame — otherwise a smooth scroll is still animating when
  // we measure and the avatar lands a few pixels off.
  chip.scrollIntoView({ inline: "end", block: "nearest", behavior: "auto" });
  requestAnimationFrame(() => {
    const to = avatar.getBoundingClientRect();
    const dx = from.left + from.width / 2 - (to.left + to.width / 2);
    const dy = from.top + from.height / 2 - (to.top + to.height / 2);
    const scale = to.height ? from.height / to.height : 1.8;
    chip.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 220, easing: "ease-out" });
    avatar.animate(
      [
        { transform: `translate(${dx}px, ${dy}px) scale(${scale})` },
        { transform: "translate(0, 0) scale(1)" },
      ],
      { duration: 440, easing: "cubic-bezier(0.2, 1.1, 0.3, 1)" }
    );
  });
}

function flashChip(name) {
  const chip = findChip(name);
  if (!chip) return;
  const reduce = reduceMotion();
  chip.scrollIntoView({ inline: "end", block: "nearest", behavior: reduce ? "auto" : "smooth" });
  if (reduce || !chip.animate) return;
  chip.animate(
    [{ transform: "scale(1)" }, { transform: "scale(1.1)" }, { transform: "scale(1)" }],
    { duration: 420, easing: "ease-in-out" }
  );
}

async function addToRoster(name) {
  const clean = String(name || "").trim();
  if (!clean) return;
  const roster = state.tab.roster || [];
  const existing = roster.find((n) => n.toLowerCase() === clean.toLowerCase());
  // Already at the table? Don't silently no-op — load their pen, say so, flash them.
  if (existing) {
    state.brush = existing;
    state.addDraft = "";
    state.addNote = S.alreadyAtTable(existing);
    render();
    flashChip(existing);
    document.getElementById("roster-add")?.focus();
    setTimeout(() => { if (state.addNote) { state.addNote = ""; render(); } }, 1800);
    return;
  }
  // Where the preview avatar sits right now — the chip avatar will fly from here.
  const from = document.getElementById("add-preview")?.getBoundingClientRect();
  pushRecent(clean);
  state.addDraft = "";
  state.addNote = "";
  // Empty the field now, not when the save returns: the next name is often typed
  // before then, and it was being joined to this one or lost.
  const field = document.getElementById("roster-add");
  if (field) field.value = "";
  await attempt(async () => {
    const { tab } = await api(`/api/tabs/${state.tab.id}/roster`, { method: "POST", body: JSON.stringify({ name: clean }) });
    state.tab = tab;
    state.brush = clean; // load the pen with whoever you just added
  }, () => { if (!state.addDraft) state.addDraft = clean; });
  navigator.vibrate?.(10);
  document.getElementById("roster-add")?.focus();
  revealNewChip(clean, from);
}

async function removeFromRoster(name) {
  if (state.brush.toLowerCase() === name.toLowerCase()) state.brush = "";
  await attempt(async () => {
    const { tab } = await api(`/api/tabs/${state.tab.id}/roster/${encodeURIComponent(name)}`, { method: "DELETE" });
    state.tab = tab;
  });
}

// Lift the roster sheet above the on-screen keyboard (iOS Safari overlaps a
// fixed bottom bar otherwise). Bound once; harmless where visualViewport is absent.
let viewportBound = false;
function bindViewportKeyboard() {
  if (viewportBound || !window.visualViewport) return;
  viewportBound = true;
  const vv = window.visualViewport;
  const apply = () => {
    const bar = document.querySelector(".roster-bar");
    if (!bar) return;
    const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    bar.style.transform = inset > 4 ? `translateY(-${inset}px)` : "";
  };
  vv.addEventListener("resize", apply);
  vv.addEventListener("scroll", apply);
}

// ---------- math ----------
/**
 * Everything here is whole cents, allocated by largest remainder, so the people
 * always add up to the bill.
 *
 * Keeping fractional cents and rounding only at display time meant a $10 line
 * split three ways showed $3.33 each — $9.99 against a $10.00 bill — while the
 * screen said "fully claimed". With a tip it rounded the other way and
 * over-collected. The app is called cuentas cabales; the arithmetic has to earn
 * the name.
 */
function computeTotals(tab) {
  const base = tab.items.reduce((s, i) => s + Math.round((i.price || 0) * 100), 0);
  const taxCents = Math.round((tab.tax || 0) * 100);
  const tipCents = Math.round((base * (tab.tipPercent || 0)) / 100);
  const billCents = base + taxCents + tipCents;

  // Split each line's cents exactly among its claimers: three people on a $10
  // line get 334/333/333, not 333.33 each and a penny belonging to nobody.
  const byPerson = new Map(); // lower(name) -> { name, cents }
  let claimedCents = 0;
  for (const item of tab.items) {
    const claimers = item.claimedBy || [];
    if (!claimers.length) continue;
    const cents = Math.round((item.price || 0) * 100);
    claimedCents += cents;
    const parts = allocate(cents, claimers.map(() => 1));
    claimers.forEach((name, i) => {
      const key = name.toLowerCase();
      const row = byPerson.get(key) || { name, cents: 0 };
      row.cents += parts[i];
      byPerson.set(key, row);
    });
  }

  // Tax and tip ride along on item value — including the unclaimed remainder,
  // which is the last weight — so every part of the bill has an owner.
  const people = [...byPerson.values()];
  const unclaimedCents = base - claimedCents;
  const weights = [...people.map((p) => p.cents), unclaimedCents];
  const taxParts = allocate(taxCents, weights);
  const tipParts = allocate(tipCents, weights);
  const last = weights.length - 1;

  const rows = people
    .map((p, i) => ({
      name: p.name,
      items: p.cents / 100,
      tax: taxParts[i] / 100,
      tip: tipParts[i] / 100,
      total: (p.cents + taxParts[i] + tipParts[i]) / 100,
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));

  const remainingCents = unclaimedCents + taxParts[last] + tipParts[last];

  return {
    rows,
    itemsTotal: base / 100,
    billTotal: billCents / 100,
    tipTotal: tipCents / 100,
    claimed: { total: (billCents - remainingCents) / 100 },
    remaining: {
      total: remainingCents / 100,
      itemCount: tab.items.filter((i) => !(i.claimedBy || []).length).length,
    },
    settled: remainingCents <= 0 && base > 0,
    percentClaimed: base > 0 ? Math.round((claimedCents / base) * 100) : 0,
  };
}

// ---------- view ----------
export function tabView() {
  const tab = state.tab;
  const { rows, itemsTotal, billTotal, tipTotal, claimed, remaining, settled, percentClaimed } = computeTotals(tab);
  const meLower = state.me.toLowerCase();
  const myRow = rows.find((r) => r.name.toLowerCase() === meLower);
  const url = `${webBase()}/t/${tab.id}`;
  const empty = tab.items.length === 0;
  const even = (tab.evenSplit || 0) > 0;
  const { low, extra } = evenShares(Math.round(billTotal * 100), even ? tab.evenSplit : 1);
  const roster = tab.roster || [];
  const host = state.hostMode && !even;
  const cmap = colorMap(tab);
  const totalByName = new Map(rows.map((r) => [r.name.toLowerCase(), r.total]));
  // Add-a-friend panel: open on demand, and open by default when the roster is
  // still empty (there's nothing to assign to yet).
  const adding = host && (state.addingFriend || roster.length === 0);
  const nextHue = HUES[cmap.size % HUES.length]; // the colour a new friend will get
  const recents = recentNames()
    .filter((n) => !roster.some((r) => r.toLowerCase() === n.toLowerCase()))
    .slice(0, 6);
  const draftLetter = state.addDraft ? initial(state.addDraft) : "+";

  const itemsHtml = tab.items.map((item) => {
    const claimers = item.claimedBy || [];
    const mine = claimers.some((n) => n.toLowerCase() === meLower);
    const taken = claimers.length > 0; // claimed by anyone

    // Who has this line, in words. Always present — an empty state here is what
    // keeps every row the same height whether or not it has been claimed.
    const sub = taken
      ? (claimers.length > 1 ? `${claimers.join(" + ")} · ÷${claimers.length}` : claimers[0])
      : S.tapIfYours;

    // Splitting evenly means the lines are reference only. They used to stay
    // tappable and save claims that changed nobody's total — and those claims
    // turned into real money the moment someone switched back to per-item.
    if (even) {
      return `
        <div class="item-row inert">
          <span class="tick" aria-hidden="true">[&nbsp;]</span>
          <span class="item-main">
            <span class="item-name">${esc(item.name)}</span>
            <span class="item-sub"><span class="sub-text">${S.referenceOnly}</span></span>
          </span>
          <span class="item-right"><span class="item-price">${money(item.price)}</span></span>
        </div>`;
    }

    const label = `${item.name}, ${money(item.price)}${
      S.claimedByLabel(claimers)
    }`;
    return `
      <div class="item-row ${mine ? "mine" : ""} ${taken && !mine ? "taken" : ""}"
           data-item="${item.id}" role="checkbox" aria-checked="${mine}"
           aria-label="${esc(label)}" tabindex="0">
        <span class="tick" aria-hidden="true">[${taken ? "X" : "&nbsp;"}]</span>
        <span class="item-main">
          <span class="item-name">${esc(item.name)}</span>
          <span class="item-sub">${taken ? `<span class="faces" aria-hidden="true">${faces(claimers, cmap, meLower)}</span>` : ""}<span class="sub-text">${esc(sub)}</span></span>
        </span>
        <span class="item-right">
          <span class="item-price">${money(item.price)}</span>
          <button class="item-del" data-del="${item.id}" title="${S.removeItem}" aria-label="${S.removeNamed(esc(item.name))}">✕</button>
        </span>
      </div>`;
  }).join("");

  const peopleHtml = rows.length
    ? rows.map((r) => `
        <div class="line ${r.name.toLowerCase() === meLower ? "strong" : ""}">
          <span>${esc(r.name)}</span><span class="amount">${money(r.total)}</span>
        </div>`).join("")
    : `<p class="small center">${S.nothingClaimedYet}</p>`;

  const tipOptions = [0, 10, 15, 20]
    .map((p) => `<button class="tip-btn ${tab.tipPercent === p ? "active" : ""}" data-tip="${p}" data-fk="tip-${p}"
                   aria-pressed="${tab.tipPercent === p}" aria-label="${S.tipPercentLabel(p)}">${p}%</button>`)
    .join("");
  // The receipt's own printed subtotal against what the lines actually add to.
  // A dropped line used to shrink the bill in silence.
  const printed = Number(tab.subtotal) || 0;
  const linesMismatch = !tab.manual && printed > 0 && Math.abs(printed - itemsTotal) >= 0.01;

  return `
    ${brandBlock()}
    ${tab.restaurant ? `<p class="tagline">${esc(tab.restaurant)}</p>` : ""}
    ${tab.demo ? (state.ocrAvailable
      ? `<p class="small center" style="margin:8px 0;color:var(--ink-faint);">${S.sampleTab}</p>`
      : `<div class="banner">${S.demoParse}</div>`) : ""}
    <div class="code-block">
      <div class="barcode" aria-hidden="true"></div>
      <div class="code-big">${tab.id}</div>
      <button class="btn stamp share-btn" id="share-btn">${S.shareThisTab}</button>
      <p class="small">${S.orJoinWithCode(tab.id)}</p>
      <p class="share-link">${esc(url)}</p>
      <button class="copy-btn" id="copy-link">${S.copyLink}</button>
    </div>
    <hr class="rule" />
    <div class="who-bar">
      <label for="who">${S.youAre}</label>
      <input class="field" id="who" placeholder="${S.gateNamePlaceholder}" value="${esc(state.me)}" maxlength="24" autocomplete="off" />
    </div>
    ${even || empty ? "" : `
      <button class="host-toggle ${host ? "on" : ""}" id="host-toggle" aria-pressed="${host}">
        ${host ? S.assigningDone : S.assignForEveryone}
      </button>`}
    <p class="small upper center">${
      even ? "Artículos (referencia)"
      : empty ? S.addEachItem
      : host ? (state.brush ? S.tapItemsTo(esc(state.brush)) : S.pickANameFirst)
      : S.tapWhatYouOrdered
    }</p>
    ${state.error ? `<p class="error-note">${esc(state.error)}</p>` : ""}
    <hr class="rule faint" />
    ${itemsHtml}
    <button class="copy-btn" id="add-item-toggle">${S.addItemToggle}</button>
    <form class="add-item-form ${empty || state.addOpen ? "open" : ""}" id="add-item-form">
      <input class="field name" id="new-item-name" data-live="1" data-keep="${tab.id}" placeholder="${S.itemNamePlaceholder}" aria-label="${S.itemNamePlaceholder}" maxlength="60" />
      <input class="field price" id="new-item-price" data-live="1" data-keep="${tab.id}" placeholder="0.00" aria-label="${S.itemPriceLabel}" inputmode="decimal" />
      <button class="btn" type="submit">${S.add}</button>
    </form>
    <hr class="rule" />
    <div class="line"><span>${S.subtotal}</span><span class="amount">${money(itemsTotal)}</span></div>
    ${linesMismatch ? `<p class="small center warn-text">${S.linesMismatch(money(printed), money(itemsTotal))}</p>` : ""}
    <div class="line"><span>${S.tax}</span><span class="amount">${money(tab.tax)}</span></div>
    <div class="line"><span>${S.tipWith(tab.tipPercent)}</span><span class="amount">${money(tipTotal)}</span></div>
    <div class="tip-row">
      <span class="small">${S.onPreTaxSubtotal}</span>
      <div class="tip-controls">${tipOptions}</div>
    </div>
    <div class="line big"><span>${S.billTotal}</span><span class="amount">${money(billTotal)}</span></div>

    <div class="mode-row">
      <button class="mode-btn ${!even ? "active" : ""}" id="mode-items" aria-pressed="${!even}">${S.byItem}</button>
      <button class="mode-btn ${even ? "active" : ""}" id="mode-even" aria-pressed="${even}">${S.evenly}</button>
    </div>

    ${even ? `
      <div class="even-card">
        <div class="even-head upper">${S.inEqualParts}</div>
        <div class="even-people">
          <button class="step" data-even-adj="-1" aria-label="${S.fewerPeople}">−</button>
          <span class="even-n">${tab.evenSplit} <span class="small">${S.people}</span></span>
          <button class="step" data-even-adj="1" aria-label="${S.morePeople}">+</button>
        </div>
        <div class="even-each">${money(low / 100)}<span class="small"> ${S.each}</span></div>
        <div class="small">${money(billTotal)} ÷ ${tab.evenSplit}${extra ? ` · ${S.evenExtra(extra, money((low + 1) / 100))}` : ""}</div>
      </div>
    ` : `
      <div class="balance ${settled ? "settled" : ""}">
        <div class="balance-head">
          <span class="upper">${S.remainingBalance}</span>
          <span class="balance-value">${money(remaining.total)}</span>
        </div>
        <div class="meter" role="img" aria-label="${S.percentClaimed(percentClaimed)}">
          <span style="width:${percentClaimed}%"></span>
        </div>
        <div class="balance-foot small">
          ${settled
            ? S.fullyClaimed
            : S.claimedOf(money(claimed.total), money(billTotal), remaining.itemCount)}
        </div>
      </div>

      <hr class="rule" />
      <p class="small upper center">${S.whoOwesWhat}</p>
      ${peopleHtml}
      ${myRow ? `
        <div class="your-total">
          <div class="label">${S.youOweLabel(esc(state.me))}</div>
          <div class="value">${money(myRow.total)}</div>
          <div class="small">${S.breakdown(money(myRow.items), money(myRow.tax), money(myRow.tip))}</div>
        </div>` : ""}
    `}
    <hr class="rule faint" />
    <button class="btn ghost" id="new-tab-btn">${S.startANewTab}</button>
    <p class="footer-note">${S.tabFooter(tab.id)}</p>
  `;
}

/**
 * The bars that have to actually stick to the bottom of the screen.
 *
 * Rendered into #dock, outside .receipt: inside the paper, its transform made
 * this the containing block for `position: fixed` and its clip-path hid what was
 * left, so "You owe" sat at the foot of a two-screen document instead of on
 * screen. Recomputed here rather than threaded through, because it must survive
 * being rendered into a different node.
 */
export function tabBar() {
  const tab = state.tab;
  if (!tab) return "";
  const { rows, billTotal, remaining, settled } = computeTotals(tab);
  const meLower = state.me.toLowerCase();
  const myRow = rows.find((r) => r.name.toLowerCase() === meLower);
  const even = (tab.evenSplit || 0) > 0;
  const { low, extra } = evenShares(Math.round(billTotal * 100), even ? tab.evenSplit : 1);
  const roster = tab.roster || [];
  const host = state.hostMode && !even;
  const cmap = colorMap(tab);
  const totalByName = new Map(rows.map((r) => [r.name.toLowerCase(), r.total]));
  const adding = host && (state.addingFriend || roster.length === 0);
  const nextHue = HUES[cmap.size % HUES.length];
  const recents = recentNames()
    .filter((n) => !roster.some((r) => r.toLowerCase() === n.toLowerCase()))
    .slice(0, 6);
  const draftLetter = state.addDraft ? initial(state.addDraft) : "+";

  return `
    ${host ? `
      <div class="roster-bar ${adding ? "expanded" : ""}" role="toolbar" aria-label="${S.assignToFriends}">
        ${adding ? `
          <div class="add-panel">
            <div class="add-lead">
              <span class="add-preview" id="add-preview" style="--hue:${nextHue}" aria-hidden="true">${esc(draftLetter)}</span>
              <input class="add-input" id="roster-add" data-live="1" placeholder="${roster.length ? S.addAFriend : S.whosAtTheTable}"
                     value="${esc(state.addDraft || "")}" maxlength="24" autocomplete="off" autocapitalize="words"
                     enterkeyhint="done" aria-label="${S.friendsName}" />
              <button class="add-confirm ${state.addDraft ? "" : "empty"}" id="add-confirm" aria-label="${state.addDraft ? S.addFriendLabel : S.doneAddingLabel}" title="${state.addDraft ? S.addFriend : S.doneAdding}">→</button>
            </div>
            <p class="add-note" role="status" aria-live="polite">${state.addNote ? esc(state.addNote) : ""}</p>
            ${recents.length ? `
              <div class="recents">
                <span class="recents-label">${S.recent}</span>
                ${recents.map((n) => {
                  const c = cmap.get(n.toLowerCase()) || nextHue;
                  return `<button class="recent-chip" data-recent="${esc(n)}" style="--hue:${c}"><span class="cdot" style="background:${c}"></span>${esc(n)}</button>`;
                }).join("")}
              </div>` : ""}
            ${roster.length
              ? `<button class="add-done" id="add-done">${S.doneStartAssigning}</button>`
              : `<p class="add-hint">${S.addEveryone}</p>`}
          </div>` : ""}
        <div class="roster-row">
          <div class="roster-chips">
            ${roster.map((n) => {
              const c = cmap.get(n.toLowerCase()) || "#555";
              const locked = state.brush.toLowerCase() === n.toLowerCase();
              const tot = totalByName.get(n.toLowerCase()) || 0;
              return `<span class="rchip ${locked ? "locked" : ""}" style="--hue:${c}">
                <button class="rchip-select" data-brush="${esc(n)}" aria-pressed="${locked}" aria-label="${esc(n)}${tot > 0 ? `, ${money(tot)}` : ""}${locked ? `, ${S.loaded}` : ""}">
                  <span class="ravatar">${esc(initial(n))}</span><span class="rname">${esc(n)}</span>${tot > 0 ? `<span class="rtot">${money(tot)}</span>` : ""}
                </button>
                <button class="rdel" data-roster-del="${esc(n)}" title="${S.removeNamed(esc(n))}" aria-label="${S.removeNamed(esc(n))}">×</button>
              </span>`;
            }).join("")}
          </div>
          ${adding ? "" : `<button class="add-open" id="add-open" aria-label="${S.openAddFriend}">＋</button>`}
        </div>
        <div class="roster-foot small">
          <span>${state.brush ? S.tapItemsTo(esc(state.brush)) : roster.length ? S.tapANameToLoad : ""}</span>
          <span class="foot-right">
            <span class="left-count">${remaining.itemCount ? S.itemsLeft(remaining.itemCount) : (roster.length ? S.allAssigned : "")}</span>
            ${state.undo.length ? `<button class="undo-btn" id="undo-btn">${S.undo}</button>` : ""}
          </span>
        </div>
      </div>
    ` : even ? `
      <div class="sticky-bar" role="status">
        <div class="sticky-cell"><span class="k">${S.each}</span><span class="v">${money(low / 100)}</span></div>
        <div class="sticky-cell right"><span class="k">${tab.evenSplit} ${S.people}</span><span class="v">${money(billTotal)}</span></div>
      </div>
    ` : `
      <div class="sticky-bar" role="status">
        <div class="sticky-cell">
          <span class="k">${myRow ? S.youOweShort : S.nothingClaimedShort}</span>
          <span class="v">${myRow ? money(myRow.total) : "—"}</span>
        </div>
        <div class="sticky-cell right ${settled ? "ok" : ""}">
          <span class="k">${settled ? S.settledShort : S.remaining}</span>
          <span class="v">${settled ? "✓" : money(remaining.total)}</span>
        </div>
      </div>`}
  `;
}

// ---------- event wiring ----------
export function bindTab({ onName, onLeave }) {
  const who = document.getElementById("who");
  who?.addEventListener("change", () => onName(who.value));

  document.querySelectorAll(".item-row").forEach((row) => {
    if (!row.dataset.item) return; // reference-only row while splitting evenly
    const activate = (e) => {
      if (e.target.closest(".item-del")) return;
      // In host mode with a name loaded, a tap assigns to that friend; otherwise
      // it's the ordinary self-claim.
      if (state.hostMode && state.brush && !(state.tab.evenSplit > 0)) assignItem(row.dataset.item);
      else toggleClaim(row.dataset.item);
    };
    row.addEventListener("click", activate);
    row.addEventListener("keydown", (e) => {
      if (e.key === " " || e.key === "Enter") { e.preventDefault(); activate(e); }
    });
  });

  // Host-assign ("pass the pen") controls.
  document.getElementById("host-toggle")?.addEventListener("click", () => {
    state.hostMode = !state.hostMode;
    if (state.hostMode) {
      const roster = state.tab.roster || [];
      if (roster.length && !state.brush) state.brush = roster[0]; // always have a pen loaded
      // Starting from an empty table: latch the add panel open so several friends
      // go in one after another until they tap "Done" — don't collapse after one.
      if (!roster.length) state.addingFriend = true;
      render();
      if (state.addingFriend) requestAnimationFrame(() => document.getElementById("roster-add")?.focus());
    } else {
      state.brush = "";
      state.addingFriend = false;
      render();
    }
  });

  // Two real, sibling buttons per chip: select-the-pen and remove. Native buttons
  // handle Enter/Space and focus for free.
  document.querySelectorAll(".rchip-select").forEach((btn) => {
    btn.addEventListener("click", () => setBrush(btn.dataset.brush));
  });
  document.querySelectorAll(".rdel").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      removeFromRoster(btn.dataset.rosterDel);
    });
  });
  // Add-a-friend panel.
  document.getElementById("add-open")?.addEventListener("click", openAdd);
  document.getElementById("add-done")?.addEventListener("click", closeAdd);
  const rosterAdd = document.getElementById("roster-add");
  const commitRoster = () => {
    const v = (rosterAdd?.value || "").trim();
    if (v) addToRoster(v);           // re-renders with the fresh (empty) field, focused
    else closeAdd();                 // Enter on an empty field means "I'm done"
  };
  document.getElementById("add-confirm")?.addEventListener("click", commitRoster);
  // The box itself survives repaints (see paint), hence on* and not addEventListener.
  if (rosterAdd) rosterAdd.onkeydown = (e) => {
    if (e.key === "Enter" || e.keyCode === 13) { e.preventDefault(); commitRoster(); }
  };
  // Live preview: as they type, the avatar fills in with the first letter — the
  // person visibly forms before they commit. Update the DOM directly so we don't
  // re-render (and lose the caret) on every keystroke; keep the draft in state so
  // a background poll-render can't wipe what they've typed.
  if (rosterAdd) rosterAdd.oninput = () => {
    state.addDraft = rosterAdd.value;
    const has = rosterAdd.value.trim();
    const prev = document.getElementById("add-preview");
    if (prev) prev.textContent = has ? initial(rosterAdd.value) : "+";
    // Keep the → affordance honest: dim it when it means "done", not "add".
    document.getElementById("add-confirm")?.classList.toggle("empty", !has);
  };
  // Keep the sheet above the on-screen keyboard, and make sure the field is in view.
  bindViewportKeyboard();
  if (rosterAdd) rosterAdd.onfocus = () => {
    setTimeout(() => rosterAdd.scrollIntoView({ block: "center", behavior: "smooth" }), 250);
  };
  document.querySelectorAll(".recent-chip").forEach((btn) => {
    btn.addEventListener("click", () => addToRoster(btn.dataset.recent));
  });
  document.getElementById("undo-btn")?.addEventListener("click", undoLast);

  document.querySelectorAll(".item-del").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const item = state.tab.items.find((i) => i.id === btn.dataset.del);
      const ok = await confirmAction({
        title: S.removeItemTitle(item ? item.name : ""),
        body: S.removeItemBody,
        confirm: S.removeItemConfirm,
        cancel: S.keepItem,
        danger: true,
      });
      if (ok) deleteItem(btn.dataset.del);
    });
  });

  document.querySelectorAll(".tip-btn").forEach((btn) => {
    btn.addEventListener("click", () => patchTab({ tipPercent: Number(btn.dataset.tip) }));
  });

  document.getElementById("mode-items")?.addEventListener("click", () => {
    if ((state.tab.evenSplit || 0) > 0) patchTab({ evenSplit: 0 });
  });
  document.getElementById("mode-even")?.addEventListener("click", () => {
    if ((state.tab.evenSplit || 0) > 0) return;
    // default to the number of people who've already claimed, else 2
    const claimers = new Set(state.tab.items.flatMap((i) => i.claimedBy)).size;
    patchTab({ evenSplit: Math.max(2, claimers) });
  });
  document.querySelectorAll("[data-even-adj]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = Math.min(50, Math.max(1, (state.tab.evenSplit || 2) + Number(btn.dataset.evenAdj)));
      patchTab({ evenSplit: next });
    });
  });

  document.getElementById("share-btn")?.addEventListener("click", () =>
    shareUrl(`${webBase()}/t/${state.tab.id}`, S.shareTabText(state.tab.id), "share-btn")
  );
  document.getElementById("copy-link")?.addEventListener("click", () =>
    copyToClipboard(`${webBase()}/t/${state.tab.id}`, "copy-link")
  );

  document.getElementById("add-item-toggle")?.addEventListener("click", () => {
    state.addOpen = !state.addOpen;
    render();
    if (state.addOpen) document.getElementById("new-item-name")?.focus();
  });
  // On an empty bill the form is open only because there is nothing else. Using it
  // keeps it open, or the first item someone else adds would close it mid-word.
  const addForm = document.getElementById("add-item-form");
  addForm?.querySelectorAll("input").forEach((el) => { el.onfocus = () => { state.addOpen = true; }; });
  if (addForm) addForm.onsubmit = (e) => {
    e.preventDefault();
    const name = document.getElementById("new-item-name").value.trim();
    const price = parseAmount(document.getElementById("new-item-price").value);
    if (!name || !(price > 0)) {
      state.error = !name ? S.giveItemName : S.itemNeedsPrice;
      render();
      return;
    }
    addItem(name, price);
  };

  document.getElementById("new-tab-btn")?.addEventListener("click", () => {
    stopPolling();
    onLeave();
  });
}
