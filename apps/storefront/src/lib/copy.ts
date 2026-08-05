import { getBrand } from "@/brand"

/**
 * Minimal copy layer: every customer-facing string lives here, resolved by
 * the brand's primary locale. Deliberately not a full i18n framework — two
 * locales, flat keys, zero runtime deps. Grows into the white-label i18n
 * seam when a client needs more.
 */

const es = {
  shop: "Tienda",
  cart: "Carrito",
  browse: "Ver productos",
  all_products: "Productos",
  search_placeholder: "Buscar productos…",
  search_none: "No encontramos productos para tu búsqueda.",
  no_products: "Aún no hay productos.",
  no_image: "sin foto",
  add_to_cart: "Agregar al carrito",
  adding: "Agregando…",
  added: "Agregado ✓",
  select_options: "Elige una opción",
  cart_empty: "Tu carrito está vacío",
  cart_title: "Carrito",
  subtotal: "Subtotal",
  tax: "IVA",
  shipping: "Envío",
  free: "Gratis",
  total: "Total",
  checkout: "Hacer pedido",
  minimum_missing: (missing: string, minimum: string) =>
    `El pedido mínimo es de ${minimum}. Te faltan ${missing} para continuar.`,
  checkout_title: "Completar pedido",
  contact_block: "Tus datos y entrega",
  full_name: "Nombre completo",
  phone: "Teléfono",
  email: "Correo electrónico",
  province: "Provincia",
  province_placeholder: "Elige tu provincia",
  address: "Dirección exacta",
  address_hint: "Señas: barrio, calle, casa…",
  directions: "Indicaciones adicionales (opcional)",
  notes: "Notas del pedido (opcional)",
  submit_order: "Enviar pedido",
  submitting: "Enviando…",
  order_received_title: "¡Pedido recibido!",
  order_received_body:
    "Vamos a revisarlo y te contactaremos para confirmar la entrega y el pago.",
  order_number: "Pedido",
  keep_shopping: "Seguir comprando",
  payment_after_approval:
    "El pago se coordina después de que confirmemos tu pedido.",
  coverage_note: "Entregamos en San José, Alajuela, Cartago y Heredia.",
  error_generic: "Algo salió mal — intenta de nuevo.",
} as const

const en = {
  shop: "Shop",
  cart: "Cart",
  browse: "Browse the collection",
  all_products: "All products",
  search_placeholder: "Search products…",
  search_none: "No products match your search.",
  no_products: "No products yet.",
  no_image: "no image",
  add_to_cart: "Add to cart",
  adding: "Adding…",
  added: "Added ✓",
  select_options: "Select options",
  cart_empty: "Your cart is empty",
  cart_title: "Cart",
  subtotal: "Subtotal",
  tax: "Tax",
  shipping: "Shipping",
  free: "Free",
  total: "Total",
  checkout: "Checkout",
  minimum_missing: (missing: string, minimum: string) =>
    `The minimum order is ${minimum}. You need ${missing} more to continue.`,
  checkout_title: "Checkout",
  contact_block: "Contact & delivery",
  full_name: "Full name",
  phone: "Phone",
  email: "Email",
  province: "Province",
  province_placeholder: "Choose your province",
  address: "Address",
  address_hint: "Street, number…",
  directions: "Additional directions (optional)",
  notes: "Order notes (optional)",
  submit_order: "Submit order",
  submitting: "Submitting…",
  order_received_title: "Order received!",
  order_received_body:
    "We'll review it and contact you to confirm delivery and payment.",
  order_number: "Order",
  keep_shopping: "Keep shopping",
  payment_after_approval: "Payment is arranged after we confirm your order.",
  coverage_note: "",
  error_generic: "Something went wrong — please try again.",
} as const

export type Copy = typeof es

export function getCopy(): Copy {
  const brand = getBrand()
  return brand.locales[0] === "es" ? es : (en as unknown as Copy)
}
