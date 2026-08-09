---
status: accepted
date: 2026-08
---

> **Enmienda (reconciliación 2026-08).** Dos precisiones que antes vivían en
> otros documentos y se contradecían entre sí:
>
> - **La selección de método de pago (SINPE preseleccionado, tarjeta
>   secundaria) ocurre en la página de pago, NO en el checkout.** El checkout
>   no cobra ni ofrece métodos. Detalle en
>   [ADR-0007](0007-sinpe-primary-method-on-payment-page.md).
> - **La ruta de la página de pago es `/pedido/:token/pagar`**, con un token
>   opaco de 256 bits — nunca el id del pedido, que es enumerable. Detalle y
>   justificación en [ADR-0008](0008-payment-page-route-and-token.md). Las
>   menciones a `/pedido/:id/pagar` más abajo quedan superseded.

> **Estado de implementación (P3.4, 2026-08-04):** flujo B construido — al
> aprobar se crea el intent (si hay llaves) y el webhook `/hooks/onvo`
> (secreto constante-tiempo, idempotente por tabla `onvo_event`, ids
> persistidos en `onvo_payment`) es la única fuente de verdad del pago;
> probado con tests de integración (firma inválida 401, succeeded→PAID,
> duplicado no-op, failed recuperable). **La creación real de intents queda
> sin ejercitar hasta recibir las sandbox keys de la cuenta de Pablo** — sin
> llaves el adaptador se declara deshabilitado y la aprobación sigue
> funcionando con cobro manual.

# ADR 0003 — Pablo: momento del cobro con ONVO Pay y modelo de estados

Status: **decisión tomada, implementación sandbox pendiente de credenciales**
(P3.0, 2026-08-04). Fuentes: documentación oficial vigente de ONVO consultada
hoy — [API](https://docs.onvopay.com/en/api) ·
[manual capture](https://docs.onvopay.com/en/payments/manual-capture) ·
[webhooks](https://docs.onvopay.com/en/webhooks) ·
[testing](https://docs.onvopay.com/en/payments/testing).

## Capacidades confirmadas de ONVO

- REST API con JSON; llaves `onvo_test_` / `onvo_live_` (Bearer). Sandbox
  disponible.
- **Payment Intents** con ciclo de vida (`requires_capture`,
  `requires_payment_method`, `succeeded`, `canceled`), **Checkout Sessions**
  (hosted), Refunds (totales y parciales), SINPE Móvil, tarjeta.
- **Autorización y captura separadas**: `captureMethod: "manual"` al crear el
  intent; captura total o parcial (`amountToCapture`); cancelar libera
  fondos. **Restricción decisiva, cita textual**: *"Manual capture is only
  available for card payments in 100% API integrations"* — NO disponible
  para SINPE Móvil, SINPE PIN ni Credix, ni vía Checkout/SDK embebido. La
  expiración de la autorización NO está especificada en la doc.
- **Webhooks**: `payment-intent.succeeded` / `payment-intent.failed` /
  `payment-intent.deferred` (esperando confirmación externa — el caso SINPE),
  `checkout-session.succeeded`, `mobile-transfer.received`. Payload
  `{type, data}`; montos en **unidades menores** (500000 = ₡5.000,00);
  fechas ISO 8601 UTC. Verificación por header **`X-Webhook-Secret`**
  (secreto compartido — NO firma HMAC criptográfica). La doc exige procesar
  idempotente y tolerar eventos fuera de orden; no documenta política de
  reintentos.

## Decisión: Opción B — aprobar primero, pagar después

```
Cliente envía pedido → PENDING_REVIEW (sin cobro)
→ Pablo aprueba → APPROVED + se habilita el pago
→ cliente paga (ONVO: SINPE o tarjeta) → webhook confirma → PAID
→ PREPARING → OUT_FOR_DELIVERY → DELIVERED
```

Por qué B y no A (la preferida a priori del brief):

1. **A excluye SINPE.** La captura manual es solo-tarjeta; SINPE Móvil es el
   método dominante en CR (~76% de adultos, playbook). Un flujo A-solo-tarjeta
   o bifurcado por método duplica estados y empeora la UX del método más usado.
2. **Expiración de autorización sin documentar.** El negocio de Pablo revisa
   pedidos a ritmo humano; una autorización que expira en ventana desconocida
   es una captura fallida esperando suceder.
3. **B refleja el negocio**: nadie paga un pedido que Pablo aún no confirmó —
   elimina las devoluciones frecuentes que Pablo explícitamente quiere evitar.

Costo asumido: un segundo paso para el cliente (pagar tras la aprobación, en
`/pedido/:id/pagar` con token de acceso). Mitigación: el enlace va en la
pantalla de confirmación y Pablo puede reenviarlo por WhatsApp (manual en P3).

C (cobrar y devolver) queda descartada para el flujo normal: la API de
refunds existe y se usará solo para el caso excepcional documentado.

## Estados resultantes

Tres ejes separados (nunca un campo único):

- **Operativo** (`order.metadata.operational_status` + fila por transición en
  el módulo `order_status_history`): `PENDING_REVIEW → APPROVED → PREPARING →
  OUT_FOR_DELIVERY → DELIVERED`, con `REJECTED` (razón obligatoria) desde
  revisión y `CANCELLED` excepcional (razón). `OUT_FOR_DELIVERY`/`DELIVERED`
  son la interpretación provisional del "cuando llegó" del cliente
  (documentado; no se agregó estado `ARRIVED`).
- **Pago** (`order.metadata.payment_state` + ids ONVO persistidos):
  `NOT_STARTED → PAYMENT_PENDING → PAID | FAILED` (+ `REFUND_PENDING →
  REFUNDED` excepcional). `payment-intent.deferred` de SINPE mantiene
  `PAYMENT_PENDING`. El callback del navegador jamás confirma pago — solo el
  webhook.
- **Fulfillment**: el nativo de Medusa, sin modificar.

Transiciones válidas (guardas server-side; todo lo demás → 400):

```
PENDING_REVIEW → APPROVED | REJECTED
APPROVED       → PREPARING | CANCELLED
PREPARING      → OUT_FOR_DELIVERY | CANCELLED
OUT_FOR_DELIVERY → DELIVERED
REJECTED / DELIVERED / CANCELLED → (terminal; reapertura solo administrativa explícita)
```

Cada transición registra: estado anterior, nuevo, timestamp, actor, origen,
razón (obligatoria en REJECTED/CANCELLED) — la base de los KPIs pedidos
(tiempos entre estados, tasa de rechazo, tasa de pagos fallidos).

## Supuestos provisionales registrados

1. ~~**Mínimo ₡20.000 sobre subtotal de productos antes de IVA** — pendiente
   confirmar antes/después de IVA.~~ **RESUELTO**: confirmado pre-IVA por el
   cliente (2026-08). Ver [ADR-0013](0013-minimum-order-pre-tax.md).
2. **Tasa de IVA = fixture de desarrollo etiquetada**, no regla fiscal.
   Sigue siendo **bloqueante de producción**, pero por una razón más precisa
   que la tasa: la clasificación CABYS por producto determina si aplica 1%
   (canasta básica) o 13%. Ver
   [ADR-0012](0012-iva-rate-is-a-development-fixture.md).
3. Verificación de webhook por secreto compartido (límite de ONVO): se
   compensa con HTTPS, secreto fuerte, comparación constante e idempotencia
   estricta (tabla de eventos procesados).

## Bloqueo reportado

**Credenciales sandbox de la cuenta ONVO de Pablo** (`onvo_test_...` +
webhook secret). La cuenta pertenece al cliente; no se usan cuentas del
desarrollador. Hasta recibirlas, P3.4 se implementa como adaptador
explícitamente incompleto detrás de configuración (`ONVO_SECRET_KEY` ausente
→ flujo de pago deshabilitado con mensaje claro) y las pruebas 22–29 y 32 del
brief quedan pendientes de sandbox real.
