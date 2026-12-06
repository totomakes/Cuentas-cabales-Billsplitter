/**
 * Exchange rates for trips that cross a border.
 *
 * Rates come from open.er-api.com (free, no key, ~160 currencies, refreshed
 * daily). A rate is looked up once — when the receipt is added — and then
 * *pinned onto that receipt*, so a trip's older receipts never quietly change
 * value as the market moves. If the lookup fails, the receipt is stored without
 * a rate and the UI asks someone to type one in.
 */
import "./env.js";

const SOURCE = "https://open.er-api.com/v6/latest/USD";
const TTL_MS = 6 * 60 * 60 * 1000; // rates update once a day; 6h is plenty fresh
const TIMEOUT_MS = 6000;

// Survives warm serverless reuse, so we don't re-fetch on every request.
const cache = (globalThis.__cc_fx ||= { rates: null, fetchedAt: 0, inflight: null });

async function fetchRates() {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(SOURCE, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`rate service returned ${res.status}`);
    const body = await res.json();
    if (body.result !== "success" || !body.rates || !body.rates.USD) {
      throw new Error("rate service returned an unusable payload");
    }
    cache.rates = body.rates; // units of X per 1 USD
    cache.fetchedAt = Date.now();
    return cache.rates;
  } finally {
    clearTimeout(t);
  }
}

async function rates() {
  if (cache.rates && Date.now() - cache.fetchedAt < TTL_MS) return cache.rates;
  if (!cache.inflight) {
    cache.inflight = fetchRates()
      .catch((err) => {
        console.error("fx: rate lookup failed:", err.message);
        return cache.rates; // stale beats nothing; null if we never had any
      })
      .finally(() => {
        cache.inflight = null;
      });
  }
  return cache.inflight;
}

/**
 * How many `to` units one `from` unit buys, via USD as the pivot.
 * Returns null when we can't price the pair — the caller asks for a manual rate.
 */
export async function getRate(from, to) {
  const a = String(from || "").toUpperCase();
  const b = String(to || "").toUpperCase();
  if (!a || !b) return null;
  if (a === b) return { rate: 1, asOf: Date.now(), source: "same" };

  const table = await rates();
  const perUsdFrom = table?.[a];
  const perUsdTo = table?.[b];
  if (!(perUsdFrom > 0) || !(perUsdTo > 0)) return null;

  return {
    rate: perUsdTo / perUsdFrom,
    asOf: cache.fetchedAt || Date.now(),
    source: "auto",
  };
}

/** Currencies we can price automatically — used to validate a trip's base. */
export async function knownCodes() {
  const table = await rates();
  return table ? Object.keys(table) : [];
}
