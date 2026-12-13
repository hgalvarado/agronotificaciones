# Zonas viejas (7) / oficiales (4) · Pase a producción (runbook)

Estado: TODO construido y probado en desarrollo (2026-12-12). Nada aplicado en producción ni en los datos reales de AGL. Detalle de diseño: `docs/superpowers/specs/2026-12-12-zonas-viejas-y-oficiales-design.md`.
Código: AgroNoti rama `desarrollo` (sql 223, 224, 225 + TS) · AGL rama local `main` (`backend/zonas_oficiales.py`, `backend/datos_zonas_viejas.py`, reportes por zona oficial).

## Antes de empezar (checklist)
- Ventana fuera del horario de campo (entre «Publicar catálogos» y el SQL 224 hay minutos en que usuarios con alcance zonal pueden perder/ganar estaciones). Hacer los pasos 4–7 en una sola sesión.
- Dos zonas «Zona 2B/2C/3C» (con espacio, inactivas) ya existen en producción: el SQL 223 las renombra a «Zona-2B/2C/3C» y las activa; hay 3 usuarios con permiso «Zona 2C».
- Decisiones del usuario aún abiertas: (a) 7 turnos sin zona vieja (no se tocan): T1001-T24, T1003-T38/42/43/44/45/46; (b) revisar la lista «revisar» de permisos (paso 4); (c) pérdida de visibilidad del histórico 2025-26 para quien solo tenga estaciones que pasan a 2B/2C/3C (225 solo toca 2026-27); (d) aceptar que 224 agrega 2B/2C/3C a las labores; (e) verificar en SAP el encabezado del primer turno 2B/2C/3C (R8: no se verifica por código).

## Orden (quién corre cada paso)
1. **Claude**: merge `desarrollo` → `main` de AgroNoti en un worktree aparte (sin CLAUDE.md ni proyecto-seguimiento.md); esperar Vercel verde. (La app funciona sin el SQL: si el RPC falla agrupa como hoy.)
2. **Claude**: `sql/223_zonas_oficiales.sql` en producción ×2 (`-1 -v ON_ERROR_STOP=1 -q -f`). Verificar: «Zona-2B/2C/3C» activas, `zona_oficial_id` llena, `fn_mapa_zona_oficial()` devuelve 8 zonas. **223 va antes de que AGL publique catálogos** (si no, 2B/2C/3C se adoptan sin oficial).
3. **Usuario**: `Publicar_Produccion.bat` (código nuevo de AGL: reportes ya por oficial, catálogo con «Zona oficial»). Verificar `/api/salud`. Los reportes AGL no cambian todavía (datos aún en 4 zonas). **El publicar reinicia el servidor: ciérralo otra vez antes del paso 5.**
4. **Claude (solo lectura)**: `scripts/permisos-zona-224-diff.sql` contra producción (hoy ≈ 16 cambian y 17 «revisar» simulados). **Usuario**: revisa y aprueba la lista.
5. **Usuario**, servidor de AGL CERRADO (también en otros equipos con la carpeta de OneDrive):
   - Simulación: `engine\python.exe -I -X utf8 backend\datos_zonas_viejas.py --datos "<data real>" --excel "C:\Users\Hhernandez\OneDrive - Agropecuaria Montelibano\Escritorio\Lotes_Zonas_Viejas.xlsx" --temporada "Temporada 2026-2027"` (esperado: 32 lotes, 6 estaciones, 44 turnos, 65 filas de turnos, 19 inyecciones). Si no coincide: parar y avisar.
   - Aplicar: el mismo comando + `--aplicar --confirmar-real --servidor-apagado`. Anotar la carpeta de respaldo (`C:\AGL_Respaldos\zonas_viejas_<fecha>`). Repetir la simulación: 0 cambios.
6. **Usuario**: abrir AGL → «Publicar catálogos» (campo y plan/lotes).
7. **Claude, enseguida**: comprobar `select respaldo.fn_estaciones_en_zona_vieja_20261212()` = 6; correr `sql/225_registros_zona_vieja.sql` ×2; `scripts/contar-zona-registros-225.sql` = 0; luego `sql/224_permisos_zona_por_estaciones.sql` ×2 (el aviso debe decir «aplicado»; guardar el `run_id`).
8. **Verificar**: reportes de AGL y AgroNoti solo con Zona-1/2A/3A/3B/(I+D); campo entra y ve sus estaciones; unos 90 registros de inyección y 162 del índice de crecimiento se re-descargan una vez (normal, idempotente por id). **Claude** actualiza `proyecto-seguimiento.md` (dos copias).

## Reversa (si algo sale mal)
1. Permisos: `select respaldo.fn_restaurar_permisos_zona('<run_id>')` (listado de corridas en la cabecera de sql/224).
2. AGL (servidor cerrado): `engine\python.exe -I -X utf8 backend\datos_zonas_viejas.py --datos "<data real>" --restaurar "C:\AGL_Respaldos\zonas_viejas_<fecha>" --confirmar-real --servidor-apagado`; luego publicar catálogos de nuevo.
3. Registros de Supabase: volver a correr 225 realinea a la zona de su estación/lote; o deshacer a mano con `respaldo.zona_registros_20261212`.
4. 223 (opcional): `alter table public.zonas drop column zona_oficial_id` y re-correr 105 y 151. Las 3 zonas quedan renombradas y activas.

## Pendiente conocido (no bloquea)
- Sin probar con clics: AgroNoti (tablero, reporte de plan, capacidad, usuario con alcance solo 2B); en AGL: Labores, /OS01 Salidas, Comparativo de Fertirriego, AgroMétricas Resumen, Motores (cubiertos por pruebas automáticas).
- SAP: no se abrió. Primer turno 2B/2C/3C: revisar bajo qué encabezado quedó (`turnos_sap_escritura_lista.py`: busca el encabezado de su zona y, si no existe, el de la oficial; si ninguno, se detiene sin escribir).
- `fn_fert_estado_campo` no manda `zona_oficial`: la Vista general de capacidad agrupa con el mapa del RPC en cliente.
- Estaciones y turnos de zonas «ocultas» por RLS: el mapa es `security definer` y solo expone ids y nombres de zonas.
