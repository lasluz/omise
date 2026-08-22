import { loadEnv, defineConfig } from '@medusajs/framework/utils'

loadEnv(process.env.NODE_ENV || 'development', process.cwd())

/**
 * Payment providers register only when their keys exist, so the repo still
 * boots from a fresh clone with zero secrets; `pp_system_default` always
 * remains for dev flows. TEST keys only during development — the merchant
 * accounts (and their live keys) belong to the client.
 */
const paymentProviders = [
  ...(process.env.STRIPE_API_KEY
    ? [
        {
          resolve: "@medusajs/medusa/payment-stripe",
          id: "stripe",
          options: {
            apiKey: process.env.STRIPE_API_KEY,
            webhookSecret: process.env.STRIPE_WEBHOOK_SECRET,
          },
        },
      ]
    : []),
  // ONVO as a native provider (ADR-0006) — without it Medusa never records a
  // payment and every order reads `not_paid` however much money arrived.
  ...(process.env.ONVO_SECRET_KEY
    ? [
        {
          resolve: "./src/modules/onvo-payment",
          id: "onvo",
          options: {
            secretKey: process.env.ONVO_SECRET_KEY,
            apiUrl: process.env.ONVO_API_URL,
          },
        },
      ]
    : []),
]

module.exports = defineConfig({
  projectConfig: {
    databaseUrl: process.env.DATABASE_URL,
    http: {
      storeCors: process.env.STORE_CORS!,
      adminCors: process.env.ADMIN_CORS!,
      authCors: process.env.AUTH_CORS!,
      jwtSecret: process.env.JWT_SECRET,
      cookieSecret: process.env.COOKIE_SECRET,
    }
  },
  modules: [
    {
      resolve: "./src/modules/made-to-order",
    },
    {
      resolve: "./src/modules/price-history",
    },
    {
      resolve: "./src/modules/produce-catalog",
    },
    {
      resolve: "./src/modules/order-status-history",
    },
    {
      resolve: "./src/modules/onvo",
    },
    ...(paymentProviders.length
      ? [
          {
            resolve: "@medusajs/medusa/payment",
            options: { providers: paymentProviders },
          },
        ]
      : []),
  ],
})
