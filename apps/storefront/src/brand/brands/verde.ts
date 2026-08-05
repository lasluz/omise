import { defineStorefront } from "../types"

/**
 * Second brand — exists to prove the white-label seam (spike proof 14): a
 * visually distinct storefront off the SAME commerce backend, selected purely
 * by STOREFRONT_BRAND. Styled as a nod to the produce-distributor use case.
 */
export const verde = defineStorefront({
  id: "verde",
  brand: {
    name: "Verde Fresco",
    tagline: "Del campo a tu mesa",
    colors: {
      primary: "#14532d",
      accent: "#ca8a04",
    },
    font: "sans",
  },
  market: "cr",
  // CRC: fixed in P3 — the spike set usd because no CRC region existed yet
  currency: "crc",
  locales: ["es", "en"],
  features: {
    customerAccounts: false,
    guestCheckout: true,
  },
  checkoutFlow: "review-first",
})
