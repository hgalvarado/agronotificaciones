# Seguimiento del proyecto · punto de partida para cualquier conversación nueva

> **Reescrito y limpiado el 2026-12-11** (antes 125 KB; lo hecho y publicado se borró; el historial completo vive en git: `git log -p proyecto-seguimiento.md`).
> **REGLA DEL USUARIO: anotar AQUÍ, al momento, cada pedido, cambio y cosa en curso (por si se acaba el límite). Lo ya hecho y aprobado se BORRA.** Copia idéntica en `C:\HENRYALVARADO2022\AGLGestion_App\proyecto-seguimiento.md`: actualizar las dos.
> **Orden de lectura en conversación nueva:** (1) este archivo; (2) `docs/campo-estado-y-traspaso.md` (mapa de «Campo»); (3) `MEMORIA_CLAUDE.md`. Responder en español, claro, textos cortos.

## 1. Estado actual (2026-12-11)

| | AgroNotificaciones | AGL Gestión |
|---|---|---|
| Qué es | Next.js 16 + Supabase (teléfono/PWA): tickets, permisos, Fertirriego, Inyección, Motores, AgroMétricas, Labores Culturales. `C:\HENRYALVARADO2022\agronotificaciones` | Python + JS de escritorio (JSON/Parquet en OneDrive). **AGL manda**; Supabase solo intermediario. `C:\HENRYALVARADO2022\AGLGestion_App` |
| Producción | `main` = `ce43fcb` (2026-12-10, Vercel OK). **SQL hasta la 221 en producción y desarrollo. Próximo SQL libre: 222.** | Lo publica SIEMPRE el usuario (`Publicar_Produccion.bat`). `main` local con el **menú lateral nuevo (a22ed82) SIN publicar** |
| Ramas | commits en `desarrollo`; `main` solo con «pasa a producción» | `main` local |

**Orden de pase a producción de AgroNoti:** código (merge en worktree aparte, sin `CLAUDE.md` ni este archivo) → esperar Vercel → SQL ×2 cada uno en producción → verificar → anotar aquí.
**Si se re-corre una migración vieja, re-correr las que la parchan:** 91→165; 125/126→168; 129/132/139/140/141/142/143/146/163→166; 125/171→172; 130/147→160; 147/150/155→161; 152→162; 154→183; 170→182; 105→151; 130/140/144/147→150→153; 99/102→112; 131/99/100/116/119→152; 139/143→163; 130/140/144/147/153/155/178/179→180/181/184; 129/132/139/141/146/166/167→176/177; 154→220; 91/99/100/105/129/139/141–143/146/166/167→221 (huella); 150→203; 125/171→199→200.

## 2. LO PRIMERO PARA EL USUARIO (acciones suyas)

1. **Publicar AGL** (menú nuevo) y abrirlo una vez con el servidor encendido; revisar: ningún nombre de módulo cortado, barra de íconos y su panel, asa, cabecera, Alt+B, filtro. Decir si Alt+B le sirve.
2. **Primera «Publicar a campo» tras la sql/221** reescribe todo una vez (anota huellas); desde la segunda ya no. Luego, en 3–5 días mirar Supabase › Usage › Log Ingestion (antes ~34 MB/día; límite 1 GB): si sigue alto, Logs › API y decir qué ruta domina.
3. **Permisos en AgroNoti** (los decide el usuario): Motores «Anular», «Configurar», «Cambiar tanque de motor», «Registrar sin alertas de cuadre»; Alertas «Ver» a jefes/supervisores; Inyección «Corregir» y «Objetivos»; «Capacidad de almacenaje»; pantalla «Labores culturales» (ver/registrar/anular/corregir/eliminar_completo); pantalla «agrometricas_analisis»; pestañas por rol y modo de acceso (estacionero/zona) en Permisos › «Campo · Cómo se registra»; /SE01 «Labores culturales · Eliminados» y «Scripts de Torre Control».
4. **Menú de AGL (/SE02):** agregar «Labores Culturales» (/LC01) y «Scripts»; renombrar «Planificador · Plan contra hecho» si quiere.
5. **AGL › Análisis (/AM02) › Configuración:** variedades excluidas (Honeymoon…), revisar DDT plan, llenar rangos de **Extractor**; decidir variedad «Galia» (no existe en el catálogo de variedades de AGL: la labor A16-D35 no sale en ningún lote hasta corregirla).
6. **AgroNoti › Usuarios:** llenar «Usuario (AGL)» de cada persona para que ingresen con él.
7. **AGL › Inyección › Objetivos y categorías:** activar «Fito-Proteccion · Inyeccion» (caso MERTECT) y sincronizar.
8. **Cada persona** pulsa «Permitir avisos» (iPhone: app instalada, iOS ≥ 16.4).
9. Borrar en AGL la fila huérfana **/DE01** del catálogo Transacciones (el catálogo ya se quitó).
10. Revisar y aprobar en campo lo ya publicado: Corregir registros de Fertirriego, Análisis de savia/extractor, Registros de parámetros (PDF), Inyección por zona, Cambiar tanque, Labores Culturales (mirar el tema claro del modal).
11. Del usuario, sin confirmar: planes 1002-040/045 y 5 planes en 0 mz, 24 casos de Emplasticado, permisos /SE01 y menú /SE02, lotes «1002-055/1002-115» sin nombre en catálogo de Lotes y 1003-200/210/215 fuera del plan 26-27, rotar llaves de servicio, intervalos de mantenimiento del motor M4045-A69 en /EQ01.
12. Decidir (ver §3 K): qué hacer con las 15 alertas viejas antes de activar el push; qué arreglar del informe forense; señal débil y `getReglas`.
13. Archivos sueltos del usuario en la raíz de AGL (no míos; decir si se borran): `Control de Consumo…jpeg`, `Plan foliar maíz dulce.html`, `SalidasSAP.XLSX`, `publicar_salida_consola.txt`, `reporte7am.md`/`reporte_7AM.md` (uno ya borrado, sin commit). Sueltos fuera de repos en `C:\HENRYALVARADO2022`: `AsignarComponentesSAP.vbs`, carpeta `PUNTOSDEMEDIDA` (scripts SAP).

## 3. PENDIENTES DE CLAUDE (en orden de prioridad)

**A. AGL — Menú lateral (a22ed82)**: sin probar: roles con pocos módulos, carpetas anidadas, ventana < 1100 px. Esperar el visto bueno del usuario tras publicar.

**B. Maquinaria → AGL dueño (la notificación a SAP ya está terminada y aprobada)**, detalle en `docs/maquinaria-pendientes-y-plan.md`:
- Rediseño /MQ01 (AGL, sección K): falta ficha/catálogos en ventana, Labores por línea de lote, paridad restante; probar DataGrid fuera de Maquinaria y EM01 con clics.
- Segunda ronda de paridad, catálogos bloque 2 (M4–M8), archivo y purga con rehidratación, limpieza M0, decidir herencia de Labores Culturales.
- Antes de notificar diciembre: ver «Pendiente» de `docs/maquinaria-notificacion-sap.md` (horas imposibles, órdenes y operaciones que faltan; mano de obra/planilla sin notificar).
- Preguntas abiertas (no bloquean): ciclo 3 sin edad de cultivo; orden de servicio para tarea «SERVICIO» en lotes de cultivo; órdenes 300253/300341/300342 sin asociar en /OS05; ¿Planificador y Labores Culturales usan la primera siembra?; probar el «en vivo» en los dos sentidos.
- Regla: SAP solo por CO12 (memoria `sap-notificar-solo-co12`).

**C. AGL — Gestor de Órdenes SAP (/OS01)**: operaciones incrementales (solo órdenes nuevas y con notificaciones recientes; falta que el usuario diga 7 o 14 días) + opción «Bajada completa»; opcional: ~32 s de textos largos y ventanas SAP en paralelo. Sin probar con SAP real: asistente «Crear órdenes en SAP» con inyección directa y botón «Modificar en SAP…» dentro del /OS01 real (órdenes de prueba 5056265, 5056253, 5056229, 5056352); ciclo 2 con el mismo PEP.

**D. AGL — Comparativo de Fertirriego v3** (`docs/fertirriego-comparativo-v2.md` §11 y `docs/superpowers/specs/2026-12-09-comparativo-fertirriego-v3-design.md`): etapas 1, A, B, C, D y E-lite hechas; falta revisar con el usuario, E completa (reparto por área de lote), probar modo oscuro, cambio de turno con SmartSelect real, Compartir, vacío. Confirmar si ya se publicó.

**E. AGL — otros**: Pedidos del taller al abrir un pedido cierra la ventana Ctrl+K (se dejó así); Comparativo lento en frío (~21 s); costos/planilla plan vs real (visión, NO empezar hasta que el usuario lo pida: memoria `costos-en-agronotificaciones-vision`); segunda revisión de deltas de `fert_plan/iny_plan/materiales`.

**F. AgroNoti — Motores y alertas**: Entrega 4 del cuadre (push automático con pg_net + `alertas_config.despacho_url` y revisión nocturna `fn_mot_cuadre_revisar` + `/api/cuadre/revisar`; antes decidir las 15 alertas viejas: 10 saldo_negativo y 5 capacidad_llena; el push sigue DESACTIVADO). Diseño en `docs/superpowers/specs/2026-12-04-motores-cuadre-alertas-design.md`. Menores abiertos: corregir registro diario = 2 envíos (hacerlo atómico con `corrige_id`); falsa alarma «Visor inicial: faltan X gal» por recepciones del mismo día guardadas después (falta `creado_en` en el estado); estaciones PRUEBA piden «Ver» de Fertirriego; ventana de anular muestra aaaa-mm-dd; botones de 36–40 px (cabecera, «Ordenar», «Lista/Tabla»); «Entendido» angosto; «Corrección: Corrección:»; mínimo de 10 cuenta caracteres y no letras; `AvisoRechazos` solo en memoria; insignia «Aviso» del Historial de movimientos debería ser neutra; Motores sin insignia «Corregido»; Espino Laguna 04/12 (+155) y Teresa Aguacate 20/11 (−10) con diferencia por revisar; 45 gal en Papalon-3; AGL aún ve `~SILENCIO~` en `motivo_anulacion` de originales corregidos en silencio. Sin probar con clics: «Activa los avisos» (Más tarde, bloqueado, iPhone, escritorio), Devolver a bodega sin señal, Fertirriego «Corregir» como no admin en producción, tema claro de lo nuevo; el historial del cambio de tanque solo se ve filtrando por el motor que recibe.

**G. AgroNoti — Fertirriego / Campo**: Etapa E (alertas contra el comportamiento normal de cada estación, sugerencia de envío, cierre mensual: el paquete debe incluir recepciones y conteos); pregunta: en Conteo la «diferencia» se calcula contra el saldo de HOY y el formulario no muestra la fecha (al corregir un conteo viejo el ajuste cambió de −52 a −27: ¿es correcto?); el permiso de pestaña aún se llama «Pestaña General» (rótulo «Capacidades» = migración aparte); corregir un registro HISTÓRICO de Inyección no tiene botón; Parámetros de riego/Análisis no tienen «corregir» con motivo; sin probar con clics: «No, llegó directo», filtros del plan de Inyección, PDF de Registros real, ocultar pestaña por rol, export SAP 2 hojas.

**H. AgroNoti — Labores Culturales**: sin probar con teléfono físico ni importar el Excel del catálogo en AGL con rol no admin; «Ciclo 1» vs «Ciclo-1» (solo desarrollo usa guion); registros manuales de AGL solo suman a «jornales usados»; futuro: costos solo en AGL y «Guía técnica / Corrida por lote» que una parámetros, fertirriego, maquinaria, inyección y labores. Decisión pendiente del usuario: ¿el administrador puede anular sin motivo? (hoy pide 10 letras).

**I. AgroNoti — AgroMétricas (Análisis)**: AGL /AM02 con clics (temporada global, Configuración, Herramientas); importar Excel real de AppSheet y «Corregir registros viejos» de /FR01 con clics; la columna Ciclo del archivo de Kikito venía vacía (labores antes del trasplante quizá no deban ir al Ciclo 2); jornal/mz del Excel es promedio.

**J. Pendientes generales**: bitácora de errores → AGL (`docs/bitacora-errores.md`, SQL ≥222); catálogos AGL única fuente (`docs/agl-fuente-unica.md`, esperando 9 decisiones del usuario); push real en teléfono (`docs/notificaciones-push.md`); borrar perfiles QA inactivos en desarrollo (FK a `fert_relevos`; receta: quitar antes filas de `fert_relevos`, `fert_llaves`, `registro_errores`, `registro_salud`): `f5132f27…`, `11a1cd1f…`, `fce01e0b…`, `b4488291…` (+ rol QA5_FERT), `03b293bd…`, `6442ab9c…`, `027a0635…`, `60d1f233…`, `f5062c00…`, `7740eef6…`; datos de práctica «PRUEBA · DEMO …» (el modo pruebas los borra); `respaldo.*_m104` en Supabase si ya no hacen falta; informe forense `Informe_Forense_AgroNoti_AGL_2026-11-29.html` (críticos: `setup_admin.py` y `migracion_*.py` publicados a la carpeta compartida, código de AGL alterable desde OneDrive, repo público en GitHub, `npm audit` crítico en Next 16.3.4, 145 funciones definer ejecutables por `anon`, 1 admin y 0 MFA): el usuario decide qué arreglar y en qué orden (plan en §7 del informe); informe de velocidad `Informe_Velocidad_AgroNoti_AGL_2026-11-29.html`: casi todo hecho, revisar si queda algo.

**K. Decisiones abiertas de producto**: colores del código nutricional del Comparativo; «Medir en» del Comparativo; «Sin base» gris o ámbar; ácido fosfórico 0-54-0 (P=104.78 en /CF06, revisar el dato); señal débil del menú por rol (`experimental.useOffline` o refrescar menú sin RSC); `getReglas` convierte cualquier error de `fn_mis_permisos` en «sin migración» (muestra todos los botones; las pantallas igual exigen permiso); freno de intentos del login en memoria por instancia; cambiar el «Usuario (AGL)» no queda en la bitácora de accesos.

**L. ⚠ Presentación PowerPoint del Planificador (alta gerencia)**: 20 láminas en `docs/presentaciones/Planificador_Propuesta_Gerencia.pptx`, falta que el usuario la revise y apruebe. Reconstruir: `node docs/presentaciones/planificador_gerencia_build.js` (necesita `pptxgenjs`, react, react-dom, react-icons, sharp, jszip en NODE_PATH). Cifras ilustrativas rotuladas «Maqueta».

**M. Planificador /PL01 (AGL, centrado en LOTES; pausado)**: estado y traspaso en `AGLGestion_App\docs\planificador-estado-y-traspaso.md`. Pendientes: catálogo de Labores Culturales y tarifa del jornal; 16 combinaciones producto/labor «por revisar»; ~7 s en frío; falta Polinización.

**N. Proyecto nuevo cuando el usuario lo diga**: «Taller / TV» (por definir). No retomar Maquinaria por cuenta propia.

## 4. Reglas de trabajo (no se discuten)

- **Modelos/QA:** Sonnet escribe código y NO prueba; **Opus es el ÚNICO que ejecuta pruebas** (una vez por bloque, tope 25 min, cada comando con timeout; informe PASA/FALLA/SIN PROBAR). Lo visual lo mira el orquestador en Chrome. **Nada a producción con errores; QA con agente NUEVO sin contexto del chat.** **PROBAR SIEMPRE con clics reales y en el contexto real (ventana flotante, servidor apagado…) antes de decir «listo»; decir qué se probó y qué no.**
- **No encadenar prueba→parche→prueba:** atender el informe completo, causa raíz + grep de todas las copias de la regla, autoverificación del constructor, UNA QA final.
- **Producción:** solo con «pasa a producción». Claude corre SQL en desarrollo (`SUPABASE_DB_URL_DESARROLLO`, ref `ifzwqdstpoyoidsflvuo`) y en producción solo tras esa orden (`SUPABASE_DB_URL_PRODUCCION` en `.env.produccion.local`, ref `ooxoqopaiavfhfxxtzgh`); `psql` en `C:\Program Files\PostgreSQL\17\bin`, `PGCLIENTENCODING=UTF8`, `-1 -v ON_ERROR_STOP=1 -q -f`, **dos corridas**. Llaves nunca impresas. Producción se consulta de solo lectura con `PGOPTIONS='-c default_transaction_read_only=on'`. **AGL lo publica el usuario.**
- **SQL:** idempotente; todo UPDATE/DELETE con WHERE (Supabase lo exige aun dentro de funciones); quien redefine una función parchada (`pg_temp.parchar`, marcas «NNN:») trae sus parches; probar órdenes de corrida en la réplica `pg_qa` (puerto 5499, `-A trust`, `-c fsync=off`); toda columna nueva en tablas que archiva la 102 queda fuera de la huella si está vacía; tablas puente de seguridad fuera de `public`; embeds de PostgREST con nombre.
- **Catálogos únicos:** todo campo con catálogo sale del catálogo; prohibido listas paralelas o texto libre. Si falta un valor, se agrega al catálogo existente (AGL dueño).
- Fechas UTC-6 (America/Tegucigalpa); no asumir «hoy»; sin roles hardcodeados (matriz de permisos / `fn_tiene_permiso`); mobile-first, botones ≥44 px, claro/oscuro; componentes del proyecto; verbos estándar; selectores con búsqueda y única/múltiple; textos CORTOS; los «?» de ayuda no entran en el Tab.
- **Velocidad (`docs/reglas-velocidad.md`):** sin función por fila, sin `select *`, nada de consultas sin freno (`useConsultaViva`/`useAvisosCambios`), AGL no reescribe lo igual, carga inmediata (servir lo guardado y recalcular de fondo).
- **UI:** leer `docs/guia-ui-ux.md` antes de escribir pantallas; hook `scripts/revisar-ui.mjs`; verificar a 412 px claro/oscuro/vacío con datos DEMO (`scripts/sembrar-demo-*.sql`, `scripts/borrar-demo-campo.sql`).
- **AGL:** datos de producción solo lectura; AGL no es para teléfono; `backend/catalogos.py` es CRLF (solo Edit); toda vista nueva declara `canales`; recordar scroll/posición (`utils/memoriaScroll.js`); menús/filtros/avisos flotantes con `.menu-flotante` (capa 1300) y probar dentro de la ventana Ctrl+K; la publicación no debe tocar `data/sistema/menu_schema.json`; el antivirus bloquea Chrome→wscript: no volver a intentar botones que lancen programas; SAP solo lectura en sesión propia; respaldos en `C:\AGL_Respaldos` (nunca dentro de OneDrive).
- Movimiento de producto = dinero: todo con detalle (quién, a dónde, cuándo, cuánto, saldo antes/después). «Eliminar por completo» solo del administrador; el administrador corrige sin motivo ni huella SOLO en Campo.
- Supabase es solo intermediario: lo de campo se baja a AGL con sha256 y se purga (retención 30 días).
- Agentes en paralelo: no comparten archivos ni arneses ni puertos.

## 5. Recetas y trampas

- **QA AgroNoti:** réplica `pg_qa` (se apaga con el equipo: `pg_ctl -D <pg_qa> -o "-p 5499" start`); `node --test pruebas/unit/*.test.mjs`; `npx tsc --noEmit`; nunca `npm run build` en la carpeta del usuario (borra su `.next`); worktree + `npx next start -p 3100`; Edge de QA con `--disable-extensions --disable-sync --no-first-run`; usuario QA propio que se borra al terminar; estaciones «PRUEBA · …».
- **QA AGL:** copia aislada (robocopy backend, frontend, data a la carpeta temporal de la sesión), `entorno.local.cfg` con `ENTORNO=DEV` y puerto 5094–5097, login con `password_hash` temporal en la copia (nunca la clave real), 125 % de Windows simulado con `devicePixelRatio` + `resize`; al terminar apagar el servidor, borrar la copia y cerrar pestañas (no dejar nada corriendo ni archivos sueltos). Tailwind CDN aplica clases tarde: no medir geometría antes.
- **Trampas PowerShell/QA:** `$radio`=`$RADIO`, `@(lista).Count` da 1, alias `R`/`rd` pisan funciones, `"$VAR?.x"` toma `?` como parte del nombre; `Tarjeta` no pasa `data-*`; `innerText` sale en MAYÚSCULAS (usar `textContent`); un clic antes de que React tome la página se pierde; la primera corrida tras `next start` falla por arranque en frío; `Copy-Item -LiteralPath` para rutas con `[ticketId]`; los avisos de Realtime tardan ~3–4 s en conectar.
- Worktrees viejos con «Permission denied» en `.git/worktrees` son inofensivos (limpiados el 2026-12-11; quedan carpetas en `.claude/worktrees` que Claude no pudo borrar: borrarlas a mano).

## 6. Decisiones vigentes del usuario

AGL manda y Supabase es intermediario; un solo sincronizador (automático 15 min, PC dueña); permisos propios sin herencias; Emplasticado en /EM01; dos equipos distintos en un lote/día es válido; alertas al teléfono: solo push; pestaña General de Motores no se toca; AGL no se usa en teléfono; Fertirriego en producción ya en modo real; duplicados viejos de tickets y velocidad de Labores: «dejar así»; una recepción del mismo día suma al tanque (sql/186); Motores depende solo de sus permisos; el botón «Encender servidor» se descartó (antivirus): el usuario enciende el servidor con el acceso directo «AGL Gestión» del escritorio y la pantalla «Servidor apagado» solo informa.
