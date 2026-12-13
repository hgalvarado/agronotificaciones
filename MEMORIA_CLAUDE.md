# Memoria de trabajo de Claude · AgroNotificaciones

> Lo mantiene Claude. **Solo lo VIGENTE**: el historial de lo ya hecho está en git (`git log`); el estado y los pendientes viven en
> `proyecto-seguimiento.md` (leer ese PRIMERO). Recortado el 2026-12-12 (antes 32 KB, casi todo historial). Regla: al cerrar un bloque,
> actualizar el seguimiento; aquí solo entra lo que sigue valiendo en conversaciones futuras (contexto, reglas, lecciones).

## 1. Contexto en 30 segundos

- **AgroNotificaciones** (este repo): Next.js 16 + Supabase, publicado en Vercel desde `main`. Los **capturadores trabajan en campo desde el
  teléfono** (PWA instalada, señal intermitente); el usuario (Torre de Control) y su asistente **revisan por lotes** desde `/horometros` y `/labores`.
- **Flujo del ticket**: 0 Registrando (campo captura) → 1 Revisando (Torre Control; campo ya no toca) → 2 Pendiente aprobación → Notificado en SAP (solo
  Administrador). **Continuidad de horómetros**: por equipo, la lectura inicial debe seguir donde terminó la final anterior (columnas «comparativo» / desfase).
- **AGL Gestión** (`C:\HENRYALVARADO2022\AGLGestion_App`, Python + JSON en OneDrive) es el otro proyecto y **manda**: Supabase es solo intermediario (lo de campo se
  baja a AGL con sha256 y se purga). Su publicación (`Publicar_Produccion.bat`) la hace el usuario y **nunca debe modificar** `data/sistema/menu_schema.json`.
- Trabajo «Campo» (Fertirriego, Inyección, Motores y combustible, AgroMétricas, Labores Culturales): mapa en `docs/campo-estado-y-traspaso.md`.
  **Catálogos únicos**: nunca listas paralelas ni texto libre donde ya hay catálogo (AGL es el dueño).

## 2. Reglas propias de este repo (las generales están en `proyecto-seguimiento.md` §4)

- Ramas: commits en `desarrollo`; **nunca** push ni merge a `main` sin «pasa a producción».
- Bases Supabase: producción `ooxoqopaiavfhfxxtzgh` (`.env.produccion.local`) y desarrollo `ifzwqdstpoyoidsflvuo` (`.env.local`). SQL: entregar `sql/NN_*.sql`,
  correrlo primero en desarrollo (Claude puede) y en producción solo tras «pasa a producción» y DESPUÉS de que Vercel publique el código que lo necesita; **dos corridas**.
- Borrados de tablas: respaldo previo en el esquema `respaldo`, sin CASCADE.
- **Nada a producción con errores; las pruebas con clics las hace un agente/conversación NUEVO sin contexto de este chat** (brief autocontenido).
- Mobile-first (capturadores en el teléfono), funciones homogéneas en todos los módulos, operable con teclado, respuestas en español claro.
- Antes de escribir una pantalla: `docs/guia-ui-ux.md`; antes de entregar: `docs/reglas-velocidad.md` (sin función por fila, sin `select *`, nada sin freno).

## 3. Lecciones técnicas que siguen valiendo

- **Supabase** rechaza `UPDATE`/`DELETE` sin `WHERE` aun dentro de funciones (la réplica local no lo hace): siempre `where`.
- **PostgREST**: una tabla en `public` con FK a `perfiles` y a `roles` vuelve ambiguo `perfiles?select=*,roles(*)` y nadie entra. Tablas puente de seguridad van fuera de
  `public`; los embeds se nombran (`roles!perfiles_rol_id_fkey`).
- **RLS**: un `UPDATE` sin `WITH CHECK` aplica su `USING` a la fila NUEVA (por eso cerrar/reabrir ticket son `security definer` y validan antes del cambio). Ojo con
  cualquier otra escritura «invoker» que cambie `estado`.
- **Migraciones que redefinen una función parchada después**: traer los parches y probar los órdenes de corrida (lista «si se re-corre…» en el seguimiento §1).
  Toda columna nueva en tablas que archiva `sql/102` queda fuera de la huella si está vacía (si no, el turno archivado no se puede reactivar).
- **PWA / campo sin señal**: `manifest.webmanifest` y `sw.js` deben ser públicos en el proxy de auth; Android pide iconos PNG 192/512 e iPhone `apple-touch-icon`.
  Un estado local de «acepto» se ata a lo que se aceptó (firma); una confirmación del cliente que la base no conoce se rechaza si la operación va «inmediata».
  El GPS es opcional (se guarda con la observación `SIN_UBICACION`). Los avisos de error de un modal van arriba y fijos.
- **QA con clics** (receta en el seguimiento §5): Edge sin extensiones/sync; un clic antes de que React tome la página se pierde (repetir y verificar); esperar a que
  `[data-actualizar]` deje de estar deshabilitado; con guardado en segundo plano esperar ~1.5 s antes de mirar la cola; `Tarjeta` no pasa `data-*` (envolver en `div`);
  `innerText` sale en MAYÚSCULAS (usar `textContent`); los avisos de Realtime tardan ~3–4 s en conectar; copiar rutas con `[ticketId]` con `Copy-Item -LiteralPath`.
  Toda prueba que cambie configuración debe devolver el valor ORIGINAL. **Agentes en paralelo no comparten arneses, puertos ni archivos.**
- **Proceso**: no relanzar una prueba lenta a ciegas (analizar primero, una corrida para confirmar, tope de 30 min y avisar); una regla del usuario puede cambiar
  (el código que la imponía se borra, no se deja muerto); los estilos propios en pantallas nuevas se rechazan: siempre los componentes del proyecto.

## 4. Dónde está cada cosa (documentos vigentes)

| Tema | Documento |
|---|---|
| Estado, pendientes, reglas de trabajo, recetas | `proyecto-seguimiento.md` (copia idéntica en AGL) |
| Mapa de «Campo» (Fertirriego, Inyección, Motores) | `docs/campo-estado-y-traspaso.md` |
| UI/UX y velocidad | `docs/guia-ui-ux.md`, `docs/reglas-velocidad.md` |
| Manuales de usuario (los sirve la app) | `docs/manuales/*` |
| Pendientes con diseño | `docs/agl-fuente-unica.md`, `docs/bitacora-errores.md`, `docs/notificaciones-push.md`, `docs/fertirriego-diseno.md` (Etapa E), `docs/superpowers/specs/2026-12-04-motores-cuadre-alertas-design.md` |
| Maquinaria → AGL | `docs/maquinaria-pendientes-y-plan.md`, `docs/maquinaria-paridad-funciones.md`, `docs/maquinaria-catalogos-marco.md`, `docs/maquinaria-notificacion-sap.md`, `docs/superpowers/specs/2026-12-03-maquinaria-a-agl-design.md` |
| Despliegue | `DESPLIEGUE.md` |
