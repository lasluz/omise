import "server-only"
import { env } from "./env"

/**
 * Client business rules fetched from the backend (single source of truth:
 * commerce /store/pablo-config). Only relevant for review-first brands; the
 * backend enforces the rules regardless of what the UI shows.
 */
export interface PabloClientConfig {
  minimum_order: number
  minimum_rule: string
  currency: string
  provinces: Record<string, string>
}

export async function getPabloConfig(): Promise<PabloClientConfig | undefined> {
  try {
    const res = await fetch(`${env.medusaBackendUrl}/store/pablo-config`, {
      // /store/* routes require the publishable key even for public config
      headers: { "x-publishable-api-key": env.medusaPublishableKey },
      next: { revalidate: 300 },
    })
    if (!res.ok) return undefined
    return (await res.json()) as PabloClientConfig
  } catch {
    return undefined
  }
}
