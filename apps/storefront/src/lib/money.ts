/**
 * Display formatting for amounts. Medusa v2 returns DECIMAL amounts (19.99),
 * not minor units — do not divide by 100.
 */
export function formatAmount(amount: number, currencyCode: string, locale = "en-US"): string {
  return new Intl.NumberFormat(locale, {
    style: "currency",
    currency: currencyCode.toUpperCase(),
  }).format(amount)
}
