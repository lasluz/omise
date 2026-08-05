/**
 * P3 E2E evidence (brief tests 30-31): full guest journey on the VERDE
 * storefront (catalog → cart with minimum gate → single-screen checkout →
 * PENDING_REVIEW confirmation) plus Pablo's admin flow to DELIVERED.
 *
 *   ADMIN_EMAIL=... ADMIN_PASSWORD=... node scripts/e2e-pablo-smoke.mjs [evidence-dir]
 *
 * Requires commerce on :9000 and the storefront on :8000 with
 * STOREFRONT_BRAND=verde. Credentials are LOCAL-ONLY, via env.
 */
import { chromium } from "playwright"
import { mkdirSync } from "node:fs"
import path from "node:path"

const STORE = process.env.STOREFRONT_URL ?? "http://localhost:8000"
const API = process.env.MEDUSA_URL ?? "http://localhost:9000"
const EMAIL = process.env.ADMIN_EMAIL
const PASSWORD = process.env.ADMIN_PASSWORD
if (!EMAIL || !PASSWORD) {
  console.error("Set ADMIN_EMAIL and ADMIN_PASSWORD (local dev admin).")
  process.exit(1)
}
const EVIDENCE = process.argv[2] ?? "./e2e-evidence-pablo"
mkdirSync(EVIDENCE, { recursive: true })

const browser = await chromium.launch()
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
const shot = (name) => page.screenshot({ path: path.join(EVIDENCE, `${name}.png`), fullPage: true })

const results = []
let failN = 0
const check = async (name, fn) => {
  try {
    await fn()
    results.push([name, "PASS"])
    console.log(`CHECK ${name}: PASS`)
  } catch (e) {
    results.push([name, "FAIL"])
    failN += 1
    await shot(`FAIL-${failN}`).catch(() => {})
    console.log(`CHECK ${name}: FAIL — ${e.message?.slice(0, 200)}`)
  }
}

// --- catálogo + búsqueda ------------------------------------------------
await page.goto(`${STORE}/products?q=papa`)
await shot("01-catalogo-busqueda")
await check("catálogo en español con CRC", async () => {
  await page.getByRole("heading", { name: "Papa" }).first().waitFor({ timeout: 15_000 })
  const body = await page.locator("main").innerText()
  if (!body.includes("₡")) throw new Error("sin formato de colones")
})

// --- PDP: presentación Saco 10 kg, agregar 1 (bajo el mínimo) --------------
await page.getByRole("link", { name: /Papa/ }).first().click()
await page.waitForURL(/products\/papa/)
await page.getByRole("button", { name: "Saco 10 kg" }).click()
await shot("02-pdp-presentacion")
await check("agregar al carrito (1 × ₡10 500, bajo el mínimo)", async () => {
  await page.getByRole("button", { name: "Agregar al carrito" }).click()
  await page.getByRole("link", { name: /Carrito \(1\)/ }).waitFor({ timeout: 10_000 })
})

await page.goto(`${STORE}/cart`)
await shot("03-carrito-bajo-minimo")
await check("carrito muestra subtotal, IVA, envío gratis y total", async () => {
  const text = await page.locator("main").innerText()
  for (const expected of ["Subtotal", "IVA", "Envío", "Gratis", "Total"]) {
    if (!text.includes(expected)) throw new Error(`falta "${expected}"`)
  }
})
await check("aviso de mínimo aparece bajo ₡20 000 y bloquea el checkout", async () => {
  await page.getByText(/Te faltan/).waitFor({ timeout: 10_000 })
  const checkoutLink = await page.locator('a[href="/checkout"]').count()
  if (checkoutLink > 0) throw new Error("checkout no quedó bloqueado")
})

// --- segundo saco: supera el mínimo -----------------------------------------
await check("segundo saco desbloquea el checkout (₡21 000)", async () => {
  await page.goto(`${STORE}/products/papa`)
  await page.getByRole("button", { name: "Saco 10 kg" }).click()
  await page.getByRole("button", { name: "Agregar al carrito" }).click()
  await page.getByRole("link", { name: /Carrito \(2\)/ }).waitFor({ timeout: 10_000 })
  await page.goto(`${STORE}/cart`)
  await page.locator('a[href="/checkout"]').waitFor({ timeout: 10_000 })
})
await shot("04-carrito-listo")

// --- checkout de una pantalla ------------------------------------------------
await page.locator('a[href="/checkout"]').click()
await page.waitForURL(/checkout/)
await shot("05-checkout")
await check("checkout de una pantalla: enviar pedido", async () => {
  await page.fill('input[name="fullName"]', "Doña Carmen Rodríguez")
  await page.fill('input[name="phone"]', "8811-2233")
  await page.fill('input[name="email"]', "carmen@test.cr")
  await page.selectOption('select[name="province"]', "CR-H")
  await page.fill('input[name="address"]', "De la escuela 300m oeste, casa verde")
  await page.fill('input[name="directions"]', "Portón negro")
  await page.fill('textarea[name="notes"]', "Entregar antes de las 3pm")
  await page.getByRole("button", { name: "Enviar pedido" }).click()
  await page.waitForURL(/confirmed/, { timeout: 20_000 })
})
await shot("06-confirmacion")
let orderDisplay = ""
await check("confirmación dice 'recibido' con número, nunca 'confirmado'", async () => {
  const text = await page.locator("main").innerText()
  if (!/Pedido recibido/i.test(text)) throw new Error(`copy: ${text.slice(0, 120)}`)
  if (/confirmado/i.test(text)) throw new Error("promete confirmación prematura")
  orderDisplay = (text.match(/#(\d+)/) ?? [])[1] ?? ""
  if (!orderDisplay) throw new Error("sin número de pedido")
})
await browser.close()

// --- flujo de Pablo (API admin): revisión → entregado -------------------------
const jfetch = async (pathname, opts = {}) => {
  const res = await fetch(`${API}${pathname}`, {
    ...opts,
    headers: { "Content-Type": "application/json", ...(opts.headers ?? {}) },
  })
  if (!res.ok) throw new Error(`${res.status} ${pathname}: ${(await res.text()).slice(0, 150)}`)
  return res.json()
}
const { token } = await jfetch("/auth/user/emailpass", {
  method: "POST",
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
})
const auth = { Authorization: `Bearer ${token}` }

await check("pedido visible en la cola PENDING_REVIEW con datos completos", async () => {
  const { orders } = await jfetch("/admin/pablo-orders?status=PENDING_REVIEW", { headers: auth })
  const order = orders.find((o) => String(o.display_id) === orderDisplay)
  if (!order) throw new Error(`pedido #${orderDisplay} no está en la cola`)
  if (!order.customer_name.includes("Carmen")) throw new Error("sin nombre")
  if (order.province !== "Heredia") throw new Error(`provincia: ${order.province}`)
  if (!order.notes?.includes("3pm")) throw new Error("sin notas")
  globalThis.__orderId = order.id
})

await check("ciclo completo: aprobar → preparar → en camino → entregado", async () => {
  for (const to of ["APPROVED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]) {
    await jfetch(`/admin/pablo-orders/${globalThis.__orderId}/transition`, {
      method: "POST",
      headers: auth,
      body: JSON.stringify({ to }),
    })
  }
  const { orders } = await jfetch("/admin/pablo-orders?status=DELIVERED", { headers: auth })
  if (!orders.some((o) => o.id === globalThis.__orderId)) throw new Error("no llegó a DELIVERED")
})

const failed = results.filter(([, r]) => r !== "PASS")
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length > 0 ? 1 : 0)
