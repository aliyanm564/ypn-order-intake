/** Validation + enrichment. Pure: safe to import from Client Components. */
export * from "./types";
export { ackKey, FLAG_SEVERITY, flagKey, staleAcknowledgements } from "./flags";
export { approvalBlockers, canApprove } from "./approval";
export { isProvinceCode, NEW_CUSTOMER_EDIT_FIELDS, normalizeReviewCurrent } from "./current";
export { diffFields, type FieldChange } from "./diff";
export { validateOrder, matchCustomer, deepEqual } from "./validate";
export { PROVINCE_TAX } from "./tax";
export { PROVINCE_CODES, type ProvinceCode } from "./text";
export { parseSingleDate } from "./dates";
