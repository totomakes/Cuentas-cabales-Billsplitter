/**
 * Reading a receipt photo — provider selection, schemas, and the demo fallback.
 *
 * Shared by tabs (one check, one sitting) and trips (many checks over days),
 * so both get the same transcription behaviour.
 */
import "./env.js";
import Anthropic from "@anthropic-ai/sdk";
import { minorFactor } from "../public/split.js";

// Provider selection: Gemini (free tier) → Anthropic → demo mode.
const GEMINI_KEY = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || "";
const HAS_ANTHROPIC = Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);
export const PROVIDER = GEMINI_KEY ? "gemini" : HAS_ANTHROPIC ? "anthropic" : "demo";
export const HAS_KEY = PROVIDER !== "demo";
const client = HAS_ANTHROPIC ? new Anthropic() : null;
// Copying text off a receipt needs a quick model, not a clever one. Flash-Lite
// answers in about 2 seconds. In December 2026 the bigger Flash took 2 minutes
// for the same photo, because everyone was using it.
// The "-latest" name follows Google's newest release, so it doesn't get retired.
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-flash-lite-latest";
// Someone is standing at a table waiting, so every try has a time limit.
const GEMINI_TRIES = 3;
const GEMINI_TIMEOUT_MS = 20_000;

// Needs vision and structured outputs. Override with ANTHROPIC_MODEL.
const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL || "claude-opus-5";

export const providerNote = () =>
  ({
    gemini: `Receipt OCR: ENABLED via Gemini (${GEMINI_MODEL}) — free tier`,
    anthropic: `Receipt OCR: ENABLED via Claude (${ANTHROPIC_MODEL})`,
    demo: "Receipt OCR: DEMO MODE — set GEMINI_API_KEY (free at aistudio.google.com) or ANTHROPIC_API_KEY",
  }[PROVIDER]);

const RECEIPT_SCHEMA = {
  type: "object",
  properties: {
    restaurant: { type: "string", description: "Restaurant, hotel, shop or venue name printed on the receipt, empty string if not visible" },
    currency: { type: "string", description: "Currency symbol or code used on the receipt, e.g. $ or EUR" },
    currency_code: { type: "string", description: "Best guess at the ISO 4217 code for that currency, e.g. USD, EUR, GTQ. Use the country, language, tax labels and address printed on the receipt to decide. Empty string if genuinely unclear." },
    items: {
      type: "array",
      items: {
        type: "object",
        properties: {
          name: { type: "string", description: "Item name as printed, cleaned up" },
          quantity: { type: "integer", description: "Quantity ordered; 1 if not shown" },
          total_price: { type: "number", description: "Total price for this line (all units), as printed" },
        },
        required: ["name", "quantity", "total_price"],
        additionalProperties: false,
      },
    },
    subtotal: { type: "number", description: "Subtotal before tax and tip; 0 if not printed" },
    tax: { type: "number", description: "Tax amount (IVA, VAT, sales tax), never the tip; 0 if not printed" },
    tip: { type: "number", description: "Tip or service charge amount (propina, servicio), never the tax; 0 if not printed" },
    total: { type: "number", description: "Amount due, from the line labelled total; 0 if not printed" },
    // Nothing uses this. It gives the cash line somewhere to go besides total.
    paid: { type: "number", description: "Cash handed over or card payment, if printed below the total; 0 if not printed" },
  },
  required: ["restaurant", "currency", "currency_code", "items", "subtotal", "tax", "tip", "total", "paid"],
  additionalProperties: false,
};

const PARSE_INSTRUCTION =
  "Transcribe this receipt. Extract every line item with its quantity and line total exactly as printed. " +
  "Exclude subtotal, tax, tip, and total lines from the items array (report those in their own fields). " +
  "If a line shows a quantity and unit price, total_price is the full line amount. Use 0 for any total you cannot read. " +
  "The total is the amount due. Cash handed over (efectivo, cash, tendered) or a card payment goes in paid, never in total. " +
  "Identify the currency from the symbol, the language, and any country or tax labels printed on the receipt.";

// Gemini's responseSchema is an OpenAPI subset: uppercase types, no additionalProperties.
const GEMINI_SCHEMA = {
  type: "OBJECT",
  properties: {
    restaurant: { type: "STRING" },
    currency: { type: "STRING" },
    currency_code: { type: "STRING" },
    items: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          name: { type: "STRING" },
          quantity: { type: "INTEGER" },
          total_price: { type: "NUMBER" },
        },
        required: ["name", "quantity", "total_price"],
      },
    },
    subtotal: { type: "NUMBER" },
    tax: { type: "NUMBER", description: "Tax amount (IVA, VAT, sales tax), never the tip; 0 if not printed" },
    tip: { type: "NUMBER", description: "Tip or service charge amount (propina, servicio), never the tax; 0 if not printed" },
    total: { type: "NUMBER", description: "Amount due, from the line labelled total; 0 if not printed" },
    paid: { type: "NUMBER", description: "Cash handed over or card payment, if printed below the total; 0 if not printed" },
  },
  required: ["restaurant", "currency", "currency_code", "items", "subtotal", "tax", "tip", "total", "paid"],
};

/** An error the caller caused, and whose text is safe to show them. */
export function userError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  err.expose = true;
  return err;
}

/**
 * The model being busy is not the photographer's fault, and telling them to
 * take a clearer picture of a perfectly good receipt is worse than saying
 * nothing. Recognise a temporary capacity problem so we can wait and retry,
 * and so the message we eventually show is true.
 */
const BUSY_STATUS = new Set([500, 502, 503, 504]);
function isBusy(status, message = "") {
  return (
    BUSY_STATUS.has(status) ||
    /high demand|overloaded|try again later|temporarily|unavailable|capacity/i.test(message)
  );
}
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

async function parseWithGemini(base64Data, mediaType) {
  const request = {
    contents: [{ parts: [{ inline_data: { mime_type: mediaType, data: base64Data } }, { text: PARSE_INSTRUCTION }] }],
    generationConfig: { responseMimeType: "application/json", responseSchema: GEMINI_SCHEMA },
  };
  for (let attempt = 0; attempt < GEMINI_TRIES; attempt++) {
    if (attempt > 0) await pause(700 * attempt + Math.random() * 400);
    let res, body;
    try {
      res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY },
        body: JSON.stringify(request),
        signal: AbortSignal.timeout(GEMINI_TIMEOUT_MS),
      });
      body = await res.json();
    } catch (err) {
      console.warn(`Receipt reader: ${GEMINI_MODEL} gave no usable reply (${err.name})`);
      continue;
    }

    if (res.ok) {
      const text = body?.candidates?.[0]?.content?.parts?.map((p) => p.text).filter(Boolean).join("");
      if (!text) throw userError("The reader couldn't make out any text. Try a straighter, closer photo.", 422);
      return JSON.parse(text);
    }

    const message = body?.error?.message || "";
    if (res.status === 429) throw userError("We've hit the reading limit for now. Wait a minute and try again.", 429);
    if (!isBusy(res.status, message)) {
      throw new Error(message || `Gemini request failed (${res.status})`); // ours to log, not to show
    }
    console.warn(`Receipt reader: ${GEMINI_MODEL} answered ${res.status}`);
  }
  throw userError("The receipt reader is busy right now — your photo is fine. Give it a moment and tap again.", 503);
}

async function parseWithClaude(base64Data, mediaType) {
  let response;
  for (let attempt = 0; ; attempt++) {
    try {
      response = await client.messages.create({
        model: ANTHROPIC_MODEL,
        max_tokens: 16000,
        output_config: { format: { type: "json_schema", schema: RECEIPT_SCHEMA } },
        messages: [
          {
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: mediaType, data: base64Data } },
              { type: "text", text: PARSE_INSTRUCTION },
            ],
          },
        ],
      });
      break;
    } catch (err) {
      // Same courtesy as the Gemini path: wait out a busy model rather than
      // blaming the photo.
      if (isBusy(err.status, err.message) && attempt < 3) {
        await pause(700 * (attempt + 1) + Math.random() * 400);
        continue;
      }
      if (isBusy(err.status, err.message)) {
        throw userError("The receipt reader is busy right now — your photo is fine. Give it a moment and tap again.", 503);
      }
      if (err.status === 429) throw userError("We've hit the reading limit for now. Wait a minute and try again.", 429);
      throw err;
    }
  }
  if (response.stop_reason === "refusal") {
    throw userError("The reader declined this image. Try a clearer photo of just the receipt.", 422);
  }
  const text = response.content.find((b) => b.type === "text")?.text;
  if (!text) throw userError("No transcription came back. Try again with a clearer photo.", 422);
  return JSON.parse(text);
}

/** The first bytes every one of these formats must start with. */
const MAGIC = {
  "image/jpeg": [[0xff, 0xd8, 0xff]],
  "image/png": [[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]],
  "image/gif": [[0x47, 0x49, 0x46, 0x38]],
  "image/webp": [[0x52, 0x49, 0x46, 0x46]], // "RIFF"; bytes 8-11 are "WEBP"
};

/** Pull the base64 payload out of a data URL, or throw a caller-friendly error. */
export function decodeDataUrl(image) {
  const m = String(image).match(/^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/);
  if (!m) throw userError("Expected a base64 data URL image (jpeg/png/webp/gif).");
  const [, mediaType, data] = m;

  // Matching the shape isn't enough. Payload that isn't really base64 — or is,
  // but isn't an image — sails through to the vision provider, which rejects
  // it; we'd burn a request and report its complaint as a server fault. Decode
  // and check the header here, where it is plainly a bad request.
  if (data.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) {
    throw userError("That image didn't decode. Try taking the photo again.");
  }
  const bytes = Buffer.from(data, "base64");
  const signatures = MAGIC[mediaType] || [];
  const looksRight =
    bytes.length > 32 && signatures.some((sig) => sig.every((b, i) => bytes[i] === b));
  if (!looksRight) {
    throw userError(`That doesn't look like a ${mediaType.replace("image/", "")} photo. Try taking it again.`);
  }
  return { mediaType, data };
}

export function parseReceiptImage(base64Data, mediaType) {
  return PROVIDER === "gemini" ? parseWithGemini(base64Data, mediaType) : parseWithClaude(base64Data, mediaType);
}

export const DEMO_PARSE = {
  restaurant: "EL MESÓN DE EJEMPLO",
  currency: "$",
  currency_code: "USD",
  items: [
    { name: "Hamburguesa", quantity: 2, total_price: 25.0 },
    { name: "Papas trufadas", quantity: 1, total_price: 8.5 },
    { name: "Ensalada César", quantity: 1, total_price: 11.0 },
    { name: "Tacos de pescado", quantity: 1, total_price: 14.5 },
    { name: "Cerveza IPA", quantity: 3, total_price: 21.0 },
    { name: "Agua mineral", quantity: 1, total_price: 4.0 },
    { name: "Churros", quantity: 1, total_price: 7.5 },
  ],
  subtotal: 91.5,
  tax: 8.24,
  total: 99.74,
};

const MAX_UNITS = 50; // beyond this a line stays one claimable row
const MAX_ROWS = 300;

/**
 * Expand multi-quantity lines into claimable single units so friends can
 * each pick up their own beer out of "3x IPA". The last unit absorbs the
 * rounding so the units still add up to the printed line total.
 */
export function buildItems(parsedItems, currency = "USD", startSeq = 1) {
  const factor = minorFactor(currency);
  const items = [];
  let seq = startSeq;
  for (const line of parsedItems) {
    // "350" beside the ham is grams, not 350 hams — and an unbounded quantity
    // would let one odd photo expand into millions of rows.
    const printed = Math.max(1, Math.round(line.quantity || 1));
    const qty = printed > MAX_UNITS || items.length + printed > MAX_ROWS ? 1 : printed;
    const total = Math.round((line.total_price || 0) * factor);
    const unit = Math.floor(total / qty);
    for (let i = 0; i < qty; i++) {
      const units = i === qty - 1 ? total - unit * (qty - 1) : unit;
      items.push({ id: `i${seq++}`, name: line.name, price: units / factor, claimedBy: [] });
    }
  }
  return items;
}

/**
 * Work out what the printed tax and tip add to the lines. Prices often include
 * the tax already, and a tip can be a suggestion the total leaves out; the
 * printed total settles both. Amounts come back in the currency's own units.
 */
export function readCharges(parsed, items, currency = "USD") {
  const f = minorFactor(currency);
  const minor = (n) => Math.max(0, Math.round((Number(n) || 0) * f));
  const base = items.reduce((s, i) => s + minor(i.price), 0);
  const total = minor(parsed.total);
  const tip = minor(parsed.tip);
  let tax = minor(parsed.tax);
  const isTotal = (n) => total > 0 && Math.abs(n - total) <= 1;

  if (tax > 0 && !isTotal(base + tax + tip) && (isTotal(base + tip) || isTotal(base))) tax = 0;
  const tipInTotal = tip > 0 && !isTotal(base + tax);

  // A tip the percent buttons can reproduce becomes the tip. Any other amount
  // rides with the tax, which is shared out in the same proportion.
  const percent = base > 0 ? Math.round((tip * 100) / base) : 0;
  const exact = tip > 0 && percent <= 100 && Math.abs(Math.round((base * percent) / 100) - tip) <= 1;
  return { tax: tax / f, tip: tip / f, taxAndTip: (tax + tip) / f, tipInTotal, tipPercent: exact ? percent : null };
}
