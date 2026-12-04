# Motores · Cuadre del tanque con alertas inmediatas (diseño)

Fecha: 2026-12-04 · Pedido del usuario tras el caso Espino Mendez Laguna (motor M6068-A80): el tanque dice 143 gal y debe decir 43.

## Por qué
Una recepción equivocada (fecha 04/12 en vez de 17/08) se eliminó y se registró la correcta, pero el tanque quedó con 100 gal de más. Nadie lo supo: el sistema alinea el tanque con el visor «en silencio» (ajuste `AJUSTE_VISOR`) y una recepción con fecha anterior al último registro no vuelve a alinear. Causa raíz: `_mot_op_diesel_recibir` (sin `corrige_id`) no llama a `_mot_realinear_tanque`; el ajuste de +100 hecho al eliminar la recepción equivocada quedó sobrando cuando entró la correcta.
El usuario quiere: (1) que no se repita, (2) poder mitigar el daño, (3) que **cualquier diferencia (desde 0 gal)** dispare una **notificación inmediata** y una **alerta flotante «Revisar urgente»** al administrador, jefes y supervisores (los roles a los que él dé acceso), (4) que el sistema **sume en el momento y avise a quien registra** («hoy recibiste 100 y tenías 43 → quedan 143»). Los usuarios SÍ pueden registrar (no se bloquea).

## Metas / no metas / anti-metas
- Meta: ningún descuadre pasa sin que alguien lo vea el mismo minuto; quien registra ve la suma antes de guardar.
- No meta: bloquear el registro; WhatsApp/Telegram; cambiar cómo se calcula el consumo.
- Anti-meta: spam (una alerta por tanque, no por movimiento); alertas que nadie atiende; romper el modo sin señal; dejar huella al administrador que corrige (decisión 2026-12-04: las correcciones del administrador siguen silenciosas, pero el CUADRE se vigila igual y su alerta es interna).

## Definiciones
- **Esperado** del tanque = visor final del último registro vigente (no histórico) + recepciones/suministros/devoluciones posteriores a ese día (misma regla de `_mot_realinear_tanque`, sql/153/155).
- **Diferencia** = saldo del libro − esperado. Tolerancia 0,005 gal (redondeo). Cualquier diferencia mayor es alerta.

## Enfoque elegido (C): alertar al guardar + revisión nocturna
1. **Prevención en el teléfono (antes de Guardar; no aparece para el administrador ni para quien tenga «Registrar sin alertas de cuadre»):**
   - Recepción: ventana flotante de confirmación «Hoy recibes 100 gal y tenías 43 → quedarán 143 gal. ¿Es correcto?» (Confirmar / Regresar). Con tres avisos adicionales dentro de la misma ventana: fecha anterior al último registro («el visor del 09-sep ya la incluye; el saldo debería seguir en 43»), supera la capacidad del tanque, y galones atípicos frente a las últimas recepciones.
   - Registro diario y devolución: misma confirmación con la suma («visor inicial X + recibido Y − final Z = gastado W») y aviso si el visor inicial no coincide con el final anterior.
   - Usa el componente flotante existente (`AvisoFlotante`/`Modal`), botones de 44 px, textos cortos.
2. **Corrección de fondo en la base (sql/180):**
   - `_mot_op_diesel_recibir` realinea el tanque cuando la recepción es de un día ≤ al último registro vigente (idempotente: si ya cuadra no asienta nada).
   - Nueva función `_mot_cuadre_tanque(tanque)` → {saldo, esperado, diferencia}.
3. **Alerta inmediata (base; no salta si quien registró es administrador o tiene «Registrar sin alertas de cuadre»):**
   - Tras toda operación que toque un tanque (recepción, registro, devolución, anulación, corrección, eliminar por completo, asignación/cambio de tanque) se llama `_mot_verificar_cuadre(tanque, op)`. Si la diferencia ≠ 0 (antes de alinear) se crea/reabre la alerta tipo `descuadre_combustible`, gravedad alta, título «Revisar urgente: descuadre en <tanque>», cuerpo con diferencia, saldo, esperado, quién lo causó y qué hizo el sistema (se alineó con el visor). Clave `cuadre|<tanque>`: una por tanque; si reaparece con otro valor se reabre y se vuelve a avisar. Si el tanque vuelve a cuadrar (diferencia 0 sin ajuste) se resuelve sola.
   - Se mantiene el alineamiento automático con el visor (el visor es la realidad) pero **ya no es silencioso**: siempre alerta y deja el `AJUSTE_VISOR` visible.
4. **Quién la recibe:** quienes tengan «Alertas · Ver» (alcance todas / sus zonas / sus estaciones). El administrador da ese permiso en Permisos a jefes y supervisores. Sin roles escritos en el código. **No hay que entrar a ningún módulo para recibirla**: la alerta llega sola (push y flotante); `/alertas` queda solo como lista de consulta.
4b. **Quién NO dispara alertas (decisión 2026-12-04):** las alertas saltan solo cuando OTROS usuarios hacen el trabajo. El administrador (`fn_es_admin`) y los roles a los que él dé la acción nueva **«Registrar sin alertas de cuadre»** (pantalla Motores; él se la da a Torre de Control en Permisos; sin nombres de rol en el código) registran y corrigen sin que salte la alerta inmediata ni la ventana de confirmación previa: ellos son quienes registran y arreglan los errores. El sistema igual alinea el tanque con el visor y deja el `AJUSTE_VISOR` visible. La **revisión nocturna** (punto 6) no se exime: si un descuadre sigue ahí a la noche, avisa a los destinatarios (es la red de seguridad contra el caso Espino Mendez, que lo causó una corrección).
4c. **Aviso flotante para activar las notificaciones (sin módulo aparte):** a toda persona con la app abierta y sin avisos activos le sale, en cualquier pantalla, un mensaje flotante grande: «Activa los avisos: es importante para el combustible» con el botón **«Permitir avisos»** (el clic es el gesto que el navegador exige para pedir el permiso). Reglas: vuelve a salir en cada sesión hasta que acepte (se puede posponer pocas horas, no descartar para siempre); si el permiso quedó bloqueado, el mensaje explica con pasos cortos cómo desbloquearlo; en iPhone, si la app no está instalada, el mensaje guía «Compartir › Agregar a pantalla de inicio» (en el navegador normal de iPhone el push no existe); después de activar, queda un aviso de prueba. Se muestra a todos los usuarios (los que más importan son quienes registran y quienes supervisan), no solo a quienes tienen «Alertas · Ver». Reutiliza `push_suscripciones` y el service worker existentes. Anti-meta: que «activar avisos» dependa de entrar a Alertas › Mi teléfono.
5. **Llegada inmediata:**
   - Notificación push: despacho automático al crearse la alerta (`pg_net` + `alertas_config.despacho_url/secreto`; hoy está vacío y hay 0 envíos). Para este tipo de alerta se **repite el aviso a cada destinatario cuando cambia la diferencia** (la regla de «una vez cada 24 h» no aplica a `descuadre_combustible` si el valor cambió).
   - Alerta flotante dentro de la app: suscripción en tiempo real (Realtime) a nuevas filas de `alertas` para quien tenga el permiso, en cualquier pantalla; ventana «Revisar urgente» con el dato, «Ir al registro» (enlace profundo ya existente) y «Atender» (nota). Se queda hasta que alguien la atienda.
   - Quien registró ve además, al sincronizar, el aviso con la diferencia (observación `CUADRE_AJUSTADO` en el resultado de la operación).
6. **Red de seguridad:** revisión nocturna de todos los tanques reales (`fn_mot_cuadre_revisar()`), llamada por una ruta con secreto (Vercel Cron o AGL); lo que encuentre descuadrado crea la misma alerta.
7. **Mitigar daños:** botón «Alinear con el visor» (administrador y quien tenga «Configurar») en la alerta y en el tanque: asienta el `AJUSTE_VISOR` auditado. Para Espino Mendez Laguna: un solo realineo de −100 gal (saldo 143 → 43).

## Aproximaciones descartadas
- A sola (solo al guardar): no ve lo que se cuele por otros caminos (AGL, SQL, ediciones viejas).
- B sola (revisión periódica): no es inmediata ni sabe qué acción lo causó.
- Bloquear el registro: descartado por el usuario.

## Restricciones
- Orden de publicación de siempre: código → Vercel → SQL en producción (`psql -1`, dos veces); nada a `main` sin «pasa a producción».
- Re-correr 178/179 después de cualquier SQL que redefina esas funciones; la 180 trae sus parches con marcas «180:» y verifica los anclajes.
- Estaciones de práctica no alertan; sin señal el aviso previo funciona igual (cálculo local) y la alerta de servidor sale al sincronizar.
- El usuario debe: activar `pg_net` en Supabase; poner en Vercel las llaves VAPID y el secreto; dar «Alertas · Ver» a los roles que reciben y «Registrar sin alertas de cuadre» a Torre de Control; cada persona pulsa «Permitir avisos» en el mensaje flotante (iPhone: app instalada, iOS ≥ 16.4).

## Entregas (cada una probada con clics por Opus antes de producción)
1. **Urgente:** sql/180 (realineo en recepciones anteriores al último registro) + ajuste −100 gal de Espino Mendez Laguna.
2. Confirmaciones flotantes al guardar (recepción, registro diario, devolución) + el **mensaje flotante para activar las notificaciones** (para todos).
3. Alerta `descuadre_combustible` en la base + alerta flotante en la app (Realtime) + «Alinear con el visor».
4. Despacho automático del push (guía de configuración) + revisión nocturna.

## Para el constructor (mis decisiones, el usuario puede cambiarlas)
- Tolerancia 0,005 gal; una alerta por tanque; reabrir al cambiar el valor.
- «Galones atípicos» = más de 2× la mayor de las últimas 10 recepciones del tanque (solo aviso).
- Alcance de zona/estación de la alerta = el de la estación del tanque.
- La ruta de revisión nocturna reutiliza el patrón de `/api/push/despachar` (secreto en cabecera).
