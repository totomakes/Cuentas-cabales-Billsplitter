/**
 * Captures the tutorial's screens from the running app into screens.js.
 *
 *   npm install --no-save puppeteer-core
 *   node docs/tutorial/capture.mjs
 *
 * Three browsers use the real app: one scans a bill, all three claim, then one
 * settles a trip. After each step we keep the page's own HTML, so the tutorial
 * shows what the app renders rather than a drawing of it. Only the photo reader
 * and the exchange rate are stand-ins, so it needs no keys.
 *
 * Set CHROME if Chrome isn't in the usual macOS place.
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";

process.env.CC_SKIP_DOTENV = "1";
process.env.VERCEL = "1"; // in-memory storage
process.env.GEMINI_API_KEY = "stand-in";

const BILL = {
  restaurant: "La Esquina", currency: "$", currency_code: "USD",
  items: [
    { name: "Pupusas revueltas", quantity: 1, total_price: 6.75 },
    { name: "Tacos de pescado", quantity: 1, total_price: 9.5 },
    { name: "Cerveza", quantity: 2, total_price: 7 },
    { name: "Horchata", quantity: 1, total_price: 2.5 },
    { name: "Yuca frita", quantity: 1, total_price: 5.25 },
    { name: "Flan de coco", quantity: 1, total_price: 4.25 },
  ],
  subtotal: 35.25, tax: 4.58, total: 39.83,
};
const realFetch = globalThis.fetch;
globalThis.fetch = (url, opts) => {
  const u = String(url);
  if (u.includes("generativelanguage")) {
    return Promise.resolve(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(BILL) }] } }] }));
  }
  if (u.includes("open.er-api.com")) return Promise.resolve(Response.json({ result: "success", rates: { USD: 1, GTQ: 7.65 } }));
  return realFetch(url, opts);
};

const { app } = await import("../../lib/app.js");
const server = await new Promise((r) => { const s = app.listen(0, "127.0.0.1", () => r(s)); });
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});

const screens = {};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function person(name) {
  const page = await (await browser.createBrowserContext()).newPage();
  await page.setViewport({ width: 390, height: 640, isMobile: true, hasTouch: true });
  await page.goto(base, { waitUntil: "networkidle0" });
  const api = (method, url, body) => page.evaluate(async (method, url, body) => {
    const res = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) });
    return res.json();
  }, method, url, body);
  const snap = async (key) => {
    const html = await page.evaluate(() => {
      // Typed text lives on the element, not in its markup. Copy it across.
      for (const el of document.querySelectorAll("input")) if (el.type !== "file") el.setAttribute("value", el.value);
      const clean = (s) => s.replace(/\s+/g, " ").replace(/ autofocus(="")?/g, "");
      return { app: clean(document.getElementById("app").innerHTML), dock: clean(document.getElementById("dock").innerHTML) };
    });
    for (const k in html) html[k] = html[k].replaceAll(base, "https://split.example.com");
    screens[key] = html;
  };
  const tap = (selector) => page.$eval(selector, (el) => el.click());
  return { name, page, api, snap, tap };
}

const [ana, beto, caro] = [await person("Ana"), await person("Beto"), await person("Caro")];
const table = [ana, beto, caro];

// --- one bill ---
await ana.api("POST", "/api/me", { name: "Ana" });
await ana.page.reload({ waitUntil: "networkidle0" });
await ana.snap("home");
const photo = await ana.page.$("#photo-input");
await ana.tap("#scan-btn").catch(() => {});
await photo.uploadFile(fileURLToPath(new URL("../../public/icon-512.png", import.meta.url)));
await ana.page.waitForSelector(".item-row");
const code = new URL(ana.page.url()).pathname.slice(3);
await ana.snap("a0");

for (const p of [beto, caro]) {
  await p.page.goto(`${base}/t/${code}`, { waitUntil: "networkidle0" });
  const key = p.name[0].toLowerCase();
  await p.snap(`${key}-gate`);
  await p.page.type("#name-input", p.name);
  await p.snap(`${key}-named`);
  await p.tap("#name-form button");
  await p.page.waitForSelector(".item-row");
  await p.snap(`${key}0`);
}

const CLAIMS = [
  [ana, "i1"], [beto, "i2"], [beto, "i3"], [caro, "i4"], [ana, "i5"],
  [ana, "i6"], [beto, "i6"], [caro, "i6"], [caro, "i7"],
];
for (const [i, [who, item]] of CLAIMS.entries()) {
  await who.tap(`.item-row[data-item="${item}"]`);
  await wait(3000); // long enough for the others to poll
  for (const p of table) await p.snap(`${p.name[0].toLowerCase()}${i + 1}`);
}

// --- a trip ---
const { trip } = await ana.api("POST", "/api/trips", { name: "Lago de Atitlán", baseCurrency: "USD", demo: true });
const first = trip.receipts[0];
for (const item of first.items.filter((x) => !x.claimedBy.length)) {
  await ana.api("POST", `/api/trips/${trip.id}/receipts/${first.id}/claim`, { itemId: item.id, claimed: true });
}
await ana.page.goto(`${base}/tr/${trip.id}`, { waitUntil: "networkidle0" });
await ana.snap("t0");
for (let i = 1; await ana.page.$(".pay-btn"); i++) {
  await ana.tap(".pay-btn");
  await wait(1200);
  await ana.snap(`t${i}`);
}

fs.writeFileSync(new URL("screens.js", import.meta.url),
  `// Generated by capture.mjs from the running app. Don't edit by hand.\nwindow.SCREENS = ${JSON.stringify(screens, null, 1)};\n`);
console.log(`${Object.keys(screens).length} screens, bill ${code}:`, Object.keys(screens).join(" "));
setTimeout(() => process.exit(0), 3000).unref();
await browser.close();
process.exit(0);
