"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { FlagCounts, StatusBadge } from "@/components/intake/status-badge";
import { UploadCard, type UploadItem } from "@/components/intake/upload-card";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { formatCad, formatCalgaryTime } from "@/lib/intake/format";
import type { InboxRow } from "@/lib/intake/inbox";
import { isInProgress } from "@/lib/intake/status";
import { checkUploadRequest, PDF_MIME } from "@/lib/intake/upload-checks";
import { createSupabaseBrowserClient } from "@/lib/supabase/browser";

const POLL_MS = 2000;

async function postJson(url: string, body?: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const res = await fetch(url, {
    method: "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, data };
}

export function Inbox() {
  const router = useRouter();
  const [rows, setRows] = useState<InboxRow[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [retrying, setRetrying] = useState<Set<string>>(new Set());
  const busyUploads = uploads.some((u) => u.state === "uploading" || u.state === "reading");

  const refresh = useCallback(async () => {
    const res = await fetch("/api/intake", { cache: "no-store" });
    if (res.status === 401) {
      router.replace("/login");
      return;
    }
    if (!res.ok) {
      setLoadError("Could not load the inbox.");
      return;
    }
    const data = (await res.json()) as { rows: InboxRow[] };
    setLoadError(null);
    setRows(data.rows);
  }, [router]);

  useEffect(() => {
    // Initial load; setState happens after the fetch resolves.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  // Poll every 2s while anything is still being received or read.
  const shouldPoll = busyUploads || (rows ?? []).some((r) => isInProgress(r.status));
  const refreshRef = useRef(refresh);
  useEffect(() => {
    refreshRef.current = refresh;
  }, [refresh]);
  useEffect(() => {
    if (!shouldPoll) return;
    const timer = setInterval(() => void refreshRef.current(), POLL_MS);
    return () => clearInterval(timer);
  }, [shouldPoll]);

  const setUpload = (key: string, patch: Partial<UploadItem>) =>
    setUploads((list) => list.map((u) => (u.key === key ? { ...u, ...patch } : u)));

  async function uploadOne(file: File) {
    const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setUploads((list): UploadItem[] => [{ key, filename: file.name, state: "uploading" as const }, ...list].slice(0, 8));

    const check = checkUploadRequest({ filename: file.name, size: file.size, type: file.type });
    if (!check.ok) {
      setUpload(key, { state: "error", error: check.error });
      return;
    }

    const start = await postJson("/api/intake/upload-url", { filename: file.name, size: file.size, type: file.type });
    if (!start.ok) {
      setUpload(key, { state: "error", error: String(start.data.error ?? "Could not start the upload.") });
      return;
    }
    const { id, path, token } = start.data as { id: string; path: string; token: string };
    void refresh();

    const { error: uploadError } = await createSupabaseBrowserClient()
      .storage.from("intake")
      .uploadToSignedUrl(path, token, file, { contentType: PDF_MIME });
    if (uploadError) {
      // Still call process: it can't read the file, so the row ends in "error" right away
      // instead of waiting for the stale-upload timeout.
      setUpload(key, { state: "error", error: "Upload failed. Try again.", documentId: id });
    } else {
      setUpload(key, { state: "reading", documentId: id });
    }

    const processed = await postJson(`/api/intake/${id}/process`);
    if (!uploadError) {
      if (processed.ok) setUpload(key, { state: "done" });
      else setUpload(key, { state: "error", error: String(processed.data.error ?? "Processing failed.") });
    }
    void refresh();
  }

  async function onFiles(files: File[]) {
    // One at a time keeps the AI calls (and the rate limit) predictable.
    for (const file of files) await uploadOne(file);
  }

  async function retry(id: string) {
    setRetrying((s) => new Set(s).add(id));
    setRows((list) => list?.map((r) => (r.id === id ? { ...r, status: "extracting", error_message: null } : r)) ?? null);
    const res = await postJson(`/api/intake/${id}/process`);
    if (!res.ok) toast.error(String(res.data.error ?? "Retry failed."));
    setRetrying((s) => {
      const next = new Set(s);
      next.delete(id);
      return next;
    });
    void refresh();
  }

  return (
    <div className="flex flex-col gap-6">
      <UploadCard uploads={uploads} onFiles={onFiles} />

      <Card>
        <CardHeader>
          <CardTitle>Inbox</CardTitle>
        </CardHeader>
        <CardContent>
          {loadError && <p className="text-sm text-destructive">{loadError}</p>}
          {rows === null && !loadError && <p className="text-sm text-muted-foreground">Loading…</p>}
          {rows !== null && rows.length === 0 && (
            <div className="py-10 text-center text-sm text-muted-foreground">
              No documents yet. Upload a customer purchase order (PDF) above to get started.
            </div>
          )}
          {rows !== null && rows.length > 0 && (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Received</TableHead>
                  <TableHead>File</TableHead>
                  <TableHead>Customer</TableHead>
                  <TableHead>PO number</TableHead>
                  <TableHead className="text-right">Subtotal</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Flags</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow
                    key={r.id}
                    className="cursor-pointer"
                    onClick={() => router.push(`/review/${r.id}`)}
                  >
                    <TableCell className="whitespace-nowrap text-muted-foreground">{formatCalgaryTime(r.received_at)}</TableCell>
                    <TableCell className="max-w-56 truncate" title={r.filename ?? undefined}>
                      {r.filename ?? "-"}
                    </TableCell>
                    <TableCell>
                      {r.customer ? (r.customer_is_new ? <span>New: {r.customer}</span> : r.customer) : "-"}
                    </TableCell>
                    <TableCell>{r.po_number ?? "-"}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatCad(r.subtotal)}</TableCell>
                    <TableCell>
                      <div className="flex flex-col items-start gap-1">
                        <StatusBadge status={r.status} />
                        {r.so_number && (
                          <Link
                            href={`/erp/${r.so_number}`}
                            onClick={(e) => e.stopPropagation()}
                            className="font-mono text-xs text-green-800 hover:underline"
                          >
                            {r.so_number}
                          </Link>
                        )}
                        {r.status === "error" && (
                          <div className="flex items-center gap-2">
                            {r.error_message && (
                              <span className="max-w-64 text-xs text-red-700">{r.error_message}</span>
                            )}
                            <Button
                              size="xs"
                              variant="outline"
                              disabled={retrying.has(r.id)}
                              onClick={(e) => {
                                e.stopPropagation();
                                void retry(r.id);
                              }}
                            >
                              Retry
                            </Button>
                          </div>
                        )}
                      </div>
                    </TableCell>
                    <TableCell>
                      <FlagCounts blocking={r.blocking} needsAck={r.needs_ack} />
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
