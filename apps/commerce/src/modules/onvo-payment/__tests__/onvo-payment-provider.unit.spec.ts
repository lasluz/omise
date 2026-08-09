import { MedusaError, PaymentSessionStatus } from "@medusajs/framework/utils"
import OnvoPaymentProviderService from "../service"
import { toMinorUnits, type OnvoApi, type OnvoIntent, type OnvoIntentStatus } from "../client"

/**
 * Provider contract tests (ADR-0006). ONVO itself is faked: these assert the
 * mapping between ONVO's intent lifecycle and Medusa's payment states, which
 * is the part that is ours to get wrong. Real sandbox traffic is a separate,
 * still-unexercised step — see the tunnel work in the README.
 */

function intent(over: Partial<OnvoIntent> = {}): OnvoIntent {
  return {
    id: "pi_1",
    status: "processing",
    amount: 2_260_000,
    currency: "CRC",
    ...over,
  }
}

function makeProvider(over: Partial<OnvoApi> = {}) {
  const api: jest.Mocked<OnvoApi> = {
    createIntent: jest.fn().mockResolvedValue(intent()),
    retrieveIntent: jest.fn().mockResolvedValue(intent()),
    updateIntent: jest.fn().mockResolvedValue(intent()),
    captureIntent: jest.fn().mockResolvedValue(intent({ status: "succeeded" })),
    cancelIntent: jest.fn().mockResolvedValue(intent({ status: "canceled" })),
    refundIntent: jest
      .fn()
      .mockResolvedValue({ id: "re_1", status: "succeeded", amount: 2_260_000 }),
    ...over,
  } as jest.Mocked<OnvoApi>

  const service = new OnvoPaymentProviderService(
    { logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } as never },
    { secretKey: "onvo_test_secret_key_fake" },
    api,
  )
  return { service, api }
}

describe("toMinorUnits", () => {
  it("converts colones to minor units", () => {
    expect(toMinorUnits(22_600)).toBe(2_260_000)
    expect(toMinorUnits(0)).toBe(0)
  })

  it("survives the classic float representation of a 2-decimal amount", () => {
    expect(toMinorUnits(1_000.07)).toBe(100_007)
  })

  it("refuses an amount it cannot represent without loss", () => {
    expect(() => toMinorUnits(10.001)).toThrow(MedusaError)
  })
})

describe("options validation", () => {
  it("rejects a provider configured without a secret key", () => {
    expect(() => OnvoPaymentProviderService.validateOptions({})).toThrow(MedusaError)
  })

  it("accepts a provider with a secret key", () => {
    expect(() =>
      OnvoPaymentProviderService.validateOptions({ secretKey: "onvo_test_x" }),
    ).not.toThrow()
  })

  it("is registered under the identifier medusa-config expects", () => {
    expect(OnvoPaymentProviderService.identifier).toBe("onvo")
  })
})

describe("initiatePayment", () => {
  it("creates the intent in minor units and returns its id", async () => {
    const { service, api } = makeProvider()
    const out = await service.initiatePayment({
      amount: 22_600,
      currency_code: "crc",
      data: { session_id: "payses_1" },
    })

    expect(api.createIntent).toHaveBeenCalledWith(
      expect.objectContaining({ amountMinor: 2_260_000, currency: "crc" }),
    )
    expect(out.id).toBe("pi_1")
    // SINPE completes out of band — never "authorized" on creation.
    expect(out.status).toBe(PaymentSessionStatus.PENDING_AUTHORIZATION)
  })

  it("carries the session id into ONVO metadata so the webhook can resolve it", async () => {
    const { service, api } = makeProvider()
    await service.initiatePayment({
      amount: 100,
      currency_code: "crc",
      data: { session_id: "payses_abc" },
    })
    expect(api.createIntent).toHaveBeenCalledWith(
      expect.objectContaining({
        metadata: expect.objectContaining({ session_id: "payses_abc" }),
      }),
    )
  })
})

describe("authorizePayment", () => {
  // The five states ONVO documents, plus requires_capture from the
  // manual-capture page (card-only, ADR-0003).
  const cases: [OnvoIntentStatus, PaymentSessionStatus][] = [
    ["succeeded", PaymentSessionStatus.CAPTURED],
    ["requires_capture", PaymentSessionStatus.AUTHORIZED],
    ["processing", PaymentSessionStatus.PENDING_AUTHORIZATION],
    ["requires_payment_method", PaymentSessionStatus.PENDING_AUTHORIZATION],
    ["canceled", PaymentSessionStatus.CANCELED],
  ]

  it.each(cases)("maps ONVO %s to %s", async (onvoStatus, expected) => {
    const { service } = makeProvider({
      retrieveIntent: jest.fn().mockResolvedValue(intent({ status: onvoStatus })),
    })
    const out = await service.authorizePayment({ data: { id: "pi_1" } })
    expect(out.status).toBe(expected)
  })

  it("maps requires_action to REQUIRES_MORE so 3DS can be prompted", async () => {
    const { service } = makeProvider({
      retrieveIntent: jest.fn().mockResolvedValue(intent({ status: "requires_action" })),
    })
    const out = await service.authorizePayment({ data: { id: "pi_1" } })
    // Not PENDING_AUTHORIZATION: that would leave the storefront with nothing
    // to prompt and the card payment would hang forever.
    expect(out.status).toBe(PaymentSessionStatus.REQUIRES_MORE)
  })

  it("treats an undocumented status as not-yet-paid rather than crashing", async () => {
    const { service } = makeProvider({
      retrieveIntent: jest.fn().mockResolvedValue(
        // Cast on purpose: the union is strict so our own literals stay
        // checked, and this simulates a state ONVO adds after we ship.
        intent({ status: "some_future_onvo_state" as OnvoIntentStatus }),
      ),
    })
    const out = await service.authorizePayment({ data: { id: "pi_1" } })
    expect(out.status).toBe(PaymentSessionStatus.PENDING_AUTHORIZATION)
  })

  it("refuses a session with no ONVO intent id", async () => {
    const { service } = makeProvider()
    await expect(service.authorizePayment({ data: {} })).rejects.toThrow(MedusaError)
  })
})

describe("capturePayment", () => {
  it("does not call capture for an already-succeeded (SINPE) intent", async () => {
    const { service, api } = makeProvider({
      retrieveIntent: jest.fn().mockResolvedValue(intent({ status: "succeeded" })),
    })
    const out = await service.capturePayment({ data: { id: "pi_1" } })
    expect(api.captureIntent).not.toHaveBeenCalled()
    expect((out.data as { status: string }).status).toBe("succeeded")
  })

  it("captures a card intent sitting in requires_capture", async () => {
    const { service, api } = makeProvider({
      retrieveIntent: jest.fn().mockResolvedValue(intent({ status: "requires_capture" })),
    })
    await service.capturePayment({ data: { id: "pi_1" } })
    expect(api.captureIntent).toHaveBeenCalledWith("pi_1")
  })

  it("refuses to report a capture for an intent that never succeeded", async () => {
    const { service } = makeProvider({
      retrieveIntent: jest.fn().mockResolvedValue(intent({ status: "processing" })),
    })
    await expect(service.capturePayment({ data: { id: "pi_1" } })).rejects.toThrow(
      MedusaError,
    )
  })
})

describe("refundPayment", () => {
  it("refunds in minor units and keeps the intent id as the reference", async () => {
    const { service, api } = makeProvider()
    const out = await service.refundPayment({
      amount: 5_000,
      data: { id: "pi_1" },
    })
    expect(api.refundIntent).toHaveBeenCalledWith("pi_1", 500_000)
    expect((out.data as { id: string }).id).toBe("pi_1")
    expect((out.data as { last_refund_id: string }).last_refund_id).toBe("re_1")
  })

  it("rejects a non-positive refund", async () => {
    const { service, api } = makeProvider()
    await expect(
      service.refundPayment({ amount: 0, data: { id: "pi_1" } }),
    ).rejects.toThrow(MedusaError)
    expect(api.refundIntent).not.toHaveBeenCalled()
  })
})

describe("cancelPayment", () => {
  it("refuses to cancel money that already arrived", async () => {
    const { service, api } = makeProvider({
      retrieveIntent: jest.fn().mockResolvedValue(intent({ status: "succeeded" })),
    })
    await expect(service.cancelPayment({ data: { id: "pi_1" } })).rejects.toThrow(
      MedusaError,
    )
    expect(api.cancelIntent).not.toHaveBeenCalled()
  })

  it("is idempotent on an already-canceled intent", async () => {
    const { service, api } = makeProvider({
      retrieveIntent: jest.fn().mockResolvedValue(intent({ status: "canceled" })),
    })
    await service.cancelPayment({ data: { id: "pi_1" } })
    expect(api.cancelIntent).not.toHaveBeenCalled()
  })

  it("cancels an intent still awaiting payment", async () => {
    const { service, api } = makeProvider()
    await service.cancelPayment({ data: { id: "pi_1" } })
    expect(api.cancelIntent).toHaveBeenCalledWith("pi_1")
  })
})

describe("getWebhookActionAndData", () => {
  const payload = (type: string, metadata: Record<string, unknown> = { session_id: "payses_1" }) => ({
    data: { type, data: { id: "pi_1", amount: 2_260_000, metadata } },
    rawData: Buffer.from(""),
    headers: {},
  })

  it("maps a succeeded intent to a Medusa capture", async () => {
    const { service } = makeProvider()
    const res = await service.getWebhookActionAndData(payload("payment-intent.succeeded"))
    expect(res.action).toBe("captured")
    expect(res.data!.session_id).toBe("payses_1")
    expect(Number(res.data!.amount)).toBe(2_260_000)
  })

  it("maps a failed intent to failed", async () => {
    const { service } = makeProvider()
    const res = await service.getWebhookActionAndData(payload("payment-intent.failed"))
    expect(res.action).toBe("failed")
  })

  it("keeps a deferred SINPE transfer pending, never captured", async () => {
    const { service } = makeProvider()
    const res = await service.getWebhookActionAndData(payload("payment-intent.deferred"))
    expect(res.action).toBe("pending")
  })

  it("does not guess when the event carries no session id", async () => {
    const { service } = makeProvider()
    const res = await service.getWebhookActionAndData(payload("payment-intent.succeeded", {}))
    expect(res.action).toBe("not_supported")
    expect(res.data!.session_id).toBe("")
  })

  it("ignores event types it does not model", async () => {
    const { service } = makeProvider()
    const res = await service.getWebhookActionAndData(payload("mobile-transfer.received"))
    expect(res.action).toBe("not_supported")
  })
})
