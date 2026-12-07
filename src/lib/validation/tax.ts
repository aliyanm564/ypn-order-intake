/**
 * Sales tax by province, for NEW customers (matched customers use the rate on
 * their record). Simplified for the demo: no exemptions. Source: CLAUDE.md,
 * Decisions > New customers.
 */
import type { ProvinceCode } from "./text";

export const PROVINCE_TAX: Record<ProvinceCode, { rate: number; label: string }> = {
  AB: { rate: 0.05, label: "GST 5%" },
  YT: { rate: 0.05, label: "GST 5%" },
  NT: { rate: 0.05, label: "GST 5%" },
  NU: { rate: 0.05, label: "GST 5%" },
  BC: { rate: 0.12, label: "GST 5% + PST 7%" },
  SK: { rate: 0.11, label: "GST 5% + PST 6%" },
  MB: { rate: 0.12, label: "GST 5% + RST 7%" },
  ON: { rate: 0.13, label: "HST 13%" },
  QC: { rate: 0.14975, label: "GST 5% + QST 9.975%" },
  NS: { rate: 0.14, label: "HST 14%" }, // dropped from 15% on 2025-04-01
  NB: { rate: 0.15, label: "HST 15%" },
  NL: { rate: 0.15, label: "HST 15%" },
  PE: { rate: 0.15, label: "HST 15%" },
};
