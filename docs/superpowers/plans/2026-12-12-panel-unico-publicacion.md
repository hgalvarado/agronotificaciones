# Panel único de publicación a campo · Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Un solo panel en AGL que publica a campo en el orden correcto, muestra y deja decidir en línea lo que pide decisión, y publica todo de un clic cuando no hay nada que decidir.

**Architecture:** Un orquestador nuevo en el backend de AGL (`backend/publicacion_campo.py`) define los pasos, sus dependencias y permisos, y envuelve los publicadores que ya existen sin cambiarlos. El panel de `sincronizacionCampo.js` solo pinta su estado y llama a sus rutas.

**Tech Stack:** AGL (Python embebido `engine\python.exe -I -X utf8`, JS sin framework en `frontend/js`, pruebas `pruebas/prueba_*.py`).

**Spec:** `docs/superpowers/specs/2026-12-12-panel-unico-publicacion-design.md` (aprobado 2026-12-12). Repo AGL: `C:\HENRYALVARADO2022\AGLGestion_App`, rama local `main`. El contexto común de reglas duras para los agentes está en `.superpowers/sdd/<plan>/contexto.md` (el controlador lo crea).

## Global Constraints

- Pasos y dependencias (verbatim del spec): 1 «Zonas, temporadas, estaciones y turnos» (`catalogos_campo`, una huella) sin dependencia; 2 «Lotes (temporada activa)» (`catalogos_maquinaria` clave `lotes`, `a_mano`) depende de 1; 3 «Catálogos de maquinaria» (resto de `catalogos_maquinaria.ORDEN`) sin dependencia; 4 Fertirriego (`fertirriego_campo.publicar`) depende de 1 y 2; 5 Inyección (`inyeccion_campo.publicar`) depende de 4; 6 Motores (`motores_campo.publicar`) depende de 3 y 4; 7 AgroMétricas lotes (`agrometricas_temporada.publicar_lotes`) depende de 2; 8 Plan de Emplasticado (`emplasticado_plan.publicar_activa`) depende de 2. Extras opcionales (solo si son idempotentes y sin decisión): `agrometricas_labores.publicar_catalogo`, `agrometricas_analisis.publicar_config`, `fertirriego_capacidad.publicar`; si no, listados como «Otros publicadores (a mano)» con enlace. El push NO entra.
- Estados por paso: `al_dia`, `cambios`, `espera`, `error`, `corriendo`, `sin_permiso`; `decision` es un booleano aparte (true = requiere decisión: desactivaciones, protegidas/dudosas, `revisar_a_mano`, todo paso `a_mano`).
- «Publicar todo»: recorre el grafo de dependencias; publica lo que no requiere decisión; un paso con decisión/error/sin permiso deja a sus dependientes en `espera` («Falta publicar antes: <paso>»; si es por permiso, «(no tienes permiso para publicarlo)») pero los independientes siguen; la dependencia se re-comprueba al publicar.
- Pasos sin vista previa propia (4 a 8) se publican sin decisión, como hoy en «Sincronizar todo». `elecciones` y `crear_nuevos` son los de las vistas previas actuales; nada de entradas nuevas por fila.
- Solo a mano: el hilo automático (`fertirriego_auto.py`) nunca publica. El ícono ⟳ «Sincronizar todo» baja todo y llama al orquestador (acción manual, con permisos por paso).
- Un solo candado de publicación en este equipo; cada publicación se registra con `auditoria.registrar` y el orquestador anota una línea por corrida.
- Permisos de cada paso: los actuales (Fertirriego «Modificar»; catálogos de maquinaria `puedePublicar`; Emplasticado «Agregar»; los de lotes/AgroMétricas ya existentes en sus rutas). No inventar roles ni permisos nuevos hardcodeados.
- Reglas del repo: AGL no es para teléfono; sin función por fila ni consultas a Supabase sin freno (estado bajo demanda, caché de segundos; `docs/reglas-velocidad.md`); UI según `docs/guia-ui-ux.md` y componentes existentes, menús con `.menu-flotante`, recordar scroll (`utils/memoriaScroll.js`), textos cortos en español con verbos estándar; datos reales de AGL y Supabase de producción solo lectura; las pruebas NUNCA publican a campo real (publicadores simulados o destino falso); AGL lo publica el usuario («AGL listo para publicar»); commits en AGL `main`; sin push; probar con clics reales antes de decir «listo».

## Review Focus

- Dos pasos independientes y uno con decisión pendiente: los independientes publican, el dependiente espera.
- Dependencia «cambios» o «error» o «sin permiso»: el dependiente nunca se publica y el mensaje dice cuál falta.
- Doble clic / dos pestañas / dos equipos publicando a la vez: segundo intento rechazado con mensaje claro, sin estado a medias.
- Vista previa vieja: si entre ver y publicar cambió el contenido (huella distinta), no se publica y se pide ver de nuevo.
- Un publicador falla a mitad de «Publicar todo»: se detiene lo que depende de él, se reporta cuál, lo ya publicado queda registrado y «Publicar todo» de nuevo continúa sin duplicar.
- Sin conexión a Supabase / sin configuración de campo: estado claro por paso, no una pantalla rota ni mensajes técnicos.

## Estructura de archivos

- Crear `backend/publicacion_campo.py` — pasos, estado, publicar paso/todo.
- Modificar `backend/server.py` (rutas `GET /api/publicacion-campo/estado`, `POST /api/publicacion-campo/paso`, `POST /api/publicacion-campo/todo`).
- Modificar `frontend/js/sincronizacionCampo.js` (sección «Publicar a campo» = lista de pasos; ícono ⟳ publica vía orquestador).
- Crear `frontend/js/publicacionCampo.js` — componente de la lista de pasos (para no engordar el panel).
- Crear `pruebas/prueba_publicacion_campo.py` (backend) y `pruebas/prueba_publicacion_campo_vista.mjs` (JS puro si aplica).

---

### Task 1: Núcleo del orquestador (pasos, grafo, estados) con publicadores simulados

**Files:** Create `backend/publicacion_campo.py`, `pruebas/prueba_publicacion_campo.py`.

**Interfaces — Produces:**
`class Paso(clave: str, titulo: str, depende: tuple[str,...], permiso: Callable[[dict|None], bool], vista: Callable[[], VistaPaso], publicar: Callable[[dict, str|None], dict])`;
`VistaPaso = dict` con `{sin_cambios: bool, decision: bool, detalle: list[str], huella: str|None, elecciones: dict|None}`;
`calcular_estado(pasos, perfil) -> list[dict]` (cada dict: `clave, titulo, estado, decision, detalle, espera_por, huella, ultima`);
`publicar_paso(clave, huella, elecciones, perfil, pasos=PASOS) -> dict`;
`publicar_todo(perfil, pasos=PASOS) -> {publicados: [claves], detenido: [{clave, motivo}], resultados: {...}}`;
`ErrorPublicacionCampo(mensaje, codigo=400)`.
Consumes: nada (los publicadores reales llegan en la Task 2; aquí se inyectan simulados).

- [ ] **Step 1: Escribir tests con pasos falsos** (en `pruebas/prueba_publicacion_campo.py`, patrón de otras pruebas): `test_orden_y_dependencias_de_tabla` (el grafo real del spec: 8 pasos, dependencias exactas), `test_dependiente_espera_si_dependencia_tiene_cambios_con_decision`, `test_independientes_siguen`, `test_sin_decisiones_publica_todo_en_orden` (orden topológico, respeta `depende`), `test_sin_permiso_salta_y_espera_dependientes_con_mensaje`, `test_error_en_publicador_detiene_dependientes`, `test_dependencia_se_recomprueba_al_publicar` (el estado cambia entre estado() y publicar_paso), `test_huella_distinta_no_publica`, `test_candado_rechaza_segunda_publicacion_simultanea`, `test_republicar_todo_continua_sin_duplicar`.
- [ ] **Step 2:** Correrlos y ver que fallan (módulo inexistente).
- [ ] **Step 3: Implementar** `publicacion_campo.py` con las firmas de arriba: orden topológico estable sobre `PASOS`, un `threading.Lock` no bloqueante («Ya hay una publicación a campo en curso en este equipo»), registro `auditoria.registrar("publicacion_campo", …)` por corrida, mensajes en español. `PASOS` definido con los 8 pasos del spec; sus `vista/publicar` se enlazan en la Task 2 (aquí `NotImplementedError` controlado por defecto, los tests inyectan los suyos).
- [ ] **Step 4:** Tests pasan. Commit `feat: orquestador de publicación a campo (núcleo)`.

### Task 2: Adaptadores a los publicadores reales

**Files:** Modify `backend/publicacion_campo.py`; Test `pruebas/prueba_publicacion_campo.py`.

**Interfaces — Consumes:** `catalogos_campo.vista_previa/publicar`, `catalogos_maquinaria.vista_previa/publicar/ORDEN/CATALOGOS`, `fertirriego_campo.publicar(temporada, usuario)`, `inyeccion_campo.publicar(temporada, usuario)`, `motores_campo.publicar(usuario)`, `agrometricas_temporada.publicar_lotes(forzar)`, `emplasticado_plan.publicar_activa(usuario)`; la temporada global se pasa como argumento (`publicar_todo(perfil, temporada)`). **Produces:** `PASOS` real con funciones `vista`/`publicar` y `permiso` por paso; `clasificar_extras() -> list[dict]` (extras incluidos o listados «a mano»).

- [ ] **Step 1: Tests (con los módulos reales parcheados con simulados, sin red):** `test_paso_zonas_usa_catalogos_campo_y_pasa_la_huella`, `test_paso_lotes_es_a_mano_y_requiere_decision_si_hay_cambios`, `test_paso_catalogos_maquinaria_publica_todas_las_claves_sin_decision_en_orden`, `test_pasos_directos_se_publican_sin_decision`, `test_sin_configuracion_de_campo_da_mensaje_claro_no_traceback`, `test_permiso_por_paso` (matriz permiso→paso).
- [ ] **Step 2:** Ver fallar.
- [ ] **Step 3: Implementar** los adaptadores: paso 3 «Catálogos de maquinaria» agrega las vistas previas de todas las claves excepto `lotes` (si alguna requiere decisión el paso lo marca y publica solo las claves sin decisión, reportando las demás); paso 1 y 2 reutilizan `huella`/`elecciones`; los permisos se derivan de la misma lógica que hoy usan las rutas (leerla en `server.py` y `Auth`; documentar en el informe de dónde sale cada uno; si el backend decide permisos por ruta, el orquestador recibe el perfil y consulta la misma función `seguridad`/`permiso_de` que usan las rutas). Clasificar los 3 extras leyendo su código y dejar el resultado en `clasificar_extras`.
- [ ] **Step 4:** Tests pasan + las pruebas existentes (`prueba_catalogos_campo.py`, `prueba_catalogos_maquinaria.py`). Commit.

### Task 3: Rutas HTTP y estado con caché corta

**Files:** Modify `backend/server.py`; Test `pruebas/prueba_publicacion_campo.py`.

**Interfaces — Produces:** `GET /api/publicacion-campo/estado[?refrescar=1]` → `{pasos: [...], extras: [...], temporada}`; `POST /api/publicacion-campo/paso` `{clave, huella, elecciones}` → resultado; `POST /api/publicacion-campo/todo` `{}` → `publicar_todo`. Permisos de ruta como las rutas actuales de publicar; el orquestador revalida por paso.

- [ ] **Step 1: Test** de las rutas con el servidor de pruebas existente o llamando a los manejadores (seguir el patrón de otras pruebas de rutas): estado sin permiso de nada → `sin_permiso` en todos; caché: dos `estado` seguidos hacen una sola vista previa por paso (contar llamadas); `refrescar=1` la salta; `paso` con huella vieja → error claro; `todo` devuelve `detenido` con motivos.
- [ ] **Step 2–4:** Fallar, implementar (caché de ~10 s invalidada al publicar), pasar, commit.

### Task 4: Panel (frontend)

**Files:** Create `frontend/js/publicacionCampo.js`; Modify `frontend/js/sincronizacionCampo.js` (sección «Publicar a campo» ~386-407, `publicarTodoCampo`/`publicar` ~213-250 y el ícono ⟳ ~158); estilos solo con clases existentes del panel (`sync-*`).

**Interfaces — Consumes:** las 3 rutas de la Task 3; los componentes de vista previa de `views/catalogosMaquinaria.js` y la de Catálogos de campo (`views/fertirriego.js` ~600-625) se reutilizan para mostrar el detalle en línea (si no son reutilizables tal cual, extraer su pintado a una función común sin duplicarlo; documentar). **Produces:** `montarLista(contenedor, estado, acciones)`.

- [ ] **Step 1: Prueba JS pura** (`pruebas/prueba_publicacion_campo_vista.mjs`) de lo que sea lógica sin DOM: texto/ícono por estado, orden de botones, qué botones se deshabilitan (`espera`, `sin_permiso`).
- [ ] **Step 2:** Implementar la lista: una fila por paso con ícono de estado (✔ ⚠ ⛔ ✖ …) y texto siempre visible, resumen de cambios, botón «Ver cambios» que despliega la vista previa en línea + «Publicar este paso» (usa la huella vista), `espera` muestra la causa, extras en bloque «Otros publicadores (a mano)»; botón «Publicar todo en orden» (se detiene y destaca el paso que pide decisión); el ícono ⟳ conserva «bajar todo» y luego llama a `/todo`. Mensajes dicen causa y remedio. Operable con teclado, botones ≥ 36 px en escritorio, tema claro/oscuro, recordar scroll del panel, `.menu-flotante` si hay menús.
- [ ] **Step 3:** Quitar de `sincronizacionCampo.js` la publicación vieja que ya no se usa (`publicarCampo`, `publicarTodoCampo` si quedan huérfanas) sin dejar código muerto; el resto del panel (fuentes, automático) intacto.
- [ ] **Step 4: Verificación visual y de clics** en copia aislada del frontend (`python -m http.server <puerto> --directory frontend` con el servicio simulado, o servidor de la copia) a ancho de escritorio y a 1100 px: estados con los 5 casos (al día, cambios sin decisión, cambios con decisión, espera, error, sin permiso); «Publicar todo» detenido y «Seguir». Commit.

### Task 5: Prueba del caso real, QA final y cierre

- [ ] **Step 1: Regresión del caso del 2026-12-12** (test automatizado con publicadores simulados): zonas nuevas sin publicar + lotes con cambio de zona → Lotes en `espera` por «Zonas, temporadas, estaciones y turnos», jamás el aviso viejo «trae una zona que no está publicada en campo»; tras publicar el paso 1 el paso 2 pasa a `cambios` con decisión y su detalle.
- [ ] **Step 2: Todas las pruebas AGL relacionadas** (`prueba_catalogos_campo.py`, `prueba_catalogos_maquinaria.py`, `prueba_fertirriego*`, `prueba_zonas_oficiales.py`, `prueba_reportes_zona_oficial.py`, las de sincronización si existen) siguen pasando.
- [ ] **Step 3: QA con clics por un agente NUEVO sin contexto** (brief autocontenido; copia aislada; servicio de campo simulado; nunca publicar a campo real): panel con los casos del Step 4 de la Task 4, ícono ⟳ publica en orden, permisos reducidos, errores de red, teclado, claro/oscuro.
- [ ] **Step 4:** Atender el informe completo (causa raíz); actualizar `proyecto-seguimiento.md` (dos copias): quitar la mejora pendiente (§Q e) y anotar la fecha; avisar «AGL listo para publicar».
