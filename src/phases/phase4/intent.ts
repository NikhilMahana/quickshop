import type { ParsedIntent, ShipTo } from "./types.js";

const COUNTRY_ALIASES: Record<string, string> = {
  usa: "US",
  "united states": "US",
  "u.s.": "US",
  "u.s.a.": "US",
  us: "US",
  canada: "CA",
  ca: "CA",
  uk: "GB",
  "united kingdom": "GB",
  india: "IN",
  in: "IN",
};

const ORDER_PREFIX =
  /^(?:i\s+)?(?:want\s+to\s+|would\s+like\s+to\s+|wanna\s+|need\s+to\s+)?(?:order|buy|get|find|search\s+for|shop\s+for|looking\s+for)\s+/i;

/**
 * Lightweight NLP for Phase 4 discovery prompts.
 * Extracts product query, ship-to country/region/zip, and optional budget.
 */
export function parseDiscoveryIntent(
  rawInput: string,
  addressHint?: string,
): ParsedIntent {
  const raw = rawInput.trim();
  let text = raw.replace(ORDER_PREFIX, "").trim();

  let maxPriceCents: number | undefined;
  const under = text.match(
    /\b(?:under|below|less\s+than|max(?:imum)?|budget)\s*\$?\s*(\d+(?:\.\d{1,2})?)\b/i,
  );
  if (under) {
    maxPriceCents = Math.round(Number(under[1]) * 100);
    text = text.replace(under[0], " ").trim();
  }
  const dollar = text.match(/\$\s*(\d+(?:\.\d{1,2})?)/);
  if (dollar && maxPriceCents === undefined) {
    // bare $X often means budget ceiling in order phrasing
    if (/\b(?:under|below|less|max|budget|upto|up\s+to)\b/i.test(raw)) {
      maxPriceCents = Math.round(Number(dollar[1]) * 100);
      text = text.replace(dollar[0], " ").trim();
    }
  }

  const shipTo = parseShipTo(addressHint || "", text);
  // Strip address-ish fragments from query when address was embedded in the prompt
  let query = text;
  if (!addressHint) {
    query = stripAddressFromQuery(query, shipTo);
  }

  query = query
    .replace(/\b(?:ship(?:ping)?|deliver(?:y|ed)?|send)\s+to\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();

  if (!query) query = raw;

  return {
    raw,
    query,
    intent: raw,
    shipTo,
    maxPriceCents,
  };
}

function parseShipTo(addressHint: string, fromPrompt: string): ShipTo {
  const blob = `${addressHint} ${fromPrompt}`.trim();

  const zip =
    blob.match(/\b(\d{5})(?:-\d{4})?\b/)?.[1] ??
    blob.match(/\b([A-Z]\d[A-Z]\s?\d[A-Z]\d)\b/i)?.[1];

  let country = "US";
  for (const [alias, code] of Object.entries(COUNTRY_ALIASES)) {
    const re = new RegExp(`\\b${alias.replace(/\./g, "\\.")}\\b`, "i");
    if (re.test(blob)) {
      country = code;
      break;
    }
  }
  // ISO-2 at end of address
  const iso = blob.match(/,\s*([A-Z]{2})\s*$/i)?.[1];
  if (iso && iso.length === 2) country = iso.toUpperCase();

  const region =
    blob.match(
      /\b(AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY)\b/,
    )?.[1] ?? undefined;

  const cityMatch = addressHint.match(/^([^,]+)/);
  const label = addressHint.trim() || [region, zip, country].filter(Boolean).join(", ");

  return {
    country,
    region,
    postalCode: zip,
    label: label || cityMatch?.[1]?.trim() || country,
  };
}

function stripAddressFromQuery(query: string, shipTo: ShipTo): string {
  let q = query;
  if (shipTo.postalCode) q = q.replace(new RegExp(`\\b${shipTo.postalCode}\\b`, "g"), " ");
  if (shipTo.region) q = q.replace(new RegExp(`\\b${shipTo.region}\\b`, "g"), " ");
  q = q.replace(/\b(?:USA|United States|U\.S\.A\.|U\.S\.)\b/gi, " ");
  q = q.replace(/,\s*$/g, "");
  return q.replace(/\s+/g, " ").trim();
}
