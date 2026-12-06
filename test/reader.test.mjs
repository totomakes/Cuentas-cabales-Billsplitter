/** Reading a photo with Gemini: which model is asked, and what happens when it can't answer. */
import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
process.env.CC_SKIP_DOTENV = "1";
process.env.GEMINI_API_KEY = "stand-in";
delete process.env.GEMINI_MODEL;

const { parseReceiptImage } = await import("../lib/receipts.js");

const good = { restaurant: "Comedor", items: [], total: 5 };
const answer = () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(good) }] } }] });
const fail = (status, message) => () => Response.json({ error: { message } }, { status });
const timeout = () => { throw new DOMException("too slow", "TimeoutError"); };

let asked;
const LITE = "gemini-flash-lite-latest", BACKUP = "gemini-flash-latest";
function replies(...list) {
  globalThis.fetch = async (url, opts) => {
    assert.ok(opts.signal, "every try has a time limit");
    asked.push(String(url).match(/models\/(.+):/)[1]);
    return list.shift()();
  };
}
beforeEach(() => { asked = []; });

test("the quick model is asked first", async () => {
  replies(answer);
  assert.deepEqual(await parseReceiptImage("x", "image/jpeg"), good);
  assert.deepEqual(asked, [LITE]);
});

test("slow, busy or out of quota: the backup model gets a turn", async () => {
  for (const problem of [timeout, fail(503, "high demand"), fail(429, "quota")]) {
    asked = [];
    replies(problem, problem, answer);
    assert.deepEqual(await parseReceiptImage("x", "image/jpeg"), good);
    assert.deepEqual(asked, [LITE, LITE, BACKUP]);
  }
});

test("when every try fails, the message blames the reader and not the photo", async () => {
  replies(timeout, timeout, timeout);
  await assert.rejects(parseReceiptImage("x", "image/jpeg"), (e) => e.status === 503 && e.expose && /busy/.test(e.message));
  replies(fail(429, "quota"), fail(429, "quota"), fail(429, "quota"));
  await assert.rejects(parseReceiptImage("x", "image/jpeg"), (e) => e.status === 429 && e.expose);
});

test("a bad key fails at once and its text is not shown to people", async () => {
  replies(fail(400, "API key not valid"));
  await assert.rejects(parseReceiptImage("x", "image/jpeg"), (e) => !e.expose);
  assert.equal(asked.length, 1);
});
