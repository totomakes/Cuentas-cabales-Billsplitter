/** The photo limit: per connection, shared by bills and trips, and free things stay free. */
import { test, after } from "node:test";
import assert from "node:assert/strict";
process.env.CC_SKIP_DOTENV = "1";
process.env.VERCEL = "1"; // selects in-memory storage
process.env.GEMINI_API_KEY = "stand-in";
delete process.env.UPSTASH_REDIS_REST_URL;
delete process.env.KV_REST_API_URL;

const realFetch = globalThis.fetch;
let reads = 0;
const bill = { restaurant: "Comedor", currency: "$", currency_code: "USD", items: [{ name: "Café", quantity: 1, total_price: 2 }], subtotal: 2, tax: 0, total: 2 };
globalThis.fetch = (url, opts) => {
  if (String(url).includes("generativelanguage")) {
    reads++;
    return Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(bill) }] } }] }));
  }
  if (String(url).includes("open.er-api.com")) return Promise.resolve(Response.json({ result: "success", rates: { USD: 1 } }));
  return realFetch(url, opts);
};

const { app } = await import("../lib/app.js");
const { connection } = await import("../lib/limits.js");
const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
after(() => server.close());

const image = "data:image/jpeg;base64," + Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(80)]).toString("base64");
// No cookie is ever sent back, so each of these is a brand-new visitor.
const post = async (path, body, from) => {
  const res = await realFetch(`http://127.0.0.1:${server.address().port}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": from },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
};

test("the 21st photo in an hour is refused, on bills and trips alike, without asking the model", async () => {
  const { body } = await post("/api/trips", { name: "Antigua" }, "203.0.113.5");
  for (let i = 0; i < 20; i++) {
    const path = i % 2 ? "/api/tabs" : `/api/trips/${body.trip.id}/receipts`;
    assert.equal((await post(path, { image }, "203.0.113.5")).status, 200);
  }
  assert.equal(reads, 20);
  // A made-up first address doesn't buy more.
  const refused = await post("/api/tabs", { image }, "198.51.100.77, 203.0.113.5");
  assert.equal(refused.status, 429);
  assert.match(refused.body.error, /by hand/);
  assert.equal((await post(`/api/trips/${body.trip.id}/receipts`, { image }, "203.0.113.5")).status, 429);
  assert.equal(reads, 20);

  assert.equal((await post("/api/tabs", { manual: true }, "203.0.113.5")).status, 200);
  assert.equal((await post("/api/tabs", { demo: true }, "203.0.113.5")).status, 200);
  assert.equal((await post("/api/tabs", { image }, "203.0.113.6")).status, 200, "someone else is unaffected");
});

test("one IPv6 customer is one connection, however the address is written", () => {
  const at = (ip) => connection({ headers: { "x-forwarded-for": ip } });
  assert.equal(at("2001:db8:1:2:aaaa::1"), at("2001:0DB8:1:2:ffff:1:2:3"));
  assert.notEqual(at("2001:db8:1:2::1"), at("2001:db8:1:3::1"));
  assert.equal(at("2001:db8::1"), "2001:db8:0:0");
  assert.equal(at("::ffff:203.0.113.5"), "203.0.113.5");
});
