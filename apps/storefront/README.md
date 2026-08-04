# @omise/storefront — custom Next.js storefront

Presentation only: brand, content, product rendering, cart/checkout UX.
All commerce truth (pricing, totals, inventory, payment state) comes from
`@omise/commerce` via the store API — this app never computes money.

## White-label seam

The build is brand-agnostic. A typed `StorefrontConfig` (`src/brand/`) carries
name, colors, typography, market, locales, and feature flags; `STOREFRONT_BRAND`
selects which brand renders. Two demo brands exist to prove the seam:

```bash
STOREFRONT_BRAND=omise-demo yarn dev   # boutique/jewelry reference
STOREFRONT_BRAND=verde yarn dev        # produce-flavored second brand
```

## Local development

```bash
cp .env.example .env.local   # backend URL + publishable key
yarn dev                     # http://localhost:8000
```

Requires `@omise/commerce` running on :9000 with a publishable API key
(Medusa Admin → Settings → Publishable API Keys).
