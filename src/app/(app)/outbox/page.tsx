import Link from "next/link";
import { Suspense } from "react";

import { CapNote, capped, EmailStatusBadge, EmptyState, LIST_CAP, Loading, PageShell } from "@/components/systems/page-shell";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { requirePageUser } from "@/lib/auth/server";
import { formatCalgaryTime } from "@/lib/intake/format";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Sent emails · Prairieforge Order Intake" };

export default function OutboxPage() {
  return (
    <PageShell
      title="Sent emails"
      description="Every confirmation email Approve sends. In demo mode they all go to one test inbox; the customer's address is kept for reference."
    >
      <Suspense fallback={<Loading />}>
        <Outbox />
      </Suspense>
    </PageShell>
  );
}

async function Outbox() {
  await requirePageUser();
  const supabase = await createSupabaseServerClient();
  const { data } = await supabase
    .from("outbox_emails")
    .select("id, created_at, sent_at, status, actual_to, original_to, subject, language")
    .order("created_at", { ascending: false })
    .limit(LIST_CAP + 1);
  const { rows, more } = capped(data);

  if (rows.length === 0) return <EmptyState>No emails yet. Approve a purchase order in the Inbox and its confirmation will appear here.</EmptyState>;
  return (
    <>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Time</TableHead>
            <TableHead>Status</TableHead>
            <TableHead>Recipient</TableHead>
            <TableHead>Subject</TableHead>
            <TableHead>Lang.</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((e) => (
            <TableRow key={e.id}>
              <TableCell className="whitespace-nowrap text-muted-foreground">{formatCalgaryTime(e.sent_at ?? e.created_at)}</TableCell>
              <TableCell>
                <EmailStatusBadge status={e.status} />
              </TableCell>
              <TableCell>
                To: {e.actual_to}
                <span className="block text-xs text-muted-foreground">originally {e.original_to}</span>
              </TableCell>
              <TableCell>
                <Link href={`/outbox/${e.id}`} className="text-primary hover:underline">
                  {e.subject}
                </Link>
              </TableCell>
              <TableCell className="uppercase">{e.language}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {more && <CapNote shown={LIST_CAP} />}
    </>
  );
}
