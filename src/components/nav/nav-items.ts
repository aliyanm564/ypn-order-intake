/** Top-bar destinations, in order. */
export const NAV_ITEMS = [
  { href: "/", label: "Inbox" },
  { href: "/erp", label: "Sales orders (ERP)" },
  { href: "/crm", label: "Customers (CRM)" },
  { href: "/folders", label: "Customer folders" },
  { href: "/order-log", label: "Order log" },
  { href: "/outbox", label: "Sent emails" },
  { href: "/activity", label: "Audit trail" },
] as const;

/** The Inbox also owns /review/*; other items own their sub-pages. */
export function isActive(href: string, pathname: string): boolean {
  if (href === "/") return pathname === "/" || pathname.startsWith("/review/");
  return pathname === href || pathname.startsWith(`${href}/`);
}
