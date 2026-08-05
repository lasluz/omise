/**
 * P2C visual smoke test for the "Precios" admin screen (Pablo workstream).
 * Drives a real headless Chromium against the local dev server and saves
 * screenshot evidence. Not part of the jest suite — run on demand:
 *
 *   node scripts/e2e-precios-smoke.mjs [evidence-dir]
 *
 * Requires: dev server on :9000, seeded Pablo catalog, local admin user
 * (see README — credentials are LOCAL-ONLY).
 */
import { chromium } from "playwright"
import { mkdirSync } from "node:fs"
import path from "node:path"

const BASE = process.env.MEDUSA_URL ?? "http://localhost:9000"
// Fail loud: no credential defaults in versioned code. Use your LOCAL admin:
//   ADMIN_EMAIL=... ADMIN_PASSWORD=... node scripts/e2e-precios-smoke.mjs
const EMAIL = process.env.ADMIN_EMAIL
const PASSWORD = process.env.ADMIN_PASSWORD
if (!EMAIL || !PASSWORD) {
  console.error("Set ADMIN_EMAIL and ADMIN_PASSWORD (local dev admin) to run this smoke test.")
  process.exit(1)
}
const EVIDENCE = process.argv[2] ?? "./e2e-evidence"

mkdirSync(EVIDENCE, { recursive: true })
const shot = (page, name) =>
  page.screenshot({ path: path.join(EVIDENCE, `${name}.png`), fullPage: true })

const results = []
const check = async (name, fn) => {
  try {
    await fn()
    results.push([name, "PASS"])
    console.log(`CHECK ${name}: PASS`)
  } catch (e) {
    results.push([name, `FAIL: ${e.message?.slice(0, 120)}`])
    console.log(`CHECK ${name}: FAIL — ${e.message?.slice(0, 200)}`)
  }
}

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()

// --- login -------------------------------------------------------------
await page.goto(`${BASE}/app`)
await page.waitForLoadState("networkidle")
await shot(page, "01-login")
await page.fill('input[name="email"]', EMAIL)
await page.fill('input[name="password"]', PASSWORD)
await page.keyboard.press("Enter")

await check("login lands on admin", async () => {
  await page.waitForURL((u) => !u.toString().includes("login"), { timeout: 15_000 })
})
await shot(page, "02-dashboard")

// --- navigation ----------------------------------------------------------
await check("sidebar shows Precios", async () => {
  await page.getByRole("link", { name: "Precios" }).waitFor({ timeout: 10_000 })
})
await page.getByRole("link", { name: "Precios" }).click()
await page.waitForLoadState("networkidle")
await shot(page, "03-precios-grid")

await check("grid shows product/presentation/three CRC prices", async () => {
  const row = page.locator("tr", { hasText: "Tomate" }).filter({ hasText: "Kilogramo" })
  await row.waitFor({ timeout: 10_000 })
  const text = await row.innerText()
  for (const expected of ["Tomate", "Kilogramo", "TOMATE-KG", "₡"]) {
    if (!text.includes(expected)) throw new Error(`row missing "${expected}": ${text}`)
  }
})
await check("no USD/EUR anywhere on the grid", async () => {
  const body = await page.locator("table").innerText()
  if (/USD|EUR|\$|€/.test(body)) throw new Error("foreign currency visible on grid")
})

// --- search ----------------------------------------------------------------
const searchBox = page.getByPlaceholder(/Buscar/)
const rowCount = () => page.locator("tbody tr").count()
const searchCase = async (term, expectSome) => {
  await searchBox.fill(term)
  await page.waitForTimeout(300)
  const n = await rowCount()
  if (expectSome && n === 0) throw new Error(`"${term}" → 0 rows`)
  if (!expectSome && n !== 0) throw new Error(`"${term}" → ${n} rows, expected 0`)
}
await check("search exact/fragment/case/SKU/accents/empty", async () => {
  await searchCase("Tomate", true)
  await searchCase("tomate", true)
  await searchCase("toma", true)
  await searchCase("CULANTRO", true)
  await searchCase("TOMATE-KG", true)
  await searchCase("bandéja", true) // accent-insensitive vs "Bandeja 2 kg"
  await searchCase("zzz-no-existe", false)
})
await searchBox.fill("")
await page.waitForTimeout(300)
await shot(page, "04-search-cleared")

// --- edit drawer -------------------------------------------------------------
const tomateRow = page.locator("tr", { hasText: "TOMATE-KG" })
await tomateRow.getByRole("button", { name: "Editar" }).click()
await shot(page, "05-edit-drawer")
const inputs = page.locator('input[type="number"]')

await check("drawer prefilled with current three values", async () => {
  const values = await inputs.evaluateAll((els) => els.map((e) => e.value))
  if (values.join(",") !== "1500,1300,1150")
    throw new Error(`prefill was ${values.join(",")}`)
})

await check("negative amount rejected client-side", async () => {
  await inputs.nth(0).fill("-5")
  await page.getByRole("button", { name: "Guardar" }).click()
  await page.getByText(/monto válido/).waitFor({ timeout: 5_000 })
})

await check("save updates the row with confirmation", async () => {
  await inputs.nth(0).fill("1501")
  await inputs.nth(1).fill("1301")
  await inputs.nth(2).fill("1151")
  await page.getByRole("button", { name: "Guardar" }).click()
  await page.getByText(/Precios guardados/).waitFor({ timeout: 10_000 })
  await page.locator("tr", { hasText: "TOMATE-KG" }).getByText("₡1 501").waitFor({ timeout: 5_000 })
})
await shot(page, "06-after-save")

// --- history drawer -----------------------------------------------------------
await tomateRow.getByRole("button", { name: "Historial" }).click()
await check("history shows tier, before→after, actor", async () => {
  // Scope to the drawer: the grid header ALSO says "Precio hogar", so a
  // page-level wait matches too early while the drawer is still mounting.
  const dialog = page.locator('[role="dialog"]', { hasText: "Historial" }).last()
  await dialog.getByText("Precio hogar").first().waitFor({ timeout: 10_000 })
  const body = await dialog.innerText()
  for (const expected of ["Precio hogar", "Precio cliente", "Precio especial", EMAIL, "→"]) {
    if (!body.includes(expected)) throw new Error(`history missing "${expected}"`)
  }
})
await shot(page, "07-history-drawer")
await page.keyboard.press("Escape")

// revert the edit so the local DB keeps seed values
await page.locator("tr", { hasText: "TOMATE-KG" }).getByRole("button", { name: "Editar" }).click()
await inputs.nth(0).fill("1500")
await inputs.nth(1).fill("1300")
await inputs.nth(2).fill("1150")
await page.getByRole("button", { name: "Guardar" }).click()
await page.getByText(/Precios guardados/).waitFor({ timeout: 10_000 })

// --- back-navigation + auth gate ----------------------------------------------
await check("navigation back to another admin route works", async () => {
  await page.getByRole("link", { name: /Products|Productos/ }).first().click()
  await page.waitForURL(/products/, { timeout: 10_000 })
})

await check("unauthenticated user cannot see Precios", async () => {
  const anon = await browser.newContext({ viewport: { width: 1440, height: 900 } })
  const anonPage = await anon.newPage()
  await anonPage.goto(`${BASE}/app/precios`)
  await anonPage.waitForURL(/login/, { timeout: 15_000 })
  const hasGrid = await anonPage.locator("tr", { hasText: "TOMATE-KG" }).count()
  await anonPage.screenshot({ path: path.join(EVIDENCE, "08-anon-redirect.png") })
  await anon.close()
  if (hasGrid > 0) throw new Error("anon saw grid data")
})

await browser.close()

const failed = results.filter(([, r]) => r !== "PASS")
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length > 0 ? 1 : 0)
