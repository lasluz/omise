import { medusaIntegrationTestRunner } from "@medusajs/test-utils"
import {
  ContainerRegistrationKeys,
  Modules,
  PriceListStatus,
  ProductStatus,
} from "@medusajs/framework/utils"
import {
  createApiKeysWorkflow,
  createCustomerGroupsWorkflow,
  createPriceListsWorkflow,
  createProductsWorkflow,
  createRegionsWorkflow,
  createSalesChannelsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  updateStoresWorkflow,
} from "@medusajs/medusa/core-flows"
// eslint-disable-next-line @typescript-eslint/no-require-imports
const jwt = require("jsonwebtoken")

jest.setTimeout(300_000)

/**
 * P2A mandatory tests (Pablo brief): historical price integrity, applied-tier
 * snapshot, single-tier-group rule, price manipulation rejection, price-change
 * audit, and CRC float safety — against a real throwaway database and the
 * real HTTP APIs (middlewares included).
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const HOUSEHOLD = 1500
    const REGULAR = 1300
    const SPECIAL = 1150
    const FLOATY = 6789.1 // ×3 = 20367.3, clears the ₡20,000 minimum

    let pk: string
    let adminHeaders: { headers: Record<string, string> }
    let regionId: string
    let regularGroupId: string
    let specialGroupId: string
    let regularPriceListId: string
    let variantId: string
    let floatyVariantId: string

    const storeHeaders = (extra: Record<string, string> = {}) => ({
      headers: { "x-publishable-api-key": pk, ...extra },
    })

    beforeAll(async () => {
      const container = getContainer()
      const query = container.resolve(ContainerRegistrationKeys.QUERY)

      // -- admin identity (JWT accepted by the admin auth middleware). Sign
      // with the RUNNING app's jwtSecret (the test runner overrides config).
      const userModule = container.resolve(Modules.USER)
      const user = await userModule.createUsers({ email: "pablo-admin@test.cr" })
      const configModule = container.resolve("configModule") as {
        projectConfig: { http: { jwtSecret: string } }
      }
      const token = jwt.sign(
        { actor_id: user.id, actor_type: "user", auth_identity_id: "authid_test" },
        configModule.projectConfig.http.jwtSecret,
        { expiresIn: "1d" },
      )
      adminHeaders = { headers: { Authorization: `Bearer ${token}` } }

      // -- store plumbing: currency, channel, publishable key, region --------
      const {
        result: [salesChannel],
      } = await createSalesChannelsWorkflow(container).run({
        input: { salesChannelsData: [{ name: "Test Channel" }] },
      })
      const { data: stores } = await query.graph({
        entity: "store",
        fields: ["id", "supported_currencies.currency_code", "supported_currencies.is_default"],
      })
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
        input: {
          api_keys: [{ title: "test", type: "publishable", created_by: "" }],
        },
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

      // -- tiers --------------------------------------------------------------
      const { result: groups } = await createCustomerGroupsWorkflow(container).run({
        input: {
          customersData: [
            { name: "REGULAR", metadata: { price_tier: "REGULAR" } },
            { name: "SPECIAL", metadata: { price_tier: "SPECIAL" } },
          ],
        },
      })
      regularGroupId = groups.find((g) => g.name === "REGULAR")!.id
      specialGroupId = groups.find((g) => g.name === "SPECIAL")!.id

      // -- catalog: no shipping/inventory so checkout needs no fulfillment ----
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
                  sku: "TEST-TOMATE-KG",
                  options: { ["Presentación"]: "Kilogramo" },
                  manage_inventory: false,
                  prices: [{ amount: HOUSEHOLD, currency_code: "crc" }],
                },
              ],
              sales_channels: [{ id: salesChannel.id }],
            },
            {
              title: "Floaty",
              handle: "floaty",
              status: ProductStatus.PUBLISHED,
              options: [{ title: "Presentación", values: ["Unidad"] }],
              variants: [
                {
                  title: "Unidad",
                  sku: "TEST-FLOATY",
                  options: { ["Presentación"]: "Unidad" },
                  manage_inventory: false,
                  prices: [{ amount: FLOATY, currency_code: "crc" }],
                },
              ],
              sales_channels: [{ id: salesChannel.id }],
            },
          ],
        },
      })
      const tomate = products.find((p) => p.handle === "tomate")!
      variantId = tomate.variants![0]!.id
      floatyVariantId = products.find((p) => p.handle === "floaty")!.variants![0]!.id

      const { result: priceLists } = await createPriceListsWorkflow(container).run({
        input: {
          price_lists_data: [
            {
              title: "REGULAR list",
              description: "tier REGULAR",
              status: PriceListStatus.ACTIVE,
              rules: { "customer.groups.id": [regularGroupId] },
              prices: [
                { variant_id: variantId, currency_code: "crc", amount: REGULAR },
              ],
            },
            {
              title: "SPECIAL list",
              description: "tier SPECIAL",
              status: PriceListStatus.ACTIVE,
              rules: { "customer.groups.id": [specialGroupId] },
              prices: [
                { variant_id: variantId, currency_code: "crc", amount: SPECIAL },
              ],
            },
          ],
        },
      })
      regularPriceListId = priceLists.find((p) => p.title === "REGULAR list")!.id
      const pricing = container.resolve(Modules.PRICING)
      await pricing.updatePriceLists(
        priceLists.map((pl) => ({ id: pl.id, type: "override" as const })),
      )

      // customer of the pricing module NOT required otherwise; region tax off
    })

    // ---- helpers ------------------------------------------------------------

    let customerCounter = 0
    const makeCustomer = async (groupId?: string) => {
      customerCounter += 1
      const email = `c${customerCounter}@test.cr`
      const password = "secret-test"
      const reg = await api.post(
        "/auth/customer/emailpass/register",
        { email, password },
        storeHeaders(),
      )
      await api.post(
        "/store/customers",
        { email },
        storeHeaders({ Authorization: `Bearer ${reg.data.token}` }),
      )
      if (groupId) {
        const { data } = await api.get(
          `/admin/customers?email=${encodeURIComponent(email)}`,
          adminHeaders,
        )
        await api.post(
          `/admin/customer-groups/${groupId}/customers`,
          { add: [data.customers[0].id] },
          adminHeaders,
        )
      }
      const login = await api.post(
        "/auth/customer/emailpass",
        { email, password },
        storeHeaders(),
      )
      return { email, token: login.data.token as string }
    }

    const placeOrder = async (opts: {
      token?: string
      variant?: string
      quantity?: number
    }) => {
      const auth: Record<string, string> = opts.token
        ? { Authorization: `Bearer ${opts.token}` }
        : {}
      const cart = (
        await api.post(
          "/store/carts",
          {
            region_id: regionId,
            email: "pedido@test.cr",
            shipping_address: {
              first_name: "Cliente",
              last_name: "Prueba",
              phone: "8888-8888",
              address_1: "300m sur de la iglesia",
              city: "San José",
              province: "CR-H", // covered province: the Pablo completion guard applies to CRC carts
              country_code: "cr",
            },
          },
          storeHeaders(auth),
        )
      ).data.cart
      await api.post(
        `/store/carts/${cart.id}/line-items`,
        // 18 clears the ₡20,000 minimum on every tier (18 × 1150 SPECIAL = 20,700)
        { variant_id: opts.variant ?? variantId, quantity: opts.quantity ?? 18 },
        storeHeaders(auth),
      )
      const pc = (
        await api.post(
          "/store/payment-collections",
          { cart_id: cart.id },
          storeHeaders(auth),
        )
      ).data.payment_collection
      await api.post(
        `/store/payment-collections/${pc.id}/payment-sessions`,
        { provider_id: "pp_system_default" },
        storeHeaders(auth),
      )
      const done = await api.post(
        `/store/carts/${cart.id}/complete`,
        {},
        storeHeaders(auth),
      )
      expect(done.data.type).toBe("order")
      return done.data.order as {
        id: string
        total: number
        items: { unit_price: number; quantity: number; total: number }[]
      }
    }

    const orderWithMetadata = async (orderId: string) => {
      // the order.placed subscriber is async — poll briefly
      for (let i = 0; i < 20; i++) {
        const { data } = await api.get(
          `/admin/orders/${orderId}?fields=id,total,currency_code,metadata,*items`,
          adminHeaders,
        )
        if (data.order.metadata?.applied_tier) return data.order
        await new Promise((r) => setTimeout(r, 250))
      }
      const { data } = await api.get(
        `/admin/orders/${orderId}?fields=id,total,currency_code,metadata,*items`,
        adminHeaders,
      )
      return data.order
    }

    const updateRegularPrice = async (amount: number) => {
      const { data } = await api.get(
        `/admin/price-lists/${regularPriceListId}?fields=id,*prices`,
        adminHeaders,
      )
      const price = data.price_list.prices.find(
        (p: { currency_code: string }) => p.currency_code === "crc",
      )
      await api.post(
        `/admin/price-lists/${regularPriceListId}/prices/batch`,
        {
          update: [
            { id: price.id, amount, currency_code: "crc", variant_id: variantId },
          ],
        },
        adminHeaders,
      )
    }

    // ---- the 10 mandatory tests ---------------------------------------------

    describe("historical price integrity (tests 1-2)", () => {
      it("keeps the old price on an existing order and applies the new price to new orders", async () => {
        const customer = await makeCustomer(regularGroupId)
        const before = await placeOrder({ token: customer.token })
        expect(before.items[0]!.unit_price).toBe(REGULAR)

        await updateRegularPrice(REGULAR + 75)

        const after = await placeOrder({ token: customer.token })
        expect(after.items[0]!.unit_price).toBe(REGULAR + 75)

        const reread = await orderWithMetadata(before.id)
        expect(reread.items[0].unit_price).toBe(REGULAR)
        expect(reread.total).toBe(before.total)

        await updateRegularPrice(REGULAR) // restore for later tests
      })
    })

    describe("applied tier snapshot (tests 3-6)", () => {
      it("guest order records HOUSEHOLD and is_guest_order", async () => {
        const order = await placeOrder({})
        expect(order.items[0]!.unit_price).toBe(HOUSEHOLD)
        const md = (await orderWithMetadata(order.id)).metadata
        expect(md.applied_tier).toBe("HOUSEHOLD")
        expect(md.is_guest_order).toBe(true)
      })

      it("REGULAR customer order records REGULAR", async () => {
        const customer = await makeCustomer(regularGroupId)
        const order = await placeOrder({ token: customer.token })
        expect(order.items[0]!.unit_price).toBe(REGULAR)
        const md = (await orderWithMetadata(order.id)).metadata
        expect(md.applied_tier).toBe("REGULAR")
        expect(md.tier_customer_group_id).toBe(regularGroupId)
        expect(md.is_guest_order).toBe(false)
      })

      it("SPECIAL customer order records SPECIAL", async () => {
        const customer = await makeCustomer(specialGroupId)
        const order = await placeOrder({ token: customer.token })
        expect(order.items[0]!.unit_price).toBe(SPECIAL)
        const md = (await orderWithMetadata(order.id)).metadata
        expect(md.applied_tier).toBe("SPECIAL")
        expect(md.tier_customer_group_id).toBe(specialGroupId)
      })

      it("changing the customer's group later does not rewrite the historical tier", async () => {
        const customer = await makeCustomer(regularGroupId)
        const order = await placeOrder({ token: customer.token })
        const md = (await orderWithMetadata(order.id)).metadata
        expect(md.applied_tier).toBe("REGULAR")

        const { data } = await api.get(
          `/admin/customers?email=${encodeURIComponent(customer.email)}`,
          adminHeaders,
        )
        const customerId = data.customers[0].id
        await api.post(
          `/admin/customer-groups/${regularGroupId}/customers`,
          { remove: [customerId] },
          adminHeaders,
        )
        await api.post(
          `/admin/customer-groups/${specialGroupId}/customers`,
          { add: [customerId] },
          adminHeaders,
        )

        const after = await orderWithMetadata(order.id)
        expect(after.metadata.applied_tier).toBe("REGULAR")
        expect(after.metadata.tier_customer_group_id).toBe(regularGroupId)
      })
    })

    describe("single tier group rule (test 7)", () => {
      it("rejects putting a customer in two pricing tiers at once", async () => {
        const customer = await makeCustomer(regularGroupId)
        const { data } = await api.get(
          `/admin/customers?email=${encodeURIComponent(customer.email)}`,
          adminHeaders,
        )
        const customerId = data.customers[0].id

        const attempt = api.post(
          `/admin/customer-groups/${specialGroupId}/customers`,
          { add: [customerId] },
          adminHeaders,
        )
        await expect(attempt).rejects.toMatchObject({
          response: { status: 400 },
        })

        // and via the customer-side route too
        const attempt2 = api.post(
          `/admin/customers/${customerId}/customer-groups`,
          { add: [specialGroupId] },
          adminHeaders,
        )
        await expect(attempt2).rejects.toMatchObject({
          response: { status: 400 },
        })
      })
    })

    describe("price manipulation (test 8)", () => {
      it("ignores or rejects a client-supplied unit_price", async () => {
        const cart = (
          await api.post(
            "/store/carts",
            { region_id: regionId, email: "hacker@test.cr" },
            storeHeaders(),
          )
        ).data.cart

        let status: number | undefined
        let resultingCart: { items: { unit_price: number }[] } | undefined
        try {
          const res = await api.post(
            `/store/carts/${cart.id}/line-items`,
            { variant_id: variantId, quantity: 1, unit_price: 1 },
            storeHeaders(),
          )
          resultingCart = res.data.cart
        } catch (e) {
          status = (e as { response: { status: number } }).response.status
        }

        if (status !== undefined) {
          expect(status).toBe(400) // rejected outright
        } else {
          // accepted but the server price must win
          expect(resultingCart!.items[0]!.unit_price).toBe(HOUSEHOLD)
        }
      })
    })

    describe("price-change audit (test 9)", () => {
      it("records previous and new amount with tier attribution", async () => {
        await updateRegularPrice(REGULAR + 20)
        // capture runs after the response — poll the module
        const container = getContainer()
        const priceHistory = container.resolve("price_history") as {
          listPriceChanges: (
            filter: Record<string, unknown>,
          ) => Promise<
            {
              tier: string
              previous_amount: number
              new_amount: number
              currency_code: string
              price_list_id: string | null
            }[]
          >
        }
        let rows: Awaited<ReturnType<typeof priceHistory.listPriceChanges>> = []
        for (let i = 0; i < 20; i++) {
          rows = await priceHistory.listPriceChanges({
            price_list_id: regularPriceListId,
          })
          if (rows.length > 0) break
          await new Promise((r) => setTimeout(r, 250))
        }
        const row = rows.find((r) => Number(r.new_amount) === REGULAR + 20)
        expect(row).toBeDefined()
        expect(Number(row!.previous_amount)).toBe(REGULAR)
        expect(row!.tier).toBe("REGULAR")
        expect(row!.currency_code).toBe("crc")

        // back-to-back edit must ALSO be recorded (captures are serialized;
        // an earlier version dropped every other row under concurrency)
        await updateRegularPrice(REGULAR)
        let restoreRow: (typeof rows)[number] | undefined
        for (let i = 0; i < 20; i++) {
          const all = await priceHistory.listPriceChanges({
            price_list_id: regularPriceListId,
          })
          restoreRow = all.find(
            (r) =>
              Number(r.new_amount) === REGULAR &&
              Number(r.previous_amount) === REGULAR + 20,
          )
          if (restoreRow) break
          await new Promise((r) => setTimeout(r, 250))
        }
        expect(restoreRow).toBeDefined()
      })
    })

    describe("CRC money safety (test 10)", () => {
      it("computes 3 × 6789.1 without floating-point drift", async () => {
        const order = await placeOrder({ variant: floatyVariantId, quantity: 3 })
        // naive float math gives 20367.299999999999
        expect(order.items[0]!.unit_price).toBe(FLOATY)
        expect(order.items[0]!.total).toBe(20367.3)
        expect(order.total).toBe(20367.3)
      })
    })
  },
})
