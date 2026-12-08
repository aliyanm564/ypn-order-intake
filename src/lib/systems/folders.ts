/** Builds the Customers -> folder -> files tree for the folders page. Pure. */

export type FolderCustomer = { customer_id: string; name: string; folder: string };
export type FolderFile = {
  id: string;
  customer_id: string;
  file_name: string;
  created_at: string;
  copied_at: string | null;
  so_number: string | null;
};

export type FolderNode = {
  customerId: string;
  customerName: string;
  /** "Bowridge Energy Services" (the part after /Customers/). */
  name: string;
  path: string;
  files: (FolderFile & { pending: boolean })[];
};

export function buildFolderTree(customers: FolderCustomer[], files: FolderFile[]): FolderNode[] {
  const byCustomer = new Map<string, FolderFile[]>();
  for (const f of files) byCustomer.set(f.customer_id, [...(byCustomer.get(f.customer_id) ?? []), f]);

  return customers
    .map((c) => ({
      customerId: c.customer_id,
      customerName: c.name,
      name: c.folder.replace(/^\/Customers\/?/, "") || c.name,
      path: c.folder,
      files: (byCustomer.get(c.customer_id) ?? [])
        .map((f) => ({ ...f, pending: f.copied_at === null }))
        .sort((a, b) => b.created_at.localeCompare(a.created_at) || a.file_name.localeCompare(b.file_name)),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}
