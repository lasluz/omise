---
status: shipped
---

# Pablo P3 — Matriz de decisión

Traduce cada respuesta de la sesión de descubrimiento
(`sales/clients/pablo/p3-discovery-session.md`) a su consecuencia de
implementación. Ninguna celda de "decisión confirmada" está llena todavía —
eso es el punto: **P3 no arranca hasta llenarlas.**

## Matriz

| Pregunta | Decisión confirmada | Consecuencia técnica | ¿Bloquea P3? | Implementación mínima | Riesgo si se asume mal |
|---|---|---|---|---|---|
| A. Nombres de tiers | **Hogar / Regular / Especial** (2026-08-04) | Copy de `src/brand/` + labels de la pantalla Precios | No (copy provisional aguanta) | Reemplazo de strings | Bajo — cosmético |
| A5. ¿Precio especial privado? | **Sí — no mostrar públicamente** | Si es privado: catálogo sin sesión muestra solo precio hogar (ya es el comportamiento nativo); no exponer tiers en UI | No | Nada — ya funciona así | Medio — mostrar precios especiales públicamente molestaría a Pablo con sus clientes |
| B. ¿Precio incluye IVA? | **IVA como línea separada; tasa pendiente de contador** | Incluido → mostrar total directo (config actual: sin tasas en región CR). No incluido → configurar tax region CR + desglose ANTES de producción | **Sí para producción**, no para construir P3 | Incluido: nada. No incluido: tax rate CR + UI de desglose | **Alto** — números equivocados frente al cliente final |
| C. Método de cobro | **ONVO Pay (SINPE+tarjeta), flujo B: aprobar→pagar (ADR-0003)** | Fuera del sistema (efectivo/SINPE manual) → checkout termina en "pedido enviado" (flujo actual). SINPE con instrucciones → pantalla de confirmación con datos + estado pago-pendiente | **Sí** — define el final del checkout | Texto de instrucciones en la confirmación | Alto — cobrar mal = no cobrar |
| D. Monto mínimo | **₡20.000 (supuesto: pre-IVA, por confirmar)** | Validación backend en completar carrito + mensaje en checkout | No (se agrega después sin romper) | Un check server-side + copy | Bajo |
| E. Aprobación de pedido | **Opción 2: Pablo revisa y confirma; cobertura Heredia/Alajuela/Cartago/San José** | Opción 1 → orden confirmada al enviar (flujo actual). Opción 2 → estado "SUBMITTED"/revisión (metadata u orden draft) + acción de Pablo en Admin. Opción 3 → edición de orden + aceptación del cliente (**spike aparte**). Opción 4 → estado pago-pendiente + confirmación manual | **Sí** — define estados y mensajes | Opción 1: nada. Opción 2: metadata + filtro en Admin | Alto — prometer "confirmado" cuando Pablo aún no revisó |
| F. Peso variable | **FIJO — 2 kg pedidos = 2 kg entregados; diferencias excepcionales = devolución manual** | FIJO → nada. APROXIMADO → copy "monto estimado" + total puede variar (sin recálculo en v1). PESO FINAL VARIABLE → edición de orden post-alistado + recobro — **spike dedicado antes de checkout** (punto más débil del fit Medusa, ADR-0001 Q7) | **Sí si es VARIABLE** | FIJO/APROX: copy. VARIABLE: no construir checkout todavía | **El más alto de todos** — el modelo de pedido/cobro entero depende de esto |

## Variantes de alcance para P3 (elegir según la matriz)

### P3-A — Pedido simple sin pago (la más probable hoy)
Aplica si: cobro fuera del sistema + monto fijo (F=FIJO) + confirmación
inmediata (E=1) o solicitud simple.
Alcance: storefront español (marca `verde` → región CR), catálogo + búsqueda
`q=`, carrito, checkout de invitado en una pantalla (nombre/teléfono/
dirección/notas), pedido enviado con confirmación clara, visible para Pablo
en el Admin. Sin pago online, sin estados nuevos.

### P3-B — Pedido sujeto a aprobación
Aplica si: E=2 (Pablo revisa) o E=4 (pago confirma).
Alcance: P3-A **más** estado de revisión (metadata `order_status:
SUBMITTED → CONFIRMED/REJECTED`), acción de Pablo en el Admin, y copy de
confirmación que diga "solicitud recibida", no "pedido confirmado".
Costo extra: ~1 fase corta sobre P3-A.

### P3-C — Monto variable o pago complejo
Aplica si: F=VARIABLE, o E=3 (Pablo ajusta y el cliente acepta), o pago
antes de preparar.
**Recomendación: spike adicional ANTES de construir checkout** — requiere
edición de órdenes post-pedido, autorización/captura parcial o recobro, y
notificación al cliente. Es el escenario donde el ADR-0001 dejó abierta la
puerta a backend custom para el vertical. No estimar sin el spike.

## Cómo usar esto

1. Correr la sesión con Pablo (guion en `sales/clients/pablo/`).
2. Llenar la columna "Decisión confirmada".
3. Elegir variante A/B/C.
4. Escribir el prompt de P3 sobre esa variante — no antes.
