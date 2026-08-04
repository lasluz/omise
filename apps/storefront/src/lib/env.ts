/**
 * Server-side env access, validated at first use. Throws with an actionable
 * message instead of letting a missing var surface later as a cryptic fetch
 * failure — config errors must fail loud, never default silently.
 */

function required(name: string): string {
  const value = process.env[name]
  if (!value) {
    throw new Error(
      `${name} is not set. Copy apps/storefront/.env.example to .env.local and fill it in.`,
    )
  }
  return value
}

export const env = {
  get medusaBackendUrl(): string {
    return required("MEDUSA_BACKEND_URL")
  },
  get medusaPublishableKey(): string {
    return required("MEDUSA_PUBLISHABLE_KEY")
  },
}
