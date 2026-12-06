/**
 * Currency metadata — shared by the browser and the server (plain ESM, no deps).
 *
 * Receipts carry whatever the printer used ("Q", "$", "€"). Trips need an ISO
 * code to look up an exchange rate, so everything funnels through `toCode()`.
 */

// The currencies a traveller is most likely to hand a receipt from. Anything
// outside this list still works — it just falls back to showing its ISO code.
export const CURRENCIES = [
  { code: "USD", symbol: "$", name: "dólar estadounidense" },
  { code: "EUR", symbol: "€", name: "euro" },
  { code: "GTQ", symbol: "Q", name: "quetzal guatemalteco" },
  { code: "MXN", symbol: "$", name: "peso mexicano" },
  { code: "GBP", symbol: "£", name: "libra esterlina" },
  { code: "CAD", symbol: "$", name: "dólar canadiense" },
  { code: "CRC", symbol: "₡", name: "colón costarricense" },
  { code: "HNL", symbol: "L", name: "lempira hondureño" },
  { code: "NIO", symbol: "C$", name: "córdoba nicaragüense" },
  { code: "PAB", symbol: "B/.", name: "balboa panameño" },
  { code: "COP", symbol: "$", name: "peso colombiano" },
  { code: "PEN", symbol: "S/", name: "sol peruano" },
  { code: "CLP", symbol: "$", name: "peso chileno" },
  { code: "ARS", symbol: "$", name: "peso argentino" },
  { code: "BRL", symbol: "R$", name: "real brasileño" },
  { code: "DOP", symbol: "RD$", name: "peso dominicano" },
  { code: "JPY", symbol: "¥", name: "yen japonés" },
  { code: "CHF", symbol: "CHF", name: "franco suizo" },
  { code: "THB", symbol: "฿", name: "baht tailandés" },
  { code: "INR", symbol: "₹", name: "rupia india" },
  { code: "AUD", symbol: "$", name: "dólar australiano" },
];

const BY_CODE = new Map(CURRENCIES.map((c) => [c.code, c]));

// Unambiguous symbols only. "$" is deliberately absent: it belongs to a dozen
// currencies, so a bare "$" resolves to the trip's base currency instead.
const BY_SYMBOL = new Map([
  ["€", "EUR"], ["£", "GBP"], ["¥", "JPY"], ["₡", "CRC"], ["₹", "INR"],
  ["฿", "THB"], ["₩", "KRW"], ["₪", "ILS"], ["₫", "VND"], ["₱", "PHP"],
  ["₦", "NGN"], ["₴", "UAH"], ["zł", "PLN"], ["kč", "CZK"], ["r$", "BRL"],
  ["rd$", "DOP"], ["c$", "NIO"], ["s/", "PEN"], ["b/.", "PAB"], ["q", "GTQ"],
  ["chf", "CHF"], ["kr", "SEK"],
]);

/** ISO 4217 currencies with no minor unit — the smallest unit is 1 whole unit. */
const ZERO_DECIMAL = new Set(["JPY", "KRW", "CLP", "VND", "ISK", "PYG", "UGX", "RWF", "XAF", "XOF", "KMF", "DJF", "GNF", "VUV"]);
/** ...and the ones divided into 1000, not 100. */
const THREE_DECIMAL = new Set(["KWD", "BHD", "OMR", "JOD", "TND", "LYD", "IQD"]);

export function isCurrencyCode(v) {
  return typeof v === "string" && /^[A-Z]{3}$/.test(v.trim().toUpperCase());
}

/**
 * Resolve whatever a receipt says its currency is into an ISO 4217 code.
 * `hint` (the model's own guess) wins, then a known symbol, then the fallback.
 */
export function toCode(raw, fallback = "USD", hint = "") {
  const h = String(hint || "").trim().toUpperCase();
  if (isCurrencyCode(h)) return h;
  const s = String(raw || "").trim();
  if (isCurrencyCode(s)) return s.toUpperCase();
  const mapped = BY_SYMBOL.get(s.toLowerCase());
  if (mapped) return mapped;
  return String(fallback || "USD").toUpperCase();
}

export function symbolFor(code) {
  const c = BY_CODE.get(String(code || "").toUpperCase());
  return c ? c.symbol : String(code || "$").toUpperCase();
}

export function nameFor(code) {
  const c = BY_CODE.get(String(code || "").toUpperCase());
  return c ? c.name : String(code || "").toUpperCase();
}

export function decimalsFor(code) {
  const c = String(code || "").toUpperCase();
  if (ZERO_DECIMAL.has(c)) return 0;
  if (THREE_DECIMAL.has(c)) return 3;
  return 2;
}

/**
 * A currency symbol as printed on a receipt, reduced to something safe to show.
 *
 * On a tab this is whatever the vision model read off the paper, so it is
 * untrusted text that ends up inside innerHTML. No real symbol needs markup
 * characters or more than a few letters.
 */
export function cleanSymbol(raw) {
  return String(raw ?? "").replace(/[<>&"'`=\s]/g, "").slice(0, 5);
}

/**
 * Format a decimal amount. Accepts either an ISO code ("GTQ") or a bare symbol
 * ("$") so it keeps working for the pre-trip tabs that only ever stored symbols.
 */
export function formatMoney(amount, currency) {
  const raw = cleanSymbol(currency) || "$";
  const code = isCurrencyCode(raw) ? raw.toUpperCase() : "";
  const sym = code ? symbolFor(code) : raw || "$";
  const digits = code ? decimalsFor(code) : 2;
  const n = Number(amount) || 0;
  const abs = Math.abs(n).toFixed(digits);
  // Symbols hug the number; multi-letter codes (CHF, MXN) need a space.
  const sep = sym.length <= 2 ? "" : " ";
  return `${n < 0 ? "−" : ""}${sym}${sep}${abs}`;
}
