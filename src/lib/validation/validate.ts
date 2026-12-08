/**
 * validateOrder: enrichment + validation rules (brief section 7, adjusted by
 * CLAUDE.md > Decisions). Pure and deterministic: no I/O, no clock, no
 * randomness. Runs in the browser (live re-check on every edit) and on the
 * server (final check on Approve).
 */
import { isProvinceCode, normalizeReviewCurrent } from "./current";
import { parseSingleDate } from "./dates";
import { makeFlag } from "./flags";
import { formatMoney, fromCents, lineExtendedCents, taxCents, toCents } from "./money";
import { PROVINCE_TAX } from "./tax";
import {
  closestMatch,
  customerFolderPath,
  isSameAsBilling,
  matchableEmailDomain,
  normalizeCompanyName,
  normalizePartNumber,
  parseCanadianAddress,
} from "./text";
import {
  type CustomerMatch,
  type ExistingOrder,
  type ExtractedLine,
  type FieldSource,
  type Flag,
  PENDING_STATUSES,
  type ProposedCustomer,
  type PurchaseOrderExtraction,
  type RefCustomer,
  type Sourced,
  type ValidatedFields,
  type ValidatedLine,
  type ValidatedOrder,
  type ValidateOrderInput,
} from "./types";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

export function deepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => deepEqual(v, b[i]));
  }
  const ka = Object.keys(a as object);
  const kb = Object.keys(b as object);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => deepEqual((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

type TextField = Exclude<keyof ValidatedFields, "ship_to_raw" | "language">;

// ---------------------------------------------------------------------------
// Customer matching
// ---------------------------------------------------------------------------

/**
 * Match on buyer email domain first (ignoring our own domain and public
 * mailbox providers), then on normalized company name. A domain shared by
 * several customers is ambiguous and falls through to the name match.
 */
export function matchCustomer(
  customers: RefCustomer[],
  buyerEmail: string | null,
  customerName: string | null,
): { record: RefCustomer; matched_by: "email_domain" | "name" } | null {
  const domain = matchableEmailDomain(buyerEmail);
  if (domain) {
    const byDomain = customers.filter((c) => matchableEmailDomain(c.buyer_email) === domain);
    if (byDomain.length === 1) return { record: byDomain[0], matched_by: "email_domain" };
  }
  if (customerName) {
    const target = normalizeCompanyName(customerName);
    const byName = customers.filter((c) => normalizeCompanyName(c.name) === target);
    if (target && byName.length === 1) return { record: byName[0], matched_by: "name" };
  }
  return null;
}

// ---------------------------------------------------------------------------
// validateOrder
// ---------------------------------------------------------------------------

export function validateOrder({ extracted, current: rawCurrent, refData, documentId }: ValidateOrderInput): ValidatedOrder {
  const flags: Flag[] = [];
  const current = normalizeReviewCurrent(rawCurrent);
  const taxProvinceOverride = current.tax_province ?? null;

  // --- Fields, with source pdf / operator --------------------------------
  type ScalarKey = Exclude<keyof PurchaseOrderExtraction, "lines">;
  const sourceOf = <K extends ScalarKey>(key: K): FieldSource =>
    deepEqual(current[key], extracted[key]) ? "pdf" : "operator";
  const field = <K extends ScalarKey>(key: K) =>
    ({ value: current[key], source: sourceOf(key) }) as Sourced<PurchaseOrderExtraction[K]>;

  // --- Customer match (or the operator's choice) ----------------------------
  const override = current.customer_override;
  const chosen =
    override?.kind === "existing" ? refData.customers.find((c) => c.customer_id === override.customer_id) : undefined;
  const match: { record: RefCustomer; matched_by: "email_domain" | "name" | "operator" } | null = chosen
    ? { record: chosen, matched_by: "operator" }
    : override?.kind === "new"
      ? null
      : matchCustomer(refData.customers, current.buyer_email, current.customer_name);
  const record = match?.record ?? null;

  // --- Enrichment: fill what the PDF lacks from the customer record --------
  const fromCrm = (value: string | null, source: FieldSource, crm: string | null | undefined): Sourced<string | null> =>
    value === null && record && crm ? { value: crm, source: "crm" } : { value, source };

  const buyerName = field("buyer_name");
  const buyerEmail = field("buyer_email");
  const buyerPhone = field("buyer_phone");
  const terms = field("terms");
  const billTo = field("bill_to_address");
  const shipToRaw = field("ship_to_address");

  // Ship-to "same as billing" resolves to the bill-to address (raw text kept).
  let shipTo: Sourced<string | null> = shipToRaw;
  if (isSameAsBilling(shipToRaw.value)) {
    shipTo =
      billTo.value !== null
        ? { value: billTo.value, source: "computed" }
        : record?.address
          ? { value: record.address, source: "crm" }
          : { value: null, source: "computed" };
  }

  const fields: ValidatedFields = {
    customer_name: field("customer_name"),
    buyer_name: fromCrm(buyerName.value, buyerName.source, record?.buyer_name),
    buyer_email: fromCrm(buyerEmail.value, buyerEmail.source, record?.buyer_email),
    buyer_phone: fromCrm(buyerPhone.value, buyerPhone.source, record?.buyer_phone),
    bill_to_address: billTo,
    ship_to_address: shipTo,
    ship_to_raw: shipToRaw,
    po_number: field("po_number"),
    po_date: field("po_date"),
    required_date_raw: field("required_date_raw"),
    required_date: field("required_date"),
    ship_via: field("ship_via"),
    terms: fromCrm(terms.value, terms.source, record?.payment_terms),
    language: field("language"),
    notes: field("notes"),
  } satisfies Record<TextField | "ship_to_raw" | "language", Sourced<unknown>>;

  const billParsed = parseCanadianAddress(fields.bill_to_address.value);
  const shipParsed = parseCanadianAddress(fields.ship_to_address.value);

  let customer: CustomerMatch;
  if (match) {
    customer = { kind: "matched", customer_id: match.record.customer_id, matched_by: match.matched_by, record: match.record };
  } else {
    // Operator edits win over the values proposed from the PDF (a present key, even null, is an edit).
    const edits = current.new_customer ?? {};
    const pick = <K extends keyof typeof edits>(key: K, auto: string | null): string | null =>
      key in edits ? (edits[key] ?? null) : auto;
    const name = pick("name", fields.customer_name.value);
    const province = pick("province", billParsed?.province ?? shipParsed?.province ?? taxProvinceOverride);
    const tax = isProvinceCode(province) ? PROVINCE_TAX[province] : null;
    const proposed: ProposedCustomer = {
      customer_id: null,
      name,
      address: pick("address", billParsed?.address ?? shipParsed?.address ?? null),
      city: pick("city", billParsed?.city ?? (billParsed ? null : shipParsed?.city ?? null)),
      province,
      buyer_name: pick("buyer_name", fields.buyer_name.value),
      buyer_email: pick("buyer_email", fields.buyer_email.value),
      buyer_phone: pick("buyer_phone", fields.buyer_phone.value),
      payment_terms: pick("payment_terms", fields.terms.value),
      tax_rate: tax?.rate ?? null,
      tax_label: tax?.label ?? null,
      folder: name ? customerFolderPath(name) : null,
    };
    customer = { kind: "new", proposed };
    flags.push(
      makeFlag("NEW_CUSTOMER", `${name ?? "Unknown customer"} not found in CRM, create on approval`, {
        customer_name: name,
        buyer_email: fields.buyer_email.value,
      }),
    );
  }

  // --- Duplicate PO --------------------------------------------------------
  const duplicate = findDuplicate(refData.existingOrders, documentId, current.po_number, record, fields.customer_name.value);
  if (duplicate.length > 0) {
    const first = duplicate[0];
    const state = first.status === "approved" ? "already approved" : "already waiting for review";
    flags.push(
      makeFlag(
        "DUPLICATE_PO",
        `PO ${current.po_number} from this customer is ${state} (document ${first.intake_document_id})`,
        { po_number: current.po_number, matches: duplicate.map((d) => ({ intake_document_id: d.intake_document_id, status: d.status })) },
        { field: "po_number" },
      ),
    );
  }

  // --- Lines: part mapping, price check -----------------------------------
  const extractedByLine = new Map(extracted.lines.map((l) => [l.line, l]));
  const linesEdited = !deepEqual(current.lines, extracted.lines);
  const subtotalEdited = !deepEqual(current.subtotal, extracted.subtotal);
  const recalculate = linesEdited || subtotalEdited;

  const partsByNumber = new Map(refData.parts.map((p) => [normalizePartNumber(p.part_number), p]));
  const customerXref = record ? refData.xref.filter((x) => x.customer_id === record.customer_id) : [];

  const lines: ValidatedLine[] = current.lines.map((line) => {
    const original = extractedByLine.get(line.line);
    const written = line.part_number_as_written;
    const partOverride = line.part_override ?? null;
    const key = written ? normalizePartNumber(written) : null;

    let our: string | null = null;
    let mapping: ValidatedLine["mapping"] = "unknown";
    let customerPart: string | null = null;
    let suggestion: string | null | undefined;

    const overridden = partOverride ? partsByNumber.get(normalizePartNumber(partOverride)) : undefined;
    const direct = !partOverride && key ? partsByNumber.get(key) : undefined;
    const viaXref =
      !partOverride && key && !direct ? customerXref.find((x) => normalizePartNumber(x.customer_part_number) === key) : undefined;
    if (partOverride) {
      if (overridden) {
        our = overridden.part_number;
        mapping = "override";
      } else {
        suggestion = closestMatch(partOverride, refData.parts.map((p) => p.part_number));
        flags.push(
          makeFlag(
            "UNKNOWN_PART",
            `line ${line.line} ${partOverride} not found in item master${suggestion ? ` (closest: ${suggestion})` : ""}`,
            { part_number_as_written: written, part_override: partOverride, suggestion },
            { line: line.line, field: `lines[${line.line}].part_override` },
          ),
        );
      }
    } else if (direct) {
      our = direct.part_number;
      mapping = "direct";
    } else if (viaXref) {
      our = viaXref.our_part_number;
      mapping = "xref";
      customerPart = written;
    } else {
      suggestion = written ? closestMatch(written, refData.parts.map((p) => p.part_number)) : null;
      flags.push(
        makeFlag(
          "UNKNOWN_PART",
          written
            ? `line ${line.line} ${written} not found in item master${suggestion ? ` (closest: ${suggestion})` : ""}`
            : `line ${line.line} has no part number`,
          { part_number_as_written: written, suggestion },
          { line: line.line, field: `lines[${line.line}].part_number_as_written` },
        ),
      );
    }

    const listPrice = our ? (partsByNumber.get(normalizePartNumber(our))?.list_price_cad ?? null) : null;

    if (line.unit_price !== null && listPrice !== null && listPrice > 0) {
      const unitCents = toCents(line.unit_price);
      const listCents = toCents(listPrice);
      // |unit - list| / list > 0.5%, in exact integer arithmetic.
      if (Math.abs(unitCents - listCents) * 1000 > 5 * listCents) {
        flags.push(
          makeFlag(
            "PRICE_MISMATCH",
            `line ${line.line} ${our} PO ${formatMoney(line.unit_price)} vs list ${formatMoney(listPrice)}`,
            { unit_price: line.unit_price, list_price: listPrice, difference_pct: Math.round(((unitCents - listCents) / listCents) * 10000) / 100 },
            { line: line.line, field: `lines[${line.line}].unit_price` },
          ),
        );
      }
    }

    const computed =
      line.qty !== null && line.unit_price !== null ? fromCents(lineExtendedCents(line.qty, line.unit_price)) : null;
    const extended: Sourced<number | null> =
      !recalculate && line.extended !== null
        ? { value: line.extended, source: "pdf" }
        : { value: computed, source: "computed" };

    return {
      line: line.line,
      source: original && deepEqual(original, line) ? "pdf" : "operator",
      part_number_as_written: written,
      customer_part_number: customerPart,
      our_part_number: our,
      mapping,
      ...(mapping === "unknown" ? { suggestion } : {}),
      description: line.description,
      qty: line.qty,
      uom: line.uom,
      unit_price: line.unit_price,
      list_price: listPrice,
      extended,
    };
  });

  // --- Math check: printed numbers only -------------------------------------
  flags.push(...mathErrors(extracted, current, recalculate));

  // --- Totals and tax ---------------------------------------------------------
  const lineCents = lines.map((l) => (l.extended.value === null ? null : toCents(l.extended.value)));
  const sumCents = lineCents.every((c) => c !== null) ? (lineCents as number[]).reduce((s, c) => s + c, 0) : null;
  const subtotal: Sourced<number | null> =
    !recalculate && current.subtotal !== null
      ? { value: current.subtotal, source: "pdf" }
      : { value: sumCents === null ? null : fromCents(sumCents), source: "computed" };

  let taxRate: number | null = null;
  let taxLabel: string | null = null;
  let taxProvince: string | null = null;
  if (record) {
    taxRate = record.tax_rate;
    taxLabel = record.tax_label;
  } else {
    // New customer: ship-to province, then bill-to, then the operator's choice when neither parses.
    taxProvince = shipParsed?.province ?? billParsed?.province ?? taxProvinceOverride;
    if (isProvinceCode(taxProvince)) {
      const t = PROVINCE_TAX[taxProvince];
      taxRate = t.rate;
      taxLabel = t.label;
    }
  }
  const subtotalCents = subtotal.value === null ? null : toCents(subtotal.value);
  const taxAmountCents = subtotalCents !== null && taxRate !== null ? taxCents(subtotalCents, taxRate) : null;

  // --- Date check --------------------------------------------------------------
  const dateFlag = dateUnclear(current.required_date_raw, current.required_date);
  if (dateFlag) flags.push(dateFlag);

  return {
    documentId,
    edited: !deepEqual(current, extracted),
    customer,
    fields,
    lines,
    totals: {
      subtotal,
      tax_rate: taxRate,
      tax_label: taxLabel,
      tax_province: taxProvince,
      tax: taxAmountCents === null ? null : fromCents(taxAmountCents),
      total: subtotalCents !== null && taxAmountCents !== null ? fromCents(subtotalCents + taxAmountCents) : null,
    },
    flags,
  };
}

// ---------------------------------------------------------------------------
// Rules
// ---------------------------------------------------------------------------

/**
 * Other documents with the same customer + PO number that are approved or
 * still waiting for review. Never matches the document itself. Documents
 * without a customer id (new customers) match on normalized name.
 */
export function findDuplicate(
  existing: ExistingOrder[],
  documentId: string,
  poNumber: string | null,
  record: RefCustomer | null,
  customerName: string | null,
): ExistingOrder[] {
  if (!poNumber) return [];
  const po = poNumber.trim();
  const names = [record?.name, customerName].filter((n): n is string => !!n).map(normalizeCompanyName);
  const counts = (status: string) => status === "approved" || (PENDING_STATUSES as readonly string[]).includes(status);

  return existing
    .filter((o) => o.intake_document_id !== documentId && counts(o.status) && o.po_number.trim() === po)
    .filter((o) =>
      o.customer_id
        ? record !== null && o.customer_id === record.customer_id
        : o.customer_name !== null && names.includes(normalizeCompanyName(o.customer_name)),
    )
    .sort((a, b) => a.intake_document_id.localeCompare(b.intake_document_id));
}

/**
 * MATH_ERROR uses the numbers as printed (the extraction), never edited ones:
 * qty x unit price vs extended per line, and the sum of lines vs the subtotal,
 * each within $0.01. Once the operator edits a line, that line's flag goes
 * away (its total is recalculated); once lines or the subtotal are edited,
 * the subtotal flag goes away (the subtotal is recalculated).
 */
export function mathErrors(
  extracted: PurchaseOrderExtraction,
  current: PurchaseOrderExtraction,
  recalculated: boolean,
): Flag[] {
  const flags: Flag[] = [];
  const currentByLine = new Map(current.lines.map((l) => [l.line, l]));

  for (const line of extracted.lines) {
    if (line.qty === null || line.unit_price === null || line.extended === null) continue;
    const expected = lineExtendedCents(line.qty, line.unit_price);
    if (Math.abs(expected - toCents(line.extended)) <= 1) continue;
    if (!deepEqual(currentByLine.get(line.line), line)) continue;
    flags.push(
      makeFlag(
        "MATH_ERROR",
        `line ${line.line}: ${line.qty} x ${formatMoney(line.unit_price)} = ${formatMoney(fromCents(expected))}, PO shows ${formatMoney(line.extended)}`,
        { qty: line.qty, unit_price: line.unit_price, extended: line.extended, expected: fromCents(expected) },
        { line: line.line, field: `lines[${line.line}].extended` },
      ),
    );
  }

  const printed = extracted.lines.map((l: ExtractedLine) => l.extended);
  if (!recalculated && extracted.subtotal !== null && printed.every((e) => e !== null)) {
    const sum = (printed as number[]).reduce((s, e) => s + toCents(e), 0);
    if (Math.abs(sum - toCents(extracted.subtotal)) > 1) {
      flags.push(
        makeFlag(
          "MATH_ERROR",
          `lines add up to ${formatMoney(fromCents(sum))}, PO subtotal shows ${formatMoney(extracted.subtotal)}`,
          { lines_total: fromCents(sum), subtotal: extracted.subtotal },
          { field: "subtotal" },
        ),
      );
    }
  }
  return flags;
}

/**
 * DATE_UNCLEAR when required_date is null, or the raw text is not exactly one
 * unambiguous date, or it is one date but not the date in required_date.
 * There is deliberately no "date in the past" check.
 */
export function dateUnclear(raw: string | null, requiredDate: string | null): Flag | null {
  const parsed = parseSingleDate(raw);
  if (requiredDate !== null && parsed === requiredDate) return null;

  let message: string;
  if (requiredDate === null) {
    message = raw ? `required date '${raw}' could not be read as a date, confirm with buyer` : "no required date on the PO, confirm with buyer";
  } else if (parsed === null) {
    message = `required date '${raw ?? ""}' parsed as ${requiredDate}, confirm with buyer`;
  } else {
    message = `required date '${raw}' does not match ${requiredDate}, confirm with buyer`;
  }
  return makeFlag("DATE_UNCLEAR", message, { required_date_raw: raw, required_date: requiredDate }, { field: "required_date" });
}

