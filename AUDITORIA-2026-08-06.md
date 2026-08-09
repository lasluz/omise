# Auditoría técnica — Notorious Fruits / repo `omise`

Fecha: 2026-08-06 · Commit auditado: `857d500` (main) · Sin cambios de código.

---

## Resumen ejecutivo

El repo **no es un proyecto de Notorious Fruits**. Es `omise`, un acelerador
white-label de e-commerce, y Notorious Fruits ("Pablo") es una *vertical slice*
construida adentro como validación. El README lo dice explícitamente:
*"Current status: **technical spike**"*.

Eso explica el patrón que se repite en toda la auditoría: **el backend está
sorprendentemente bien hecho y el storefront es una demo genérica**. Las reglas
de negocio de Costa Rica (mínimo, provincias, tiers, integridad de precios,
máquina de estados, webhook) están implementadas con criterio, centralizadas y
probadas — 27/27 pruebas de integración pasan. La UI de catálogo que el cliente
especificó, en cambio, está prácticamente sin empezar.

Tres hallazgos que cambian la planificación:

1. **ONVO no es un proveedor de pago de Medusa.** No extiende
   `AbstractPaymentProvider` ni está registrado en `medusa-config.ts`. Es un
   módulo lateral. Consecuencia: Medusa nunca se entera de que la orden se
   pagó — el estado de pago vive solo en `order.metadata`.
2. **No existe forma de que el cliente pague.** El intent se crea, pero no hay
   página de pago, ni enlace, ni endpoint de tienda. El ADR la especifica
   (`/pedido/:id/pagar`); el código no la tiene.
3. **El catálogo incumple ~9 de los 11 puntos de la especificación de UI.**

Estimación al MVP: **20–30 días** de trabajo, con el rediseño del catálogo
(5–8d) y el proveedor de pago + página de pago (4–6d) como los dos bloques
grandes.

---

## 1. Levantarlo

### 1.1 Estructura

Monorepo Yarn 4 workspaces. 133 archivos, 16 commits, un solo autor
(Milton Pineda), todo entre **2026-08-03 y 2026-08-04** — dos días de trabajo.

```
apps/commerce/     Medusa v2.18.0 — backend + admin (sistema de registro)
apps/storefront/   Next.js 16.3.0 — presentación
docs/adr/          3 ADR (decisión Medusa, integridad de precios, momento de cobro ONVO)
docs/architecture/ aws-deployment.md (propuesta, nada provisionado)
docs/research/     playbook de negocio, brief
sales/             plantillas comerciales (no es producto)
packages/          declarado en workspaces pero NO EXISTE en disco
```

### 1.2 Versiones exactas

| Componente | Versión |
|---|---|
| Medusa | **2.18.0** (`@medusajs/framework`, `medusa`, `cli`, `admin-sdk`) |
| Next.js | **16.3.0** · React 19.2.8 |
| Node | declarado `>=20`; CI usa **22**; yo corrí **26.5.0** sin problemas |
| Yarn | **4.18.0** (vía `packageManager`, sin `.yarn/releases` en el repo) |
| Postgres | **16** (`postgres:16-alpine` en compose; yo usé 16.14) |
| Redis | **NINGUNO** — deliberado, event bus y workflow engine en memoria |
| TypeScript | 5.6.x |

### 1.3 Pasos REALES para levantarlo

Lo que efectivamente hizo falta, con lo que se desvió de lo documentado:

1. **Clonar.** `git@github.com:...` (SSH) falló por bloqueo del puerto 22 en mi
   entorno; HTTPS funcionó. *Artefacto de mi sandbox, no del repo.*

2. **Yarn 4 — ⚠️ paso roto.** El README dice *"Yarn 4 (via corepack)"*, pero
   **corepack ya no viene con Node** (se desacopló en Node 25) y el `yarn`
   global de la máquina es 1.22. Además `.gitignore` conserva
   `!.yarn/releases` pero **ese directorio no está en el repo**. Resultado: en
   una máquina con Node ≥25 el proyecto no instala siguiendo el README.
   Lo resolví instalando corepack aislado (sin tocar el yarn global del
   usuario). *Arreglo real: commitear `.yarn/releases/yarn-4.18.0.cjs`.*

3. **Postgres — ⚠️ paso indocumentado.** `docker-compose.dev.yml` es la única
   vía documentada y **Docker no está instalado en esta máquina**. Instalé
   `postgresql@16` por Homebrew, lo arranqué en el puerto 5442 (el que espera
   el repo) y creé rol `omise`/`omise` + base `omise_commerce` a mano.
   *No hay ruta documentada sin Docker.*

4. `yarn install --immutable` → **OK**. Avisos de peer dependencies no
   satisfechas: `awilix`, `i18next`, `posthog-node`. No bloquean.

5. `cp apps/commerce/.env.example .env` → **funciona tal cual**, como promete
   el comentario del archivo. Bien hecho: arranca sin secretos.

6. `medusa db:migrate` → **OK**. Ojo: corre `initial-data-seed.ts`, que siembra
   los **productos demo de Medusa** (camisetas, sudaderas).

7. `medusa exec ./src/scripts/seed-pablo-produce.ts` → **OK**. Crea región CR,
   5 productos, 27 variantes, 2 grupos de clientes, 2 price lists.

8. **⚠️ El IVA no se siembra.** Existe `seed-pablo-tax-fixture.ts` pero **nada
   lo ejecuta y no está documentado en la ruta de arranque**. Verificado
   contra la base: no hay ninguna `tax_rate` para `country_code='cr'`.
   **En una instalación limpia el IVA sale ₡0.** Las pruebas pasan porque
   ellas sí corren el fixture.

9. **Clave publicable del storefront.** El `.env.example` documenta cómo
   sacarla, pero el comando usa `docker exec` — inservible sin Docker. La
   saqué por `psql` directo.

10. Arranque. Backend `/health` → **200**. Storefront `/` → **200**,
    `/products` renderiza el catálogo con precios en colones.
    *(Usé puertos 9123/9124 porque mi sandbox bloquea el 9000 — artefacto mío.)*

11. **Pruebas: 4 suites, 27/27 pasan, ~41s.** Verificado, no auto-reportado.

### 1.4 Roto / faltante / indocumentado

| Hallazgo | Severidad |
|---|---|
| `corepack` ausente en Node ≥25 y `.yarn/releases` no commiteado → no instala siguiendo el README | **Alta** |
| Sin Docker no hay ruta documentada para Postgres | Media |
| IVA no se siembra en el arranque → sale ₡0 en instalación limpia | **Alta** |
| Comando documentado para la clave publicable depende de Docker | Baja |
| `packages/` declarado en workspaces pero no existe | Cosmética |
| Productos demo de Medusa quedan visibles en el catálogo público | **Alta** (ver §5) |

---

## 2. Verificación del auto-reporte

Verificado contra el código y, donde fue posible, contra la instancia corriendo.

| # | Ítem | Estado | Evidencia |
|---|---|---|---|
| 1 | Modelo de productos y variantes | **Confirmado** | Variantes nativas = unidades de venta. 5 productos / 27 variantes sembradas. |
| 2 | Precios por tier | **Confirmado** | ADR-0002. HOUSEHOLD = precio base; REGULAR/SPECIAL = price lists nativas + customer groups con regla `customer.groups.id`. Verificado en base: 2 listas `active`. Nombres comerciales provisionales. |
| 3 | Pantalla de administración de precios | **Confirmado** | `src/admin/routes/precios/page.tsx` — grilla CRC de 3 tiers, drawer de edición, historial por variante. |
| 4 | Historial y auditoría de precios | **Confirmado** | Módulo `price-history` + middleware `capturePriceChanges` que captura **incluso las ediciones hechas desde el Admin nativo**. Buen detalle. |
| 5 | Integridad de precios históricos | **Confirmado** | Probado explícitamente ("keeps the old price on an existing order"). Refuerzo: snapshot del tier aplicado en `order.metadata` que no se recalcula si el cliente cambia de grupo. |
| 6 | Catálogo público | **Parcial** | Funciona, pero contaminado con los 4 productos demo de Medusa y sin filtro por categoría. |
| 7 | Búsqueda | **Parcial** | Param `q` → búsqueda nativa de Medusa. Sin índice dedicado ni tolerancia a errores de tipeo. Funciona. |
| 8 | Carrito | **Parcial** | Existe y es correcto (Medusa es la verdad), pero como **página** `/cart`, no como panel lateral. |
| 9 | Checkout invitado de una sola pantalla | **Confirmado** | `PabloCheckout` — resumen + un formulario, sin cobro. |
| 10 | Mínimo de ₡20.000 | **Confirmado** | Middleware backend sobre `/store/carts/:id/complete` + aviso en UI. Supuesto **provisional**: aplica al subtotal *antes* de IVA. |
| 11 | IVA mostrado por separado | **Parcial** | La UI lo muestra en línea aparte, correcto. Pero sin tasa sembrada da ₡0, y la tasa es un *fixture* de desarrollo, no una regla fiscal confirmada con contador. |
| 12 | Envío gratis | **Parcial** | Está **hardcodeado en la UI** (`copy.free`) para el flujo review-first. La opción sembrada es "₡0 por confirmar". No hay regla de negocio real detrás. |
| 13 | Restricción a 4 provincias | **Confirmado** | Middleware + guarda en la aprobación. Normalizado a ISO (`CR-SJ`, `CR-A`, `CR-C`, `CR-H`). Probado, incluido el caso manipulado. |
| 14 | Flujo de revisión de pedidos | **Confirmado (solo API)** | `/admin/pablo-orders` + `/transition`. Sin interfaz. |
| 15 | Estados del pedido | **Confirmado** | `PENDING_REVIEW → APPROVED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` + `REJECTED`/`CANCELLED` con razón obligatoria. Mapea 1:1 con lo pedido. Transiciones validadas server-side, cada una escribe fila de historial con actor y timestamp. |
| 16 | Adaptador de ONVO | **Parcial** | Ver §3. Webhook sólido; adaptador incompleto por diseño declarado. |
| 17 | Suite de pruebas | **Confirmado** | 27/27 verificadas corriendo. **Cero cobertura de storefront/UI.** |

**Lectura general:** el auto-reporte es honesto. El desarrollador marcó sus
propios supuestos provisionales y su bloqueo (credenciales ONVO) en los ADR.
Donde exagera es en el peso de la palabra "hecho" para el catálogo y para ONVO.

---

## 3. Auditoría del adaptador de ONVO

### 3.1 ¿Extiende `AbstractPaymentProvider`?

**NO.** Búsqueda de `AbstractPaymentProvider` en todo `apps/`: **cero
resultados**. En `medusa-config.ts` los únicos proveedores registrados son
Stripe (condicional, si hay `STRIPE_API_KEY`) y el `pp_system_default`.

Lo que existe es:

- `src/modules/onvo/` — módulo de datos: `onvo_payment`, `onvo_event`.
- `src/utils/onvo-client.ts` — un `fetch` a `POST /payment-intents`.
- `src/api/hooks/onvo/route.ts` — el webhook.

Es decir: **ONVO vive por fuera del contrato de pagos de Medusa**, como un canal
lateral que escribe en `order.metadata.payment_state`.

**Consecuencias concretas:**

- El `payment_collection` / `payment` de Medusa nunca se marca como capturado.
  `order.payment_status` queda en `not_paid` para siempre, aunque ONVO haya
  confirmado el cobro.
- El Admin nativo de Medusa mostrará todas las órdenes como impagas.
- Reembolsos, capturas y conciliación no pasan por Medusa.
- Cualquier reporte financiero que salga de Medusa será incorrecto.

Esto es **la decisión arquitectónica más importante pendiente**. Es defendible a
corto plazo (el ADR eligió cobrar después de aprobar, fuera del checkout), pero
hay que tomarla explícitamente, no heredarla.

### 3.2 Métodos implementados vs. stubs

No aplica el contrato de Medusa. Del ciclo de vida de un pago, lo implementado
es:

| Capacidad | Estado |
|---|---|
| Crear payment intent | Implementado (`createOnvoPaymentForOrder`) — **nunca ejercitado contra la API real** |
| Confirmar pago (webhook) | Implementado y probado |
| `authorizePayment` / `capturePayment` | Ausente |
| `refundPayment` | **Ausente** — el ADR dice que se usará para el caso excepcional; no hay una línea de código |
| `cancelPayment` | Ausente |
| `getPaymentStatus` / `retrievePayment` | Ausente |
| `getWebhookActionAndData` | Ausente (el webhook es una ruta propia) |
| Checkout session / método de pago para el cliente | **Ausente** — ver §3.7 |

### 3.3 Verificación de firma del webhook

**Sí, correctamente, dentro de lo que ONVO permite.** ONVO no ofrece firma HMAC
sino un secreto compartido en el header `X-Webhook-Secret`. El código:

- Compara en **tiempo constante** (`timingSafeEqual`) con chequeo previo de
  longitud.
- **Rechaza toda entrega si el secreto no está configurado** (503) — no hay
  modo inseguro por defecto.
- Devuelve 401 ante secreto inválido. Probado.

Es lo correcto dado el límite del proveedor, y el ADR documenta el límite en vez
de disimularlo.

### 3.4 Idempotencia

**Sí, con una debilidad real.** Tabla `onvo_event` con `event_key` único =
`${type}:${intentId}`; los duplicados se responden 200 sin efectos. Probado.

Dos problemas:

1. **Carrera:** es un *check-then-insert* sin transacción ni manejo de la
   violación de unicidad. Dos entregas simultáneas del mismo evento pueden
   pasar ambas el chequeo; una insertará y la otra reventará con 500 — y ONVO
   reintentará. Con SINPE y reintentos del proveedor, esto va a pasar.
   *Arreglo: insertar primero y tratar la violación de unicidad como duplicado.*
2. **Clave demasiado gruesa:** al ser `(tipo, intent)`, un segundo
   `payment-intent.failed` legítimo sobre el mismo intent (cliente reintenta y
   vuelve a fallar) se descarta como duplicado.

### 3.5 Montos en enteros / céntimos

**Parcial.**

Bien: `toMinorUnits()` convierte **una sola vez, en un solo lugar**, con una
guarda que lanza si la conversión pierde precisión. El comentario nombra el bug
clásico del ×100. El modelo usa `bigNumber`. Las pruebas incluyen un caso de
`3 × 6789.1` sin deriva de punto flotante.

Mal:

- La entrada es `Number(order.total)` — un float de JS. La guarda ayuda, pero no
  es aritmética entera de punta a punta.
- **El webhook nunca compara el monto recibido contra el esperado.** Recibe
  `{type, data:{id}}` y marca `PAID` sin mirar cuánto se pagó. Un intent pagado
  por menos marcaría la orden como pagada igual.

### 3.6 Estado intermedio para SINPE

**Sí existe, pero sin probar.** `payment-intent.deferred` → mantiene
`PAYMENT_PENDING`, que es exactamente el caso de SINPE esperando confirmación
externa. El modelo de estados de pago está bien separado del operativo
(`NOT_STARTED → PAYMENT_PENDING → PAID | FAILED` + reembolsos).

Faltan: prueba del camino `deferred`, y manejo de `mobile-transfer.received`
(evento que el propio ADR documenta como existente).

### 3.7 ¿Se persiste el ID del payment intent?

**Sí.** Tabla `onvo_payment` con `payment_intent_id` único, ligada a `order_id`,
con monto en unidades menores, moneda, estado y último tipo de evento. El
webhook resuelve la orden a través de esta tabla. Correcto.

Detalle: **no se copia a `order.metadata`**, así que desde el Admin nativo de
Medusa no se ve la referencia de la transacción.

### 3.8 Cobertura de pruebas del módulo

**Parcial — el webhook sí, el adaptador no.**

Probado (bien): secreto inválido → 401 · `succeeded` → `PAID` · duplicado → no-op
con una sola fila · `failed` → `FAILED` y la orden sigue accionable · sin webhook
el estado no avanza (el navegador no confirma nada).

**Sin probar:** creación real del intent (las pruebas insertan las filas
`onvo_payment` a mano) · `toMinorUnits` · el camino `deferred`/SINPE · el
comportamiento con el adaptador deshabilitado · validación de monto.

### 3.9 El hueco más grande: no hay forma de pagar

`createOnvoPaymentForOrder` crea el intent y **descarta todo menos el `id`**. No
guarda ni devuelve `client_secret`, ni URL de checkout hospedado, ni nada que un
cliente pueda usar. No hay ruta `/pedido/:id/pagar` en el storefront (el ADR la
especifica), ni endpoint de tienda para consultar el pago de una orden.

Hoy el flujo termina en: la orden queda `APPROVED`, se crea un intent en ONVO, y
**nadie puede pagarlo**.

---

## 4. Análisis de brechas hacia el MVP

### 4.1 Lo que falta, archivo por archivo

**Integrar ONVO Sandbox (llaves + webhook)**
- `apps/commerce/.env` — `ONVO_SECRET_KEY`, `ONVO_WEBHOOK_SECRET` (bloqueado: son del cliente).
- `src/utils/onvo-client.ts` — *modificar*: pedir método de pago (tarjeta/SINPE), capturar y persistir `client_secret`/URL de pago, validar respuesta con zod.
- `src/modules/onvo/models/onvo-payment.ts` — *modificar*: campo para el secreto/URL de pago.
- Webhook accesible por HTTPS público (túnel en desarrollo).

**Página de pago posterior a la aprobación** — *falta todo*
- `apps/storefront/src/app/pedido/[id]/pagar/page.tsx` — **nuevo**.
- `apps/commerce/src/api/store/pablo-orders/[id]/payment/route.ts` — **nuevo** (hoy la única ruta de tienda propia es `/store/pablo-config`).
- Token de acceso por orden (el ADR lo menciona; no existe modelo ni generación).
- Componente de pago ONVO en el storefront — **nuevo**.

**Pruebas reales en sandbox (tarjeta y SINPE)** — bloqueadas por credenciales + túnel + los dos puntos anteriores.

**Envío del enlace al cliente (manual por WhatsApp)** — *falta todo*
- La respuesta de `/transition` devuelve `onvo_payment_intent_id` pero **no una URL**.
- No hay dónde ver ni copiar el enlace (no hay UI).

**UI de la cola de pedidos** — *falta todo*
- `apps/commerce/src/admin/routes/pedidos/page.tsx` — **nuevo**. La API (`/admin/pablo-orders` + `/transition`) ya está completa y devuelve todo lo que la pantalla necesita; es puramente trabajo de interfaz, con `precios/page.tsx` como molde.

**Despliegue** — *falta todo*
- Sin `Dockerfile`, sin IaC, sin `railway.json`. Sólo `docs/architecture/aws-deployment.md`, marcado `status: planned` y con la nota *"nothing here is provisioned"*.
- Lo que sí existe y es sólido: `.github/workflows/ci.yml` (typecheck + build bloqueante, pruebas con servicio Postgres).

### 4.2 Código que NO está en ninguna lista — deuda de mantenimiento

Marcado, como pediste. Casi todo es andamiaje del spike que quedó adentro:

| Código | Qué es |
|---|---|
| `src/modules/made-to-order/` + `src/links/product-lead-time.ts` + `src/admin/widgets/product-lead-time.tsx` + `src/api/admin/products/[id]/lead-time/route.ts` | "Tiempo de fabricación bajo pedido". **Nada que ver con frutas.** Era la prueba de extensibilidad del spike. Incluye migración propia. |
| `src/workflows/flag-high-value-order.ts` + `high-value-review.spec.ts` | Marcado de órdenes de alto valor. No acordado. |
| `src/api/admin/custom/route.ts`, `src/api/store/custom/route.ts` | Rutas demo vacías. |
| `apps/storefront/src/app/checkout/stripe-payment.tsx`, deps `@stripe/react-stripe-js` + `@stripe/stripe-js`, bloque Stripe en `medusa-config.ts`, vars `STRIPE_*` | **Stripe no se usa en Costa Rica.** Deuda pura. |
| `src/brand/brands/omise-demo.ts` + todo el flujo `checkoutFlow: "standard"` en `checkout/page.tsx` | Segunda marca demo y un segundo checkout completo (dirección → envío → pago) que Notorious Fruits nunca usa. |
| Productos demo de Medusa en `initial-data-seed.ts` | **Se ven en el catálogo público.** Verificado. |
| `sales/` (5 archivos) | Plantillas comerciales del acelerador, no producto. |
| `src/admin/i18n/`, `instrumentation.ts`, `scripts/e2e-*.mjs`, scripts de backfill | Andamiaje; evaluar caso por caso. |

Esto no es negligencia: es un spike que se convirtió en proyecto de cliente sin
podarse. Pero hoy es superficie que hay que mantener, migrar y desplegar.
**Recomiendo podarlo antes de rehacer el catálogo**, para no arrastrarlo.

---

## 5. UI del catálogo — desviaciones

Comparado contra la especificación acordada, archivo por archivo
(`apps/storefront/src/app/products/page.tsx` y `[handle]/page.tsx`).

| # | Especificación | Estado | Detalle |
|---|---|---|---|
| 1 | 2 tarjetas por fila en móvil | **Cumple** | `grid-cols-2` |
| 1b | 4 o más en escritorio | **Desvía** | `md:grid-cols-3` — son 3 |
| 2 | Tarjeta: foto, nombre, **unidad de venta**, precio, botón "+" | **Desvía** | Muestra foto, nombre y precio. **Falta la unidad de venta y falta el botón "+"** |
| 3 | Prohibido estrellas/calificaciones/corazones | **Cumple** | No existen |
| 4 | "+" agrega sin salir del catálogo | **Desvía** | La tarjeta entera es un `<Link>` que **navega** al detalle. Agregar sólo se puede desde el detalle |
| 5 | "+" se reemplaza por control − / cantidad con unidad / + | **Falta** | No existe en el catálogo |
| 6 | El control persiste mientras esté en el carrito | **Falta** | No hay distinción visual entre agregado y no agregado |
| 7 | Bajar a cero elimina y restaura "+" | **Falta** | En `/cart` sí elimina la línea al llegar a 0, pero no hay "+" que restaurar |
| 8 | Carrito como panel lateral sobre el catálogo | **Desvía** | Es una **página** `/cart` |
| 9 | Detalle con carrusel de fotos deslizable | **Desvía** | Una sola imagen (`product.thumbnail`), sin carrusel |
| 10 | Filtros por categoría | **Falta** | No existen. Hay una sola categoría sembrada ("Frutas y Verduras") |
| 10b | Buscador | **Cumple** | Formulario GET → `q` de Medusa |
| 11 | Unidades: kilo, unidad, rollo, malla, bandeja | **Parcial** | Sembradas: Kilogramo, Unidad, Rollo, Bandeja 2 kg ✓ · **Malla falta** · sobran "Caja 18 kg" y "Saco 10 kg" |

**Desviación adicional no listada:** la tarjeta muestra el precio de
`variants[0]` únicamente. Un producto con varias presentaciones (Tomate:
Kilogramo y Bandeja 2 kg) muestra un solo precio sin indicar a cuál corresponde.
Verificado en la instancia corriendo.

**Y el catálogo público muestra los 4 productos demo de Medusa** (Medusa
T-Shirt, Sweatpants, Sweatshirt, Shorts), sin precio en colones. Confirmado
tanto por la API de tienda como por el HTML renderizado.

En términos de esfuerzo: de los 11 puntos, 3 se cumplen. **El catálogo hay que
rehacerlo, no ajustarlo.** El patrón "agregar sin navegar + control de cantidad
persistente + panel lateral" implica pasar a componentes de cliente con estado
optimista del carrito, que hoy no existe (todo es server component con
`revalidatePath`).

---

## 6. Infraestructura

### 6.1 Código de despliegue existente

**Ninguno.** Cero `Dockerfile`, cero Terraform, cero manifiestos, cero config de
plataforma. Lo único es `docs/architecture/aws-deployment.md`, marcado
`status: planned` y que abre diciendo *"nothing here is provisioned"*. Es una
propuesta razonada (Amplify para el storefront, ECS Fargate para Medusa, RDS,
S3, Secrets Manager), no una implementación.

Lo que sí existe y está bien: **`.github/workflows/ci.yml`** — typecheck y build
bloqueantes, pruebas de integración con servicio Postgres, sin cachear
`node_modules`, `concurrency` con cancelación. Se puede aprovechar tal cual.

### 6.2 Variables de entorno y secretos

**Backend (`apps/commerce`):**

| Variable | Origen esperado |
|---|---|
| `DATABASE_URL` | Postgres gestionado |
| `STORE_CORS`, `ADMIN_CORS`, `AUTH_CORS` | Config por entorno |
| `JWT_SECRET`, `COOKIE_SECRET`, `AUTH_MFA_ENCRYPTION_KEY` | Gestor de secretos (`openssl rand -hex 32`) |
| `ONVO_SECRET_KEY`, `ONVO_WEBHOOK_SECRET` | **Cuenta ONVO del cliente** — hoy ausentes |
| `ONVO_API_URL` | Opcional |
| `STRIPE_API_KEY`, `STRIPE_WEBHOOK_SECRET` | Opcional — **debería eliminarse** |
| `PORT` | Plataforma |

**Storefront:** `MEDUSA_BACKEND_URL`, `MEDUSA_PUBLISHABLE_KEY` (se genera al
sembrar la base, no se puede commitear), `STOREFRONT_BRAND` (= `verde` para
Notorious Fruits), `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` (eliminable).

El principio declarado en el README es correcto y se respeta en el código: la
cuenta de comercio es del cliente, nosotros sólo tenemos las tres credenciales,
y nada real se commitea.

### 6.3 ¿Hay algo atado a AWS?

**No, en el código no hay absolutamente nada.** Verificado: cero `aws-sdk`, cero
Terraform, cero configuración de Amplify. El acoplamiento a AWS existe
**únicamente en un documento de propuesta**.

**Railway es perfectamente viable** y probablemente mejor para este caso:

- Medusa es un proceso Node persistente — encaja natural en Railway, y de hecho
  el propio documento reconoce que ese es el punto donde Amplify no sirve.
- Postgres y Redis gestionados de Railway cubren las dos necesidades.
- Único punto a resolver: **almacenamiento de imágenes**. El plan asume S3 vía
  el file provider de Medusa; en Railway hay que apuntar a S3/R2/Backblaze
  externo (el filesystem local no persiste entre despliegues).
- Migraciones: `medusa db:migrate` como paso previo al arranque.

### 6.4 Redis — bloqueante de producción

Ausente a propósito y bien documentado, pero hay que decirlo claro: **con el
event bus y el workflow engine en memoria, un reinicio pierde trabajo en
vuelo**. El propio repo dice que el ADR de Redis "debe escribirse antes de
aceptar órdenes reales". Ese ADR no existe. Con webhooks de pago asíncronos
(SINPE), esto no es opcional.

---

## 7. Plan propuesto hasta el MVP

Ordenado por dependencias. 🔴 = camino crítico · ⛔ = bloquea pruebas en sandbox.

### Fase 0 — Desbloqueo (paralelo, empezar hoy)

| # | Ítem | Esfuerzo | Notas |
|---|---|---|---|
| 0.1 | ⛔🔴 **Pedir credenciales sandbox de ONVO al cliente** (`onvo_test_...` + webhook secret) | 0d nuestro | **Bloquea toda la fase 2.** Es del cliente; pedirlo ya |
| 0.2 | Confirmar supuestos de negocio: tasa de IVA (con el contador), si el mínimo es antes o después de IVA, unidad "malla", nombres comerciales de los tiers | 0.5d | Bloquea 1.2 y parte de 3 |
| 0.3 | Arreglar el arranque: commitear `.yarn/releases`, documentar Postgres sin Docker, corregir el comando de la clave publicable | 0.5d | Calidad de vida inmediata |

### Fase 1 — Saneamiento (antes de construir encima)

| # | Ítem | Esfuerzo |
|---|---|---|
| 1.1 | Podar la deuda no acordada: `made-to-order`, lead-time, high-value-order, rutas `custom`, Stripe completo, marca demo y checkout "standard", productos demo del seed | 1–2d |
| 1.2 | IVA como regla real (no fixture) y sembrado en la ruta de arranque; corregir "envío gratis" hardcodeado a una regla de negocio | 0.5d |

*Hacerlo ahora evita migrar, desplegar y mantener código muerto durante todo el resto del plan.*

### Fase 2 — Pagos (camino crítico)

| # | Ítem | Esfuerzo | Depende de |
|---|---|---|---|
| 2.1 | ⛔🔴 **Decidir e implementar ONVO como `AbstractPaymentProvider` de Medusa** (recomendado), o documentar formalmente por qué no | 2–3d | 0.1 |
| 2.2 | 🔴 Completar el adaptador: `client_secret`/URL de pago, tarjeta y SINPE, reembolsos, validación de respuestas | 1–2d | 2.1 |
| 2.3 | ⛔🔴 **Página de pago post-aprobación** `/pedido/:id/pagar` + endpoint de tienda + token de acceso por orden | 2–3d | 2.2 |
| 2.4 | Endurecer el webhook: idempotencia por inserción (no check-then-insert), **validar el monto contra `onvo_payment`**, manejar `mobile-transfer.received`, afinar la clave de deduplicación | 1d | — (se puede adelantar) |
| 2.5 | ⛔🔴 Túnel HTTPS público para recibir webhooks en desarrollo | 0.5d | — |
| 2.6 | 🔴 **Pruebas reales en sandbox**: tarjeta y SINPE, incluido el camino `deferred` y los duplicados | 1–2d | 0.1, 2.3, 2.5 |
| 2.7 | Enlace de pago visible y copiable para enviar por WhatsApp | 0.5d | 2.3 |

### Fase 3 — Interfaces

| # | Ítem | Esfuerzo | Depende de |
|---|---|---|---|
| 3.1 | **UI de la cola de pedidos** en el Admin (`src/admin/routes/pedidos/page.tsx`): lista por estado, detalle, botones de transición con razón, enlace de pago | 2–3d | 2.7 · la API ya está lista |
| 3.2 | **Rehacer el catálogo a la especificación**: grid 2/4, tarjeta con unidad de venta y "+", agregado sin navegación con estado optimista, control −/cantidad/+ persistente, panel lateral de carrito, carrusel en el detalle, filtros por categoría | **5–8d** | 1.1 |
| 3.3 | Cargar el catálogo real del cliente (productos, fotos, unidades incluida "malla", precios por tier) | 1–2d | 0.2, 3.2 |

*3.2 es el bloque más grande del plan y hoy está casi todo por hacer. No bloquea
las pruebas en sandbox, así que puede correr en paralelo a la fase 2.*

### Fase 4 — Producción

| # | Ítem | Esfuerzo |
|---|---|---|
| 4.1 | ADR de Redis + habilitarlo (event bus, workflows, locking) — **bloqueante de producción** | 1d |
| 4.2 | Despliegue en Railway: Dockerfile de Medusa, migraciones como paso de release, storefront, Postgres y Redis gestionados, almacenamiento de imágenes externo, dominios, secretos, webhook público | 2–3d |
| 4.3 | Pruebas E2E de la UI nueva (hoy hay **cero** cobertura de storefront) | 2d |
| 4.4 | Prueba de punta a punta en producción con un pedido real de bajo monto | 0.5d |

### Totales y camino crítico

**Estimado: 20–30 días de trabajo.**

El camino crítico es
**0.1 → 2.1 → 2.2 → 2.3 → 2.6 → 4.2 → 4.4**, y arranca con algo que no depende
de nosotros: las credenciales sandbox del cliente. **Pedirlas hoy.**

Lo que bloquea específicamente las pruebas en sandbox: credenciales (0.1),
proveedor de pago decidido (2.1), página de pago (2.3) y túnel HTTPS (2.5).

Riesgo principal a vigilar: **2.1**. Si se decide mantener ONVO fuera del
contrato de pagos de Medusa, hay que aceptar conscientemente que el Admin nativo
y todo reporte financiero de Medusa mostrarán las órdenes como impagas, y
planificar la conciliación por otro lado.

---

## Anexo — Cambios hechos en esta máquina

Ninguno sobre el código del repo. Para poder levantarlo:

- Instalé **PostgreSQL 16** vía Homebrew. **Sigue corriendo en el puerto 5442**
  (rol `omise`/`omise`, base `omise_commerce`, con el seed de Pablo aplicado).
  Para detenerlo:
  `/opt/homebrew/opt/postgresql@16/bin/pg_ctl -D /opt/homebrew/var/postgresql@16 stop`
- Instalé **corepack aislado** en el scratchpad de la sesión. **No toqué el
  `yarn` 1.22 global.**
- Creé `apps/commerce/.env` y `apps/storefront/.env.local` (ambos ignorados por
  git, con valores locales de ejemplo).
- Los servidores de desarrollo quedaron **detenidos**.
