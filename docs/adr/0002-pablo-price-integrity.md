---
status: shipped
---

# ADR 0002 — Integridad histórica de precios, tier aplicado y auditoría (Pablo)

Status: **shipped** (P2A, 2026-08-04, Medusa 2.18.0). Evidencia: verificación
en vivo por API + 9 tests de integración (`pablo-price-integrity.spec.ts`,
9/9 verdes contra base de datos real desechable).

## 1. Snapshot histórico de precios — NATIVO, verificado

Medusa congela el precio en el momento del pedido. Flujo probado en vivo y
en tests: orden a ₡1,300 → price list actualizado a ₡1,350 → la orden vieja
releída conserva ₡1,300 y total ₡2,600; la orden nueva usa ₡1,350.

Campos persistidos (verificados en Postgres, no en el Admin):

| Dato | Dónde vive |
|---|---|
| Precio unitario | `order_line_item.unit_price` (numeric) + `raw_unit_price` (jsonb BigNumber, precisión 20) |
| Cantidad | `order_item.quantity` + `raw_quantity` (BigNumber) |
| Identidad del producto | `order_line_item.product_id/product_title/variant_id/variant_sku/variant_title/variant_option_values` (denormalizados = snapshot de nombre y unidad de venta) |
| Subtotal/total de línea | calculados desde unit_price × quantity + filas de ajustes (`order_line_item_adjustment`) y de impuestos (`order_line_item_tax_line`) — las FILAS son el snapshot |
| Descuentos / impuestos | tablas de ajustes/tax lines por línea (vacías en el slice de Pablo: sin promos, tax region CR sin tasas aún) |
| Moneda | `order.currency_code` |

Sin flotantes: BigNumber en raw; test 10 prueba 3 × 1234.1 = 3702.3 exacto.

## 2. Tier aplicado — metadata de la orden, escrito server-side

Sin entidades nuevas: `order.metadata` vía subscriber `order.placed`
(`src/subscribers/order-placed.ts` → `src/utils/order-tier-snapshot.ts`):

```
applied_tier            HOUSEHOLD | REGULAR | SPECIAL
tier_customer_group_id  grupo que produjo el precio (null si HOUSEHOLD)
tier_price_list_id      price list activo del grupo (null si HOUSEHOLD)
is_guest_order          cliente sin cuenta registrada
```

Representa el momento del pedido: test 6 prueba que mover al cliente de
REGULAR a SPECIAL después NO reescribe el tier histórico. El grupo se lee
del dato `customer_group.metadata.price_tier` (sembrado), nunca del nombre.
Un solo subscriber maneja tier + bandera de revisión de alto valor
deliberadamente: ambos hacen read-modify-write de metadata y como
subscribers separados era una carrera de actualización perdida.

Ventana conocida y aceptada: el subscriber corre milisegundos después de
crear la orden; un cambio de grupo dentro de esa ventana se registraría con
el grupo nuevo. Irrelevante a escala de Pablo.

## 3. Auditoría de cambios de precio — módulo mínimo + captura en el borde

Medusa NO trae historial de precios (verificado: ninguna tabla de audit en
el esquema; los updates de price list reescriben la fila `price`).

- Módulo `price_history` (`src/modules/price-history/`): tabla
  `price_change` append-only: variante, SKU, tier, price list, moneda,
  monto anterior (null = creado), monto nuevo (null = borrado), quién
  (admin user id), cuándo, origen. Montos en bigNumber.
- Captura por middleware (`src/api/middlewares.ts`) en las rutas admin de
  precios (batch de price lists y updates de producto/variante): snapshot
  antes → diff después de responder → filas. **Cubre también las ediciones
  hechas desde el Admin nativo** — cierra el gap señalado en P1.
- Hallazgos de implementación: (a) la relación `variant→price_set.prices`
  devuelve SOLO precios base — los de price list se leen del lado del price
  list y se mapean por `price_set_id`; (b) la captura diferida no puede usar
  `req.scope` (transacción cerrada al terminar la respuesta) → contenedor
  global; (c) capturas serializadas en cola + retry ante "Transaction query
  already complete" (choque con transacciones de subscribers) — sin la cola
  se perdían filas bajo ediciones consecutivas (test 9 lo cubre).
- Verificado en vivo: `TOMATE-KG REGULAR 1320→1300` y `HOUSEHOLD 1500→1550`
  con actor y origen `admin-api`.

Límite aceptado: cambios hechos por llamadas directas a servicios de módulo
(scripts/seed) no pasan por HTTP y no se auditan salvo que registren con
`source: "seed"|"exec"`. El seed actual crea (no cambia) precios.

## 4. Regla de un solo grupo de precio — corregida y aplicada

Reproducción en 2.18 (en vivo): cliente en REGULAR+SPECIAL simultáneos →
**el bug histórico (medusa#11875/#13034: price lists ignorados) NO se
reproduce**; aplicó ₡1,150 (ganó el más barato). La regla se mantiene con
justificación corregida: con dos grupos, cuál precio gana es comportamiento
interno del motor (varía entre versiones), no un contrato de negocio, y el
tier del snapshot sería ambiguo.

Enforcement backend (`src/utils/tier-group-guard.ts` + middleware) en ambas
rutas admin (`customer-groups/:id/customers` y
`customers/:id/customer-groups`):

| Operación | Resultado |
|---|---|
| Agregar SPECIAL a cliente REGULAR | 400 con mensaje en español accionable |
| Agregar REGULAR a cliente SPECIAL | 400 (simétrico) |
| Quitar el grupo actual | permitido → cliente vuelve a HOUSEHOLD |
| Cambio de tier | permitido en dos pasos, o quitar+agregar en la misma llamada |

Bypass conocido: llamadas directas a servicios de módulo saltan el
middleware. Aceptado — Pablo opera por el Admin.

## 5. Admin nativo para editar precios — evaluado: INSUFICIENTE para el flujo semanal

Flujo real para los 3 precios de UN producto (p. ej. Tomate/kg):

1. **HOUSEHOLD**: Products → buscar → Tomate → Edit prices → grilla con
   columnas EUR/USD/CRC (las 3 monedas de la tienda) → editar celda CRC →
   guardar (~5 pasos).
2. **REGULAR**: Price Lists → elegir "Precio cliente (REGULAR)" → Edit
   prices → localizar Tomate → columna CRC → guardar (~5–6 pasos).
3. **SPECIAL**: repetir en el otro price list (~5–6 pasos).

≈16 pasos y 3 superficies por producto; para la actualización semanal de
Pablo (decenas de productos) son cientos de pasos. Riesgos reales: editar la
columna de moneda equivocada (la grilla muestra EUR/USD/CRC), confundir el
price list (títulos hermanos), y no existe ninguna vista con los 3 precios
juntos ni UI del historial. Para ediciones puntuales el Admin nativo sí es
razonable, y la auditoría ya lo cubre.

**Recomendación: opción 3** — pantalla dedicada de precios (UI Route dentro
del Admin: tabla producto/presentación × 3 tiers, solo CRC, edición inline,
mostrando el último cambio de cada celda desde `price_change`). Reutiliza la
captura existente porque escribe por las mismas rutas admin. **No se
implementa en P2A** (regla del brief: primero demostrar insuficiencia —
demostrada). Es el candidato natural a P2B.

## Apéndice P2B — pantalla "Precios" (2026-08-04)

La recomendación de la sección 5 se implementó como UI Route del Admin
("Precios"): grilla producto×tier SOLO CRC, edición por fila, historial por
variante. Decisiones nuevas:

- **Workflow compuesto con compensación — NO atomicidad estricta de base de
  datos.** No existe una única transacción SQL que cubra los tres cambios;
  lo que existe es un **resultado observable todo-o-nada mediante
  compensaciones** del motor de workflows. Precisión completa:

  | # | Paso (orden de ejecución) | Compensación propia |
  |---|---|---|
  | 1 | `updateProductVariantsWorkflow` (precio base) | restaura los precios previos del variante |
  | 2 | `updatePriceListPricesWorkflow` (filas existentes de tiers) | restaura los montos previos en los price lists |
  | 3 | `createPriceListPricesWorkflow` (filas de tier faltantes) | elimina las filas creadas |

  Escenarios de fallo (P2C, verificados donde se indica):
  - **Falla el paso 1** → nada se ejecutó; error al cliente; estado intacto.
  - **Falla el paso 2** → el paso 1 compensa (base restaurado). *Verificado
    por test de rollback: inyectando un price id inexistente en el paso 2,
    el precio base vuelve a su valor original y no queda historial.*
  - **Falla el paso 3** → pasos 1–2 compensan.
  - **Falla la escritura del historial** (ocurre DESPUÉS del workflow): los
    precios SÍ quedaron cambiados; la ruta no devuelve error (evitaría un
    reintento confuso de algo que sí persistió) — responde éxito con
    `audit_warning` y deja un `logger.error` explícito. El historial de esa
    operación se pierde; la grilla sigue mostrando la verdad.
  - **Falla una compensación**: el motor registra el error de compensación y
    el sistema puede quedar **temporalmente inconsistente** (p. ej. base
    restaurado pero price list no). Con el workflow engine en memoria (sin
    Redis) esa evidencia vive solo en logs. Detección: la grilla "Precios"
    muestra el estado real (los 3 precios juntos), y la ausencia de fila en
    `price_history` señala que el estado actual no proviene de una edición
    auditada. Reparación: volver a guardar el trío desde la pantalla.
  - **Ventana de inconsistencia transitoria**: entre pasos (milisegundos) una
    lectura concurrente puede ver estado parcial — inherente a compensación
    sin transacción única; irrelevante a la escala de Pablo y aceptado.
- **Seguridad por construcción**: el navegador envía solo `{household,
  regular, special}` (zod `strict`); ids de precio/price list/price set y la
  moneda se resuelven en el servidor. No hay id manipulable.
- **Doble vía de auditoría, sin traslape**: la pantalla escribe `price_change`
  directamente (diffs exactos, `changed: 0` si idéntico); el middleware de
  P2A sigue cubriendo el Admin nativo. La ruta propia NO está en los matchers
  del middleware.
- **Replace-semantics del update de variante**: se reenvían TODOS los precios
  base con solo el CRC modificado (probado: el precio base USD sobrevive).
- Medición contra el Admin nativo: 3 superficies/~16 pasos → 1 superficie/~4
  pasos, riesgo de moneda equivocada eliminado (solo existe CRC en la
  pantalla). Detalle en la bitácora.
- Gotcha de tests que costó una iteración: `medusaIntegrationTestRunner`
  restaura el snapshot de DB antes de CADA test — los tests deben ser
  autocontenidos.

## Preguntas de Pablo que tocan este ADR

- Q4 (precio negociado por cliente) — cambiaría grupos→price lists 1:1 por
  cliente o módulo custom; la regla de un-solo-grupo se generaliza a
  "una sola fuente de precio".
- Q5/Q6 (quién asigna tier y si vence) — hoy: solo admin, sin vencimiento.
- Q7 (IVA incluido) — afecta cómo se muestran los montos, no el snapshot.
- Q3 (¿siempre 3 precios?) — hoy un variante sin precio en un price list
  cae al precio base para ese tier; confirmar si es el comportamiento
  deseado.
