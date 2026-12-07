/** Validation + enrichment. Pure: safe to import from Client Components. */
export * from "./types";
export { ackKey, canApprove, FLAG_SEVERITY, flagKey, staleAcknowledgements } from "./flags";
export { diffFields, type FieldChange } from "./diff";
export { validateOrder, matchCustomer } from "./validate";
export { PROVINCE_TAX } from "./tax";
export { parseSingleDate } from "./dates";
