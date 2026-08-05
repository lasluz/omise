/**
 * Display formatting for amounts. Medusa v2 returns DECIMAL amounts (19.99),
 * not minor units — do not divide by 100.
 */
export function formatAmount(amount: number, currencyCode: string, locale?: string): string {
  // Currency-appropriate default locale: colones read as ₡1 500 (es-CR),
  // not CRC 1,500.00.
  const resolved = locale ?? (currencyCode.toLowerCase() === "crc" ? "es-CR" : "en-US")
  return new Intl.NumberFormat(resolved, {
    style: "currency",
    currency: currencyCode.toUpperCase(),
    ...(currencyCode.toLowerCase() === "crc" ? { maximumFractionDigits: 2, minimumFractionDigits: 0 } : {}),
  }).format(amount)
}
