# Memoria de trabajo de Claude · AgroNotificaciones

> Lo escribe y mantiene Claude para retomar el hilo en conversaciones nuevas. Pedido del usuario (2026-11-10):
> «deja siempre un .md con lo que haces y por qué, y los pendientes; cuando completes uno, bórralo».
> Regla: **actualizar este archivo al terminar cada bloque de trabajo**. Lo hecho se resume en «Historial»;
> los pendientes se borran al completarse.

## 1. Contexto en 30 segundos

- **AgroNotificaciones** (este repo): Next.js 16 + Supabase, publicado en Vercel desde `main`.
  Los **capturadores trabajan en campo desde el teléfono** (PWA instalada, señal intermitente). El usuario
  (Torre de Control) y su asistente **revisan por lotes** desde `/horometros` y `/labores`, no ticket por ticket.
- **Flujo del ticket (procesos)**: 0 Registrando (campo captura) → 1 Revisando (Torre Control revisa; campo ya no
  toca) → 2 Pendiente aprobación (lo revisó otro; el encargado verifica) → Notificado en SAP (solo Administrador).
- **Continuidad de horómetros**: por equipo, la lectura inicial de hoy debe seguir donde terminó la final
  anterior. Es lo que el usuario cuadra al revisar (columnas «comparativo» / desfase en `/horometros`).
- **AGL Gestión** (`C:\HENRYALVARADO2022\AGLGestion_App`, Python + JSON en OneDrive) es el otro proyecto del
  usuario. Ahí viven ahora Trasplante, Turnos de Riego y Líneas Telefónicas (/LN01-03). Su publicación
  (`Publicar_Produccion.bat` → `arranque.py`) **nunca debe modificar** `data/sistema/menu_schema.json`.

**Trabajo «Campo» (2026-11-22, Inyección por lote, motores y combustible, devolución con detalle, objetivos): estado, reglas, archivos y pendientes en `docs/campo-estado-y-traspaso.md` (leer primero).** Regla dura nueva: **catálogos únicos** (nunca crear listas paralelas ni texto libre donde ya hay catálogo). sql 128–132 (128 y 129 corridas en desarrollo; 130–132 escritas, ver ese archivo); próximo libre 133.

## 2. Reglas de trabajo (acordadas con el usuario)

- **Regla 2026-12-04: nada a producción con errores; las pruebas con clics las hace SIEMPRE un agente/conversación NUEVO sin contexto de este chat (brief autocontenido).** Estado exacto y pendientes: `proyecto-seguimiento.md` §0 (⭐).
- Ramas: commits en `desarrollo`. **Nunca** push ni merge a `main` sin que el usuario diga «pasa a producción».
- Bases Supabase: producción `ooxoqopaiavfhfxxtzgh` (Vercel, `.env.produccion.local`) y desarrollo
  `ifzwqdstpoyoidsflvuo` (`.env.local`). Claude **no ejecuta SQL de DDL**: entrega `sql/NN_*.sql`, los prueba en
  una réplica local (ver §5) y el usuario los corre en el SQL Editor (primero desarrollo, luego producción,
  y en producción DESPUÉS de que Vercel publique el código que los necesita).
- Borrados de tablas: respaldo previo en el esquema `respaldo` dentro de la misma migración, sin CASCADE.
- **QA obligatoria con clics reales** antes de entregar (ver §5), ejecutada SOLO por Opus una vez por bloque. Todo campo que registra datos debe funcionar.
- Pruebas: las ejecuta SOLO Opus, una vez por bloque funcional (ver `proyecto-seguimiento.md` §2); Haiku y Sonnet no ejecutan pruebas.
- Mobile-first (capturadores en el teléfono). Funciones homogéneas en todos los módulos. Operable con teclado.
- Respuestas al usuario en español, claras, sin jerga innecesaria.

## 3. Estado actual (2026-11-19)

- **Producción** `main` = `7a17a2b` (publicado 2026-11-19): «Eliminar por completo» (sql/119–121) con copia de auditoría en AGL; bitácora de Fertirriego por día con bloques «hecho junto».
- SQL corridas en producción hasta la 121 (verificado 2026-11-19); `desarrollo` = `296a7f2`. **sql/122 = AgroMétricas: baja a AGL (escrita 2026-11-21, sin correr). Próximo número libre: 125 (123 = AgroMétricas borrar fotos en Storage).**
- AGL `main` = `16adc8f`, publicado por el usuario (2026-11-19).
- SIGUIENTE a construir: bitácora de errores → AGL (sql/124). Detalle en `proyecto-seguimiento.md` §4.

## (estado anterior 2026-11-12)

- `desarrollo` adelante de `main` con Permisos v2 (92, 93) y Fertirriego A–D. SQL 91–96 corridas en desarrollo
  (la 96 el 2026-11-12; QA relevo/traslado 27/27). Nada pasa a producción hasta que el usuario lo diga (decisión 2026-11-11).

### Estado anterior (2026-11-11)

- **Producción al día**: `main` = `7ed69a6` (todo lo de `desarrollo`). `sql/83`–`90` corridas
  en desarrollo y producción. El usuario dio «Mover proceso» a Torre de Control en producción.
- Supabase: Telecom retirado en ambas bases (`sql/83`, respaldo en esquema `respaldo`).
- **Dato del usuario**: los capturadores registran la jornada de AYER o días anteriores (cuando el trabajo ya
  se hizo). Nunca asumir «hoy»; la continuidad se calcula contra la lectura anterior a la fecha del ticket.

## 4. Pendientes (borrar al completar)

- [ ] **Fertirriego en producción (2026-11-13)**: código `main` = `171108f`, SQL 91–101 corridas en producción
      (la 100 corregida se volvió a correr; AGL ya baja el detalle de prueba). Piloto con modo de pruebas activo.
      Siguiente: Etapa E (umbrales del usuario), limpieza/archivo de lo viejo en Supabase una vez bajado a AGL
      («Supabase es solo intermediario»), y pasar de prueba a real (apagar/borrar el modo de pruebas).

- [ ] **Fertirriego** (diseño aprobado 2026-11-11, `docs/fertirriego-diseno.md`): bodega por estación,
      aplicación por turno, custodia/relevo con código TOTP verificado sin internet, traslados, kardex; captura
      sin señal; AGL publica y analiza. **Etapa A hecha** (`sql/91` corrida en desarrollo; AGL
      `fertirriego_campo.py` + botón «Publicar a campo» en /CF07). El usuario ya creó el rol «Integración AGL»;
      falta que guarde la conexión en AGL **/SE03 Conexiones** (cifrada y compartida, 2026-11-12). **Etapa B hecha** (2026-11-11, `sql/94` y `sql/95` corridas en
      desarrollo): app de campo sin señal en `/fertirriego`. **Etapa C hecha** (2026-11-12, `496e911`; 96 corrida en
      desarrollo, QA `pruebas/qa/fertirriego_relevo_traslado.ps1` 27/27). **Etapa D hecha** en AGL
      (`6c74e71`, `03b55ea`). Manuales en `docs/manuales/` (+ «¿Cómo se usa?» en la app). Siguiente: **Etapa E**
      (alertas, sugerencia de envío, cierre mensual).
      Guías de Next 16 a leer antes de construir: `node_modules/next/dist/docs/01-app/02-guides/progressive-web-apps.md` y
      `offline-support.md`, `use-offline.md`.

- [ ] **AGL única fuente de catálogos** (pedido 2026-11-11; ampliado 2026-11-12: «unificar todos, borrar lo de
      AgroNoti y dejar lo de AGL», Supabase mínimo, 4 estaciones, 2025-26 inactiva). Análisis completo y plan por fases
      (sql 105–108) en `docs/agl-fuente-unica.md`. Esperando que el usuario apruebe y tome las 9 decisiones de §5.
- [ ] Duplicados viejos: en desarrollo hay capturadores con varios tickets «Registrado» del mismo día (hasta
      8). La 86 no los toca; la consulta para verlos está al final de `sql/86`. Decidir con el usuario.
- [ ] **Velocidad de Labores**: medido. La consulta en la base es rápida (~10 ms en réplica; ~300 ms ida y
      vuelta pidiendo solo `detalle_id`). Lo lento es la transferencia: `select *` = ~300 KB/mes, 64 columnas,
      0.9–3 s según la red. Siguiente paso: en `ControlLabores` pedir solo las columnas que usan la tabla, los
      filtros y la exportación SAP (revisar cada uso antes de quitar una).
- [ ] (Opcional, Fase 2) marca «revisado» por línea, si el usuario la quiere además de los procesos.
- [ ] **Fase 3 · Captura sin señal** (PWA): guardar local y enviar al volver la conexión. Diseñar con cuidado
      (duplicados, conflicto con revisión, reglas de fecha); proponerlo al usuario antes de construir.
- [ ] **sql/104** (Desinfección desde AGL + retiro de Trasplante/Riego): falta que el usuario corra
      `scripts\respaldar-tablas-viejas.ps1 -Entorno desarrollo`, luego la 104 en desarrollo, QA
      `pruebas/qa/desinfeccion_desde_agl.ps1`; después lo mismo en producción. Borrar `respaldo.*_m104` cuando
      ya no hagan falta (ocupan espacio).

## 5. Cómo hacer QA (receta)

1. Copia del repo para no tocar el servidor local del usuario (puerto 3000):
   `git worktree add --detach <scratch>\qa_prod desarrollo` → `npm ci` → copiar `.env.local` → `npx next build`
   → `npx next start -p 3100` (en segundo plano). Para probar cambios sin commit, copiar los archivos cambiados.
2. Pruebas en `pruebas/qa/*.ps1` (arnés `comun.ps1`: Edge headless + CDP, sesión del usuario QA).
   Ej.: `powershell -ExecutionPolicy Bypass -File pruebas/qa/tiempo_real.ps1`. Escribir con `Teclear` (teclado
   real); asignar `.value` a mano no dispara todos los `onChange` de React.
3. Usuario QA (BORRADO de desarrollo el 2026-11-13 a pedido del usuario; para una QA nueva crearlo otra vez y al terminar borrarlo): solo en desarrollo, rol Torre de Control (id 2) + todas las zonas. Credenciales en
   `pruebas/qa/qa_usuario.local.json` (ignorado por git). Si falta: crear con `POST /auth/v1/admin/users` +
   fila en `perfiles` + `perfiles_zonas`.
4. SQL: réplica local con `initdb` en `<scratch>\pg_qa` (puerto 5499, `-A trust`), roles/esquemas stub de Supabase,
   y `respaldos/<fecha>/esquema_desa.sql` + `datos.sql` (del script `scripts/clonar-bd-desarrollo.ps1`).
5. No usar `npm run build` en la carpeta del usuario (el `prebuild` borra `.next` de su servidor de desarrollo).

## 6. Historial (lo hecho y por qué)

- **2026-11-19 · Eliminar por completo y limpieza de la documentación** (`fa8e2ea`, sql/119–121). Lecciones: (a) Edge de QA sin extensiones (`--disable-extensions --disable-sync --no-first-run`): con perfil sincronizado la pestaña de la app quedaba en segundo plano y fallaba a los 2–3 min; (b) los scripts de QA imprimen al final: vigilar el progreso en vivo y, si se cortan a la fuerza, borrar a mano su limpieza; (c) réplica SQL local (`pg_qa`, puerto 5499) se apaga con el equipo: arrancar con `pg_ctl`; las pruebas 119–121 se hacen sobre un clon (`t117`), no sobre una base usada; (d) «Supabase es solo intermediario» aplicado también a la auditoría: la copia de lo eliminado se baja a AGL, se verifica con sha256 y recién entonces se borra de Supabase.
- **2026-11-18 (noche) · GPS opcional** (`55c25f1`): la ubicación dejó de ser obligatoria en Fertirriego (`MarcoRegistro`): sin permiso o sin GPS se guarda igual con la observación `SIN_UBICACION`. Lección: una regla del usuario («obligatoria») puede cambiar; el código que la imponía (`permisoDenegado`, `MENSAJE_UBICACION_DENEGADA`) quedó sin usos. En QA con CDP, `Browser.setPermission` y `Emulation.setGeolocationOverride` simulan el GPS. Siguiente: bitácora de errores por usuario (`docs/bitacora-errores.md`, SQL 118).

- **2026-11-18 · Registro histórico de Fertirriego** (`sql/116`, doc `docs/fertirriego-historico.md`; pedido: estaciones que ya
  operaban antes del sistema). Permiso temporal por persona y estación (lo da quien tiene «Configurar» o es admin), operación
  `aplicacion_historica` sin movimientos, `fert_aplicaciones.historica` (nullable; false/null fuera de la huella de la 102, como la 112),
  anulación parchada (solo «Anular»), disparador contra devoluciones, export en `aplicaciones_historicas`. UI: Administración ›
  Registro histórico, botón «Registrar histórico» (`FormAplicacion` con prop `historico`), insignia en Bitácora. Réplica ok en todos
  los órdenes; unitaria 6/6; QA con clics escrita y SIN correr (falta la 116 en desarrollo). **Ojos**: `parchar` con marca: la marca de un
  parche NO debe aparecer en otro (la 112 ya usa «igual que antes de la columna»); en pruebas SQL, una función volátil y un subselect en
  el MISMO select no ven su efecto (snapshot): separar en dos sentencias.

- **2026-11-18 · Aplicar sin inventario, PWA, anular diferencia de relevo** (`aa84e8f`; detalle en `proyecto-seguimiento.md` §8). Lecciones: (a) un estado local de «acepto» debe atarse a lo que se aceptó (firma del faltante) o queda pegajoso; (b) una confirmación del cliente que la base no conoce se rechaza si la operación va «inmediata»: mandar la señal en `datos` y quitar `inmediato`; (c) el proxy de auth debe dejar públicos `manifest.webmanifest` y `sw.js` (sin sesión el teléfono recibía el login y no instalaba) y el SVG solo no basta como icono (Android pide PNG 192/512, iPhone `apple-touch-icon`); (d) el avisos de error de un modal van arriba y fijos, no al final; (e) pruebas con clics delegadas a Sonnet funcionan bien si el brief trae la receta y la limpieza; en PowerShell `@(Lista).Count` siempre da 1.

- **2026-11-15 · Trabajo con 4 subagentes en paralelo** (líder = Claude): Comparativo v2 (AGL `d0d3d94`, /FA02),
  Seguridad AGL capas 1–3 (AGL `6a6b925`, /SE04, respaldo en `TORRE DE CONTROL\AGL_Respaldos`), Catálogos Fase A
  (`sql/105` + AGL /FR01 › Catálogos `52483db`; equivalencia 0 diferencias tras publicar, 81/81 en 4 órdenes) y
  AgroMétricas 111/112. AGL integrado en `main` = `f444c3f` vía worktree `integracion-1115` (pruebas 14/14, 8/8,
  63/63, 34/34). **Lección**: agentes paralelos NO deben compartir arneses en el scratchpad (uno pisó `agl_cdp.ps1`
  y pegó al servidor del otro): cada uno con subcarpeta y puertos propios. Preguntas abiertas: `proyecto-seguimiento.md` §8.

- **2026-11-15 · AgroMétricas parte 1 cerrada**: `sql/111` (menú: en_menu, ícono chart, módulo «AgroMétricas»,
  alcances por zona; reemplaza el update a mano de desarrollo) y `sql/112` (% de fertilización en Fertirriego › Horas:
  `fert_bitacora_riego.pct_fertilizacion` 0–100, `_fert_op_bitacora` redefinida, parches por texto al teléfono, AGL y
  Terminar ciclo). **Ojo huella**: un turno archivado antes de una columna nueva en `fert_bitacora_riego` ya no se
  podría reactivar (to_jsonb trae la clave nueva en null); la 112 deja fuera de la huella el % vacío. Toda columna
  nueva en tablas que archiva la 102 necesita lo mismo. Si se vuelve a correr la 99 o la 102, correr la 112 después.
  Defectos arreglados en Parámetros: la cola se trababa para siempre con un error definitivo que no estaba en la
  lista (número enorme = 22003, P0001, foto rechazada por Storage); número enorme ahora se avisa antes de encolar;
  el comentario ya guardado se reenviaba en cada Guardar. Pruebas: réplica 111 6/6, 112 4+18 (órdenes 112>102>112,
  109/110/111 repetidas, clon de producción), 109 7/7, 110 5/5; QA con clics `pruebas/qa/agrometricas_parametros.ps1`
  43/43 a 412 px (crea y borra su propio usuario QA). En desarrollo falta correr 111 y 112.

- **2026-11-13 (tarde-noche) · AgroMétricas parte 1: Parámetros de riego** (migración desde AppSheet, que sigue en
  producción y NO se toca). Docs `docs/agrometricas-migracion.md` (32 hojas mapeadas, decisiones) y
  `docs/agrometricas-parametros-riego.md` (respuestas del usuario). `sql/109` (parámetros por turno y día, clima por
  zona, rangos de AGL, permisos POR ZONA del turno) y `sql/110` (calicata fija por ciclo con precisión GPS; fotos en
  bucket privado), corridas en desarrollo. Pantallas `/agrometricas` y `/agrometricas/parametros`, cola sin señal en
  localStorage (`lib/agrometricas/cola.ts`), `components/ui/AvisoFlotante.tsx`. Réplica 7/7 y 5/5, unitaria 7/7.
  **Lección**: la primera pantalla tenía estilo propio y el usuario la rechazó: siempre los componentes del proyecto.
  Falta QA con clics.
- **2026-11-13 · AGL Mi Día** (`afc400c`): Alt+M ventana emergente, editar tareas, @usuario comparte, nota del Cerebro
  en ventana. QA 27/27. Diseño del Comparativo de Fertirriego v2 en `AGLGestion_App/docs/fertirriego-comparativo-v2.md`
  (se construye el domingo 2026-11-15 tras renovarse el límite semanal).

- **2026-11-13 · Prueba piloto 2** (`docs/fertirriego-piloto2.md`): teléfono (`2c54888`: botones grandes por DDT,
  detalle primero en bitácora, filtros y quién, «Envases» sin producto, grupos, calculadora), `sql/100` (todo el detalle
  al teléfono y a AGL; funciones de la 99 quedan como `_base` y la pública agrega), `sql/101` (`fn_fert_exportar_pruebas`
  + regla `_fert_agl_ve`), AGL `424dfb3` (Análisis, gráficos, «Ver datos de prueba»). Producción: `main` = `171108f`.
  **Lección**: la 100 recreaba la función que la 101 parchaba; al volver a correr la 100 en producción AGL bajó el
  detalle de prueba vacío. Toda migración que redefine una función parchada después debe traer el parche
  (`c715982`). Probar SIEMPRE los órdenes de corrida 100>101>100.
- **2026-11-12 · Desinfección desde AGL + retiro de Trasplante/Riego** (`sql/104`, pedido del usuario: «Supabase solo
  intermediario, llenar lo mínimo»). La siembra (DDT, cosecha) sale de `turnos_ciclo` (AGL) por turno + temporada
  (nombre normalizado) + ciclo (número de «Ciclo 1»/«Ciclo-1»); con varias: la primera en o después de la aplicación,
  si no la última antes (`_desinf_siembra_turno`). `desinfeccion_plan.turno_id` (para «Sincronizar»);
  `fn_area_lote_ciclo` = plan de desinfección > área neta. Retiradas 8 tablas (siembras, siembra_productos,
  siembras_terminadas, planes_siembra, recepcion_plantulas, turnos_riego, turnos_riego_detalle, planes_nutricionales),
  sus vistas, 20 funciones, 2 tipos y las pantallas trasplante_plan/trasplante_diario/turnos_riego. Respaldo en la
  base opcional (bandera `v_respaldar`, por defecto true) + script a archivos. Réplica: 104 limpia sobre prod101
  (dos veces, y con la bandera apagada); pruebas `pruebas/sql/104_*.sql` 45/45. QA con clics escrita, sin correr (`desinfeccion_desde_agl.ps1`).
- **2026-11-13 · Terminar ciclo de un turno = Supabase solo intermediario** (`sql/102`, doc `docs/fertirriego-archivo-turnos.md`;
  pedido: «al cerrar el ciclo bajar la información y si lo reactivo que se vuelva a subir»). AGL /TR02 «Terminar ciclo»:
  baja el paquete (huella sha256 del jsonb), lo guarda en `data/fertirriego_archivo`, la base borra lo del turno y deja un
  consolidado `ARCHIVO_TURNO` por estación × producto (saldo igual). «Reactivar» restaura las mismas filas (ids y
  cursores). El libro ahora tiene disparador inalterable (`fert.libro_permitir` solo dentro de estas funciones; lo de
  prueba se puede borrar). Lo que llega del teléfono para un turno archivado se rechaza con mensaje y queda en Envíos.
  Pruebas: réplica 55/55 (órdenes 102>102 y 101>102), AGL unitaria 31/31 y clics /TR02 18/18. AGL `04a4687`.
  **Pendiente del usuario**: correr `sql/102` en desarrollo. Ojo QA PowerShell: `$ID` pisa `$script:Id` del arnés CDP.

- **2026-11-12 (tarde-noche) · Prueba piloto 1: 10 observaciones** (contrato `docs/fertirriego-piloto1.md`, `sql/99`
  corrida en DESARROLLO; producción pendiente). Recibir con turnos/comentario/envases; guardado en segundo plano
  (`MarcoRegistro` `rapido`, `lib/fertirriego/guardadoFondo.ts`); Aplicar por DDT o Extra + DDT real; pestaña Turno por
  DDT; ppm de cloro; relevo de noche con código de 12 h (8 dígitos, pasos de 10 min, contador 2^40+paso:
  `codigo.ts` ↔ `fn_fert_codigo_largo`); productos de CAMPO (`materiales.origen='CAMPO'`, `activo=false` para que otros
  módulos no los vean); `materiales.fert_analisis` (lo decide AGL por grupo: solo fertilizantes entran al comparativo);
  Administración › Choferes y catálogos de campo. AGL `10ac7da` + `2327c54` (clasificación /FR01, análisis solo
  fertilizantes). Pruebas: réplica 67/67 (+98 26/26), unitarias 11/11 y 8/8, clics piloto1 29/29, campo 37/37,
  relevo 27/27, modo pruebas 8/8, AGL 37/37 + 14/14 + 17/17 + clics 24/24.
  Ojos: `Tarjeta` NO pasa atributos `data-*` (envolver en `div`); en QA `$radio` pisa `$RADIO`; el texto de `Campo`
  e `Insignia` sale en MAYÚSCULAS en `innerText` (usar `textContent`); con guardado en segundo plano, esperar ~1.5 s
  antes de mirar la cola.

- **2026-11-12 (noche, trabajo autónomo; bitácora en `reporte7am.md`)**: Etapa C (relevo con código TOTP sin internet,
  traslados con autorización, exportación a AGL — `sql/96`, UI en `components/fertirriego/*Relevo*`, `*Traslado*`,
  `PantallaCodigo`, `lib/fertirriego/codigo.ts`), Etapa D en AGL (`fertirriego_analisis.py`, pestaña Campo en /CF07),
  manuales (`docs/manuales/`, `AGLGestion_App/docs/manual_fertirriego_AGL.md`), ayuda en la app
  (`lib/manual/markdown.tsx` sin librerías; `next.config` `outputFileTracingIncludes` para que el .md viaje a Vercel).
  QA: B 27/27 (sin 96), ayuda 12/12, AGL 13/13 + unitaria 14/14; regresiones tickets 15/15, lotes 9/9, permisos 33/33
  y 18/18 (primera corrida tras recompilar falla por arranque en frío; repetir).
- **2026-11-12 (mañana) · AGL /SE03 Conexiones cifradas** (pedido del usuario: su asistente sincroniza cuando él no
  está; AGL se comparte por OneDrive). `backend/conexiones.py`: archivo `data/sistema/conexiones_<ENTORNO>.cifrado.json`,
  clave maestra elegida por el usuario (opción «clave maestra», no llave fija en el código), recordada por PC con
  DPAPI (ctypes). Unitaria 37/37, clics 28/28. Ojos: (1) `data-resumen` ya existe en otras vistas de AGL: usar
  atributos con prefijo propio en QA; (2) una vista cuya acción escribe en una carpeta de sus `canales` se remonta
  sola y corta el paso: /SE03 va con `canales: []`; (3) en PowerShell `"$VAR?.x"` toma `?` como parte del nombre de
  la variable: usar `${VAR}?.x`; y `$est1`/`$EST1` son la MISMA variable.
- **2026-11-12 · PASA A PRODUCCIÓN (código)**: `main` = `f54812e` (merge de `desarrollo` 2dada53, hecho en un worktree
  aparte para no tocar el CLAUDE.md del usuario). Equivalencia sobre `qa` (= producción hasta la 90) + 91..98: 2 de
  4.560 diferencias, ambas esperadas (Administrador y rol de solo consulta ganan permisos del módulo NUEVO
  Fertirriego; nada se quita). Falta que el usuario corra 91→98 en producción y configure rol/usuario técnico/SE03.
- **Ojo Supabase (lo vio la QA de la 98)**: Supabase rechaza `UPDATE`/`DELETE` sin `WHERE` («UPDATE requires a WHERE
  clause», extensión safeupdate) AUN dentro de funciones; la réplica local no lo tiene. Siempre poner `where`
  (`where id`, `where x is not null`). La 98 se corrigió y se vuelve a correr encima.
- **2026-11-12 (noche) · Modo de pruebas Fertirriego** (`sql/98`, `a671340`): estaciones «PRUEBA · X» (prueba_de),
  participantes, apagar sin borrar (30 días), borrar. Réplica 26/26. Delegación fina de Usuarios: `sql/97` (corrida
  en desarrollo, QA jefe 7/7). Bitácora de cambios del LTP en AGL: la hace otro agente en paralelo.
- **2026-11-12 (tarde) · Recibir con plan, borradores, /FR01** (`a449a3c` AgroNoti, `22f378b` AGL): recibir sin
  «¿Dónde?» y con los productos del plan de la estación; borradores (`lib/fertirriego/borrador.ts`); AGL /FR01 una
  sola pantalla (Sincronizar todo, vista previa, comparativo, consignación, relevos). Defectos hallados: GPS sin
  límite dejaba «Guardando…» para siempre (ubicacion.ts); lo guardado durante una sincronización esperaba ≥1 min
  (sincronizador: una vuelta más). QA: campo 37/37, relevo/traslado 27/27, ayuda 12/12, FR01 19/19, conexiones 28/28.
  **Lección de proceso (el usuario se quejó, con razón, de 2 h perdidas)**: no relanzar la prueba lenta a ciegas;
  analizar el código/prueba primero, una corrida para confirmar, tope de 30 min y avisar. En QA de campo, tras abrir
  la pantalla esperar a que `[data-actualizar]` deje de estar deshabilitado (la base de desarrollo tarda >10 s).
  En desarrollo el rol Torre de Control quedó sin permisos de Fertirriego (lo cambió el usuario o alguien; avisado).
- **2026-11-12 · AGL: otra base = borrar lo anterior** (`0188018`, pedido del usuario: probará desde AGL de
  PRODUCCIÓN contra la base de DESARROLLO). `fertirriego_campo.limpiar_otra_base`: lo bajado/publicado de otra base
  se borra al cambiar la dirección (/SE03, bajar, publicar, abrir Campo). Unitaria 17/17, clics 4/4.
  Revisión del usuario técnico en desarrollo (rol 8 «Integración AGL»): le falta `fertirriego_agl · publicar`; le
  sobran permisos de fertirriego (ver/recibir/aplicar/contar) y de tickets (incl. eliminar/notificar); además
  Gustavo Betancourth tiene el rol 8 como único rol. Se informó al usuario; no se cambió nada en la base.
- **2026-11-12 · Filtro «Horómetro malo»** (`e3910ab`): tarjeta/filtro rápido en /horometros con las lecturas cuyo
  comentario trae `[Horómetro malo]` y cuántos equipos. QA `horometro_malo_filtro.ps1` 9/9.
- Ojo AGL: `notificar()` va a la barra de estado (un solo mensaje): un aviso posterior pisa al anterior. No notificar
  avisos al repintar; ponerlos en un `title` o en la vista.
- Ojo: el clasificador bloquea leer secretos (llaves `fert_llaves`) en consola: en QA, leer el código de la pantalla.

- **2026-11-10 · Limpieza**: retiradas de la UI Trasplante y Turnos de riego (se migraron a AGL), imágenes de
  ejemplo de Next, BITACORA.md. Telecom migrado a AGL (Líneas Telefónicas) y retirado (código + `sql/83`).
- **2026-11-10 · Base de desarrollo**: proyecto Supabase separado + `scripts/clonar-bd-desarrollo.ps1`.
- **2026-11-10 · Fase 1** (`7ff21ec`): `lib/memoria` (useMemoria: filtros por usuario y pantalla, seguro con la
  hidratación), `lib/datos/useConsultaViva` (caché + actualización silenciosa), `lib/datos/useAvisosCambios`
  (foco + Realtime, no interrumpe al que escribe), `DataGrid` prop `memoria`, precarga completa de
  /tickets, /horometros, /labores en el menú (`AppShell`), `sql/84` (Realtime). QA: volver a Horómetros
  1.3 s → 0.13 s; cambio de otro usuario visible en ~1.5 s sin tocar nada.
- **2026-11-10 · Tickets en el celular** (`9c94457`): panel «Mi trabajo» (jornada a registrar = hoy o ayer,
  pendientes en Registrando), detalle con la fecha como título, botón fijo «Agregar equipo». QA
  `tickets_movil.ps1` 15/15. Los formularios de horómetro y labor ya eran buenos en celular (capturas con
  `capturas_captura.ps1`); no se tocaron.
- **2026-11-10 · Continuidad al capturar** (`e4ea6a4`): al elegir el equipo se propone el horómetro inicial
  desde la última lectura final anterior a la jornada y se avisa (sin bloquear) si no sigue la secuencia.
  Por qué: el usuario cuadra eso al revisar; mejor evitar el desfase en origen. `sql/85` +
  `lib/horometro/repositorioLectura.ts`. QA `continuidad_captura.ps1` 9/9.
- **2026-11-10 · Fase 2 revisión por lotes** (`ebd9f39`): en /horometros y /labores, al marcar líneas aparece
  «Pasar sus N tickets a…» (`components/ticket/ProcesoEnLote.tsx`, usa `actualizar_tickets_masivo`; destinos
  según la matriz de permisos). La continuidad por equipo ya existía (comparativo, filtro «Con desfase»).
  QA `revision_lotes.ps1` 9/9.
- **2026-11-11 · Comparativo** (`b992290`, `sql/87`): con dos lecturas del mismo turno en un día la ventana
  cruzaba la secuencia (T6603-A79 04-nov: +6/−10/+4). Ahora dentro del día encadena por lectura (HI, HF) y el
  turno es desempate. Réplica: 0 desfases nuevos; solo desaparecen los falsos.
- **2026-11-11 · Tickets v2** (`5752097`, `sql/86`), pedidos del usuario:
  recientes por día (mes en curso; en cambio de mes, mínimo 10 días) en vez del acordeón mes→proceso;
  un ticket «Registrando» por persona y día (la ventana lleva al existente + trigger); el capturador ya no
  tiene «Enviar a revisión»: el proceso lo mueve quien tenga la casilla **«Mover proceso»** (acción
  `mover_proceso` en la matriz, concedida a roles con Aprobar/Notificar: 2 Torre de Control y 6 Digitador
  Análisis); botones de un toque (`BotonesProceso`): barra de 4 pasos en el detalle, «→ siguiente» en cada
  fila, selección por día o por paso. Lógica en `lib/tickets/proceso.ts`. QA `tickets_v2.ps1` 15/15.
  86 y 87 corridas en desarrollo (2026-11-11); QA con la 86: tickets_v2 18/18, revision_lotes 9/9.
- **2026-11-11 · Equipo registrado dos veces** (`sql/88`, `lib/horometro/repetido.ts`): si el equipo ya tiene
  ese día las MISMAS lecturas, el formulario lo avisa (y quita el botón fijo de guardar) con dos salidas:
  «Agregar labores a ese registro» o «Reportar horómetro malo y guardar» (marca `[Horómetro malo]` en el
  comentario). Traslape = solo aviso. Por qué: capturadores volvían a registrar el equipo en vez de agregarle
  labores. QA `horometro_repetido.ps1` 11/11.
- **2026-11-11 · Cerrar ticket** (`sql/89`): los capturadores no podían cerrar su ticket. La RLS de UPDATE de
  `tickets` no tiene WITH CHECK, así que su USING se aplica a la fila NUEVA; la condición
  «solo abiertos y en Registrando» falla con el ticket ya cerrado. Era un error viejo; se notó al quitar
  «Enviar a revisión». cerrar/reabrir pasan a `security definer` y validan el permiso sobre el ticket ANTES del
  cambio. Ojo con cualquier otra escritura «invoker» que cambie `estado`: le pasaría lo mismo.
- **2026-11-11 · Eliminar solo vacío** (`sql/90`, publicado `ddf6b7e`; 90 corrida en ambas): casilla
  «Eliminar con registros»; sin ella un ticket con horómetros no se elimina (trigger). QA 7/7.
- **2026-11-11 · Mi trabajo = sin cerrar**: el capturador termina su parte CERRANDO el ticket (el paso a
  Revisando es de Torre de Control). «Pendientes» pasa a «Sin cerrar» (solo tickets ABIERTOS en Registrando);
  la jornada cerrada muestra «Ya cerraste esta jornada». QA `mi_trabajo_cerrados.ps1` 7/7.
- **2026-11-11 · Permisos v2** (`sql/92`, corrida en desarrollo; producción pendiente): varios roles por persona
  (`seguridad.perfiles_roles`, unión: alcance más amplio; `perfiles.rol_id` = principal), «Todas las zonas»
  explícito (`perfiles.todas_las_zonas`; las vistas ESTRICTAS no cambian), `pantallas.modulo/usa_condicion/
  etiquetas_alcance`, `acciones.nivel`. Pantallas nuevas: Permisos por módulo con niveles rápidos
  (`PermisosPantallas` + `TarjetaPermisosPantalla`, `lib/permisos/niveles.ts`) y ficha de Usuarios (roles,
  zonas, estaciones, «Qué puede hacer»). Pruebas: `pruebas/sql/92_permisos.sql` 38/38,
  `92_equivalencia.sql` (antes/después: 0 diferencias para usuarios existentes), QA `permisos_v2.ps1` 33/33.
  **Lección**: una tabla en `public` con FK a perfiles y a roles vuelve ambiguo `perfiles?select=*,roles(*)` en
  PostgREST y NADIE entra (pasó en desarrollo). Tablas puente de seguridad van fuera de `public`; los embeds de
  roles se nombran (`roles!perfiles_rol_id_fkey`).
- **2026-11-11 · Fertirriego Etapa B** (`sql/94` fn_fert_estado_campo + menú; `sql/95` la custodia se mira al REGISTRAR
  —creado_en—, no a la hora del hecho: lo encontró la QA). Código: `lib/fertirriego/*` (IndexedDB por usuario, cola con
  UUID, sincronizador, cálculos puros de saldo/kardex/plan), `components/fertirriego/*` (Estación, Por turno, Bitácora,
  Envíos; formularios Recibir/Aplicar/Contar/Horas; anular/devolver; asignar custodia), `public/sw.js` (solo se instala
  al abrir /fertirriego; guarda esa pantalla y /_next/static; lo demás va a la red igual), `app/manifest.ts`. QA
  `fertirriego_campo.ps1` 27/27 (sin señal = Supabase bloqueado + servidor apagado; estación de prueba que se borra) y
  regresión tickets_movil 15/15, revision_lotes 9/9, permisos_v2 33/33, permisos_delegacion 18/18.
- Ojo QA: la primera corrida tras `next start` falla por arranque en frío (páginas lentas); repetir. Y toda prueba que
  cambie configuración debe devolver el valor ORIGINAL (permisos_delegacion dejó Fertirriego fuera del menú; corregido).
- **2026-11-11 · Permisos P3-P5** (`sql/93`, corrida en desarrollo): historial de accesos (`seguridad.bitacora_accesos`,
  `fn_historial_accesos`, componente `HistorialAccesos`), menú desde la base para pantallas nuevas (`pantallas.en_menu/icono`,
  `lib/navegacion/menuBase.ts`; el menú escrito no se toca), delegación a jefes de zona (`roles.delegable`,
  `fn_guardar_accesos_persona` con la sesión de quien edita; la API de Usuarios ya no escribe accesos con la llave de
  servicio). Pruebas `pruebas/sql/93_permisos.sql` 21/21, QA `permisos_delegacion.ps1` 18/18 y `permisos_v2.ps1` 33/33.
- Ojo QA: un clic antes de que React tome la página se PIERDE y el siguiente cae en otro lado (marcó «Torre de Control»
  como delegable; se revirtió). Repetir el clic hasta ver el efecto (aria-selected) y abortar si no. Y verificar al final
  que el usuario QA quedó como estaba (`permisos_delegacion.ps1` lo hace).
- **2026-11-11 · Fertirriego Etapa A** (`sql/91`, pruebas `pruebas/sql/91_fertirriego.sql` 57/57): tablas,
  libro inalterable, saldos, custodia, llaves TOTP, `fn_fert_sincronizar` (idempotente por UUID del teléfono,
  cada registro por separado, lo dudoso se marca y no se pierde), `fn_fert_publicar` para AGL. Réplica de
  pruebas: base `fert_qa` = copia de `qa` + la 91; ahí `auth.uid()` lee `request.jwt.claim.sub`.
- Ojo QA: los avisos de la base (Realtime) tardan ~3-4 s en conectarse al abrir una pantalla; en pruebas,
  esperar antes de cambiar datos «desde fuera».
- Ojo QA: copiar archivos de rutas con `[ticketId]` con `Copy-Item -LiteralPath` (los corchetes son comodín).
