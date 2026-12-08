import { FileTextIcon, FolderIcon, FolderOpenIcon } from "lucide-react";
import Link from "next/link";
import { Suspense } from "react";

import { Loading, PageShell } from "@/components/systems/page-shell";
import { requirePageUser } from "@/lib/auth/server";
import { formatCalgaryTime } from "@/lib/intake/format";
import { buildFolderTree } from "@/lib/systems/folders";
import { createSupabaseServerClient } from "@/lib/supabase/server";

export const metadata = { title: "Customer folders · Prairieforge Order Intake" };

export default function FoldersPage() {
  return (
    <PageShell
      title="Customer folders"
      description="This stands in for the shared drive where each customer's POs are filed. Approve files the original PDF here."
    >
      <Suspense fallback={<Loading />}>
        <Folders />
      </Suspense>
    </PageShell>
  );
}

async function Folders() {
  await requirePageUser();
  const supabase = await createSupabaseServerClient();
  const [{ data: customers }, { data: files }] = await Promise.all([
    supabase.from("customers").select("customer_id, name, folder").order("name"),
    supabase
      .from("customer_folder_files")
      .select("id, customer_id, file_name, created_at, copied_at, erp_sales_orders(so_number)")
      .order("created_at", { ascending: false })
      .limit(2000),
  ]);

  const tree = buildFolderTree(
    customers ?? [],
    (files ?? []).map((f) => ({
      id: f.id,
      customer_id: f.customer_id,
      file_name: f.file_name,
      created_at: f.created_at,
      copied_at: f.copied_at,
      so_number: f.erp_sales_orders?.so_number ?? null,
    })),
  );
  const fileCount = tree.reduce((n, f) => n + f.files.length, 0);

  return (
    <div className="rounded-lg border p-4 text-sm">
      <div className="flex items-center gap-2 font-medium">
        <FolderOpenIcon className="size-4 text-primary" /> Customers
      </div>
      {fileCount === 0 && (
        <p className="mt-2 ml-6 text-xs text-muted-foreground">
          No PDFs filed yet. Approve a purchase order in the Inbox and its PDF will be filed in the customer&apos;s folder.
        </p>
      )}
      <ul className="mt-2 ml-2 flex flex-col gap-1 border-l pl-4">
        {tree.map((folder) => (
          <li key={folder.customerId} id={folder.customerId} className="scroll-mt-20 rounded-md target:bg-yellow-50">
            <details open={folder.files.length > 0}>
              <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md px-1 py-1 hover:bg-muted [&::-webkit-details-marker]:hidden">
                <FolderIcon className="size-4 text-amber-500" />
                <span>{folder.name}</span>
                <span className="text-xs text-muted-foreground">
                  {folder.files.length === 0 ? "empty" : `${folder.files.length} file${folder.files.length === 1 ? "" : "s"}`}
                </span>
                <Link href={`/crm/${folder.customerId}`} className="ml-auto text-xs text-muted-foreground hover:text-foreground">
                  {folder.customerId}
                </Link>
              </summary>
              {folder.files.length > 0 && (
                <ul className="ml-3 flex flex-col border-l pl-4">
                  {folder.files.map((f) => (
                    <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 py-1">
                      <FileTextIcon className="size-4 text-muted-foreground" />
                      {f.pending ? (
                        <span className="text-muted-foreground">{f.file_name}</span>
                      ) : (
                        <a href={`/api/folders/${f.id}/file`} target="_blank" rel="noreferrer" className="text-primary hover:underline">
                          {f.file_name}
                        </a>
                      )}
                      {f.pending ? (
                        <span className="rounded bg-amber-50 px-1.5 text-xs text-amber-800">Filing pending</span>
                      ) : (
                        <span className="text-xs text-muted-foreground">filed {formatCalgaryTime(f.copied_at!)}</span>
                      )}
                      {f.so_number && (
                        <Link href={`/erp/${f.so_number}`} className="font-mono text-xs text-muted-foreground hover:text-foreground">
                          {f.so_number}
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </details>
          </li>
        ))}
      </ul>
    </div>
  );
}
