/** Every string the client asks for exists, so no screen can print "undefined". */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { S } from "../public/strings.js";
import { parseAmount, serverError } from "../public/core.js";

test("no missing strings", () => {
  const dir = new URL("../public/", import.meta.url);
  const used = new Set();
  for (const file of fs.readdirSync(dir)) {
    if (!file.endsWith(".js") || file === "strings.js" || file === "bridge.js") continue;
    const src = fs.readFileSync(new URL(file, dir), "utf8");
    for (const [, key] of src.matchAll(/\bS\.([A-Za-z0-9]+)/g)) used.add(key);
  }
  assert.ok(used.size > 100);
  assert.deepEqual([...used].filter((key) => !(key in S)), []);
});

test("every error the server can send has a translation", () => {
  const said = new Set();
  for (const file of ["app", "trips", "receipts", "limits"]) {
    const src = fs.readFileSync(new URL(`../lib/${file}.js`, import.meta.url), "utf8");
    for (const [, plain, filled] of src.matchAll(/(?:error: |message: |userError\(|err\.message : )(?:"([^"]+)"|`([^`]+)`)/g)) {
      said.add(plain ?? filled.replace(/\$\{[^}]*\}/g, "{}"));
    }
  }
  const adminOnly = ["Admin analytics are not enabled.", "Unauthorized.", "Failed to build overview."];
  assert.ok(said.size > 30);
  assert.deepEqual([...said].filter((text) => !(text in S.serverErrors) && !adminOnly.includes(text)), []);
  assert.match(serverError("A trip tops out at 40 people."), /40/);
  assert.equal(serverError("<html>502</html>"), S.somethingFailed);
});

test("typed amounts: a comma can be a decimal or a thousands mark", () => {
  const cases = { "3.50": 3.5, "3,50": 3.5, "3,5": 3.5, "1,000": 1000, "1,250.75": 1250.75, "12,345,678": 12345678, "0,925": 0.925, ".5": 0.5 };
  for (const [typed, value] of Object.entries(cases)) assert.equal(parseAmount(typed), value, typed);
  for (const typed of ["", "12abc", "1,00,0", "1.000,50", "-5", "$5"]) assert.ok(Number.isNaN(parseAmount(typed)), typed);
});
