/** Printed tax and tip: each is counted once, and the bill matches the paper. */
import { test } from "node:test";
import assert from "node:assert/strict";
process.env.CC_SKIP_DOTENV = "1";
const { buildItems, readCharges } = await import("../lib/receipts.js");

const read = (over) => {
  const items = buildItems([{ name: "Cena", quantity: 1, total_price: 17.5 }]);
  return readCharges({ tax: 0, tip: 0, total: 0, ...over }, items);
};

test("a printed 10% tip is the tip, not a tax with another 10% on top", () => {
  const c = read({ tip: 1.75, total: 19.25 });
  assert.equal(c.tax, 0);
  assert.equal(c.tipPercent, 10);
  assert.equal(c.tipInTotal, true);
});

test("tax added on top stays, next to the tip", () => {
  const c = read({ tax: 2.28, tip: 1.75, total: 21.53 });
  assert.deepEqual([c.tax, c.tipPercent], [2.28, 10]);
});

test("tax already inside the prices is not added again", () => {
  assert.equal(read({ tax: 2.01, total: 17.5 }).tax, 0);
  assert.deepEqual([read({ tax: 2.01, tip: 1.75, total: 19.25 }).tax, read({ tax: 2.01, tip: 1.75, total: 19.25 }).tipPercent], [0, 10]);
});

test("a suggested tip the total leaves out is recognised", () => {
  assert.equal(read({ tip: 1.75, total: 17.5 }).tipInTotal, false);
  assert.equal(read({ tax: 2.28, tip: 1.75, total: 19.78 }).tipInTotal, false);
});

test("a tip no whole percent gives keeps its exact amount", () => {
  const c = read({ tip: 2, total: 19.5 });
  assert.equal(c.tipPercent, null);
  assert.equal(c.taxAndTip, 2);
});

test("no tip printed, and no total readable", () => {
  assert.equal(read({ total: 17.5 }).tipPercent, null);
  assert.deepEqual([read({ tax: 2.28 }).tax, read({ tax: 2.28 }).tip], [2.28, 0]);
});

test("a yen receipt has no cents", () => {
  const items = buildItems([{ name: "Ramen", quantity: 1, total_price: 1000 }], "JPY");
  const c = readCharges({ tax: 100, tip: 0, total: 1100 }, items, "JPY");
  assert.equal(c.tax, 100);
});
