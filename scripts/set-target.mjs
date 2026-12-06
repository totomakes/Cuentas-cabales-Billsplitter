/**
 * Point the iOS bundle at the beta API or production.
 *
 * The app carries its own copy of public/, so "which backend" is baked in at
 * sync time rather than read at runtime — a TestFlight build must not be one
 * toggle away from writing to real people's trips.
 */
import fs from "fs";

const target = process.argv[2];
if (!["beta", "prod"].includes(target)) {
  console.error("usage: node scripts/set-target.mjs <beta|prod>");
  process.exit(1);
}
const file = "public/bridge.js";
const src = fs.readFileSync(file, "utf8");
const next = src.replace(/const NATIVE_TARGET = "(beta|prod)";/, `const NATIVE_TARGET = "${target}";`);
if (next === src && !src.includes(`const NATIVE_TARGET = "${target}";`)) {
  console.error("could not find NATIVE_TARGET in " + file);
  process.exit(1);
}
fs.writeFileSync(file, next);
console.log(`iOS bundle target: ${target}`);
