# Catalog UI Specification

**Status:** authoritative
**Last updated:** 2026-08

This document is the source of truth for the customer-facing catalog and cart experience. Where any other document conflicts with this one on catalog UI, this document wins.

Visual references: Auto Mercado (simplicity and structure), Baldor (add button and filter panel).

---

## 1. Grid

- **Mobile: exactly 2 cards per row.** Not 1, not 3.
- **Desktop: 4 or more per row.**
- Cards in a row are equal height regardless of name length.

---

## 2. Product card

The card contains **only** these five elements:

1. Product photo on a white or near-white background
2. Product name
3. Unit of sale (kilo, unidad, caja, bandeja, saco, rollo, malla)
4. Price
5. Circular "+" add button — discreet but unmistakable, positioned in a consistent corner

**Explicitly forbidden on cards:**
- Star ratings
- Review counts
- Favorite / heart / wishlist icons
- Badges beyond availability state

The unit of sale is always visible. It is not a detail-page-only field — the customer must know what ₡2,200 buys before adding.

---

## 3. The core interaction

This is the most important behavior in the application.

**Adding:**
- Tapping "+" adds one unit of the product to the cart
- The customer **never leaves the catalog**. No navigation, no route change, no interrupting modal
- The catalog scroll position is preserved

**After adding:**
- The "+" button is **replaced in place** by a quantity stepper: `−` / quantity with unit / `+`
- The quantity displays with its unit — "2 kg", "1 malla", "3 unidades"
- The stepper persists for as long as the item is in the cart

**Why this matters:** the visual difference between a card with a "+" and a card with a stepper is how the customer knows what is already in their cart without opening it. Cards that have been added must be visually distinct at a glance from cards that have not.

**Removing:**
- Decrementing to zero removes the item from the cart
- The card returns to showing the "+" button

**State persistence:** cart state survives navigation to the product detail page and back, and survives page refresh.

---

## 4. Cart side panel

- Slides in over the catalog from the side
- Does not navigate away — the catalog remains behind it
- Shows: line items with quantity, unit and line subtotal; subtotal; shipping; IVA displayed separately; total
- Primary action button: "Continuar al pago"
- Shows the minimum order threshold and how far the customer is from meeting it when below
- Closing returns to the catalog with scroll position and state intact

---

## 5. Product detail page

Reached by tapping the **card body**, never the "+" button. The "+" must not trigger navigation.

Contains:
- **Swipeable photo carousel** with position indicators (cards show one photo; detail shows several)
- Product name, unit of sale, price
- Short description
- The same add / quantity stepper control as the card
- Returning to the catalog preserves cart state and scroll position

---

## 6. Search and filters

- Search bar in the top bar, always visible
- Filters by category: frutas, verduras, hierbas
- Filter interaction follows the Baldor pattern — a clean panel, not a cluttered sidebar
- Filtering does not clear the cart or reset quantities

---

## 7. Availability

- Products are marked available or unavailable by the merchant; there is no counted inventory
- Unavailable products remain visible but cannot be added — the "+" is replaced by an "agotado" state
- **Every attempt to add an unavailable product is logged** as lost demand (see analytics)

---

## 8. Brand and visual direction

The Notorious Fruits logo is gold on black: a condensed serif wordmark with a script "Fruits".

- **Black and gold carry the brand:** top bar, primary buttons, payment page, order confirmation
- **Catalog surfaces stay light.** Product photography needs white or near-white backgrounds to read as fresh
- **Gold is the action color:** add buttons, price emphasis, quantity indicators
- Green may appear as a functional accent only (availability, confirmation). This is not a green brand
- Sentence case throughout. Spanish (Costa Rica). Prices in colones with thousands separators

---

## 9. Business rules surfaced in the UI

- **Minimum order:** ₡20,000 — communicated in the cart before checkout, not discovered at checkout
- **Shipping:** free — stated clearly, it is a selling point
- **Delivery:** San José, Alajuela, Cartago, Heredia only — province selection at checkout
- **IVA:** always displayed as a separate line, never folded into the subtotal

---

## 10. Out of scope for this specification

Do not build into the catalog: promotions, coupons, discount codes, wishlists, product reviews, customer accounts with order history, related-product recommendations, or tier pricing selection. Tier customers do not order through the storefront in the MVP.

---

## Open questions

- Final list of units of sale (pending client confirmation)
- Whether the ₡20,000 minimum is calculated before or after IVA
- Payment page route: `/pedido/:id/pagar` (ADR-0003) vs `/pedido/:token/pagar` (vertical slice) — must be reconciled
