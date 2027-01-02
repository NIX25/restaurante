# Plan: Bodega (lista de compras con ingreso a existencias)

Pedido de Kevin, 2027-01-01. Estado: **implementado; migración aplicada, front sin publicar**
(migración `0015_purchase_requests.sql`).

## Qué pidió

1. Dentro de Existencias, una opción **Bodega** donde una empleada anota qué hay que comprar para la
   semana siguiente.
2. Ahí mismo, ver lo que hay que comprar, marcarlo como comprado y anotar **cuánto se compró**.
3. La existencia sube con lo **comprado**, nunca con lo solicitado. Solo en lo que lleva existencias.
4. El catálogo de bodega se va completando con el uso: al inicio faltará mucho.

## Qué ya existe y se reutiliza

- `app.supplies` (insumos) y `products.track_stock`: lo que se puede contar.
- `app.stock_movements` tipo `purchase`: la entrada real, con su costo y su gasto.
- `public.stock_purchase`: compra con precio, costo promedio y gasto. Extraer su cuerpo a una función
  interna en `app` para que Bodega y la compra normal usen la misma lógica.
- `stock_report.toBuy`: lo que falta para llegar al mínimo (sirve de sugerencia).

## Propuesta

- **Datos:** migración `0015`, tabla `app.purchase_requests`: `business_id`, `product_id` o `supply_id`
  (exactamente uno), `requested_quantity`, `note`, `status` (`pending`, `bought`, `cancelled`),
  `movement_id` (la compra que la cerró), quién y cuándo pidió y resolvió. FK compuestas, RLS sin
  políticas. Una sola solicitud pendiente por artículo: pedirlo otra vez edita la cantidad.
- **Lo comprado** se lee del movimiento, no se duplica en la solicitud.
- **Permisos:** `stock.request` para todos los roles (ver lista, pedir, crear insumo nuevo), sin costos
  ni dinero. Marcar comprado usa `stock.record` (dueño y caja, como hoy), porque crea un gasto.
- **Acceso:** hoy cocina, barra y meseros no entran a Existencias; necesitan su entrada de menú a
  Bodega sin abrirles el resto de Existencias.
- **Precio obligatorio** al marcar comprado: cada compra crea su gasto, con categoría, igual que
  `stock_purchase`. Caja paga con dinero de la caja de hoy y necesita turno abierto; el dueño elige.
- **Solo DLG:** ajuste por negocio en `settings.stock`, apagado por defecto. Apagado, se oculta en el
  front y se rechaza en la base. Mala MAKEUP también usa `stock`: no basta con revisar el módulo.
- **Comprar** = bloquear la solicitud, crear el movimiento y cerrarla en la misma transacción. Dos
  personas marcando a la vez no duplican la entrada.
- **Compra parcial:** pidió 10, llegaron 6: entran 6; quien compra decide si los 4 siguen pendientes.
- **Anular** una compra de Bodega (`stock_void`) devuelve la solicitud a pendiente.
- **Artículo que no está en el catálogo:** se crea como insumo (nombre y unidad) desde la misma lista,
  con existencia 0, avisando si ya hay un nombre parecido.
- **Pantalla:** `/negocio/existencias/bodega`, con dos vistas: **Pedir** y **Por comprar**.
- **Pruebas** en `tests/db`: la solicitud no mueve existencias; la compra suma lo comprado; parcial;
  doble marcado; anulación; roles sin permiso; aislamiento entre negocios.

## Límite conocido

Las bebidas con `track_stock` bajan solas al venderse. Los insumos (carne, pan, servilletas) **no**:
no hay recetas, así que bajan con merma, conteo o el cierre de semana. Entre cierres, su existencia
muestra de más.

## Decidido por Kevin (2027-01-01)

1. Piden **todos los roles**: la empleada es de cocina, pero hace otras funciones. Sin puesto nuevo.
2. El precio de compra **siempre se anota**, para guardar todos los gastos.
3. **Solo DLG.**

Propuesto por Claude y no objetado: solo dueño y caja marcan comprado.

## Cómo quedó (decisiones al implementar)

- **Ajuste:** `settings.stock.purchase_requests`. `app.permissions.setting` liga el permiso `stock.request`
  a ese ajuste, así que `app.can`, `app.require`, la sesión y el front lo respetan sin revisarlo aparte.
  Apagado responde 403 `module_inactive`. La migración lo enciende solo en `dlg`.
- **Menú:** la pestaña Bodega sale solo a quien no entra a Existencias (cocina, barra, meseros). Dueño y caja
  la abren desde Existencias: el dueño ya tiene 5 pestañas, que es el máximo.
- **Parcial:** lo que faltó queda como una solicitud nueva, con quién y cuándo la pidió originalmente.
- **Anular con otra pendiente del mismo artículo:** se suman las cantidades en la que ya estaba.
- **Aviso en tiempo real** propio (`stock`), para no recargar el catálogo en todas las pantallas.
- Una compra anotada directo en Existencias **no** cierra la solicitud de Bodega: se quita a mano.
