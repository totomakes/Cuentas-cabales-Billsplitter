/**
 * How many photos one connection may have read.
 *
 * Each one spends a request from the model's quota, and that quota is shared by
 * everybody, so without a cap one person with a script can stop the scanner for
 * the rest. Cookies can't carry the limit, because throwing one away is free.
 * Sample bills and bills typed by hand cost nothing and don't count.
 */
import crypto from "crypto";
import { store } from "./store.js";
import { userError } from "./receipts.js";

const HOUR = 60 * 60;
// Roomy on purpose: a whole restaurant can share one address.
const LIMITS = [
  { seconds: HOUR, max: 20, message: "That's a lot of photos from one connection. Type the bill in by hand, or scan again in an hour." },
  { seconds: 24 * HOUR, max: 60, message: "That's a lot of photos from one connection. Type the bill in by hand, or scan again tomorrow." },
];

/**
 * The address that reached the last proxy we trust. Earlier entries in
 * X-Forwarded-For are whatever the visitor typed. An IPv6 customer owns a whole
 * /64, so only that half counts.
 */
export function connection(req) {
  const forwarded = String(req.headers["x-forwarded-for"] || "").split(",").pop().trim();
  const ip = (forwarded || req.socket?.remoteAddress || "").replace(/^::ffff:/i, "");
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::");
  const groups = head ? head.split(":") : [];
  if (tail !== undefined) {
    const end = tail ? tail.split(":") : [];
    while (groups.length + end.length < 8) groups.push("0");
    groups.push(...end);
  }
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "").toLowerCase()).join(":");
}

/** Count one photo, or throw if this connection has had its share. */
export async function countScan(req) {
  const who = crypto.createHash("sha256").update(`scan:${connection(req)}`).digest("hex").slice(0, 32);
  for (const { seconds, max, message } of LIMITS) {
    const period = Math.floor(Date.now() / 1000 / seconds);
    const used = await store.bump(`scan:${seconds}:${period}:${who}`, seconds);
    if (used > max) throw userError(message, 429);
  }
}
