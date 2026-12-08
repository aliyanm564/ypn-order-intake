import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";

import { ReviewScreen } from "@/components/review/review-screen";
import { getCurrentUser } from "@/lib/auth/server";
import { UUID } from "@/lib/review/server";

/** The review screen: PDF on the left, editable review panel on the right. */
export default function ReviewPage({ params }: PageProps<"/review/[id]">) {
  return (
    <Suspense fallback={<p className="p-6 text-sm text-muted-foreground">Loading…</p>}>
      <Review params={params} />
    </Suspense>
  );
}

async function Review({ params }: { params: Promise<{ id: string }> }) {
  if (!(await getCurrentUser())) redirect("/login");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  return <ReviewScreen id={id} />;
}
