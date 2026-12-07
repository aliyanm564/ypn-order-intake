/** Pure intake helpers: upload checks, limits, reuse, status, inbox rows, sign-in paths. No network. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { isApiPath, isPublicPath, safeNextPath } from "@/lib/auth/paths";
import type { PurchaseOrderExtraction } from "@/lib/extraction/schema";
import { toInboxRow } from "@/lib/intake/inbox";
import {
  businessDayStartUtc,
  isDailyCapReached,
  isUploadRateLimited,
  UPLOAD_RATE_LIMIT,
  uploadWindowStart,
} from "@/lib/intake/limits";
import { decideExtraction } from "@/lib/intake/reuse";
import {
  canProcess,
  isInProgress,
  STALE_EXTRACTING_MESSAGE,
  STALE_RECEIVED_MESSAGE,
  staleErrorMessage,
} from "@/lib/intake/status";
import { checkUploadRequest, cleanFilename, isPdfMagic, MAX_UPLOAD_BYTES } from "@/lib/intake/upload-checks";
import { ackKey, validateOrder } from "@/lib/validation";

import { loadCsvRefData } from "../scripts/lib/csv-ref-data";

const fixture = (name: string) =>
  (JSON.parse(readFileSync(`tests/fixtures/extractions/${name}.json`, "utf8")) as { data: PurchaseOrderExtraction }).data;

const PO1 = fixture("PO_01_Bowridge_BES-PO-24187");
const SHA = "a".repeat(64);

describe("upload checks", () => {
  it("accepts a PDF up to 10 MB", () => {
    expect(checkUploadRequest({ filename: "po.pdf", size: 1234, type: "application/pdf" })).toEqual({
      ok: true,
      filename: "po.pdf",
      size: 1234,
    });
    expect(checkUploadRequest({ filename: "po.pdf", size: MAX_UPLOAD_BYTES, type: "application/pdf" }).ok).toBe(true);
  });

  it("accepts an empty browser type when the name ends in .pdf", () => {
    expect(checkUploadRequest({ filename: "PO.PDF", size: 10, type: "" }).ok).toBe(true);
    expect(checkUploadRequest({ filename: "po.txt", size: 10, type: "" }).ok).toBe(false);
  });

  it("rejects other types, empty files, oversize files and bad input", () => {
    expect(checkUploadRequest({ filename: "po.png", size: 10, type: "image/png" })).toMatchObject({ ok: false });
    expect(checkUploadRequest({ filename: "po.pdf", size: 0, type: "application/pdf" })).toMatchObject({
      ok: false,
      error: "The file is empty.",
    });
    expect(checkUploadRequest({ filename: "po.pdf", size: MAX_UPLOAD_BYTES + 1, type: "application/pdf" })).toMatchObject({
      ok: false,
      error: "The file is larger than 10 MB.",
    });
    expect(checkUploadRequest({ filename: undefined, size: 10, type: "application/pdf" }).ok).toBe(false);
    expect(checkUploadRequest({ filename: "po.pdf", size: "10", type: "application/pdf" }).ok).toBe(false);
    expect(checkUploadRequest({ filename: "po.pdf", size: 1.5, type: "application/pdf" }).ok).toBe(false);
  });

  it("strips folders and control characters from the file name", () => {
    expect(cleanFilename("C:\\Users\\me\\po.pdf")).toBe("po.pdf");
    expect(cleanFilename("../../etc/po.pdf")).toBe("po.pdf");
    expect(cleanFilename("po\u0000\n.pdf")).toBe("po.pdf");
  });

  it("checks the %PDF- magic bytes", () => {
    const enc = new TextEncoder();
    expect(isPdfMagic(enc.encode("%PDF-1.7\n..."))).toBe(true);
    expect(isPdfMagic(enc.encode("%PDF"))).toBe(false);
    expect(isPdfMagic(enc.encode("<html>%PDF-"))).toBe(false);
    expect(isPdfMagic(new Uint8Array())).toBe(false);
  });
});

describe("upload rate limit", () => {
  it("allows 10 uploads per window and blocks the 11th", () => {
    expect(UPLOAD_RATE_LIMIT).toBe(10);
    expect(isUploadRateLimited(9)).toBe(false);
    expect(isUploadRateLimited(10)).toBe(true);
    expect(isUploadRateLimited(11)).toBe(true);
  });

  it("counts uploads from the last 10 minutes", () => {
    expect(uploadWindowStart(new Date("2026-12-07T20:00:00Z")).toISOString()).toBe("2026-12-07T19:50:00.000Z");
  });
});

describe("daily AI cap", () => {
  it("is reached when today's calls hit the limit", () => {
    expect(isDailyCapReached(49, 50)).toBe(false);
    expect(isDailyCapReached(50, 50)).toBe(true);
    expect(isDailyCapReached(0, 1)).toBe(false);
  });

  it("counts from midnight Calgary time (MST, UTC-7)", () => {
    // 2026-12-07 15:00 MST
    expect(businessDayStartUtc(new Date("2026-12-07T22:00:00Z")).toISOString()).toBe("2026-12-07T07:00:00.000Z");
    // 2026-12-07 23:30 MST is still Dec 7 in Calgary, though Dec 8 in UTC
    expect(businessDayStartUtc(new Date("2026-12-08T06:30:00Z")).toISOString()).toBe("2026-12-07T07:00:00.000Z");
    // 00:00:30 MST on Dec 8 starts a new day
    expect(businessDayStartUtc(new Date("2026-12-08T07:00:30Z")).toISOString()).toBe("2026-12-08T07:00:00.000Z");
  });

  it("uses MDT (UTC-6) in summer and handles the DST switch days", () => {
    expect(businessDayStartUtc(new Date("2026-07-01T18:00:00Z")).toISOString()).toBe("2026-07-01T06:00:00.000Z");
    // DST starts 2026-03-08 at 02:00: midnight that day is still MST.
    expect(businessDayStartUtc(new Date("2026-03-08T20:00:00Z")).toISOString()).toBe("2026-03-08T07:00:00.000Z");
    // DST ends 2026-11-01 at 02:00: midnight that day is still MDT.
    expect(businessDayStartUtc(new Date("2026-11-01T20:00:00Z")).toISOString()).toBe("2026-11-01T06:00:00.000Z");
  });
});

describe("reuse decision", () => {
  it("reuses an earlier document with the same file hash", () => {
    const d = decideExtraction("doc-2", SHA, [{ id: "doc-1", file_sha256: SHA, extracted_json: PO1 }]);
    expect(d).toEqual({ kind: "reuse", sourceDocumentId: "doc-1", extracted: PO1 });
  });

  it("never reuses the document itself, a different hash, or a missing / invalid extraction", () => {
    expect(decideExtraction("doc-1", SHA, [{ id: "doc-1", file_sha256: SHA, extracted_json: PO1 }]).kind).toBe("extract");
    expect(decideExtraction("doc-2", SHA, [{ id: "doc-1", file_sha256: "b".repeat(64), extracted_json: PO1 }]).kind).toBe(
      "extract",
    );
    expect(decideExtraction("doc-2", SHA, [{ id: "doc-1", file_sha256: SHA, extracted_json: null }]).kind).toBe("extract");
    expect(decideExtraction("doc-2", SHA, [{ id: "doc-1", file_sha256: SHA, extracted_json: { junk: true } }]).kind).toBe(
      "extract",
    );
    expect(decideExtraction("doc-2", SHA, []).kind).toBe("extract");
  });

  it("skips an invalid candidate and takes the next valid one", () => {
    const d = decideExtraction("doc-3", SHA, [
      { id: "doc-1", file_sha256: SHA, extracted_json: { junk: true } },
      { id: "doc-2", file_sha256: SHA, extracted_json: PO1 },
    ]);
    expect(d).toMatchObject({ kind: "reuse", sourceDocumentId: "doc-2" });
  });
});

describe("status rules", () => {
  it("processes only fresh uploads and errors (retry)", () => {
    expect(canProcess("received")).toBe(true);
    expect(canProcess("error")).toBe(true);
    for (const s of ["extracting", "needs_review", "approved", "rejected"]) expect(canProcess(s)).toBe(false);
  });

  it("polls only while received or extracting", () => {
    expect(isInProgress("received")).toBe(true);
    expect(isInProgress("extracting")).toBe(true);
    expect(isInProgress("needs_review")).toBe(false);
    expect(isInProgress("error")).toBe(false);
  });

  it("moves stuck rows to error after their timeout", () => {
    const now = new Date("2026-12-07T20:00:00Z");
    const ago = (min: number) => new Date(now.getTime() - min * 60_000);
    expect(staleErrorMessage("received", ago(9), now)).toBeNull();
    expect(staleErrorMessage("received", ago(11), now)).toBe(STALE_RECEIVED_MESSAGE);
    expect(staleErrorMessage("extracting", ago(2), now)).toBeNull();
    expect(staleErrorMessage("extracting", ago(4), now)).toBe(STALE_EXTRACTING_MESSAGE);
    expect(staleErrorMessage("extracting", null, now)).toBeNull();
    expect(staleErrorMessage("needs_review", ago(600), now)).toBeNull();
  });
});

describe("inbox rows", () => {
  const refData = { ...loadCsvRefData(), existingOrders: [] };

  it("shows the matched customer, subtotal and flag counts", () => {
    const po3 = fixture("PO_03_Coastline_CMF-3391");
    const validated = validateOrder({ extracted: po3, current: po3, refData, documentId: "d3" });
    const ack = validated.flags.filter((f) => f.severity === "ack");
    const row = toInboxRow({
      id: "d3",
      received_at: "2026-12-07T20:00:00Z",
      original_filename: "PO_03.pdf",
      po_number: po3.po_number,
      status: "needs_review",
      error_message: null,
      flags: validated.flags,
      acknowledged_flags: ack.length > 0 ? [ackKey(ack[0])] : [],
      validated_json: validated,
    });
    expect(row.customer).toBe("Coastline Marine Fabricators Ltd.");
    expect(row.customer_is_new).toBe(false);
    expect(row.subtotal).toBe(validated.totals.subtotal.value);
    expect(row.blocking).toBe(0);
    expect(row.needs_ack).toBe(Math.max(0, ack.length - 1));
  });

  it("marks a new customer and counts blocking flags", () => {
    const po4 = fixture("PO_04_GSLI_BC-2026-0917");
    const validated = validateOrder({ extracted: po4, current: po4, refData, documentId: "d4" });
    const row = toInboxRow({
      id: "d4",
      received_at: "2026-12-07T20:00:00Z",
      original_filename: "PO_04.pdf",
      po_number: po4.po_number,
      status: "needs_review",
      error_message: null,
      flags: validated.flags,
      acknowledged_flags: [],
      validated_json: validated,
    });
    expect(row.customer_is_new).toBe(validated.customer.kind === "new");
    expect(row.blocking).toBe(validated.flags.filter((f) => f.severity === "blocking").length);
  });

  it("handles a row that hasn't been processed yet", () => {
    const row = toInboxRow({
      id: "d",
      received_at: "2026-12-07T20:00:00Z",
      original_filename: "x.pdf",
      po_number: null,
      status: "received",
      error_message: null,
      flags: [],
      acknowledged_flags: [],
      validated_json: null,
    });
    expect(row).toMatchObject({ customer: null, subtotal: null, blocking: 0, needs_ack: 0 });
  });
});

describe("sign-in paths", () => {
  it("only /login and /api/health are public", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/api/health")).toBe(true);
    expect(isPublicPath("/")).toBe(false);
    expect(isPublicPath("/api/intake")).toBe(false);
    expect(isPublicPath("/loginx")).toBe(false);
    expect(isPublicPath("/review/abc")).toBe(false);
  });

  it("recognises API paths", () => {
    expect(isApiPath("/api/intake")).toBe(true);
    expect(isApiPath("/apiary")).toBe(false);
  });

  it("only follows same-site relative ?next= paths", () => {
    expect(safeNextPath("/review/abc")).toBe("/review/abc");
    expect(safeNextPath(null)).toBe("/");
    expect(safeNextPath("https://evil.example")).toBe("/");
    expect(safeNextPath("//evil.example")).toBe("/");
    expect(safeNextPath("/\\evil.example")).toBe("/");
    expect(safeNextPath("/login")).toBe("/");
    expect(safeNextPath("/api/intake")).toBe("/");
  });
});
