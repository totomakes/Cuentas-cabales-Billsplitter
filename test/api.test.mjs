/** The HTTP API end to end: real server, in-memory storage, no keys, no network. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
process.env.CC_SKIP_DOTENV = "1";
process.env.VERCEL = "1"; // selects in-memory storage
process.env.ADMIN_KEY = "test-admin-key";

// Exchange rates are the only outside call these tests could make. Pin them.
const realFetch = globalThis.fetch;
globalThis.fetch = (url, opts) =>
  String(url).includes("open.er-api.com")
    ? Promise.resolve(Response.json({ result: "success", rates: { USD: 1, GTQ: 8, JPY: 150 } }))
    : realFetch(url, opts);

const { app } = await import("../lib/app.js");
const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

/** One person's phone: keeps its own cookie. */
async function phone(name) {
  let cookie = "";
  const call = async (method, path, body, headers = {}) => {
    const res = await realFetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", cookie, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const text = await res.text();
    let json = null;
    try { json = JSON.parse(text); } catch { /* an HTML page */ }
    return { status: res.status, body: json, text };
  };
  await call("GET", "/api/me");
  if (name) await call("POST", "/api/me", { name });
  return { call, sid: () => cookie.split("=")[1] };
}

test("a table claims items at the same moment and nobody's tap is lost", async () => {
  const host = await phone("Ana");
  const { body } = await host.call("POST", "/api/tabs", { demo: true });
  const { id, items } = body.tab;
  assert.match(id, /^[A-HJKMNP-Z2-9]{4}$/);

  const friends = await Promise.all(["Beto", "Caro", "Dani", "Eli"].map(phone));
  const all = await Promise.all(
    friends.map((f) => f.call("POST", `/api/tabs/${id}/claim`, { itemId: items[0].id, claimed: true }))
  );
  assert.ok(all.every((r) => r.status === 200));
  const after = await host.call("GET", `/api/tabs/${id}`);
  assert.deepEqual([...after.body.tab.items[0].claimedBy].sort(), ["Beto", "Caro", "Dani", "Eli"]);
});

test("the server decides who is claiming, not the request", async () => {
  const ana = await phone("Ana");
  const { body } = await ana.call("POST", "/api/tabs", { demo: true });
  const r = await ana.call("POST", `/api/tabs/${body.tab.id}/claim`, { itemId: "i1", claimed: true, name: "Beto" });
  assert.deepEqual(r.body.tab.items[0].claimedBy, ["Ana"]);
});

test("a host can assign for friends, including awkward names", async () => {
  const ana = await phone("Ana");
  const { body } = await ana.call("POST", "/api/tabs", { demo: true });
  const path = `/api/tabs/${body.tab.id}`;
  await ana.call("POST", `${path}/assign`, { itemId: "i1", name: "100% Beto", claimed: true });
  const r = await ana.call("DELETE", `${path}/roster/${encodeURIComponent("100% Beto")}`);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body.tab.roster, []);
  assert.deepEqual(r.body.tab.items[0].claimedBy, []);
});

test("a trip: two currencies, one payment, everyone square, then closed", async () => {
  const ana = await phone("Ana");
  const beto = await phone("Beto");
  const { body } = await ana.call("POST", "/api/trips", { name: "Lake", baseCurrency: "USD" });
  const path = `/api/trips/${body.trip.id}`;
  await beto.call("GET", path); // opening it joins it

  const added = await ana.call("POST", `${path}/receipts`, { manual: true, merchant: "Boat", currency: "GTQ" });
  const rid = added.body.receiptId;
  await ana.call("POST", `${path}/receipts/${rid}/items`, { name: "Crossing", price: 160 });
  const split = await ana.call("PATCH", `${path}/receipts/${rid}`, { splitMode: "even", paidBy: "Ana" });
  assert.equal(split.body.summary.billed, 2000); // 160 GTQ at 8 per dollar
  assert.deepEqual(split.body.summary.transfers, [{ from: "Beto", to: "Ana", units: 1000 }]);

  const paid = await beto.call("POST", `${path}/settlements`, { from: "Beto", to: "Ana", amount: 10 });
  assert.deepEqual(paid.body.summary.transfers, []);
  await ana.call("POST", `${path}/close`);
  const late = await beto.call("POST", `${path}/receipts/${rid}/items`, { name: "Late", price: 5 });
  assert.equal(late.status, 409);
});

test("renaming someone who already paid keeps them square", async () => {
  const ana = await phone("Ana");
  const { body } = await ana.call("POST", "/api/trips", { name: "Lago", baseCurrency: "USD" });
  const trip = `/api/trips/${body.trip.id}`;
  await ana.call("POST", `${trip}/members`, { name: "Beto" });
  const added = await ana.call("POST", `${trip}/receipts`, { manual: true, merchant: "Cena", currency: "USD" });
  const receipt = `${trip}/receipts/${added.body.receiptId}`;
  await ana.call("POST", `${receipt}/items`, { name: "Cena", price: 20 });
  await ana.call("PATCH", receipt, { splitMode: "even", evenAmong: ["Ana", "Beto"], paidBy: "Ana" });
  const paid = await ana.call("POST", `${trip}/settlements`, { from: "Beto", to: "Ana", amount: 10 });
  assert.equal(paid.body.summary.transfers.length, 0);

  const renamed = await ana.call("PATCH", `${trip}/members/Beto`, { name: "Alberto" });
  assert.equal(renamed.status, 200);
  assert.deepEqual(renamed.body.summary.people.map((p) => p.name).sort(), ["Alberto", "Ana"]);
  assert.equal(renamed.body.summary.transfers.length, 0);
});

test("nothing that identifies a device or session is sent to the rest of the trip", async () => {
  const ana = await phone("Ana");
  const beto = await phone("Beto");
  const { body } = await ana.call("POST", "/api/trips", { name: "Private" });
  await beto.call("GET", `/api/trips/${body.trip.id}`);
  const seen = await beto.call("GET", `/api/trips/${body.trip.id}`);
  assert.ok(!seen.text.includes(ana.sid()));
  for (const m of seen.body.trip.members) assert.deepEqual(Object.keys(m).sort(), ["joinedAt", "name"]);
});

test("polling a trip does not write to it", async () => {
  const ana = await phone("Ana");
  const { body } = await ana.call("POST", "/api/trips", { name: "Quiet" });
  const path = `/api/trips/${body.trip.id}`;
  const a = await ana.call("GET", path);
  const b = await ana.call("GET", path);
  assert.equal(a.body.trip.version, b.body.trip.version);
});

test("only code-shaped ids reach storage", async () => {
  const p = await phone("Ana");
  for (const id of ["_sessions", "..%2F..%2Fpackage", "ABCDE", "A*CD"]) {
    assert.equal((await p.call("GET", `/api/tabs/${id}`)).status, 404);
    assert.equal((await p.call("GET", `/api/trips/${id}`)).status, 404);
  }
});

test("admin needs its key, in the header", async () => {
  const p = await phone();
  assert.equal((await p.call("GET", "/api/admin/overview")).status, 401);
  assert.equal((await p.call("GET", "/api/admin/overview?key=test-admin-key")).status, 401);
  const ok = await p.call("GET", "/api/admin/overview", undefined, { "x-admin-key": "test-admin-key" });
  assert.equal(ok.status, 200);
});

test("junk is refused politely", async () => {
  const p = await phone("Ana");
  assert.equal((await p.call("GET", "/api/tabs/ZZZZ")).status, 404);
  const { body } = await p.call("POST", "/api/tabs", { manual: true });
  for (const price of [0, -5, "abc", 1e300]) {
    assert.equal((await p.call("POST", `/api/tabs/${body.tab.id}/items`, { name: "X", price })).status, 400);
  }
});
