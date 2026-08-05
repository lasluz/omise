/**
 * Pablo (produce CR) — business configuration, CENTRALIZED on purpose: the
 * brief forbids scattering these rules/values across components. Everything
 * here is client-confirmed unless marked provisional.
 */

export const PABLO_CONFIG = {
  /** Confirmed 2026-08-04. */
  MINIMUM_ORDER_CRC: 20_000,
  /**
   * PROVISIONAL ASSUMPTION (flagged in docs and tests): the minimum applies
   * to the product subtotal BEFORE tax. Pending client confirmation —
   * flipping to POST_TAX means changing this constant and its one usage.
   */
  MINIMUM_RULE: "PRE_TAX_SUBTOTAL" as const,
  CURRENCY: "crc",
} as const

/**
 * Delivery coverage confirmed 2026-08-04: exactly these four provinces.
 * Stored NORMALIZED as ISO 3166-2:CR codes (analytics-friendly); display
 * names are the UI's concern.
 */
export const PABLO_PROVINCES: Record<string, string> = {
  "CR-SJ": "San José",
  "CR-A": "Alajuela",
  "CR-C": "Cartago",
  "CR-H": "Heredia",
}

export function isAllowedProvince(code: unknown): code is keyof typeof PABLO_PROVINCES {
  return typeof code === "string" && code in PABLO_PROVINCES
}

/** Operational order flow (ADR-0003). */
export const OPERATIONAL_STATUSES = [
  "PENDING_REVIEW",
  "APPROVED",
  "REJECTED",
  "PREPARING",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
] as const
export type OperationalStatus = (typeof OPERATIONAL_STATUSES)[number]

/** Valid transitions; anything else is rejected server-side. */
export const VALID_TRANSITIONS: Record<OperationalStatus, OperationalStatus[]> = {
  PENDING_REVIEW: ["APPROVED", "REJECTED"],
  APPROVED: ["PREPARING", "CANCELLED"],
  PREPARING: ["OUT_FOR_DELIVERY", "CANCELLED"],
  OUT_FOR_DELIVERY: ["DELIVERED"],
  REJECTED: [],
  DELIVERED: [],
  CANCELLED: [],
}

/** Transitions that REQUIRE a reason. */
export const REASON_REQUIRED: ReadonlySet<OperationalStatus> = new Set([
  "REJECTED",
  "CANCELLED",
])

export type PabloPaymentState =
  | "NOT_STARTED"
  | "PAYMENT_PENDING"
  | "PAID"
  | "FAILED"
  | "REFUND_PENDING"
  | "REFUNDED"
