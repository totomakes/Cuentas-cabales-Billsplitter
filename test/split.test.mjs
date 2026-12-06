/** The promise in the name: however a bill is divided, the parts equal the whole. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { allocate, evenShares, receiptShares, tripSummary, settleUp } from "../public/split.js";
import { cleanSymbol, formatMoney } from "../public/currency.js";
import { buildItems } from "../lib/receipts.js";

const sum = (xs) => xs.reduce((a, b) => a + b, 0);

// A tiny seeded generator, so a failure can be reproduced.
function random(seed) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

test("$10.00 between three people is 3.34 + 3.33 + 3.33", () => {
  assert.deepEqual(allocate(1000, [1, 1, 1]), [334, 333, 333]);
});

test("an even split names the odd cents instead of rounding them away", () => {
  assert.deepEqual(evenShares(1000, 3), { low: 333, extra: 1 });
  assert.deepEqual(evenShares(1000, 4), { low: 250, extra: 0 });
  for (let total = 0; total < 400; total++) {
    for (let n = 1; n <= 9; n++) {
      const { low, extra } = evenShares(total, n);
      assert.equal(low * n + extra, total);
    }
  }
});

test("allocate never gains or loses a cent", () => {
  const r = random(7);
  for (let i = 0; i < 5000; i++) {
    const total = Math.floor(r() * 1e6);
    const weights = Array.from({ length: 1 + Math.floor(r() * 12) }, () => r() * 1000);
    const parts = allocate(total, weights);
    assert.equal(sum(parts), total);
    parts.forEach((p, j) => {
      const exact = (weights[j] * total) / sum(weights);
      assert.ok(Math.abs(p - exact) < 1 + 1e-6, "nobody is more than one cent off their exact share");
    });
  }
});

test("tax and tip follow what each person ordered, and unclaimed items stay visible", () => {
  const s = receiptShares({
    currency: "USD", tax: 10, tipPercent: 10,
    items: [
      { id: "i1", price: 60, claimedBy: ["Ana"] },
      { id: "i2", price: 20, claimedBy: ["Beto"] },
      { id: "i3", price: 20, claimedBy: [] },
    ],
  });
  assert.equal(s.total, 12000);
  assert.deepEqual(s.shares, [{ name: "Ana", units: 7200 }, { name: "Beto", units: 2400 }]);
  assert.equal(s.unassigned, 2400);
});

test("a bill with only tax on it is unassigned, not lost", () => {
  const s = receiptShares({ currency: "USD", tax: 5, items: [{ id: "i1", price: 0, claimedBy: ["Ana"] }] });
  assert.equal(sum(s.shares.map((x) => x.units)) + s.unassigned, 500);
});

test("random trips in mixed currencies always balance", () => {
  const r = random(42);
  const people = ["Ana", "Beto", "Caro", "Dani", "Eli"];
  const currencies = [["USD", 1], ["GTQ", 0.1307], ["JPY", 0.0067], ["KWD", 3.26]];
  for (let t = 0; t < 300; t++) {
    const receipts = Array.from({ length: 1 + Math.floor(r() * 8) }, (_, k) => {
      const [currency, fxRate] = currencies[Math.floor(r() * currencies.length)];
      return {
        id: `r${k}`, currency, fxRate, tax: Math.round(r() * 2000) / 100, tipPercent: Math.floor(r() * 25),
        splitMode: r() < 0.4 ? "even" : "items",
        evenAmong: people.filter(() => r() < 0.6).concat("Ana").filter((n, i, a) => a.indexOf(n) === i),
        paidBy: people[Math.floor(r() * people.length)],
        items: Array.from({ length: 1 + Math.floor(r() * 6) }, (_, i) => ({
          id: `i${i}`, price: Math.round(r() * 9000) / 100 + 1,
          claimedBy: people.filter(() => r() < 0.35).concat("Beto").filter((n, j, a) => a.indexOf(n) === j),
        })),
      };
    });
    const s = tripSummary({ baseCurrency: "USD", members: people.map((name) => ({ name })), receipts });
    assert.equal(sum(s.people.map((p) => p.owed)) + s.unassigned, s.billed);
    assert.equal(sum(s.people.map((p) => p.net)), 0);

    // Following the suggested payments leaves everyone at exactly zero.
    const balance = new Map(s.people.map((p) => [p.name, p.net]));
    for (const { from, to, units } of s.transfers) {
      balance.set(from, balance.get(from) + units);
      balance.set(to, balance.get(to) - units);
    }
    assert.ok([...balance.values()].every((v) => v === 0));
    assert.ok(s.transfers.length <= people.length - 1);
  }
});

test("settle-up is empty when everyone is square", () => {
  assert.deepEqual(settleUp([{ name: "Ana", net: 0 }, { name: "Beto", net: 0 }]), []);
});

test("3 beers for $10.00 become three lines that still add up to $10.00", () => {
  const items = buildItems([{ name: "Beer", quantity: 3, total_price: 10 }]);
  assert.deepEqual(items.map((i) => i.price), [3.33, 3.33, 3.34]);
});

test("an absurd printed quantity stays one line", () => {
  const items = buildItems([{ name: "Ham (g)", quantity: 1e9, total_price: 4.5 }]);
  assert.equal(items.length, 1);
  assert.equal(items[0].price, 4.5);
});

test("a currency symbol read off a photo cannot carry markup", () => {
  assert.equal(cleanSymbol("Q"), "Q");
  assert.equal(cleanSymbol("CA$"), "CA$");
  assert.doesNotMatch(formatMoney(5, `<img src=x onerror="alert(1)">`), /[<>"=]/);
});
