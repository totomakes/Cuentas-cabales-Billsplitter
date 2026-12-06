/** A notification reaches the people on this trip, never a namesake elsewhere. */
import { test } from "node:test";
import assert from "node:assert/strict";
process.env.CC_SKIP_DOTENV = "1";
process.env.VERCEL = "1"; // in-memory storage
const { devicesFor, deviceKey } = await import("../lib/push.js");

const trip = {
  members: [
    { name: "Ana", devices: [deviceKey("ana-phone"), deviceKey("ana-laptop")] },
    { name: "Beto", userId: "apple_beto" },
    { name: "Caro" }, // typed in by the host, never opened the link
  ],
};
const devices = [
  { token: "t1", name: "Ana", sid: "ana-phone" },
  { token: "t2", name: "Ana", sid: "another-ana" },
  { token: "t3", name: "Beto", userId: "apple_beto", sid: "beto-phone" },
  { token: "t4", name: "Beto", sid: "another-beto" },
  { token: "t5", name: "Caro", sid: "another-caro" },
];
const tokens = (...names) => devicesFor(devices, trip, names).map((d) => d.token);

test("by device", () => assert.deepEqual(tokens("ana"), ["t1"]));
test("by account", () => assert.deepEqual(tokens("Beto"), ["t3"]));
test("nobody to reach", () => assert.deepEqual(tokens("Caro"), []));
test("not on the trip", () => assert.deepEqual(tokens("Dani"), []));
test("the stored key does not reveal the session id", () => assert.ok(!deviceKey("ana-phone").includes("ana")));
