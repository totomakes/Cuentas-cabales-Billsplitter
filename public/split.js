/**
 * Split math — shared verbatim by the browser and the server (plain ESM, no deps).
 *
 * Everything is computed in integer *minor units* (cents, or whole yen for
 * zero-decimal currencies) so shares always add back up to the bill exactly.
 * Nothing here touches storage or the DOM: give it a receipt or a trip, get
 * numbers back.
 */
import { decimalsFor } from "./currency.js";

export function minorFactor(code) {
  return 10 ** decimalsFor(code);
}
export function toMinor(amount, code) {
  return Math.round((Number(amount) || 0) * minorFactor(code));
}
export function fromMinor(units, code) {
  return units / minorFactor(code);
}

/**
 * Split `total` into integer parts proportional to `weights`, using the
 * largest-remainder method so the parts sum back to `total` exactly — no
 * penny appears or disappears in a split.
 */
export function allocate(total, weights) {
  const out = weights.map(() => 0);
  const sum = weights.reduce((s, w) => s + (w > 0 ? w : 0), 0);
  if (!(sum > 0) || !total) return out;
  const raw = weights.map((w) => ((w > 0 ? w : 0) * total) / sum);
  let placed = 0;
  for (let i = 0; i < raw.length; i++) {
    out[i] = Math.floor(raw[i]);
    placed += out[i];
  }
  // Hand the leftover units to the biggest fractional remainders first.
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; placed < total && k < order.length; k++, placed++) out[order[k].i]++;
  return out;
}

/**
 * A total divided equally: most people pay `low`, and `extra` of them pay one
 * unit more so the parts still make the total. $10.00 by three is 3.33, with
 * one person on 3.34.
 */
export function evenShares(total, people) {
  const parts = allocate(total, Array(people).fill(1));
  const low = parts[parts.length - 1] || 0;
  return { low, extra: parts.filter((p) => p > low).length };
}

export function lower(s) {
  return String(s || "").trim().toLowerCase();
}

/**
 * One receipt, in its own currency. Returns the bill breakdown plus each
 * person's share of it — items + their proportional slice of tax and tip.
 *
 * Two modes:
 *   items — people tap what they ordered (the original tab behaviour)
 *   even  — the whole receipt divides equally among `evenAmong` names
 */
export function receiptShares(receipt) {
  const cur = receipt.currency || "USD";
  const items = receipt.items || [];
  const itemsTotal = items.reduce((s, i) => s + toMinor(i.price, cur), 0);
  const tax = toMinor(receipt.tax, cur);
  const tip = Math.round((itemsTotal * (receipt.tipPercent || 0)) / 100);
  const total = itemsTotal + tax + tip;
  const even = receipt.splitMode === "even";

  const names = [];
  const weights = [];
  let claimedUnits = 0;
  let unclaimedItems = 0;

  if (even) {
    for (const n of receipt.evenAmong || []) {
      names.push(n);
      weights.push(1);
    }
    claimedUnits = names.length ? itemsTotal : 0;
  } else {
    const byPerson = new Map(); // lower(name) -> { name, units }
    for (const item of items) {
      const units = toMinor(item.price, cur);
      const claimers = item.claimedBy || [];
      if (!claimers.length) {
        unclaimedItems++;
        continue;
      }
      claimedUnits += units;
      for (const name of claimers) {
        const key = lower(name);
        const row = byPerson.get(key) || { name, units: 0 };
        row.units += units / claimers.length; // fractional on purpose; allocate() settles it
        byPerson.set(key, row);
      }
    }
    for (const row of byPerson.values()) {
      names.push(row.name);
      weights.push(row.units);
    }
  }

  // The remainder rides along as one extra "person" so tax and tip on
  // unclaimed items stay visible instead of being silently redistributed.
  const unclaimedWeight = even ? 0 : itemsTotal - claimedUnits;
  const allWeights = [...weights, unclaimedWeight];
  const parts = allocate(total, allWeights);
  const shares = names.map((name, i) => ({ name, units: parts[i] }));
  let unassigned = parts[parts.length - 1];
  // With nothing to weigh against, allocate() can't place the money and would
  // drop it on the floor. That happens when nobody has claimed anything, but
  // also when every claimed line is worth zero (comped items, or sub-unit
  // prices in a zero-decimal currency) while tax or tip still has to go
  // somewhere. Either way the bill is unassigned, not vanished.
  if (!(allWeights.reduce((s, w) => s + (w > 0 ? w : 0), 0) > 0)) unassigned = total;

  return {
    currency: cur,
    mode: even ? "even" : "items",
    itemsTotal,
    tax,
    tip,
    total,
    shares: shares.sort((a, b) => b.units - a.units || a.name.localeCompare(b.name)),
    unassigned,
    claimedUnits,
    unclaimedItems,
    percentClaimed: itemsTotal > 0 ? Math.round((claimedUnits / itemsTotal) * 100) : 0,
    settled: itemsTotal > 0 && claimedUnits >= itemsTotal,
  };
}

/**
 * Convert an amount in `from` minor units into `to` minor units.
 * `rate` is quoted per whole unit: 1 GTQ = 0.131 USD → rate 0.131.
 */
export function convertMinor(units, rate, from, to) {
  if (!units) return 0;
  return Math.round((units / minorFactor(from)) * rate * minorFactor(to));
}

/** The receipt→base rate to use, or null when we still need one. */
export function rateFor(receipt, base) {
  if ((receipt.currency || base) === base) return 1;
  const r = Number(receipt.fxRate);
  return r > 0 ? r : null;
}

/**
 * The whole trip: every receipt converted into the trip's base currency, what
 * each person consumed, what they fronted, and who has to pay whom.
 */
export function tripSummary(trip) {
  const base = trip.baseCurrency || "USD";
  const people = new Map(); // lower(name) -> { name, owed, paid }
  const touch = (name) => {
    const key = lower(name);
    if (!key) return null;
    let row = people.get(key);
    if (!row) {
      row = { name: String(name).trim(), owed: 0, paid: 0 };
      people.set(key, row);
    }
    return row;
  };
  for (const m of trip.members || []) touch(m.name);

  let billed = 0;      // everything we could convert
  let unassigned = 0;  // claimed by nobody
  let unpaid = 0;      // nobody marked as having fronted it
  const needsRate = [];

  const receipts = (trip.receipts || []).map((r) => {
    const s = receiptShares(r);
    const rate = rateFor(r, base);
    const converted = rate !== null;
    if (!converted) needsRate.push(r.id);

    const baseTotal = converted ? convertMinor(s.total, rate, s.currency, base) : 0;
    // Re-allocate in base units so the converted shares still sum to the
    // converted total — rounding each share on its own would drift.
    const parts = converted
      ? allocate(baseTotal, [...s.shares.map((x) => x.units), s.unassigned])
      : s.shares.map(() => 0).concat(0);
    const baseShares = s.shares.map((x, i) => ({ name: x.name, units: parts[i] }));
    const baseUnassigned = parts[parts.length - 1] || 0;

    if (converted) {
      billed += baseTotal;
      unassigned += baseUnassigned;
      for (const sh of baseShares) {
        const row = touch(sh.name);
        if (row) row.owed += sh.units;
      }
      const payer = touch(r.paidBy);
      if (payer) payer.paid += baseTotal;
      else unpaid += baseTotal;
    }

    return {
      id: r.id,
      merchant: r.merchant || "",
      createdAt: r.createdAt || 0,
      currency: s.currency,
      rate,
      needsRate: !converted,
      mode: s.mode,
      paidBy: r.paidBy || "",
      itemCount: (r.items || []).length,
      local: { itemsTotal: s.itemsTotal, tax: s.tax, tip: s.tip, total: s.total },
      baseTotal,
      baseShares,
      baseUnassigned,
      percentClaimed: s.percentClaimed,
      unclaimedItems: s.unclaimedItems,
      settled: s.mode === "even" ? Boolean(r.evenAmong?.length) : s.settled,
    };
  });

  // A recorded hand-to-hand payment doesn't change what the trip cost — it
  // moves who is square. Paying someone cancels that much of your debt and
  // that much of what they are owed, so partial payments just work and the
  // remaining transfers below recompute themselves.
  let settledUnits = 0;
  for (const s of trip.settlements || []) {
    const from = touch(s.from);
    const to = touch(s.to);
    const units = Math.round(s.units || 0);
    if (!from || !to || units <= 0 || lower(s.from) === lower(s.to)) continue;
    from.settledOut = (from.settledOut || 0) + units;
    to.settledIn = (to.settledIn || 0) + units;
    settledUnits += units;
  }

  const rows = [...people.values()]
    .map((p) => ({
      ...p,
      settledOut: p.settledOut || 0,
      settledIn: p.settledIn || 0,
      net: p.paid - p.owed + (p.settledOut || 0) - (p.settledIn || 0),
    }))
    .sort((a, b) => b.net - a.net || a.name.localeCompare(b.name));

  return {
    base,
    receipts,
    people: rows,
    billed,
    unassigned,
    unpaid,
    needsRate,
    settledUnits,
    closedAt: trip.closedAt || null,
    transfers: settleUp(rows),
    percentClaimed: billed > 0 ? Math.round(((billed - unassigned) / billed) * 100) : 0,
  };
}

/**
 * Turn net balances into the fewest sensible payments: biggest debtor pays the
 * biggest creditor until everyone is square. Greedy, not provably minimal, but
 * it never invents a payment and it always clears in at most n−1 transfers.
 */
export function settleUp(rows) {
  const debtors = rows.filter((r) => r.net < 0).map((r) => ({ name: r.name, amt: -r.net }));
  const creditors = rows.filter((r) => r.net > 0).map((r) => ({ name: r.name, amt: r.net }));
  debtors.sort((a, b) => b.amt - a.amt);
  creditors.sort((a, b) => b.amt - a.amt);

  const transfers = [];
  let d = 0;
  let c = 0;
  while (d < debtors.length && c < creditors.length) {
    const amt = Math.min(debtors[d].amt, creditors[c].amt);
    if (amt > 0) transfers.push({ from: debtors[d].name, to: creditors[c].name, units: amt });
    debtors[d].amt -= amt;
    creditors[c].amt -= amt;
    if (debtors[d].amt <= 0) d++;
    if (creditors[c].amt <= 0) c++;
  }
  return transfers;
}
