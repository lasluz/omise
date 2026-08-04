# Pablo — Descubrimiento (distribución de frutas y verduras, Costa Rica)

Estado: **pendiente de sesión con Pablo**. Las respuestas de esta lista
gobiernan qué partes del slice técnico son definitivas y cuáles provisionales.
Fuente: transcripción parcial de la conversación inicial (tratada como
evidencia preliminar, no como especificación).

## Bloqueantes antes de producción

### Precios y grupos
1. ¿Cómo se llaman comercialmente los tres grupos de clientes? (Hoy usamos
   internamente HOUSEHOLD / REGULAR / SPECIAL con copy provisional "Precio
   hogar / Precio cliente / Precio especial".)
2. ¿Quién califica para cada grupo?
3. ¿Todo producto tiene siempre los tres precios?
4. **¿Un cliente grande puede tener un precio negociado propio, o todos los
   "especiales" comparten el mismo precio?** ← cambia el modelo de datos.
5. ¿Quién asigna el grupo de un cliente? (Asumimos: solo Pablo/admin.)
6. ¿Una asignación de grupo puede vencer o cambiar?
7. ¿Los precios incluyen IVA?
8. ¿Se vende solo en colones, o también USD?

### Unidades y pesos
9. ¿En qué unidades se vende cada producto? (kilo, unidad, caja, bandeja,
   rollo, saco…)
10. ¿Hay productos con **peso final variable** al alistar el pedido?
11. ¿El total puede cambiar después de que Pablo prepara el pedido? ← si sí,
    esto exige autorizar-luego-capturar y edición de pedidos; es la decisión
    técnica más pesada de todas.

### Pago y entrega
12. ¿Cómo cobra hoy? (SINPE, transferencia, efectivo contra entrega…)
13. ¿Necesita pago en línea en la primera versión? (Asumimos: NO — el pedido
    se envía y el cobro sigue fuera del sistema.)
14. ¿Hay monto mínimo de pedido?
15. ¿Dónde entrega? ¿Zonas?
16. ¿Hay costo de envío por zona? (Hoy: "Entrega a domicilio ₡0 — por
    confirmar".)
17. ¿Hay días fijos de pedido o de entrega?

### Operación
18. ¿Necesita control de inventario? (Hoy: NO se controla stock — los
    productos no descuentan inventario.)
19. ¿Pablo aprueba cada pedido antes de confirmarse?
20. ¿El cliente recibe confirmación por WhatsApp, SMS, correo…?
21. ¿La facturación electrónica (v4.4) es requisito de la primera versión?
22. ¿Quién asume la responsabilidad fiscal y de facturación?

## Importantes, no bloqueantes del primer slice

1. ¿Repetir un pedido anterior con un clic?
2. ¿Clientes registrados con varias direcciones guardadas?
3. ¿Ofrecer inicio de sesión con Google?
4. ¿Actualización de precios en lote (archivo)?
5. ¿Precios con fecha de vigencia programada?
6. ¿Marcar productos "no disponible hoy" sin borrarlos?
7. ¿Listas de alistado (packing lists)?
8. ¿Planificación de rutas?
9. ¿Ventas por cliente / producto / zona / grupo?
10. ¿Registra costo de compra para ver margen? (Sin ese dato no se promete
    analítica de margen.)
11. ¿Vendedores que toman pedidos a nombre de clientes?
12. ¿Crédito o saldos para clientes de negocio?

## Supuestos tomados en el slice (reversibles, marcados en código)

- CRC única moneda; precios tratados como finales al momento del pedido.
- Copy de tiers provisional; los identificadores internos no se muestran al
  cliente.
- Un cliente pertenece a **exactamente un** grupo de precio (además de ser
  requisito de negocio razonable, evita bugs conocidos de Medusa con
  clientes multi-grupo: medusa#11875, #13034).
- Envío ₡0 provisional, una sola zona (todo CR).
- Sin control de inventario (pregunta 18).
- El pedido termina en "enviado" sin pago en línea (preguntas 12–13).
