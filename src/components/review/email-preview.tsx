"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ConfirmationEmail, EmailDraft } from "@/lib/review/email";
import { cn } from "@/lib/utils";

import { controlClass } from "./field";

type Props = {
  generated: ConfirmationEmail;
  draft: EmailDraft | null;
  redirectTo: string;
  readOnly: boolean;
  onChange: (draft: EmailDraft | null) => void;
};

export function EmailPreview({ generated, draft, redirectTo, readOnly, onChange }: Props) {
  const subject = draft?.subject ?? generated.subject;
  const body = draft?.body ?? generated.body;
  return (
    <section className="rounded-lg border p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold">
          Confirmation email <span className="font-normal text-muted-foreground">({generated.language === "fr" ? "French" : "English"})</span>
        </h2>
        {draft && !readOnly && (
          <Button size="xs" variant="ghost" onClick={() => onChange(null)}>
            Reset to generated
          </Button>
        )}
      </div>
      <p className="mb-3 rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
        Will be sent to <span className="font-medium text-foreground">{redirectTo}</span> (demo mode), originally{" "}
        <span className="font-medium text-foreground">{generated.originalTo ?? "no buyer email"}</span>.
      </p>
      <div className="flex flex-col gap-2">
        <Input
          aria-label="Email subject"
          value={subject}
          readOnly={readOnly}
          className="read-only:bg-muted/40"
          onChange={(e) => onChange({ subject: e.target.value, body })}
        />
        <textarea
          aria-label="Email body"
          rows={14}
          value={body}
          readOnly={readOnly}
          onChange={(e) => onChange({ subject, body: e.target.value })}
          className={cn(controlClass, "resize-y py-2 font-mono text-xs leading-relaxed")}
        />
        {draft && (
          <p className="text-xs text-amber-700">
            Edited by hand: it no longer updates when the order changes. Reset it to pick up changes.
          </p>
        )}
      </div>
    </section>
  );
}
