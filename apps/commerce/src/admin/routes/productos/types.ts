import type {
  ProduceCategory,
  TaxBracket,
  UnitOfSale,
} from "../../../utils/cabys-catalog"

/** Mirrors `utils/produce-catalog-rows.ts`. Money is integer céntimos. */

export const PRICE_TIERS = ["HOUSEHOLD", "REGULAR", "SPECIAL"] as const
export type PriceTier = (typeof PRICE_TIERS)[number]

/** Column headers, in the owner's own words for the three customer groups. */
export const TIER_LABELS: Record<PriceTier, string> = {
  HOUSEHOLD: "Casas",
  REGULAR: "Clientes",
  SPECIAL: "Crédito",
}

export const TIER_HINTS: Record<PriceTier, string> = {
  HOUSEHOLD: "El precio que ve el público en la tienda en línea.",
  REGULAR: "Clientes normales, compren mucho o poco.",
  SPECIAL: "Clientes con crédito y código de cliente, que pagan a fin de mes.",
}

export type PublishBlocker = "sin_precio" | "sin_unidad" | "sin_cabys"

export const BLOCKER_LABELS: Record<PublishBlocker, string> = {
  sin_precio: "falta el precio de casas",
  sin_unidad: "falta la unidad de venta",
  sin_cabys: "falta el código CABYS",
}

export type TierPrices = Record<PriceTier, number | null>

export interface Row {
  product_id: string
  variant_id: string
  title: string
  handle: string
  variant_title: string
  sku: string | null
  category: ProduceCategory | null
  category_label: string
  unit_of_sale: UnitOfSale | null
  unit_label: string | null
  needs_unit_review: boolean
  prices: TierPrices
  cabys_code: string | null
  cabys_name: string | null
  tax_bracket: TaxBracket | null
  tax_rate: number
  is_available: boolean
  is_archived: boolean
  status: string
  blockers: PublishBlocker[]
  missing_tiers: PriceTier[]
}

export interface Counts {
  /** Presentations = table rows. */
  total: number
  /** Distinct products behind them — Papa and Tomate have two rows each. */
  products: number
  published: number
  incomplete: number
  without_price: number
  without_unit: number
  without_cabys: number
  missing_tier_price: number
  archived: number
}

export interface CatalogPayload {
  rows: Row[]
  counts: Counts
}

/** Uncommitted edits for one presentation, keyed by variant id. */
export interface Draft {
  prices?: Partial<Record<PriceTier, number>>
  unit_of_sale?: UnitOfSale
}

export type StatusFilter =
  | "todos"
  | "completos"
  | "sin_precio"
  | "sin_unidad"
  | "archivados"

export const STATUS_FILTER_LABELS: Record<StatusFilter, string> = {
  todos: "Todos",
  completos: "Completos",
  sin_precio: "Sin precio",
  sin_unidad: "Sin unidad",
  archivados: "Archivados",
}
