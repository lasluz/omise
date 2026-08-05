import { defineStorefront } from "../types"

/** Reference brand: the boutique/jewelry-style demo store. */
export const omiseDemo = defineStorefront({
  id: "omise-demo",
  brand: {
    name: "Omise Atelier",
    tagline: "Considered objects, made to last",
    colors: {
      primary: "#1c1917",
      accent: "#b45309",
    },
    font: "serif",
  },
  market: "us",
  currency: "usd",
  locales: ["en", "es"],
  features: {
    customerAccounts: true,
    guestCheckout: true,
  },
  checkoutFlow: "standard",
})
