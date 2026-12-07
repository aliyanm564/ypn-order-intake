/** Text helpers for matching: names, emails, part numbers, addresses. Pure. */

const COMPANY_SUFFIXES = new Set(["inc", "ltd", "corp", "ltee"]);

function stripAccents(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/**
 * Normalized company name for matching: case-insensitive, accents and
 * punctuation removed, and the words Inc./Ltd./Corp./ltée dropped.
 * "Groupe Saint-Laurent Industriel inc." -> "groupe saint laurent industriel"
 */
export function normalizeCompanyName(name: string): string {
  return stripAccents(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter((word) => word && !COMPANY_SUFFIXES.has(word))
    .join(" ");
}

/** Our own domain; never used to identify a customer. */
export const OWN_EMAIL_DOMAIN = "prairieforge.example";

/** Shared mailbox providers: a match on these says nothing about the company. */
const PUBLIC_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "yahoo.com",
  "yahoo.ca",
  "icloud.com",
  "shaw.ca",
  "telus.net",
]);

/** Lower-cased domain of an email address, or null if none / not usable for matching. */
export function matchableEmailDomain(email: string | null | undefined): string | null {
  const match = /@([^@\s]+)\s*$/.exec(email ?? "");
  if (!match) return null;
  const domain = match[1].toLowerCase().replace(/\.$/, "");
  if (domain === OWN_EMAIL_DOMAIN || PUBLIC_EMAIL_DOMAINS.has(domain)) return null;
  return domain;
}

/** Part numbers compare case-insensitively, ignoring surrounding spaces. */
export function normalizePartNumber(value: string): string {
  return value.trim().toUpperCase();
}

/** Levenshtein edit distance. */
export function editDistance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const above = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = above;
    }
  }
  return prev[b.length];
}

/** Closest candidate by edit distance (ties broken alphabetically), or null if none. */
export function closestMatch(value: string, candidates: string[]): string | null {
  const target = normalizePartNumber(value);
  let best: { candidate: string; distance: number } | null = null;
  for (const candidate of [...candidates].sort()) {
    const distance = editDistance(target, normalizePartNumber(candidate));
    if (!best || distance < best.distance) best = { candidate, distance };
  }
  return best?.candidate ?? null;
}

/** "Same as billing" and equivalents, in English or French. */
export function isSameAsBilling(value: string | null): boolean {
  if (!value) return false;
  const v = stripAccents(value).toLowerCase().replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
  return /^(same as (billing|bill to|bill to address|billing address|above)|idem|meme (adresse )?que (la )?(facturation|l adresse de facturation)|identique (a )?(la )?facturation|voir facturation)$/.test(
    v,
  );
}

export const PROVINCE_CODES = ["AB", "BC", "SK", "MB", "ON", "QC", "NS", "NB", "NL", "PE", "YT", "NT", "NU"] as const;
export type ProvinceCode = (typeof PROVINCE_CODES)[number];

const PROVINCE_NAMES: Record<string, ProvinceCode> = {
  alberta: "AB",
  "british columbia": "BC",
  saskatchewan: "SK",
  manitoba: "MB",
  ontario: "ON",
  quebec: "QC",
  "nova scotia": "NS",
  "new brunswick": "NB",
  "nouveau brunswick": "NB",
  "newfoundland and labrador": "NL",
  newfoundland: "NL",
  "prince edward island": "PE",
  yukon: "YT",
  "northwest territories": "NT",
  nunavut: "NU",
};

const POSTAL = "[A-Z]\\d[A-Z]\\s?\\d[A-Z]\\d";

export type ParsedAddress = {
  /** Full address as given. */
  address: string;
  city: string | null;
  province: ProvinceCode | null;
  postal_code: string | null;
};

/**
 * Pulls city, province and postal code out of a Canadian address such as
 * "3315 Millar Avenue, Saskatoon, SK S7P 0B2". Returns nulls for parts it
 * can't find; never guesses.
 */
export function parseCanadianAddress(address: string | null): ParsedAddress | null {
  if (!address || !address.trim()) return null;
  const text = address.trim();

  const codeMatch = new RegExp(`(?:^|[\\s,])(${PROVINCE_CODES.join("|")})\\.?(?:[\\s,]+(${POSTAL}))?\\s*$`).exec(
    text.toUpperCase(),
  );
  let province: ProvinceCode | null = null;
  let postal: string | null = null;
  let before = text;

  if (codeMatch) {
    province = codeMatch[1] as ProvinceCode;
    postal = codeMatch[2] ?? null;
    before = text.slice(0, codeMatch.index);
  } else {
    const plain = stripAccents(text).toLowerCase();
    for (const [name, code] of Object.entries(PROVINCE_NAMES)) {
      const m = new RegExp(`(?:^|[\\s,])${name}(?:[\\s,]+(${POSTAL.toLowerCase()}))?\\s*$`).exec(plain);
      if (m) {
        province = code;
        postal = m[1]?.toUpperCase() ?? null;
        before = text.slice(0, m.index);
        break;
      }
    }
  }

  const segments = before.split(",").map((s) => s.trim()).filter(Boolean);
  const city = province && segments.length >= 2 ? segments[segments.length - 1] : null;

  return {
    address: text,
    city,
    province,
    postal_code: postal ? postal.replace(/\s+/, " ").replace(/^(...)(...)$/, "$1 $2") : null,
  };
}

/**
 * Customer folder path, matching the existing pattern:
 * "/Customers/<name without Inc./Ltd./Corp.>", keeping the original spelling.
 */
export function customerFolderPath(name: string): string {
  const words = name.trim().split(/\s+/);
  while (words.length > 1 && COMPANY_SUFFIXES.has(stripAccents(words[words.length - 1]).toLowerCase().replace(/[^a-z]/g, ""))) {
    words.pop();
  }
  return `/Customers/${words.join(" ").replace(/[\s,.;]+$/, "")}`;
}
