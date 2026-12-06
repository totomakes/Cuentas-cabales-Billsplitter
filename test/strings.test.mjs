/** Every string the client asks for exists, so no screen can print "undefined". */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { S } from "../public/strings.js";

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
