# Inyección por zona, plan claro y formulario con ciclo (2026-11-29)

Pedido del usuario (puntos 4, 5 y 6 de `proyecto-seguimiento.md` §1k). Inyección es su módulo más importante.

## 4 · Por zona, no por estación

- **Pantalla** (`CampoInyeccion`): arriba se elige la **zona** (botones; solo si tiene más de una). Historial, Plan y Por lote
  son de esa zona. «Bodega» muestra una estación de la zona (botones). La zona se recuerda por persona (`campo:iny-zona:<id>`);
  la primera vez se usa la zona de la estación que eligió en Campo.
- **Registro**: sin estación de registro. `datos = {zona_id, lote, ciclo, temporada, categoria_clave, …, lineas:[{material_id,
  cantidad, de_bodega, estacion_id?}]}`. Cada producto: «¿Salió de una bodega? Sí» + botones con las estaciones de la zona (con
  su saldo) → descuenta de ESA estación; «No, llegó directo» → no descuenta ni pide estación.
- **Base** (`sql/166`): `iny_aplicaciones.estacion_id` pasa a opcional, `zona_id` nuevo (la del lote);
  `iny_aplicaciones_detalle.estacion_id` (bodega de la que salió). Por zona se exige «Registrar» de Inyección y que el lote sea
  de una zona de la persona; la estación de cada producto debe ser de la zona del lote y visible para la persona.
- **Compatibilidad**: un envío viejo de la cola (con `datos.estacion_id`) se procesa como antes (custodia de esa estación; cada
  línea sale de ella). El registro **histórico** sigue con la estación de su permiso (`_campo_autorizar_historico`).
  Huellas de AGL: `zona_id` y `estacion_id` por línea solo se agregan cuando existen (36/36 filas de desarrollo sin cambio).
- **Anular**: registro por zona → «Anular» de Inyección en esa zona, o el autor el mismo día. Cada producto vuelve a la bodega
  de la que salió (ya era así: se revierte cada movimiento con su estación).
- **Teléfono**: `fn_iny_estado_campo` trae `estaciones` (las de sus zonas, con saldo ≠ 0) y las aplicaciones de sus zonas.
  El saldo local (`calculos.efectosDe`) descuenta por la estación de cada línea y ya no descuenta lo que «llegó directo».

## 5 · Plan que no confunde

- **AGL › Inyección › Objetivos y categorías**: aviso ámbar ARRIBA cuando hay categorías del LTP con productos de inyección o
  drench (por nombre: «Inyeccion», «Drench/Drensh», en cualquier departamento) que NO están activas, con cuántos productos no
  llegan al teléfono y botón «Revisar categorías». En la tabla salen primero, con la columna «Aviso». Columna nueva
  «No es de inyección» para callar el aviso de una categoría que no aplica. Con todo activo: «✔ Todas … están activas (N)».
  Caso MERTECT 50 SC (100098) en «Fito-Proteccion · Inyeccion»: aparece como «por activar».
- **Teléfono › Plan**: filtros rápidos con botones (Tipo, Ciclo, Variedad, DDT; varios a la vez; «Todos»; «Quitar filtros»).
  Cada fila se desliza con el dedo (no empuja la pantalla). Dos categorías con el mismo nombre se distinguen por departamento.

## 6 · Formulario «Aplicar por lote»

Orden: Lote (de la zona, temporada **activa**, que no se elige y se muestra) → **Ciclo** (botones con los ciclos del plan del
lote; si tiene uno, va elegido) → **Tipo de plan** (botones con las categorías activas que subió AGL; con una sola, va elegida)
→ fecha y área → productos (objetivo, ¿salió de una bodega?, estación). El plan propuesto respeta el ciclo elegido.

## Decisiones tomadas (simples y compatibles; confirmar con el usuario)

1. Por zona **no se exige custodia** de la estación de la que sale el producto (digitadores que no son estacioneros también
   registran). Queda en el libro quién movió, de qué estación, cuánto y cuándo.
2. La estación de cada producto solo puede ser de la **zona del lote** (las de prueba cuentan con la zona de su estación real).
3. El **histórico** sigue por estación (su permiso es por estación); en el teléfono se usa el permiso de alguna estación de la zona.
4. Ciclo: solo los del plan (nunca texto libre); si el lote no tiene plan, los del plan de la zona; sin plan en la zona, no se pide.
5. «Registrar por otro» no aplica por zona (se registra a nombre de quien lo hace).
6. Las demás pantallas que ya usaban `planDeEstacion` (Bitácora de Fertirriego) siguen igual.

## Riesgos / pendientes

- «Eliminar por completo» (sql/140) y el modo de pruebas (sql/145) buscan los registros por `estacion_id`: un registro por
  zona no aparece en la lista de «Eliminar por completo» ni se borra con las estaciones de prueba (sí se excluye de AGL si un
  producto salió de una estación de prueba).
- AGL recibe `estacion` vacía en registros por zona (la zona sí llega); la estación va en cada línea del detalle
  (`detalle[].estacion`). `inyeccion_bajada.py` no se tocó (otro agente).
- Si se vuelve a correr 129/132/139/140/141/142/143/146/163 → correr la 166 otra vez.
