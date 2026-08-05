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
  deletePriceListsWorkflow,
  linkSalesChannelsToApiKeyWorkflow,
  updateStoresWorkflow,
} from "@medusajs/medusa/core-flows"
// eslint-disable-next-line @typescript-eslint/no-require-imports
const jwt = require("jsonwebtoken")

jest.setTimeout(300_000)

/**
 * P2B mandatory tests: Pablo's price screen API — CRC-only rows, atomic
 * three-tier updates over native pricing, audit integration, id/permission
 * hardening — against real HTTP + throwaway DB.
 */
medusaIntegrationTestRunner({
  testSuite: ({ api, getContainer }) => {
    const HOUSEHOLD = 1500
    const REGULAR = 1300
    const SPECIAL = 1150
    const USD_BASE = 99 // must never leak into the screen

    let pk: string
    let adminHeaders: { headers: Record<string, string> }
    let regionId: string
    let regularGroupId: string
    let specialGroupId: string
    let regularPriceListId: string
    let specialPriceListId: string
    let variantId: string

    const storeHeaders = (extra: Record<string, string> = {}) => ({
      headers: { "x-publishable-api-key": pk, ...extra },
    })

    beforeAll(async () => {
      const container = getContainer()
      const query = container.resolve(ContainerRegistrationKeys.QUERY)

      const userModule = container.resolve(Modules.USER)
      const user = await userModule.createUsers({ email: "pablo@test.cr" })
      const configModule = container.resolve("configModule") as {
        projectConfig: { http: { jwtSecret: string } }
      }
      const token = jwt.sign(
        { actor_id: user.id, actor_type: "user", auth_identity_id: "authid_test" },
        configModule.projectConfig.http.jwtSecret,
        { expiresIn: "1d" },
      )
      adminHeaders = { headers: { Authorization: `Bearer ${token}` } }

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
            supported_currencies: [
              { currency_code: "crc", is_default: true },
              { currency_code: "usd", is_default: false },
            ],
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
                  prices: [
                    { amount: HOUSEHOLD, currency_code: "crc" },
                    { amount: USD_BASE, currency_code: "usd" },
                  ],
                },
              ],
              sales_channels: [{ id: salesChannel.id }],
            },
          ],
        },
      })
      variantId = products[0]!.variants![0]!.id

      const { result: priceLists } = await createPriceListsWorkflow(container).run({
        input: {
          price_lists_data: [
            {
              title: "REGULAR list",
              description: "d",
              status: PriceListStatus.ACTIVE,
              rules: { "customer.groups.id": [regularGroupId] },
              prices: [{ variant_id: variantId, currency_code: "crc", amount: REGULAR }],
            },
            {
              title: "SPECIAL list",
              description: "d",
              status: PriceListStatus.ACTIVE,
              rules: { "customer.groups.id": [specialGroupId] },
              prices: [{ variant_id: variantId, currency_code: "crc", amount: SPECIAL }],
            },
          ],
        },
      })
      regularPriceListId = priceLists.find((p) => p.title === "REGULAR list")!.id
      specialPriceListId = priceLists.find((p) => p.title === "SPECIAL list")!.id
      const pricing = container.resolve(Modules.PRICING)
      await pricing.updatePriceLists(
        priceLists.map((pl) => ({ id: pl.id, type: "override" as const })),
      )
    })

    const getRow = async () => {
      const { data } = await api.get("/admin/produce-prices", adminHeaders)
      return data.rows.find((r: { variant_id: string }) => r.variant_id === variantId)
    }

    const setPrices = (household: number, regular: number, special: number) =>
      api.post(
        `/admin/produce-prices/${variantId}`,
        { household, regular, special },
        adminHeaders,
      )

    /** Raw native price rows (base + tier lists) straight from the pricing data. */
    const nativeAmounts = async () => {
      const container = getContainer()
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "variant",
        fields: [
          "id",
          "price_set.id",
          "price_set.prices.amount",
          "price_set.prices.currency_code",
          "price_set.prices.price_list_id",
        ],
        filters: { id: variantId },
      })
      const variant = data[0] as unknown as {
        price_set: {
          id: string
          prices: { amount: number; currency_code: string; price_list_id: string | null }[]
        }
      }
      const { data: lists } = await query.graph({
        entity: "price_list",
        fields: ["id", "title", "prices.amount", "prices.currency_code", "prices.price_set_id"],
      })
      const listAmount = (title: string) => {
        const list = (lists as unknown as {
          title: string
          prices?: { amount: number; currency_code: string; price_set_id: string }[]
        }[]).find((l) => l.title === title)
        const price = (list?.prices ?? []).find(
          (p) => p.price_set_id === variant.price_set.id && p.currency_code === "crc",
        )
        return price ? Number(price.amount) : null
      }
      return {
        baseCrc: Number(
          variant.price_set.prices.find(
            (p) => !p.price_list_id && p.currency_code === "crc",
          )?.amount,
        ),
        baseUsd: Number(
          variant.price_set.prices.find(
            (p) => !p.price_list_id && p.currency_code === "usd",
          )?.amount,
        ),
        regular: listAmount("REGULAR list"),
        special: listAmount("SPECIAL list"),
      }
    }

    const placeOrder = async () => {
      const cart = (
        await api.post(
          "/store/carts",
          {
            region_id: regionId,
            email: "p@test.cr",
            shipping_address: {
              first_name: "Cliente",
              province: "CR-H", // Pablo completion guard applies to CRC carts
              address_1: "100m sur",
              country_code: "cr",
            },
          },
          storeHeaders(),
        )
      ).data.cart
      await api.post(
        `/store/carts/${cart.id}/line-items`,
        { variant_id: variantId, quantity: 15 },
        storeHeaders(),
      )
      const pc = (
        await api.post("/store/payment-collections", { cart_id: cart.id }, storeHeaders())
      ).data.payment_collection
      await api.post(
        `/store/payment-collections/${pc.id}/payment-sessions`,
        { provider_id: "pp_system_default" },
        storeHeaders(),
      )
      const done = await api.post(`/store/carts/${cart.id}/complete`, {}, storeHeaders())
      return done.data.order as { id: string; items: { unit_price: number }[] }
    }

    // NOTE: the test runner snapshots the DB after beforeAll and RESTORES it
    // before every test — mutations do not survive between tests, so every
    // test below is self-contained (does its own edit when it needs one).

    it("shows only CRC in the row (tests 1-2): three correct prices, USD never leaks", async () => {
      const row = await getRow()
      expect(row).toBeDefined()
      expect(row.household).toBe(HOUSEHOLD)
      expect(row.regular).toBe(REGULAR)
      expect(row.special).toBe(SPECIAL)
      expect([row.household, row.regular, row.special]).not.toContain(USD_BASE)
    })

    it("edits update the NATIVE base price and both price lists (tests 3-5), USD base untouched", async () => {
      const res = await setPrices(1600, 1400, 1250)
      expect(res.data.changed).toBe(3)

      const native = await nativeAmounts()
      expect(native.baseCrc).toBe(1600)
      expect(native.regular).toBe(1400)
      expect(native.special).toBe(1250)
      expect(native.baseUsd).toBe(USD_BASE) // replace semantics must preserve it
    })

    it("store API returns the new prices per tier (test 6)", async () => {
      await setPrices(1600, 1400, 1250)
      // guest
      const guest = await api.get(
        `/store/products?handle=tomate&region_id=${regionId}&fields=*variants.calculated_price`,
        storeHeaders(),
      )
      expect(
        guest.data.products[0].variants[0].calculated_price.calculated_amount,
      ).toBe(1600)

      // REGULAR customer
      const reg = await api.post(
        "/auth/customer/emailpass/register",
        { email: "r@test.cr", password: "secret-test" },
        storeHeaders(),
      )
      await api.post(
        "/store/customers",
        { email: "r@test.cr" },
        storeHeaders({ Authorization: `Bearer ${reg.data.token}` }),
      )
      const { data: found } = await api.get(
        "/admin/customers?email=r%40test.cr",
        adminHeaders,
      )
      await api.post(
        `/admin/customer-groups/${regularGroupId}/customers`,
        { add: [found.customers[0].id] },
        adminHeaders,
      )
      const login = await api.post(
        "/auth/customer/emailpass",
        { email: "r@test.cr", password: "secret-test" },
        storeHeaders(),
      )
      const asReg = await api.get(
        `/store/products?handle=tomate&region_id=${regionId}&fields=*variants.calculated_price`,
        storeHeaders({ Authorization: `Bearer ${login.data.token}` }),
      )
      expect(
        asReg.data.products[0].variants[0].calculated_price.calculated_amount,
      ).toBe(1400)
    })

    it("every real change is audited; identical saves add nothing (tests 7-8, 15)", async () => {
      const history = async () =>
        (
          await api.get(`/admin/produce-prices/${variantId}/history`, adminHeaders)
        ).data.changes as { tier: string; previous_amount: number | null; new_amount: number | null }[]

      await setPrices(1600, 1400, 1250)
      const initial = await history()
      expect(initial.length).toBe(3) // the 1600/1400/1250 edit
      expect(initial.map((c) => c.tier).sort()).toEqual([
        "HOUSEHOLD",
        "REGULAR",
        "SPECIAL",
      ])
      const household = initial.find((c) => c.tier === "HOUSEHOLD")!
      expect(household.previous_amount).toBe(HOUSEHOLD)
      expect(household.new_amount).toBe(1600)

      // identical save → no new rows
      const res = await setPrices(1600, 1400, 1250)
      expect(res.data.changed).toBe(0)
      expect((await history()).length).toBe(3)

      // history endpoint matches the module's persisted rows (test 15)
      const container = getContainer()
      const priceHistory = container.resolve("price_history") as {
        listPriceChanges: (f: Record<string, unknown>) => Promise<unknown[]>
      }
      const persisted = await priceHistory.listPriceChanges({ variant_id: variantId })
      expect(persisted.length).toBe(3)
    })

    it("rejects manipulated ids and bad amounts (test 9) and unauthorized access (test 10)", async () => {
      // unknown variant
      await expect(
        api.post(
          "/admin/produce-prices/variant_inexistente",
          { household: 1, regular: 1, special: 1 },
          adminHeaders,
        ),
      ).rejects.toMatchObject({ response: { status: 404 } })
      // extra key (attempted price-list override) — strict schema
      await expect(
        api.post(
          `/admin/produce-prices/${variantId}`,
          { household: 1600, regular: 1400, special: 1250, price_list_id: "plist_hack" },
          adminHeaders,
        ),
      ).rejects.toMatchObject({ response: { status: 400 } })
      // negative + non-numeric
      await expect(
        api.post(
          `/admin/produce-prices/${variantId}`,
          { household: -5, regular: 1400, special: 1250 },
          adminHeaders,
        ),
      ).rejects.toMatchObject({ response: { status: 400 } })
      await expect(
        api.post(
          `/admin/produce-prices/${variantId}`,
          { household: "abc", regular: 1400, special: 1250 },
          adminHeaders,
        ),
      ).rejects.toMatchObject({ response: { status: 400 } })
      // no auth
      await expect(
        api.post(`/admin/produce-prices/${variantId}`, {
          household: 1,
          regular: 1,
          special: 1,
        }),
      ).rejects.toMatchObject({ response: { status: 401 } })
      await expect(api.get("/admin/produce-prices")).rejects.toMatchObject({
        response: { status: 401 },
      })
    })

    it("historical orders keep old prices; new orders get new ones (tests 12-13)", async () => {
      const before = await placeOrder()
      expect(before.items[0]!.unit_price).toBe(HOUSEHOLD) // guest → fixture base

      await setPrices(1700, 1500, 1350)

      const after = await placeOrder()
      expect(after.items[0]!.unit_price).toBe(1700)

      const reread = await api.get(
        `/admin/orders/${before.id}?fields=id,*items`,
        adminHeaders,
      )
      expect(reread.data.order.items[0].unit_price).toBe(HOUSEHOLD)
    })

    it("handles large and decimal CRC amounts without precision errors (test 14)", async () => {
      const res = await setPrices(25_000_000, 1234.1, 1150.55)
      expect(res.data.changed).toBe(3)
      const native = await nativeAmounts()
      expect(native.baseCrc).toBe(25_000_000)
      expect(native.regular).toBe(1234.1)
      expect(native.special).toBe(1150.55)
      // >2 decimals rejected
      await expect(
        api.post(
          `/admin/produce-prices/${variantId}`,
          { household: 1500, regular: 1300.123, special: 1150 },
          adminHeaders,
        ),
      ).rejects.toMatchObject({ response: { status: 400 } })
    })

    it("rollback (P2C): a mid-workflow failure restores prices and leaves no partial history", async () => {
      const container = getContainer()
      const before = await nativeAmounts()

      // Base price ids (step 1 needs the real rows; step 2 gets a bogus
      // price id so it fails AFTER step 1 has already executed)
      const query = container.resolve(ContainerRegistrationKeys.QUERY)
      const { data } = await query.graph({
        entity: "variant",
        fields: [
          "id",
          "price_set.prices.id",
          "price_set.prices.amount",
          "price_set.prices.currency_code",
          "price_set.prices.price_list_id",
        ],
        filters: { id: variantId },
      })
      const basePrices = (
        data[0] as unknown as {
          price_set: {
            prices: {
              id: string
              amount: number
              currency_code: string
              price_list_id: string | null
            }[]
          }
        }
      ).price_set.prices
        .filter((p) => !p.price_list_id)
        .map((p) => ({
          id: p.id,
          currency_code: p.currency_code,
          amount: p.currency_code === "crc" ? 4444 : Number(p.amount),
        }))

      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const { updateProducePricesWorkflow } = require("../../src/workflows/update-produce-prices")
      // Failure injected in the LAST step (create against a nonexistent price
      // list) so steps 1-2 have already executed and must compensate.
      const { errors } = await updateProducePricesWorkflow(container).run({
        input: {
          variant_id: variantId,
          base_prices: basePrices, // step 1: would set base CRC to 4444
          list_updates: [
            {
              id: regularPriceListId,
              prices: [
                {
                  id: "price_inexistente",
                  amount: 1,
                  currency_code: "crc",
                  variant_id: variantId,
                },
              ],
            },
          ],
          list_creates: [
            {
              id: "plist_inexistente",
              prices: [
                { amount: 1, currency_code: "crc", variant_id: variantId },
              ],
            },
          ],
        },
        throwOnError: false,
      })
      expect(errors.length).toBeGreaterThan(0)

      // step 1's compensation must have restored the base price
      const after = await nativeAmounts()
      expect(after.baseCrc).toBe(before.baseCrc)
      expect(after.baseUsd).toBe(before.baseUsd)
      expect(after.regular).toBe(before.regular)
      expect(after.special).toBe(before.special)

      // history is written after the workflow by the route — a workflow
      // failure therefore leaves zero rows, partial or otherwise
      const priceHistory = container.resolve("price_history") as {
        listPriceChanges: (f: Record<string, unknown>) => Promise<unknown[]>
      }
      expect(await priceHistory.listPriceChanges({ variant_id: variantId })).toHaveLength(0)
    })

    it("a failure does not present partial success (test 11): missing tier list blocks BEFORE any write", async () => {
      const before = await nativeAmounts()
      await deletePriceListsWorkflow(getContainer()).run({
        input: { ids: [specialPriceListId] },
      })

      let status: number | undefined
      let message = ""
      try {
        await setPrices(9999, 8888, 7777)
      } catch (e) {
        const err = e as { response: { status: number; data: { message: string } } }
        status = err.response.status
        message = err.response.data.message
      }
      expect(status).toBe(400)
      expect(message).toMatch(/price list/i)

      const after = await nativeAmounts()
      expect(after.baseCrc).toBe(before.baseCrc) // nothing changed
      expect(after.regular).toBe(before.regular)
    })
  },
})
