import "server-only"
import Medusa from "@medusajs/js-sdk"
import { env } from "./env"

/**
 * Store-scoped Medusa client. Server-side only: the storefront talks to the
 * backend exclusively from server components/actions, so the publishable key
 * and backend URL never need to reach the browser.
 */
export const medusa = new Medusa({
  baseUrl: env.medusaBackendUrl,
  publishableKey: env.medusaPublishableKey,
})
