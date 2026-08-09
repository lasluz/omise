import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  ContainerRegistrationKeys,
  ModuleRegistrationName,
  Modules,
  ProductStatus,
} from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createProductsWorkflow,
  createRegionsWorkflow,
  createSalesChannelsWorkflow,
  createShippingOptionsWorkflow,
  createShippingProfilesWorkflow,
  createStockLocationsWorkflow,
  createTaxRegionsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  linkSalesChannelsToStockLocationWorkflow,
  updateStoresWorkflow,
} from "@medusajs/medusa/core-flows"
// eslint-disable-next-line @typescript-eslint/no-require-imports
const jwt = require("jsonwebtoken")

// Webhook secret for the test app (set BEFORE the runner boots the server).
process.env.ONVO_WEBHOOK_SECRET = "webhook_secret_test_pablo"

jest.setTimeout(300_000)

/**
 * P3 mandatory tests (Pablo brief): minimum, province coverage, IVA fixture
 * math, free shipping, review flow + transition guards + timestamps, and the
 * ONVO webhook (signature, idempotency, recoverable failure). ONVO intent
 * CREATION is exercised only as "adapter disabled" — sandbox credentials
 * belong to the client and are a reported blocker.
 * NOTE: the runner restores the DB snapshot before every test — each test is
 * self-contained. IVA 13% is a DEV FIXTURE, not a fiscal statement.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const PRICE = 1_000 // crc per kg — makes the ₡20,000 boundary exactly 20 units
    const TAX_RATE = 13 // fixture

    let pk: string
    let adminHeaders: { headers: Record<string, string> }
    let regionId: string
    let variantId: string

    const storeHeaders = () => ({ headers: { "x-publishable-api-key": pk } })

    beforeAll(async () => {
      const container = getContainer()
      const query = container.resolve(ContainerRegistrationKeys.QUERY)

      const userModule = container.resolve(Modules.USER)
      const user = await userModule.createUsers({ email: "pablo@test.cr" })
      const configModule = container.resolve("configModule") as {
        projectConfig: { http: { jwtSecret: string } }
      }
      adminHeaders = {
        headers: {
          Authorization: `Bearer ${jwt.sign(
            { actor_id: user.id, actor_type: "user", auth_identity_id: "t" },
            configModule.projectConfig.http.jwtSecret,
            { expiresIn: "1d" },
          )}`,
        },
      }

      const {
        result: [salesChannel],
      } = await createSalesChannelsWorkflow(container).run({
        input: { salesChannelsData: [{ name: "Canal" }] },
      })
      const { data: stores } = await query.graph({ entity: "store", fields: ["id"] })
      await updateStoresWorkflow(container).run({
        input: {
          selector: { id: stores[0]!.id },
          update: {
            supported_currencies: [{ currency_code: "crc", is_default: true }],
            default_sales_channel_id: salesChannel.id,
          },
        },
      })
      const {
        result: [apiKey],
      } = await createApiKeysWorkflow(container).run({
        input: { api_keys: [{ title: "t", type: "publishable", created_by: "" }] },
      })
      pk = apiKey.token
      await linkSalesChannelsToApiKeyWorkflow(container).run({
        input: { id: apiKey.id, add: [salesChannel.id] },
      })
      const {
        result: [region],
      } = await createRegionsWorkflow(container).run({
        input: {
          regions: [
            {
              name: "Costa Rica",
              currency_code: "crc",
              countries: ["cr"],
              payment_providers: ["pp_system_default"],
            },
          ],
        },
      })
      regionId = region.id

      // IVA fixture (13% default rate on the CR tax region)
      await createTaxRegionsWorkflow(container).run({
        input: [{ country_code: "cr", provider_id: "tp_system" }],
      })
      const taxModule = container.resolve(Modules.TAX)
      const taxRegions = await taxModule.listTaxRegions({ country_code: "cr" })
      await taxModule.createTaxRates({
        tax_region_id: taxRegions[0]!.id,
        name: "IVA FIXTURE test",
        code: "IVA-FIXTURE",
        rate: TAX_RATE,
        is_default: true,
      })

      // Fulfillment: free delivery option for CR
      const {
        result: [stockLocation],
      } = await createStockLocationsWorkflow(container).run({
        input: { locations: [{ name: "Bodega", address: { city: "Heredia", country_code: "CR", address_1: "" } }] },
      })
      const link = container.resolve(ContainerRegistrationKeys.LINK)
      await link.create({
        [Modules.STOCK_LOCATION]: { stock_location_id: stockLocation.id },
        [Modules.FULFILLMENT]: { fulfillment_provider_id: "manual_manual" },
      })
      await linkSalesChannelsToStockLocationWorkflow(container).run({
        input: { id: stockLocation.id, add: [salesChannel.id] },
      })
      const fulfillmentModule = container.resolve(ModuleRegistrationName.FULFILLMENT)
      const fulfillmentSet = await fulfillmentModule.createFulfillmentSets({
        name: "Entrega CR",
        type: "shipping",
        service_zones: [
          { name: "CR", geo_zones: [{ country_code: "cr", type: "country" }] },
        ],
      })
      await link.create({
        [Modules.STOCK_LOCATION]: { stock_location_id: stockLocation.id },
        [Modules.FULFILLMENT]: { fulfillment_set_id: fulfillmentSet.id },
      })
      let { data: profiles } = await query.graph({
        entity: "shipping_profile",
        fields: ["id"],
      })
      if (profiles.length === 0) {
        const { result } = await createShippingProfilesWorkflow(container).run({
          input: { data: [{ name: "Default", type: "default" }] },
        })
        profiles = result as unknown as typeof profiles
      }
      await createShippingOptionsWorkflow(container).run({
        input: [
          {
            name: "Entrega a domicilio",
            price_type: "flat",
            provider_id: "manual_manual",
            service_zone_id: fulfillmentSet.service_zones[0]!.id,
            shipping_profile_id: profiles[0]!.id,
            type: { label: "Entrega", description: "Gratis", code: "entrega-cr" },
            prices: [
              { currency_code: "crc", amount: 0 },
              { region_id: regionId, amount: 0 },
            ],
            rules: [
              { attribute: "enabled_in_store", value: "true", operator: "eq" },
              { attribute: "is_return", value: "false", operator: "eq" },
            ],
          },
        ],
      })

      const { result: products } = await createProductsWorkflow(container).run({
        input: {
          products: [
            {
              title: "Tomate",
              handle: "tomate",
              status: ProductStatus.PUBLISHED,
              options: [{ title: "Presentación", values: ["Kilogramo"] }],
              variants: [
                {
                  title: "Kilogramo",
                  sku: "TOMATE-KG",
                  options: { ["Presentación"]: "Kilogramo" },
                  manage_inventory: false,
                  prices: [{ amount: PRICE, currency_code: "crc" }],
                },
              ],
              sales_channels: [{ id: salesChannel.id }],
            },
          ],
        },
      })
      variantId = products[0]!.variants![0]!.id
    })

    // ---- helpers -----------------------------------------------------------

    const makeCart = async (quantity: number, province = "CR-H") => {
      const cart = (
        await api.post(
          "/store/carts",
          {
            region_id: regionId,
            email: "cliente@test.cr",
            metadata: { delivery_notes: "prueba" },
            shipping_address: {
              first_name: "Cliente Prueba",
              phone: "8888-0000",
              province,
              city: "Heredia",
              address_1: "100m sur",
              country_code: "cr",
            },
          },
          storeHeaders(),
        )
      ).data.cart
      await api.post(
        `/store/carts/${cart.id}/line-items`,
        { variant_id: variantId, quantity },
        storeHeaders(),
      )
      return cart.id as string
    }

    const tryComplete = async (cartId: string) => {
      const opts = (
        await api.get(`/store/shipping-options?cart_id=${cartId}`, storeHeaders())
      ).data.shipping_options
      await api.post(
        `/store/carts/${cartId}/shipping-methods`,
        { option_id: opts[0].id },
        storeHeaders(),
      )
      const pc = (
        await api.post("/store/payment-collections", { cart_id: cartId }, storeHeaders())
      ).data.payment_collection
      await api.post(
        `/store/payment-collections/${pc.id}/payment-sessions`,
        { provider_id: "pp_system_default" },
        storeHeaders(),
      )
      return api.post(`/store/carts/${cartId}/complete`, {}, storeHeaders())
    }

    const orderMeta = async (orderId: string) => {
      for (let i = 0; i < 20; i++) {
        const { data } = await api.get(
          `/admin/orders/${orderId}?fields=id,metadata`,
          adminHeaders,
        )
        if (data.order.metadata?.operational_status) return data.order.metadata
        await new Promise((r) => setTimeout(r, 250))
      }
      throw new Error("operational_status never initialized")
    }

    const transition = (orderId: string, to: string, reason?: string) =>
      api.post(
        `/admin/pablo-orders/${orderId}/transition`,
        { to, ...(reason ? { reason } : {}) },
        adminHeaders,
      )

    const placeApprovedOrder = async () => {
      const done = await tryComplete(await makeCart(25))
      const order = done.data.order
      await orderMeta(order.id)
      await transition(order.id, "APPROVED")
      return order
    }

    // ---- minimum + taxes + shipping (tests 6-11) ----------------------------

    it("rejects below-minimum orders in backend with missing amount (test 6, 8)", async () => {
      const cartId = await makeCart(19) // 19,000 < 20,000
      let status: number | undefined
      let body: { code?: string; missing_amount?: number } = {}
      try {
        await tryComplete(cartId)
      } catch (e) {
        const err = e as { response: { status: number; data: typeof body } }
        status = err.response.status
        body = err.response.data
      }
      expect(status).toBe(400)
      expect(body.code).toBe("below_minimum")
      expect(body.missing_amount).toBe(1_000)
    })

    it("accepts the exact boundary and computes IVA + free shipping exactly (tests 7, 9, 10, 11)", async () => {
      // PROVISIONAL rule under test: minimum on PRE-TAX product subtotal
      const done = await tryComplete(await makeCart(20)) // exactly 20,000
      expect(done.data.type).toBe("order")
      const o = done.data.order
      expect(o.item_subtotal).toBe(20_000)
      expect(o.tax_total).toBe(2_600) // 13% fixture, exact — no float drift
      expect(o.shipping_total).toBe(0)
      expect(o.total).toBe(22_600) // subtotal + IVA + envío
    })

    // ---- coverage (tests 12-14) ---------------------------------------------

    it("accepts the four covered provinces and rejects others/manipulated (tests 12-14)", async () => {
      for (const province of ["CR-SJ", "CR-A", "CR-C", "CR-H"]) {
        const done = await tryComplete(await makeCart(20, province))
        expect(done.data.type).toBe("order")
      }
      for (const bad of ["CR-G", "hackeada"]) {
        let status: number | undefined
        let code: string | undefined
        try {
          await tryComplete(await makeCart(20, bad))
        } catch (e) {
          const err = e as { response: { status: number; data: { code: string } } }
          status = err.response.status
          code = err.response.data.code
        }
        expect(status).toBe(400)
        expect(code).toBe("province_not_covered")
      }
    })

    // ---- review flow (tests 15-21) -------------------------------------------

    it("guest order starts PENDING_REVIEW; approve/reject guards work (tests 15-18)", async () => {
      const done = await tryComplete(await makeCart(20))
      const order = done.data.order
      const md = await orderMeta(order.id)
      expect(md.operational_status).toBe("PENDING_REVIEW")
      expect(md.payment_state).toBe("NOT_STARTED")

      // reject without reason → 400
      await expect(transition(order.id, "REJECTED")).rejects.toMatchObject({
        response: { status: 400 },
      })
      // approve (onvo disabled → no intent, approval still succeeds)
      const approved = await transition(order.id, "APPROVED")
      expect(approved.data.to).toBe("APPROVED")
      expect(approved.data.onvo_enabled).toBe(false)
      expect(approved.data.onvo_payment_intent_id).toBeNull()

      // a second order gets rejected WITH reason
      const done2 = await tryComplete(await makeCart(20))
      await orderMeta(done2.data.order.id)
      const rejected = await transition(done2.data.order.id, "REJECTED", "Sin ruta ese día")
      expect(rejected.data.to).toBe("REJECTED")
    })

    it("invalid transitions rejected; full cycle records timestamped history (tests 19-21)", async () => {
      const done = await tryComplete(await makeCart(20))
      const order = done.data.order
      await orderMeta(order.id)

      await expect(transition(order.id, "DELIVERED")).rejects.toMatchObject({
        response: { status: 400 },
      })

      for (const to of ["APPROVED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]) {
        await transition(order.id, to)
      }
      // terminal
      await expect(transition(order.id, "CANCELLED", "x")).rejects.toMatchObject({
        response: { status: 400 },
      })

      const history = getContainer().resolve("order_status_history") as {
        listOrderStatusChanges: (
          f: Record<string, unknown>,
        ) => Promise<{ from_status: string | null; to_status: string; created_at: unknown }[]>
      }
      const rows = await history.listOrderStatusChanges({ order_id: order.id })
      expect(rows).toHaveLength(5) // init + 4 transitions
      expect(rows.every((r) => Boolean(r.created_at))).toBe(true)

      // delivered order keeps its historical money (test 21)
      const { data } = await api.get(
        `/admin/orders/${order.id}?fields=id,total,item_subtotal,tax_total`,
        adminHeaders,
      )
      expect(data.order.item_subtotal).toBe(20_000)
      expect(data.order.tax_total).toBe(2_600)
      expect(data.order.total).toBe(22_600)
    })

    // ---- ONVO webhook (tests 23-27) ------------------------------------------

    it("webhook: bad secret 401; succeeded marks PAID; duplicate is a no-op; failed is recoverable", async () => {
      const order = await placeApprovedOrder()
      const container = getContainer()
      const onvo = container.resolve("onvo") as {
        createOnvoPayments: (d: Record<string, unknown>) => Promise<unknown>
        listOnvoEvents: (f: Record<string, unknown>) => Promise<unknown[]>
        listOnvoPayments: (
          f: Record<string, unknown>,
        ) => Promise<{ status: string }[]>
      }
      await onvo.createOnvoPayments({
        order_id: order.id,
        payment_intent_id: "pi_test_1",
        amount_minor: 2_260_000,
        currency_code: "crc",
        status: "pending",
      })

      // invalid secret → 401 (test 25)
      await expect(
        api.post(
          "/hooks/onvo",
          { type: "payment-intent.succeeded", data: { id: "pi_test_1" } },
          { headers: { "x-webhook-secret": "wrong" } },
        ),
      ).rejects.toMatchObject({ response: { status: 401 } })
      // no browser callback path exists: without the webhook, state stays (test 26)
      let md = await orderMeta(order.id)
      expect(md.payment_state).not.toBe("PAID")

      const good = { headers: { "x-webhook-secret": "webhook_secret_test_pablo" } }
      // succeeded → PAID (test 23)
      await api.post(
        "/hooks/onvo",
        { type: "payment-intent.succeeded", data: { id: "pi_test_1" } },
        good,
      )
      md = await orderMeta(order.id)
      expect(md.payment_state).toBe("PAID")

      // duplicate → acknowledged, single event row, state intact (test 24)
      const dup = await api.post(
        "/hooks/onvo",
        { type: "payment-intent.succeeded", data: { id: "pi_test_1" } },
        good,
      )
      expect(dup.data.duplicate).toBe(true)
      const events = await onvo.listOnvoEvents({
        event_key: "payment-intent.succeeded:pi_test_1",
      })
      expect(events).toHaveLength(1)

      // failed on another order → FAILED, recoverable (test 27)
      const order2 = await placeApprovedOrder()
      await onvo.createOnvoPayments({
        order_id: order2.id,
        payment_intent_id: "pi_test_2",
        amount_minor: 2_260_000,
        currency_code: "crc",
        status: "pending",
      })
      await api.post(
        "/hooks/onvo",
        { type: "payment-intent.failed", data: { id: "pi_test_2" } },
        good,
      )
      const md2 = await orderMeta(order2.id)
      expect(md2.payment_state).toBe("FAILED")
      expect(md2.operational_status).toBe("APPROVED") // order remains actionable
      const payments = await onvo.listOnvoPayments({ payment_intent_id: "pi_test_2" })
      expect(payments[0]!.status).toBe("failed")
    })

    it("webhook: an intent paid short is never marked PAID (ADR-0006)", async () => {
      const order = await placeApprovedOrder()
      const container = getContainer()
      const onvo = container.resolve("onvo") as {
        createOnvoPayments: (d: Record<string, unknown>) => Promise<unknown>
        listOnvoPayments: (
          f: Record<string, unknown>,
        ) => Promise<{ status: string }[]>
      }
      await onvo.createOnvoPayments({
        order_id: order.id,
        payment_intent_id: "pi_short",
        amount_minor: 2_260_000, // ₡22,600 expected
        currency_code: "crc",
        status: "pending",
      })

      const res = await api.post(
        "/hooks/onvo",
        {
          type: "payment-intent.succeeded",
          // ₡100 arrived against a ₡22,600 order.
          data: { id: "pi_short", amount: 10_000 },
        },
        { headers: { "x-webhook-secret": "webhook_secret_test_pablo" } },
      )

      expect(res.data.amount_mismatch).toBe(true)
      const md = await orderMeta(order.id)
      expect(md.payment_state).not.toBe("PAID")
      const payments = await onvo.listOnvoPayments({ payment_intent_id: "pi_short" })
      expect(payments[0]!.status).toBe("amount_mismatch")
    })

    it("webhook: simultaneous deliveries of one event are processed exactly once", async () => {
      const order = await placeApprovedOrder()
      const container = getContainer()
      const onvo = container.resolve("onvo") as {
        createOnvoPayments: (d: Record<string, unknown>) => Promise<unknown>
        listOnvoEvents: (f: Record<string, unknown>) => Promise<unknown[]>
      }
      await onvo.createOnvoPayments({
        order_id: order.id,
        payment_intent_id: "pi_race",
        amount_minor: 2_260_000,
        currency_code: "crc",
        status: "pending",
      })

      // Fire the SAME event several times at once. Check-then-insert lets more
      // than one of these through; the unique index must not.
      const deliveries = Array.from({ length: 5 }, () =>
        api.post(
          "/hooks/onvo",
          { type: "payment-intent.succeeded", data: { id: "pi_race", amount: 2_260_000 } },
          { headers: { "x-webhook-secret": "webhook_secret_test_pablo" } },
        ),
      )
      const results = await Promise.allSettled(deliveries)

      // Every delivery is acknowledged — ONVO must never see a 500 here.
      const fulfilled = results.filter((r) => r.status === "fulfilled") as
        PromiseFulfilledResult<{ data: { duplicate?: boolean } }>[]
      expect(fulfilled).toHaveLength(5)

      // Exactly one did the work; the rest were told they were duplicates.
      const winners = fulfilled.filter((r) => !r.value.data.duplicate)
      expect(winners).toHaveLength(1)

      // And the ledger holds exactly one row for the event.
      const events = await onvo.listOnvoEvents({
        event_key: "payment-intent.succeeded:pi_race",
      })
      expect(events).toHaveLength(1)

      const md = await orderMeta(order.id)
      expect(md.payment_state).toBe("PAID")
    })

    it("webhook: a matching amount still marks PAID", async () => {
      const order = await placeApprovedOrder()
      const container = getContainer()
      const onvo = container.resolve("onvo") as {
        createOnvoPayments: (d: Record<string, unknown>) => Promise<unknown>
      }
      await onvo.createOnvoPayments({
        order_id: order.id,
        payment_intent_id: "pi_exact",
        amount_minor: 2_260_000,
        currency_code: "crc",
        status: "pending",
      })

      await api.post(
        "/hooks/onvo",
        { type: "payment-intent.succeeded", data: { id: "pi_exact", amount: 2_260_000 } },
        { headers: { "x-webhook-secret": "webhook_secret_test_pablo" } },
      )
      const md = await orderMeta(order.id)
      expect(md.payment_state).toBe("PAID")
    })
  },
})
