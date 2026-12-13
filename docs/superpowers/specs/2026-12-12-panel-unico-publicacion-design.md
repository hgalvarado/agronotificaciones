# Panel único de publicación a campo (con orden y dependencias) · diseño

Estado: BORRADOR para aprobación del usuario (2026-12-12). Nada construido. Código afectado: AGL (`C:\HENRYALVARADO2022\AGLGestion_App`, rama local `main`); AgroNoti solo si un publicador necesita un cambio de SQL (no previsto).

## Intención y por qué
Hoy publicar a campo está repartido en tres sitios y sin orden: (1) «Sincronizar todo» (`frontend/js/sincronizacionCampo.js`: `publicarTodoCampo` = catálogos de maquinaria + Fertirriego/Inyección/Motores/AgroMétricas/Emplasticado), (2) Fertirriego › Configuración › Catálogos (`backend/catalogos_campo.py`: zonas, temporadas, estaciones, turnos, con vista previa y huella), (3) la vista previa y publicación de cada catálogo de maquinaria (Lotes está marcado `a_mano` y «Sincronizar todo» lo salta con «Hay cambios: revisa la vista previa…»). El 2026-12-12 el usuario tuvo que adivinar el orden: sin publicar antes las zonas, los lotes decían «trae una zona que no está publicada en campo». Pidió: **un solo panel, en el orden correcto; si hay cambios que decidir, decidirlos ahí mismo; y si no hay cambios ni problemas, que publique todo de un solo clic.** «No nos puede volver a pasar eso.»

## Metas / no metas / anti-metas
- Meta: un panel (el actual de la cápsula «Sincronización con campo») con una lista ordenada de pasos: estado por paso, cambios por paso, botón por paso y «Publicar todo en orden».
- Meta: el orden y las dependencias viven en el backend, una sola vez, probables sin pantalla.
- Meta: cada aviso dice la causa y qué paso lo resuelve (nunca «revisa» a secas).
- No meta: cambiar qué se publica ni cómo lo guarda cada publicador (se reutilizan tal cual); automatizar la publicación (sigue siendo SOLO a mano; el hilo automático nunca publica); tocar permisos existentes.
- Anti-meta: que «Publicar todo» publique algo que el usuario no vio cuando requería una decisión; que un paso se publique con su dependencia pendiente; que dos publicaciones corran a la vez; que se pierda la huella «publicas lo que viste» de los catálogos.

## Decisiones del usuario (2026-12-12)
- Un solo panel, orden correcto, sin adivinar.
- Opción A: si un paso trae cambios que requieren decisión (zonas nuevas, desactivaciones, lotes que cambian de zona…), el panel muestra la vista previa ahí mismo y el usuario confirma; «Publicar todo en orden» sigue solo con lo que no necesita decisión y se detiene en el primer paso que sí la pida.
- Si no hay cambios ni problemas: «publique de un solo».
- Enfoque 1 (aprobado): orquestador en el backend de AGL; el panel solo pinta su estado.

## Pasos y dependencias (orden inicial; el constructor lo confirma leyendo el código)
| N.º | Paso | Publicador existente | Depende de |
|---|---|---|---|
| 1 | Zonas, temporadas, estaciones y turnos (UN solo paso: una publicación, una huella) | `catalogos_campo` (paquete completo) | — |
| 2 | Lotes (temporada activa) | `catalogos_maquinaria` clave `lotes` (`a_mano`) | 1 |
| 3 | Catálogos de maquinaria (departamentos, puestos → equipos, categorías, procesos, tareas, labores, implementos, físicos, proveedores, operadores, tarifas, vínculos) | `catalogos_maquinaria.publicar` por clave, `ORDEN` existente | — (equipos antes que Motores) |
| 4 | Fertirriego | `/api/fertirriego/publicar` | 1, 2 |
| 5 | Inyección | `/api/inyeccion/publicar` | 4 |
| 6 | Motores | `/api/motores/publicar` | 3, 4 |
| 7 | AgroMétricas (lotes) | `/api/agrometricas/lotes/publicar` | 2 |
| 8 | Plan de Emplasticado | `/api/emplasticado/plan/publicar` | 2 |
Nota: los publicadores `labores-culturales/campo/publicar-catalogo`, `agrometricas/analisis/publicar-config` y `fertirriego/capacidad/publicar` entran como pasos independientes SOLO si el constructor comprueba que son idempotentes y no piden decisión; si no, se listan en el panel como «Otros publicadores (a mano)» con enlace a su pantalla, para que nada quede escondido. El push (`motores/alertas-push/publicar`) sigue DESACTIVADO y fuera.

## Comportamiento
- **Estado por paso**: `al_dia` · `cambios` (con detalle y, si aplica, «requiere decisión») · `espera` (dependencia pendiente, con el nombre del paso) · `error` (mensaje en español) · `corriendo` · `sin_permiso`. Se calcula con la vista previa de cada publicador (sin escribir en campo); los publicadores sin vista previa propia se marcan «publicar siempre» (como hoy) y se consideran sin decisión.
- **Requiere decisión** = lo que hoy hace que un catálogo no se publique solo: desactivaciones, protegidas/dudosas, datos que ya existen en campo (`revisar_a_mano`), zonas/lotes nuevos y todo paso `a_mano`. Para esos el panel muestra la vista previa en línea y un botón «Publicar este paso»; la publicación usa la huella de lo mostrado.
- **«Publicar todo en orden»**: recorre los pasos en orden; publica los que no requieren decisión; **se detiene** en el primer paso con decisión pendiente o con error (y dice cuál), sin saltarlo y sin publicar los que dependen de él; al confirmar ese paso se puede continuar con «Seguir». Si todo está al día o sin decisiones, publica de una vez.
- **Dependencias**: un paso no se publica si algún paso del que depende está en `cambios` o `error` (se publica antes o no se publica); mensaje: «Falta publicar antes: <paso>».
- **Un solo candado**: una publicación a la vez en este equipo (reutiliza los candados existentes; el orquestador tiene uno propio sobre todos).
- **Permisos**: cada paso con su permiso actual (Fertirriego «Modificar», catálogos de maquinaria `puedePublicar`, Emplasticado «Agregar»…); el panel muestra pero deshabilita los que la persona no puede publicar. «Publicar todo» salta con aviso los pasos sin permiso y no publica los que dependen de ellos.
- **«Sincronizar todo»** (el ícono de la cápsula): sigue bajando todas las fuentes; la parte de «publicar a campo» pasa a abrir/usar este orquestador (misma regla de «solo a mano»).
- **Avisos**: cada mensaje dice causa y remedio en español; los avisos de AGL (p. ej. «lotes sin área neta») se muestran como informativos, no bloquean.
- **Registro**: cada publicación se anota como hoy (`auditoria.registrar`); el orquestador agrega una línea por corrida (paso, resultado, segundos).

## Calls del diseñador (a falta de respuesta del usuario; marcar si no gustan)
- El ícono ⟳ «Sincronizar todo» conserva lo que ya hace hoy (baja todo y publica a mano-con-clic, con el permiso de cada paso): ahora llama al orquestador `publicar_todo`. Sigue siendo una acción manual del usuario; el hilo automático nunca publica.
- «Publicar todo» recorre el GRAFO de dependencias, no una fila lineal: un paso con decisión pendiente o con error detiene a los pasos que dependen de él (`espera`, con el nombre del paso) pero los independientes siguen. «Seguir» = volver a ejecutar «Publicar todo» tras decidir.
- Pasos sin vista previa propia (Fertirriego, Inyección, Motores, AgroMétricas, Emplasticado) se publican sin decisión, como hoy en «Sincronizar todo»; el panel muestra el resultado de cada uno. No se construyen vistas previas nuevas.
- Una dependencia en `cambios`, `error` o sin permiso deja al dependiente en `espera` («Falta publicar antes: X»; si es por permiso: «…(no tienes permiso para publicarlo)»). La dependencia se vuelve a comprobar en el momento de publicar, además de al calcular el estado.
- `elecciones` y `crear_nuevos` son exactamente las de las vistas previas actuales (catalogos_campo: dudosas; catalogos_maquinaria: crear_nuevos); el panel reutiliza los controles existentes, sin entradas nuevas por fila.
- El estado se calcula bajo demanda al abrir el panel y al terminar una acción, con caché de pocos segundos; las vistas previas hablan con Supabase, por eso no corren sin freno.

## Interfaces (propuestas; el constructor ajusta nombres)
- Backend nuevo `backend/publicacion_campo.py`: `PASOS` (lista ordenada: `clave`, `titulo`, `depende`, `permiso`, `fn_vista`, `fn_publicar`), `estado(usuario) -> {pasos:[{clave,titulo,estado,detalle,decision,espera_por,ultima}]}`, `publicar_paso(clave, huella, elecciones, usuario) -> resultado`, `publicar_todo(usuario) -> {publicados:[…], detenido_en: clave|None, motivo}`.
- Rutas `GET /api/publicacion-campo/estado`, `POST /api/publicacion-campo/paso`, `POST /api/publicacion-campo/todo` (permiso del paso; ver Permisos).
- Frontend: la sección «Publicar a campo» de `sincronizacionCampo.js` se reemplaza por la lista de pasos; los componentes actuales de vista previa de Catálogos (campo y maquinaria) se reutilizan, no se duplican.
- Pruebas (AGL `pruebas/prueba_publicacion_campo.py`): orden y dependencias (tabla de arriba), un paso con dependencia pendiente nunca publica, «todo» se detiene en el primer paso con decisión, «todo» sin decisiones publica todo y en orden, sin permiso se salta, candado, mensajes con causa. Regresión del caso real: zonas nuevas sin publicar + lotes con cambio de zona → lotes en `espera` por «Zonas…», nunca el aviso viejo.

## Restricciones
- AGL manda; Supabase solo intermediario; el sincronizador automático nunca publica.
- Reglas del repo: probar con clics reales antes de decir listo; copia aislada de datos para QA; datos reales solo lectura; nada se publica a campo en pruebas (se simula con un destino falso o con `simular`); AGL lo publica el usuario; velocidad (`docs/reglas-velocidad.md`): el estado no debe pedir a Supabase por cada fila ni correr al abrir sin freno (cálculo bajo demanda y con caché corta); UI según `docs/guia-ui-ux.md`, `.menu-flotante` para menús, memoria de scroll del panel.
- Colores/estilo: componentes existentes del panel (no inventar estilos).

## Aproximaciones consideradas
1. Orquestador en backend (elegida por el usuario): orden y reglas en un solo sitio, probable sin UI. Costo: envolver 6–7 publicadores con formas distintas.
2. Solo frontend llamando a los existentes en orden: más rápido pero deja las reglas en JS y la detección de «qué falta» débil; fue la causa del problema actual.
3. Pantalla nueva aparte: sería un cuarto lugar; contradice «un solo panel».

## Fuera de alcance
Cambiar SQL de AgroNoti, automatizar publicaciones, el push, y rehacer las vistas previas de cada catálogo (se reutilizan).

## Para el constructor
Leer primero `sincronizacionCampo.js` (panel y `publicarTodoCampo`), `catalogos_campo.py`, `catalogos_maquinaria.py` (`CATALOGOS`, `ORDEN`, `a_mano`, `publicar_todo`), los manejadores de publicar en `server.py` (~2904–3099) y `docs/guia-ui-ux.md`. Confirmar el orden/dependencias leyendo qué exige cada SQL de publicación (`fn_agl_publicar_*`, `fn_fert_publicar_*`). Dejar para el final la parte visual y probarla con clics en copia aislada.
