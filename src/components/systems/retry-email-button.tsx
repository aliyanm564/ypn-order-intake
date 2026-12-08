"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";

/** Re-runs the unfinished post-approval steps for the document (the existing complete-approval route). */
export function RetryEmailButton({ documentId }: { documentId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function retry() {
    setPending(true);
    const res = await fetch(`/api/intake/${documentId}/complete-approval`, { method: "POST" });
    const body = (await res.json().catch(() => ({}))) as { error?: string; receipt?: { systems: { email: { ok: boolean; error?: string | null } } } };
    setPending(false);
    if (!res.ok) toast.error(body.error ?? "Retry failed.");
    else if (body.receipt?.systems.email.ok) toast.success("Email sent.");
    else toast.error(body.receipt?.systems.email.error ?? "Still failing.");
    router.refresh();
  }

  return (
    <Button onClick={retry} disabled={pending}>
      {pending ? "Retrying…" : "Retry sending"}
    </Button>
  );
}
