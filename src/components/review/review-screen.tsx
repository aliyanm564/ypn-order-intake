"use client";

import { ArrowLeftIcon, Loader2Icon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { StatusBadge } from "@/components/intake/status-badge";
import { Button } from "@/components/ui/button";
import type { PurchaseOrderExtraction } from "@/lib/extraction/schema";
import { formatCalgaryTime } from "@/lib/intake/format";
import { isInProgress } from "@/lib/intake/status";
import {
  flaggedFields,
  type HeaderField,
  type LinePatch,
  removedLineNumbers,
  removeLine,
  restoreLine,
  setCustomerOverride,
  setHeaderField,
  setLine,
  setNewCustomerField,
  setTaxProvince,
} from "@/lib/review/editing";
import type { ApprovalReceipt } from "@/lib/approve/receipt";
import { buildConfirmationEmail, type EmailDraft } from "@/lib/review/email";
import {
  approvalBlockers,
  deepEqual,
  type NewCustomerEdits,
  type RefData,
  type ReviewCurrent,
  type ReviewLine,
  type ValidatedOrder,
  validateOrder,
} from "@/lib/validation";

import { ActionBar, type SaveState } from "./action-bar";
import { CustomerCard } from "./customer-card";
import { EmailPreview } from "./email-preview";
import { FlagsPanel } from "./flags-panel";
import { HeaderFields } from "./header-fields";
import { LinesTable } from "./lines-table";
import { ApproveDialog } from "./approve-dialog";
import { ReceiptCard } from "./receipt-card";
import { RejectDialog } from "./reject-dialog";
import { Totals } from "./totals";

const AUTOSAVE_MS = 1500;
const POLL_MS = 2000;

type ReviewDocumentView = {
  id: string;
  status: string;
  filename: string | null;
  receivedAt: string;
  errorMessage: string | null;
  rejectReason: string | null;
  rejectedAt: string | null;
  approvedAt: string | null;
  hasPdf: boolean;
  extracted: PurchaseOrderExtraction | null;
  current: ReviewCurrent | null;
  acknowledgedKeys: string[];
  emailDraft: EmailDraft | null;
};

type Loaded = {
  document: ReviewDocumentView;
  validated: ValidatedOrder | null;
  refData: RefData;
  demoRedirectTo: string;
  receipt: ApprovalReceipt | null;
};

type Snapshot = { current: ReviewCurrent | null; acks: string[]; emailDraft: EmailDraft | null; version: number };

export function ReviewScreen({ id }: { id: string }) {
  const router = useRouter();
  const [data, setData] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Editable state. `version` goes up on every edit and drives autosave.
  const [current, setCurrent] = useState<ReviewCurrent | null>(null);
  const [acks, setAcks] = useState<string[]>([]);
  const [emailDraft, setEmailDraft] = useState<EmailDraft | null>(null);
  const [version, setVersion] = useState(0);
  const [removedCache, setRemovedCache] = useState<Record<number, ReviewLine>>({});
  /** The server's result for a given current record; wins over the browser's while current is unchanged. */
  const [server, setServer] = useState<{ forCurrent: ReviewCurrent; validated: ValidatedOrder } | null>(null);

  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [approveOpen, setApproveOpen] = useState(false);
  const [approving, setApproving] = useState(false);
  const [completing, setCompleting] = useState(false);

  // Autosave bookkeeping (declared before load(), which resets it).
  const latest = useRef<Snapshot>({ current: null, acks: [], emailDraft: null, version: 0 });
  const inFlight = useRef(false);
  const again = useRef(false);
  const savedVersion = useRef(0);

  // ---------------------------------------------------------------- loading
  const load = useCallback(async () => {
    const res = await fetch(`/api/intake/${id}`, { cache: "no-store" });
    if (res.status === 401) return router.replace(`/login?next=/review/${id}`);
    if (!res.ok) {
      setLoadError(res.status === 404 ? "This document doesn't exist." : "Could not load the document.");
      return;
    }
    const loaded = (await res.json()) as Loaded;
    const doc = loaded.document;
    const cur = doc.current ?? doc.extracted;
    setData(loaded);
    setCurrent(cur);
    setAcks(doc.acknowledgedKeys);
    setEmailDraft(doc.emailDraft);
    setVersion(0);
    savedVersion.current = 0;
    latest.current = { current: cur, acks: doc.acknowledgedKeys, emailDraft: doc.emailDraft, version: 0 };
    setRemovedCache({});
    setServer(cur && loaded.validated ? { forCurrent: cur, validated: loaded.validated } : null);
    setSaveState("idle");
  }, [id, router]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch; state is set after it resolves
    void load();
  }, [load]);

  // Still being read by the AI: check again shortly.
  const status = data?.document.status;
  useEffect(() => {
    if (!status || !isInProgress(status)) return;
    const t = setTimeout(() => void load(), POLL_MS);
    return () => clearTimeout(t);
  }, [status, load, data]);

  // ---------------------------------------------------------------- validation (live)
  const extracted = data?.document.extracted ?? null;
  const editable = status === "needs_review" && extracted !== null;

  const localValidated = useMemo(
    () =>
      editable && current && extracted && data
        ? validateOrder({ extracted, current, refData: data.refData, documentId: id })
        : null,
    [editable, current, extracted, data, id],
  );
  const validated: ValidatedOrder | null =
    !editable
      ? (data?.validated ?? null)
      : server && current && deepEqual(server.forCurrent, current)
        ? server.validated
        : localValidated;

  const acknowledged = useMemo(() => new Set(acks), [acks]);
  const blockers = useMemo(() => (validated ? approvalBlockers(validated, acks) : []), [validated, acks]);
  const flagged = useMemo(() => flaggedFields(validated?.flags ?? []), [validated]);
  const generatedEmail = useMemo(() => (validated ? buildConfirmationEmail(validated) : null), [validated]);

  // ---------------------------------------------------------------- editing
  const edit = (fn: (c: ReviewCurrent) => ReviewCurrent) => {
    setCurrent((c) => (c ? fn(c) : c));
    setVersion((v) => v + 1);
  };
  const onHeader = (field: HeaderField, value: string | null) => edit((c) => setHeaderField(c, field, value));
  const onLine = (line: number, patch: LinePatch) => edit((c) => setLine(c, line, patch));
  const onRemove = (line: number) => {
    const removed = current?.lines.find((l) => l.line === line);
    if (removed) setRemovedCache((m) => ({ ...m, [line]: removed }));
    edit((c) => removeLine(c, line));
  };
  const onRestore = (line: ReviewLine) => edit((c) => restoreLine(c, line));
  const onOverride = (value: string) =>
    edit((c) => setCustomerOverride(c, value === "" ? null : value === "new" ? { kind: "new" } : { kind: "existing", customer_id: value }));
  const onNewField = (field: keyof NewCustomerEdits, value: string | null) => edit((c) => setNewCustomerField(c, field, value));
  const onProvince = (p: string | null) => edit((c) => setTaxProvince(c, p));
  const onToggleAck = (key: string, checked: boolean) => {
    setAcks((a) => (checked ? [...new Set([...a, key])] : a.filter((k) => k !== key)));
    setVersion((v) => v + 1);
  };
  const onEmail = (draft: EmailDraft | null) => {
    setEmailDraft(draft);
    setVersion((v) => v + 1);
  };

  // ---------------------------------------------------------------- autosave
  useEffect(() => {
    latest.current = { current, acks, emailDraft, version };
  }, [current, acks, emailDraft, version]);

  /** Sends the latest snapshot of the edits. */
  const saveOnce = useCallback(async (): Promise<void> => {
    const snap = latest.current;
    if (!snap.current || snap.version === savedVersion.current) return;
    setSaveState("saving");
    try {
      const res = await fetch(`/api/intake/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current: snap.current, acknowledgedKeys: snap.acks, emailDraft: snap.emailDraft }),
      });
      const body = (await res.json().catch(() => ({}))) as {
        error?: string;
        validated?: ValidatedOrder;
        acknowledgedKeys?: string[];
      };
      if (res.ok && body.validated) {
        savedVersion.current = snap.version;
        setServer({ forCurrent: snap.current, validated: body.validated });
        // The server drops stale acknowledgements; adopt its list unless the operator changed something since.
        if (latest.current.version === snap.version && body.acknowledgedKeys) setAcks(body.acknowledgedKeys);
        setSaveState("saved");
        setSaveError(null);
      } else if (res.status === 409) {
        setSaveState("error");
        setSaveError(body.error ?? "This document can no longer be edited.");
        toast.error(body.error ?? "This document can no longer be edited.");
        void load();
      } else {
        setSaveState("error");
        setSaveError(body.error ?? "Not saved. Retrying on the next edit.");
      }
    } catch {
      setSaveState("error");
      setSaveError("Not saved: connection problem.");
    }
  }, [id, load]);

  /** One save at a time; edits made during a save are sent right after it. */
  const save = useCallback(async () => {
    if (inFlight.current) {
      again.current = true;
      return;
    }
    inFlight.current = true;
    try {
      do {
        again.current = false;
        await saveOnce();
      } while (again.current);
    } finally {
      inFlight.current = false;
    }
  }, [saveOnce]);

  useEffect(() => {
    if (version === 0 || !editable) return;
    const t = setTimeout(() => void save(), AUTOSAVE_MS);
    return () => clearTimeout(t);
  }, [version, editable, save]);

  // Warn before leaving with unsaved edits.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (latest.current.version !== savedVersion.current && editable) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [editable]);

  // ---------------------------------------------------------------- actions
  async function reject(reason: string): Promise<string | null> {
    const res = await fetch(`/api/intake/${id}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) return body.error ?? "Could not reject.";
    toast.success("Document rejected.");
    void load();
    return null;
  }

  /** Saves any pending edits first, so the server approves exactly what is on screen. */
  async function approve() {
    if (approving) return;
    setApproving(true);
    try {
      await save();
      if (latest.current.version !== savedVersion.current) {
        toast.error("Your latest edits aren't saved yet. Try again in a moment.");
        return;
      }
      const res = await fetch(`/api/intake/${id}/approve`, { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as { error?: string; blockers?: string[]; receipt?: ApprovalReceipt };
      if (res.ok) {
        toast.success(`Approved as ${body.receipt?.soNumber ?? "a sales order"}.`);
        setApproveOpen(false);
      } else if (res.status === 409) {
        setApproveOpen(false);
        toast.error(body.error ?? "Can't approve yet.", {
          description: body.blockers?.length ? body.blockers.join(" · ") : undefined,
          duration: 10_000,
        });
      } else {
        toast.error(body.error ?? "Approve failed. Nothing was written; try again.");
      }
      await load();
    } finally {
      setApproving(false);
    }
  }

  async function completeApproval() {
    setCompleting(true);
    const res = await fetch(`/api/intake/${id}/complete-approval`, { method: "POST" });
    const body = (await res.json().catch(() => ({}))) as { error?: string; receipt?: ApprovalReceipt };
    setCompleting(false);
    if (res.ok && body.receipt) {
      setData((d) => (d ? { ...d, receipt: body.receipt! } : d));
      if (body.receipt.pending) toast.error("Some steps still failed. See the receipt.");
      else toast.success("All steps done.");
    } else toast.error(body.error ?? "Retry failed.");
  }

  async function retry() {
    setRetrying(true);
    const res = await fetch(`/api/intake/${id}/process`, { method: "POST" });
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    setRetrying(false);
    if (!res.ok) toast.error(body.error ?? "Retry failed.");
    void load();
  }

  // ---------------------------------------------------------------- render
  if (loadError) {
    return (
      <div className="mx-auto max-w-6xl px-4 py-10 text-sm">
        <p className="text-destructive">{loadError}</p>
        <Link href="/" className="text-primary underline-offset-4 hover:underline">
          Back to inbox
        </Link>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">
        <Loader2Icon className="mr-2 size-4 animate-spin" /> Loading…
      </div>
    );
  }

  const doc = data.document;
  const readOnly = !editable;
  const removed = extracted && current ? removedLineNumbers(extracted, current).map((n) => removedCache[n] ?? extracted.lines.find((l) => l.line === n)!) : [];

  return (
    <div className="flex h-[calc(100dvh-3.5rem-1px)] min-h-0">
      {/* PDF: native viewer, its own scroll */}
      <div className="w-[45%] shrink-0 border-r bg-muted/40">
        {doc.hasPdf ? (
          <iframe src={`/api/intake/${id}/pdf`} title={`PDF: ${doc.filename ?? "document"}`} className="h-full w-full" />
        ) : (
          <p className="p-6 text-sm text-muted-foreground">No PDF for this document.</p>
        )}
      </div>

      {/* Review panel: its own scroll, sticky action bar */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex-1 overflow-y-auto">
          <div className="flex flex-col gap-5 px-6 py-5">
            <div className="flex flex-col gap-1">
              <Link href="/" className="flex w-fit items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
                <ArrowLeftIcon className="size-3" /> Inbox
              </Link>
              <div className="flex items-center gap-3">
                <h1 className="truncate text-lg font-semibold" title={doc.filename ?? undefined}>
                  {doc.filename ?? "Document"}
                </h1>
                <StatusBadge status={doc.status} />
              </div>
              <p className="text-xs text-muted-foreground">
                Received {formatCalgaryTime(doc.receivedAt)} (Calgary time) ·{" "}
                <Link href={`/activity?doc=${id}`} className="text-primary hover:underline">
                  Audit trail
                </Link>
              </p>
            </div>

            {doc.status === "rejected" && (
              <div className="rounded-lg border bg-muted/50 px-3 py-2 text-sm">
                <span className="font-medium">Rejected</span>
                {doc.rejectedAt && <> on {formatCalgaryTime(doc.rejectedAt)}</>}: {doc.rejectReason}
              </div>
            )}
            {doc.status === "approved" &&
              (data.receipt ? (
                <ReceiptCard receipt={data.receipt} retrying={completing} onRetry={completeApproval} />
              ) : (
                <div className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">
                  Approved{doc.approvedAt && <> on {formatCalgaryTime(doc.approvedAt)}</>}. Read only.
                </div>
              ))}
            {isInProgress(doc.status) && (
              <div className="flex items-center gap-2 rounded-lg border bg-blue-50 px-3 py-2 text-sm text-blue-800">
                <Loader2Icon className="size-4 animate-spin" /> Still being read by the AI…
              </div>
            )}
            {doc.status === "error" && (
              <div className="flex flex-col gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm">
                <p className="text-red-800">{doc.errorMessage ?? "Processing failed."}</p>
                <div className="flex gap-2">
                  <Button size="sm" onClick={retry} disabled={retrying}>
                    {retrying ? "Retrying…" : "Retry"}
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => setRejectOpen(true)}>
                    Reject
                  </Button>
                </div>
              </div>
            )}

            {validated && extracted && current && generatedEmail && (
              <>
                <FlagsPanel flags={validated.flags} acknowledged={acknowledged} readOnly={readOnly} onToggle={onToggleAck} />
                <CustomerCard
                  validated={validated}
                  current={current}
                  customers={data.refData.customers}
                  flagged={flagged.has("customer")}
                  readOnly={readOnly}
                  onOverride={onOverride}
                  onNewField={onNewField}
                />
                <HeaderFields validated={validated} extracted={extracted} flagged={flagged} readOnly={readOnly} onChange={onHeader} />
                <LinesTable
                  lines={validated.lines}
                  currentLines={current.lines}
                  removed={readOnly ? [] : removed}
                  flagged={flagged}
                  readOnly={readOnly}
                  onChange={onLine}
                  onRemove={onRemove}
                  onRestore={onRestore}
                />
                <Totals
                  totals={validated.totals}
                  taxProvinceOverride={current.tax_province ?? null}
                  canPickProvince={validated.customer.kind === "new"}
                  subtotalFlagged={flagged.has("subtotal")}
                  readOnly={readOnly}
                  onProvince={onProvince}
                />
                <EmailPreview
                  generated={generatedEmail}
                  draft={emailDraft}
                  redirectTo={data.demoRedirectTo}
                  readOnly={readOnly}
                  onChange={onEmail}
                />
              </>
            )}
          </div>
        </div>

        {editable && validated && (
          <ActionBar
            blockers={blockers}
            saveState={saveState}
            saveError={saveError}
            approving={approving}
            onApprove={() => setApproveOpen(true)}
            onReject={() => setRejectOpen(true)}
          />
        )}
      </div>

      <RejectDialog open={rejectOpen} onOpenChange={setRejectOpen} onReject={reject} />
      {editable && validated && (
        <ApproveDialog
          open={approveOpen}
          onOpenChange={setApproveOpen}
          validated={validated}
          redirectTo={data.demoRedirectTo}
          approving={approving}
          onConfirm={approve}
        />
      )}
    </div>
  );
}
