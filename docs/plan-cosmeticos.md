# Plan: Mala MAKEUP (venta de cosméticos)

Aprobado por Kevin el 2027-01-01. Uso **interno**: solo ella registra compras, ventas y existencias.
Venta en línea a clientas (y cómo cobrarla): idea para después, fuera de este plan.

Propuesta visual aprobada: https://claude.ai/artifact/JtYEK6CRu1TwsjiH9hNGE7 (blanco, tinta #111111,
carmín #B3121D, rosa polvo #F7E6E7; Great Vibes solo para marca y títulos grandes, Montserrat para
todo lo demás; el destello del logo como detalle).

## Respuestas de Kevin

- Ella sabe el costo **total** de la caja; a veces compra productos sueltos. El reparto puede mejorar después.
- No fía, pero hay **pendiente de pago** (contra entrega) y **apartados** (con anticipo).
- Cobra en efectivo y transferencia. Solo registra ventas: sin cierre de caja diario.
- Cada tono es un producto distinto. Sin logo vectorial por ahora (PNG).
- Usa promociones y descuentos.
- Crea sus propias categorías: lista desplegable con "+ Nueva categoría…".

## Fases

1. **Catálogo para cualquier negocio y tema por negocio.** Categorías propias (tabla por negocio; DLG
   queda con Comida y Bebidas), área "quién lo prepara" opcional, existencias por defecto en tiendas,
   tema con fondo, tinta y grises propios (contraste validado) y par de letras elegido de una lista.
2. **Compras.** Caja mixta: precio total y líneas; el costo se reparte según el precio de venta, con costo
   manual opcional por línea. Un solo gasto por caja. Crear productos desde la misma pantalla.
3. **Mostrador (módulo `counter`).** Vender en una pantalla: productos, descuentos por producto y a toda
   la venta (auditados), clienta opcional y salida Pagada / Pendiente de pago / Apartado (con anticipo).
   Jornada automática: no abre ni cierra caja.
4. **Por cobrar y apartados.** Lista con clienta y saldo: cobrar (todo o parte), entregar, cancelar
   apartado (vuelve a existencias). Los reportes cuentan lo que entró el día que entró.
5. **Alta.** Negocio `mala`, tema y letras, su usuario de dueña.

## Se aleja del documento de diseño (dicho a Kevin)

- Descuentos entran al núcleo (antes fuera), solo con permiso del dueño y auditados.
- Cada negocio elige su par de letras de una lista corta (antes: la misma tipografía para todos).
