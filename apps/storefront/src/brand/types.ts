/**
 * White-label storefront configuration. One storefront build renders any
 * brand: everything client-specific enters through this typed config, never
 * through edits to components. Markets are per-country packs (`us`, `cr`, …)
 * — never a blanket "latam" (payment/compliance behavior is country-specific).
 */

export type MarketId = "us" | "cr"

export interface StorefrontConfig {
  /** Machine id — must match the STOREFRONT_BRAND env value. */
  id: string
  brand: {
    name: string
    tagline: string
    /** Hex colors injected as CSS variables; Tailwind maps them to utilities. */
    colors: {
      primary: string
      accent: string
    }
    /** Typography preset — deliberately a closed set for the spike. */
    font: "sans" | "serif"
  }
  market: MarketId
  /** ISO currency the brand sells in; used to resolve the Medusa region. */
  currency: string
  locales: readonly string[]
  features: {
    customerAccounts: boolean
    guestCheckout: boolean
  }
  /**
   * "standard": address → shipping → pay-now (boutique reference).
   * "review-first": single-screen guest checkout that submits an order for
   * the merchant's review; payment is arranged AFTER approval (Pablo flow,
   * ADR-0003 option B).
   */
  checkoutFlow: "standard" | "review-first"
}

export function defineStorefront(config: StorefrontConfig): StorefrontConfig {
  return config
}
