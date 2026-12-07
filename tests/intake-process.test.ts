/**
 * processDocument with fake dependencies: status transitions, reuse, daily
 * cap, and "every failure ends in error". No network.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

import type { PurchaseOrderExtraction } from "@/lib/extraction/schema";
import {
  DAILY_LIMIT_MESSAGE,
  type DocumentPatch,
  NOT_A_PO_MESSAGE,
  NOT_PDF_MESSAGE,
  type ProcessDeps,
  processDocument,
  UNREADABLE_FILE_MESSAGE,
} from "@/lib/intake/process";
import type { ReuseCandidate } from "@/lib/intake/reuse";

import { loadCsvRefData } from "../scripts/lib/csv-ref-data";

const PO1 = (
  JSON.parse(readFileSync("tests/fixtures/extractions/PO_01_Bowridge_BES-PO-24187.json", "utf8")) as {
    data: PurchaseOrderExtraction;
  }
).data;
const PDF = new TextEncoder().encode("%PDF-1.7\nfake");
const SHA = "c".repeat(64);
const ACTOR = { id: "user-1", email: "op@example.com" };
const DOC = "11111111-1111-4111-8111-111111111111";

class FakeExtractionError extends Error {
  constructor(public kind: string) {
    super(`raw ${kind} details`);
    this.name = "ExtractionError";
  }
}

function makeDeps(overrides: Partial<ProcessDeps> = {}) {
  const status = { value: "received" as string };
  const patches: DocumentPatch[] = [];
  const logs: { action: string; details: Record<string, unknown> }[] = [];
  const refData = { ...loadCsvRefData(), existingOrders: [] };

  const deps: ProcessDeps = {
    claim: vi.fn(async () => {
      if (status.value !== "received" && status.value !== "error") return null;
      status.value = "extracting";
      return { id: DOC, pdf_path: `${DOC}.pdf`, original_filename: "po.pdf" };
    }),
    downloadPdf: vi.fn(async () => PDF),
    sha256: () => SHA,
    findBySha: vi.fn(async (): Promise<ReuseCandidate[]> => []),
    countAiCallsSince: vi.fn(async () => 0),
    dailyLimit: 50,
    now: () => new Date("2026-12-07T20:00:00Z"),
    extract: vi.fn(async () => ({ data: PO1, model: "claude-sonnet-5-5" })),
    loadRefData: vi.fn(async () => refData),
    update: vi.fn(async (_id: string, patch: DocumentPatch) => {
      patches.push(patch);
      if (patch.status) status.value = patch.status;
    }),
    log: vi.fn(async (action: string, _id: string, _actor, details: Record<string, unknown>) => {
      logs.push({ action, details });
    }),
    ...overrides,
  };
  return { deps, status, patches, logs };
}

describe("processDocument", () => {
  it("extracts, validates and ends in needs_review", async () => {
    const { deps, status, patches, logs } = makeDeps();
    const result = await processDocument(deps, DOC, ACTOR);

    expect(result).toMatchObject({ outcome: "needs_review", reused: false });
    expect(status.value).toBe("needs_review");
    expect(deps.extract).toHaveBeenCalledOnce();
    expect(deps.loadRefData).toHaveBeenCalledWith(DOC);
    expect(patches[0]).toEqual({ file_sha256: SHA });
    const final = patches.at(-1)!;
    expect(final).toMatchObject({ status: "needs_review", po_number: PO1.po_number, customer_id: "C-1001", error_message: null });
    expect(final.validated_json?.documentId).toBe(DOC);
    expect(logs.map((l) => l.action)).toEqual(["extraction_started", "extraction_completed"]);
  });

  it("reuses an earlier extraction of the same file without an AI call or cap check", async () => {
    const { deps, logs, status } = makeDeps({
      findBySha: vi.fn(async () => [{ id: "other-doc", file_sha256: SHA, extracted_json: PO1 }]),
      countAiCallsSince: vi.fn(async () => 999),
    });
    const result = await processDocument(deps, DOC, ACTOR);

    expect(result).toMatchObject({ outcome: "needs_review", reused: true });
    expect(status.value).toBe("needs_review");
    expect(deps.extract).not.toHaveBeenCalled();
    expect(deps.countAiCallsSince).not.toHaveBeenCalled();
    expect(logs.map((l) => l.action)).toEqual(["extraction_started", "extraction_reused", "extraction_completed"]);
    expect(logs[1].details).toEqual({ source_document_id: "other-doc" });
  });

  it("stops before the AI call when the daily cap is reached", async () => {
    const { deps, status, patches, logs } = makeDeps({ countAiCallsSince: vi.fn(async () => 50) });
    const result = await processDocument(deps, DOC, ACTOR);

    expect(result).toEqual({ outcome: "error", error: DAILY_LIMIT_MESSAGE });
    expect(deps.extract).not.toHaveBeenCalled();
    expect(status.value).toBe("error");
    expect(patches.at(-1)).toEqual({ status: "error", error_message: DAILY_LIMIT_MESSAGE });
    expect(logs.at(-1)).toEqual({ action: "extraction_failed", details: { error: DAILY_LIMIT_MESSAGE } });
    // The cap counts from midnight Calgary time.
    expect(deps.countAiCallsSince).toHaveBeenCalledWith(new Date("2026-12-07T07:00:00Z"));
  });

  it("rejects a file without PDF magic bytes", async () => {
    const { deps, status } = makeDeps({ downloadPdf: vi.fn(async () => new TextEncoder().encode("<html>")) });
    expect(await processDocument(deps, DOC, ACTOR)).toEqual({ outcome: "error", error: NOT_PDF_MESSAGE });
    expect(status.value).toBe("error");
    expect(deps.extract).not.toHaveBeenCalled();
  });

  it("errors when the upload is missing from storage", async () => {
    const { deps, status } = makeDeps({
      downloadPdf: vi.fn(async () => {
        throw new Error("Object not found");
      }),
    });
    expect(await processDocument(deps, DOC, ACTOR)).toEqual({ outcome: "error", error: UNREADABLE_FILE_MESSAGE });
    expect(status.value).toBe("error");
  });

  it("errors for a document that isn't a purchase order, but keeps the extraction for reuse", async () => {
    const other = { ...PO1, document_type: "other" as const };
    const { deps, status, patches } = makeDeps({ extract: vi.fn(async () => ({ data: other, model: "m" })) });
    expect(await processDocument(deps, DOC, ACTOR)).toEqual({ outcome: "error", error: NOT_A_PO_MESSAGE });
    expect(status.value).toBe("error");
    expect(patches.some((p) => p.extracted_json === other)).toBe(true);
    expect(deps.loadRefData).not.toHaveBeenCalled();
  });

  it("turns AI errors into readable messages", async () => {
    const { deps, status } = makeDeps({
      extract: vi.fn(async () => {
        throw new FakeExtractionError("timeout");
      }),
    });
    const result = await processDocument(deps, DOC, ACTOR);
    expect(result).toEqual({ outcome: "error", error: "The AI took too long to answer. Retry." });
    expect(status.value).toBe("error");
  });

  it("never leaks raw error text from unexpected failures", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const { deps, status } = makeDeps({
      loadRefData: vi.fn(async () => {
        throw new Error("connection string postgres://secret");
      }),
    });
    const result = await processDocument(deps, DOC, ACTOR);
    expect(result.outcome).toBe("error");
    expect(JSON.stringify(result)).not.toContain("secret");
    expect(status.value).toBe("error");
    spy.mockRestore();
  });

  it("still sets error when logging fails, and still returns error when the status update fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const failingLog = makeDeps({
      log: vi.fn(async () => {
        throw new Error("log down");
      }),
    });
    expect((await processDocument(failingLog.deps, DOC, ACTOR)).outcome).toBe("error");
    expect(failingLog.status.value).toBe("error");

    const failingUpdate = makeDeps({
      update: vi.fn(async () => {
        throw new Error("db down");
      }),
    });
    expect((await processDocument(failingUpdate.deps, DOC, ACTOR)).outcome).toBe("error");
    spy.mockRestore();
  });

  it("does nothing when the document is not in received or error", async () => {
    for (const s of ["extracting", "needs_review", "approved", "rejected"]) {
      const { deps, status, logs } = makeDeps();
      status.value = s;
      expect(await processDocument(deps, DOC, ACTOR)).toEqual({ outcome: "not_processable" });
      expect(status.value).toBe(s);
      expect(logs).toEqual([]);
      expect(deps.extract).not.toHaveBeenCalled();
    }
  });

  it("can retry a document in error", async () => {
    const { deps, status } = makeDeps();
    status.value = "error";
    expect((await processDocument(deps, DOC, ACTOR)).outcome).toBe("needs_review");
    expect(status.value).toBe("needs_review");
  });

  it("every failure path ends in error, never extracting", async () => {
    const boom = async () => {
      throw new Error("boom");
    };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const breakers: Partial<ProcessDeps>[] = [
      { downloadPdf: boom },
      { findBySha: boom },
      { countAiCallsSince: boom },
      { extract: boom },
      { loadRefData: boom },
    ];
    for (const b of breakers) {
      const { deps, status } = makeDeps(b);
      await processDocument(deps, DOC, ACTOR);
      expect(status.value, Object.keys(b)[0]).toBe("error");
    }
    spy.mockRestore();
  });
});
