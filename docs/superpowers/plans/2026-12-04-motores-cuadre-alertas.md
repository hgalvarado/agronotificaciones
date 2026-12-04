# Motores · Cuadre del tanque con alertas inmediatas — Plan

> **For agentic workers:** Ejecutar tarea por tarea (superpowers:executing-plans). Casillas `- [ ]`.

**Goal:** que cualquier diferencia entre el saldo de un tanque y su visor dispare alerta inmediata (push + flotante) a quien supervisa, que quien registra vea la suma antes de guardar, y que no se repita el caso Espino Mendez.
**Architecture:** la base calcula el cuadre (`_mot_cuadre_tanque`) y alinea contra el visor; tras cada operación de tanque crea/reabre la alerta `descuadre_combustible` (sql/154). El teléfono confirma con ventana flotante antes de guardar y recibe alertas por Realtime; un mensaje flotante pide activar los avisos.
**Tech Stack:** Next.js 16, Supabase (Postgres, Realtime), Web Push (sql/154), pg_net (usuario lo activa).
**Spec:** `docs/superpowers/specs/2026-12-04-motores-cuadre-alertas-design.md`

## Global Constraints
- SQL idempotente, parches con marcas «180:»–«183:» y anclajes verificados; `psql -1`, dos corridas; todo UPDATE/DELETE con WHERE.
- Sin roles escritos en el código: exentos = `fn_es_admin()` o acción `motor_sin_alerta_cuadre` (pantalla `motores`).
- Textos cortos, botones ≥ 44 px, claro/oscuro, 412 px. Estaciones de práctica no alertan.
- Nada a `main` sin «pasa a producción»; orden: código → Vercel → SQL producción. Prueba con clics solo Opus (25 min).

## Review Focus
- Recepción con fecha anterior al último registro (caso Espino): el saldo queda = visor + posteriores.
- Recepción con fecha de hoy y registro de hoy ya hecho.
- Corrección/anulación/eliminar que deja el tanque descuadrado.
- Sin señal: la ventana de suma funciona; la alerta sale al sincronizar.
- Exento (admin / permiso) no ve ventana ni dispara alerta; la nocturna sí avisa.
- Una alerta por tanque; reabre y re-notifica si cambia la diferencia.

### Task 1 (Entrega 1, urgente): realineo en recepciones anteriores al último registro — sql/180
**Files:** Create `sql/180_motores_realinear_recepcion_atrasada.sql`; Test `pruebas/sql/180_realinear_recepcion.sql`.
**Interfaces:** Produces: `_mot_op_diesel_recibir` realinea el tanque cuando el día de la recepción ≤ `fecha` del último registro vigente (no histórico).
- [ ] Prueba (rollback, dev): tanque con registros hasta el día D, recepción de +100 con fecha < D → `_mot_saldo_actual` = visor_fin + posteriores (antes de la 180 queda +100 de más).
- [ ] Parche con `pg_temp.parchar` sobre el ancla `perform public._mot_recalcular_recibido(t.id, public._mot_dia(v_fecha), p_id);` agregando `perform public._mot_realinear_tanque(t.id, p_id)` si existe registro vigente con `fecha >= día`. Marca `180:atrasada`.
- [ ] Correr en dev ×2 (`psql -1`), re-correr la prueba; caso normal (recepción de hoy sin registro posterior) no asienta ajuste.
- [ ] Commit. Producción con «pasa a producción». (El ajuste de Espino Mendez Laguna ya se hizo en producción el 2026-12-04.)

### Task 2 (Entrega 2): ventana flotante de suma + mensaje para activar avisos
**Files:** Create `src/lib/motores/cuadre.ts` (puro), `src/components/motores/ConfirmarSuma.tsx`, `src/components/avisos/PedirAvisos.tsx`; Modify `FormRecibirDiesel.tsx`, `FormRegistroMotor.tsx`, `FormDevolverDiesel.tsx`, `AppShell` (montar `PedirAvisos`); Test `pruebas/unit/motores_cuadre.test.mjs`.
**Interfaces:**
- `resumenRecepcion(a: { saldoAntes: number; galones: number; fecha: string; ultimoRegistroFecha: string | null; capacidad: number | null; recientes: number[] }): { despues: number; avisos: Aviso[] }` — `Aviso = { codigo: 'FECHA_ANTERIOR_AL_VISOR' | 'SUPERA_CAPACIDAD' | 'GALONES_ATIPICOS'; texto: string }` (atípico = > 2× el mayor de `recientes`, 10 últimas).
- `ConfirmarSuma({ titulo, lineas, avisos, onConfirmar, onRegresar })`; se omite si `estado.permisos.es_admin` o `motor_sin_alerta_cuadre`.
- `PedirAvisos()`: flotante global si no hay suscripción push; botón «Permitir avisos» (gesto); estados: pedir / bloqueado (pasos) / iPhone sin instalar (guía) / activado (aviso de prueba); pospone horas, no descarta para siempre.
- [ ] Pruebas unitarias: 43 + 100 → despues 143; fecha anterior → aviso FECHA_ANTERIOR; > capacidad; atípico.
- [ ] Implementar y conectar; exentos no ven la ventana.
- [ ] Commit; Opus con clics (412 px, claro/oscuro, sin señal).

### Task 3 (Entrega 3): alerta `descuadre_combustible` + flotante en la app + «Alinear con el visor» — sql/181
**Files:** Create `sql/181_motores_alerta_descuadre.sql`; `src/components/alertas/AlertaFlotante.tsx`; Modify `src/lib/alertas/destinos.ts`, `PestanaTanques.tsx`; Test `pruebas/sql/181_descuadre.sql`.
**Interfaces:** `_mot_cuadre_tanque(p_tanque uuid) returns table(saldo numeric, esperado numeric, diferencia numeric)`; `_mot_verificar_cuadre(p_tanque uuid, p_op uuid) returns numeric` (crea/reabre alerta clave `cuadre|<tanque>`, gravedad alta, no si el autor es exento o estación de práctica); `fn_mot_alinear_tanque(p_tanque uuid) returns numeric` (administrador o `configurar`; asienta `AJUSTE_VISOR`). Acción nueva `motor_sin_alerta_cuadre` (sin concesiones). Llamar `_mot_verificar_cuadre` al final de recibir, registro diario, devolver, anular, corregir, eliminar por completo y asignación.
- [ ] Pruebas SQL: diferencia ≠ 0 crea 1 alerta; mismo tanque no duplica; cambia el valor → reabre; cuadra → se resuelve; exento no crea.
- [ ] Realtime sobre `alertas` (INSERT) + `AlertaFlotante` «Revisar urgente» con «Ir al registro» y «Atender».
- [ ] Commit; Opus con clics.

### Task 4 (Entrega 4): envío automático del push + revisión nocturna — sql/182
**Files:** Create `sql/182_motores_cuadre_nocturno.sql`, `src/app/api/cuadre/revisar/route.ts`, `docs/notificaciones-activar.md` (guía pg_net/Vercel/teléfonos).
**Interfaces:** `fn_mot_cuadre_revisar() returns integer` (alertas creadas; no exime); ruta POST con `x-despacho-secreto`; trigger de `alertas` que llama a `/api/push/despachar` vía pg_net; en `descuadre_combustible` se re-notifica si cambió la diferencia.
- [ ] Pruebas SQL del nocturno (descuadre persistente alerta aunque lo causara un exento).
- [ ] Guía para el usuario y verificación en producción (envíos > 0).

## Autorrevisión
Cobertura del spec: prevención (T2), causa raíz (T1), alerta/flotante/exentos/alinear (T3), push/nocturna (T4), aviso de activar (T2). Tipos consistentes entre tareas (`motor_sin_alerta_cuadre`, `_mot_verificar_cuadre`).
