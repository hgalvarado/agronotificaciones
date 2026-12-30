/**
 * Lo que el asistente SABE (puro, sin React): una pregunta, sus otras formas de decirla y los pasos cortos.
 * Cada respuesta se verificó contra la pantalla real; `pruebas/unit/asistente.test.mjs` falla si un enlace, una pestaña o un botón
 * citado deja de existir. Regla: si no se sabe, el asistente NO inventa: avisa al administrador.
 */

export type Modulo = 'general' | 'fertirriego' | 'motores' | 'inyeccion' | 'analisis' | 'labores' | 'maquinaria' | 'controles' | 'admin'

export type Tema = {
  id: string
  modulo: Modulo
  pregunta: string
  /** Otras maneras de preguntarlo (cómo habla la gente). */
  otras: string[]
  pasos: string[]
  /** A dónde lleva «Llévame ahí». */
  ir?: string
  /** Pestañas que se abren al llegar (solo pestañas: nunca un botón que guarde o anule). */
  abrir?: string[]
  /** Lo que se señala en la pantalla (selector CSS). */
  senalar?: string
  /** Hace falta uno de estos permisos «pantalla:accion». Sin ellos se explica y se dice a quién pedirlo. */
  permiso?: string[]
}

const FERT = '/fertirriego'
const MOT = '/motores'
const INY = '/inyeccion'
const ANA = '/agrometricas/analisis'
const tab = (k: string) => `[data-pestana="${k}"]`
const acc = (k: string) => `[data-accion="${k}"]`

export const TEMAS: Tema[] = [
  // ------------------------------------------------------------------ La aplicación
  {
    id: 'que-es', modulo: 'general', pregunta: '¿Para qué sirve esta aplicación?',
    otras: ['para qué es esto', 'esto para qué es', 'qué es agronotificaciones', 'para qué es esta app', 'qué se hace aquí', 'qué puedo hacer en el sistema'],
    pasos: ['Es para registrar el trabajo del campo desde el teléfono.', 'Campo: Fertirriego, Motores e Inyección.', 'Maquinaria: Tickets, Horómetros y Labores.', 'Solo ves lo que tu rol permite.'],
    ir: '/campo',
  },
  {
    id: 'instalar', modulo: 'general', pregunta: '¿Cómo instalo la aplicación en el teléfono?',
    otras: ['poner el icono en el teléfono', 'descargar la app', 'agregar a la pantalla de inicio', 'cómo bajo la aplicación'],
    pasos: ['Abre la página en Chrome y entra con tu usuario.', 'Toca el menú ⋮ del navegador.', 'Elige «Instalar aplicación» o «Agregar a la pantalla principal».', 'Ábrela una vez con señal.'],
  },
  {
    id: 'sin-senal', modulo: 'general', pregunta: '¿Qué pasa si no tengo señal?',
    otras: ['no hay internet', 'sin datos puedo registrar', 'se guarda sin conexión', 'no tengo cobertura en el campo', 'funciona sin internet'],
    pasos: ['En Campo registra igual: se guarda en el teléfono.', 'Arriba sale «por enviar».', 'Cuando vuelva la señal se envía solo.', 'No borres la app ni los datos del navegador mientras haya pendientes.'],
  },
  {
    id: 'envios', modulo: 'general', pregunta: '¿Cómo sé si mi registro se guardó o se envió?',
    otras: ['cómo sé que mi registro llegó', 'no me deja enviar', 'ya subió lo que anoté', 'no se aceptó', 'por enviar qué hago', 'por enviar no sube', 'qué significa por enviar', 'no se envió lo que anoté', 'me salió rechazado', 'no se guardó mi registro', 'me dio error al guardar', 'dónde veo los envíos', 'se perdió lo que registré'],
    pasos: ['Toca el indicador de arriba (punto de conexión / «Envíos»).', '«Por enviar»: espera señal.', 'Si dice que no se guardó: lee por qué y toca «Corregir».', 'Si no hay nada ahí, ya llegó: míralo en la Bitácora.'],
  },
  {
    id: 'actualizar', modulo: 'general', pregunta: '¿Cómo actualizo los datos?',
    otras: ['no me aparecen los cambios', 'no veo el turno nuevo', 'refrescar la pantalla', 'bajar lo último de la oficina', 'está desactualizado'],
    pasos: ['Con señal, toca «Actualizar» arriba de la pantalla de Campo.', 'Si sigue igual, cierra la app y ábrela de nuevo.'],
  },
  {
    id: 'letra', modulo: 'general', pregunta: '¿Cómo agrando la letra?',
    otras: ['no alcanzo a leer', 'no veo bien las letras', 'letra muy pequeña', 'ver más grande', 'hacer más grande el texto', 'letra chiquita'],
    pasos: ['Entra a un módulo de Campo (Fertirriego, Motores o Inyección).', 'Toca el botón «Aa» de arriba.', 'Cada toque cambia: pequeña, normal, grande.'],
    ir: FERT, permiso: ['fertirriego:ver', 'motores:ver', 'inyeccion:ver'],
  },
  {
    id: 'tema', modulo: 'general', pregunta: '¿Cómo cambio a modo oscuro o claro?',
    otras: ['poner la pantalla negra', 'quitar el modo oscuro', 'la pantalla se ve muy oscura', 'cambiar el color de la pantalla'],
    pasos: ['Toca el botón del sol o la luna.', 'Está arriba en el teléfono y abajo del menú en la computadora.'],
  },
  {
    id: 'salir', modulo: 'general', pregunta: '¿Cómo cierro sesión?',
    otras: ['salir de mi cuenta', 'salir de mi usuario', 'entrar con otra cuenta', 'cerrar la sesión', 'quiero salirme'],
    pasos: ['Toca el botón de salida (flecha) arriba a la derecha.', 'Antes revisa que no haya nada «por enviar».'],
  },
  {
    id: 'clave', modulo: 'general', pregunta: 'Olvidé mi contraseña, ¿qué hago?',
    otras: ['no puedo entrar', 'cambiar mi clave', 'contraseña incorrecta', 'no me acuerdo de la clave', 'no me deja iniciar sesión'],
    pasos: ['La contraseña solo la cambia el administrador.', 'Pídele que la cambie en Usuarios › tu ficha › «Nueva contraseña».', 'Puedes entrar con tu correo o tu usuario corto.'],
  },
  {
    id: 'no-veo-modulo', modulo: 'general', pregunta: 'No me aparece un módulo o un botón, ¿por qué?',
    otras: ['no me sale el botón de recibir', 'por qué no me aparece motores', 'no me aparece inyección', 'no tengo el botón de aplicar', 'no me sale fertirriego', 'no tengo ese botón', 'no veo la pantalla', 'me falta una opción', 'no me deja entrar al módulo', 'dice que no tengo permiso', 'no me aparece el menú'],
    pasos: ['Lo que ves depende de tu rol, tus zonas y tus estaciones.', 'Cierra sesión y vuelve a entrar.', 'Si sigue igual, pídele al administrador que revise tu ficha en Usuarios.'],
  },
  {
    id: 'alertas', modulo: 'general', pregunta: '¿Dónde veo las alertas y cómo activo los avisos?',
    otras: ['no me llegan las notificaciones', 'activar notificaciones en el teléfono', 'la campanita', 'qué son las alertas', 'quiero que me avise al teléfono', 'silenciar los avisos'],
    pasos: ['Toca la campana de arriba.', 'En «Avisos en este teléfono» toca «Activar avisos» y permite.', 'Ahí mismo eliges qué avisos quieres o los silencias.'],
    ir: '/alertas',
  },
  {
    id: 'ubicacion', modulo: 'general', pregunta: '¿Por qué me pide la ubicación?',
    otras: ['activar el gps', 'permitir ubicación', 'dice sin ubicación', 'me están siguiendo', 'me pueden ver dónde estoy'],
    pasos: ['Solo se guarda el lugar en el momento de registrar; no se sigue a nadie.', 'No es obligatorio: sin GPS queda marcado «sin ubicación».'],
  },

  // ------------------------------------------------------------------ Fertirriego
  {
    id: 'fert-pantallas', modulo: 'fertirriego', pregunta: '¿Para qué sirve Fertirriego y sus pestañas?',
    otras: ['qué es fertirriego', 'para qué sirve esta pantalla de fertirriego', 'qué hay en bodega por turno bitácora', 'explícame fertirriego'],
    pasos: ['Lleva la bodega de tu estación: lo que entra y lo que sale.', 'Bodega: recibir, aplicar, regar y contar.', 'Por turno: lo aplicado y el agua por turno.', 'Bitácora: todos los movimientos.', 'Relevos, Traslados y Capacidades.'],
    ir: FERT, senalar: '[data-pestanas="fertirriego"]', permiso: ['fertirriego:ver'],
  },
  {
    id: 'recibir', modulo: 'fertirriego', pregunta: '¿Cómo hago una recepción de producto?',
    otras: ['cómo hago una recepción', 'vino un pedido de soluciones', 'llegó el camión', 'registrar lo que trajeron', 'ingresar producto a la bodega', 'meter una entrega', 'recibir fertilizante', 'descargaron producto', 'vino el chofer con producto'],
    pasos: ['Fertirriego › Bodega › «Recibir».', 'Quién lo trajo, vehículo y fecha.', 'Cuánto llegó de cada producto.', 'Envases, revisa y toca Guardar.'],
    ir: FERT, abrir: [tab('estacion')], senalar: acc('recibir'), permiso: ['fertirriego:recibir'],
  },
  {
    id: 'aplicar', modulo: 'fertirriego', pregunta: '¿Cómo aplico un producto a un turno?',
    otras: ['dónde pongo lo que le echamos al turno', 'cómo aplico un producto', 'cómo aplico', 'registrar la fertilización', 'eché producto al tanque', 'preparé el tanque', 'anotar lo que apliqué', 'fertilizar un turno', 'descontar producto', 'registrar aplicación', 'cómo meto lo que le puse al turno'],
    pasos: ['Fertirriego › Bodega › «Aplicar».', 'Elige el turno y el DDT (o «Extra»).', 'Escribe lo que echaste de verdad.', 'Horas de riego, revisa y Guardar.'],
    ir: FERT, abrir: [tab('estacion')], senalar: acc('aplicar'), permiso: ['fertirriego:aplicar'],
  },
  {
    id: 'regar', modulo: 'fertirriego', pregunta: '¿Cómo registro un riego sin fertilizante?',
    otras: ['le di una mojada para bajar el calor', 'mojé el turno sin producto', 'regué para refrescar', 'riego de refrescamiento', 'riego para bajar temperatura', 'solo eché agua', 'anotar horas de riego sin producto', 'registrar el agua', 'regué un turno sin fertilizar'],
    pasos: ['Fertirriego › Bodega › «Regar».', 'Elige UN turno, la fecha, las horas y el motivo.', 'O mantén presionado el micrófono y dilo.', 'Revisa y toca Guardar.'],
    ir: FERT, abrir: [tab('estacion')], senalar: acc('regar'), permiso: ['fertirriego:aplicar'],
  },
  {
    id: 'motivo-riego', modulo: 'fertirriego', pregunta: '¿Cómo agrego o corrijo un motivo de riego?',
    otras: ['agregar motivo nuevo', 'el motivo está mal escrito', 'unir dos motivos repetidos', 'no está el motivo que quiero'],
    pasos: ['Al regar toca «+ Agregar motivo».', 'Si está mal escrito o repetido, avisa a la oficina: se corrige desde AGL.'],
    ir: FERT, permiso: ['fertirriego:aplicar', 'fertirriego:ver'],
  },
  {
    id: 'agua', modulo: 'fertirriego', pregunta: '¿Dónde veo cuánta agua se ha regado?',
    otras: ['cuántos metros cúbicos lleva el turno', 'metros cúbicos regados', 'consumo de agua', 'huella hídrica', 'horas de riego acumuladas', 'agua por estación o zona'],
    pasos: ['Fertirriego › Por turno › «Agua regada».', 'Agrupa por turno, estación, zona o motivo.', 'Toca un grupo para ver de dónde sale cada dato.'],
    ir: FERT, abrir: [tab('turnos'), '[data-segmentos="turno-agua"] button:nth-child(2)'], senalar: '[data-agua]', permiso: ['fertirriego:ver'],
  },
  {
    id: 'calculo-agua', modulo: 'fertirriego', pregunta: '¿Cómo se calculan los metros cúbicos de agua?',
    otras: ['fórmula del agua', 'por qué salen tantos metros cúbicos', 'cuánta agua es una hora de riego', 'distancia entre camas'],
    pasos: ['Horas × manzanas × (7000 ÷ distancia entre camas × 5 goteros × 1.012 ÷ 1000).', 'Con camas a 1.80 m: 19.68 m³ por hora y manzana.', 'Con 0.80 m (maíz): 44.28 m³.', 'La distancia es un dato del turno y se cambia en AGL, en Turnos de Riego.'],
    ir: FERT, abrir: [tab('turnos'), '[data-segmentos="turno-agua"] button:nth-child(2)'], permiso: ['fertirriego:ver'],
  },
  {
    id: 'horas', modulo: 'fertirriego', pregunta: '¿Cómo anoto las horas de fertilización y de riego?',
    otras: ['reporte de horas', 'poner las horas del turno', 'las horas de riego son el total', 'hora de inicio y fin del riego'],
    pasos: ['Se anotan al «Aplicar», o en Por turno › la hoja del día › «Anotar horas».', '«Horas de riego» es el TOTAL (ya incluye la fertilización).', 'Después, cuántas de esas fueron con fertilizante.'],
    ir: FERT, abrir: [tab('turnos')], permiso: ['fertirriego:aplicar'],
  },
  {
    id: 'contar', modulo: 'fertirriego', pregunta: '¿Cómo hago un conteo de bodega?',
    otras: ['cómo reporto lo que tengo físico', 'contar lo que hay', 'saldo inicial', 'no cuadra la bodega', 'ajustar el inventario', 'hacer inventario'],
    pasos: ['Fertirriego › Bodega › «Contar».', 'Escribe lo que de verdad hay de cada producto.', 'Revisa y Guardar. La diferencia queda anotada.'],
    ir: FERT, abrir: [tab('estacion')], senalar: acc('contar'), permiso: ['fertirriego:contar'],
  },
  {
    id: 'conteo-pedido', modulo: 'fertirriego', pregunta: '¿Qué hago si me pidieron contar?',
    otras: ['me pidieron contar', 'me salió un aviso de conteo', 'conteo sorpresa', 'te pidieron contar'],
    pasos: ['En tu estación sale el aviso «Te pidieron contar».', 'Toca «Contar», escribe lo que de verdad hay y envíalo.', 'Solo le sale a quien está a cargo.'],
    ir: FERT, abrir: [tab('estacion')],
  },
  {
    id: 'envases', modulo: 'fertirriego', pregunta: '¿Cómo registro los envases?',
    otras: ['entregar tambos', 'me llevaron envases vacíos', 'devolver bidones', 'contar los envases', 'recibí envases'],
    pasos: ['Fertirriego › Bodega › «Envases».', 'Elige quién entrega o recibe y cuántos.', 'También se anotan al «Recibir».'],
    ir: FERT, abrir: [tab('estacion')], senalar: acc('envases'), permiso: ['fertirriego:recibir'],
  },
  {
    id: 'devolver', modulo: 'fertirriego', pregunta: '¿Cómo devuelvo producto a bodega?',
    otras: ['me sobró producto', 'regresar producto a suministros', 'devolución de fertilizante', 'devolver el sobrante'],
    pasos: ['Fertirriego › Bodega › «Devolver a bodega» (abajo).', 'A dónde y quién lo lleva, cuánto y por qué.', 'Si sobró de una aplicación: Bitácora › el registro › «Devolver sobrante».'],
    ir: FERT, abrir: [tab('estacion')], senalar: acc('devolver_bodega'), permiso: ['fertirriego:aplicar'],
  },
  {
    id: 'anular', modulo: 'fertirriego', pregunta: '¿Cómo anulo o elimino un registro?',
    otras: ['hice una recepción que no iba, quiero sacarla', 'quiero sacar un registro que no iba', 'borrar un registro', 'me equivoqué quiero quitarlo', 'eliminar un dato mal ingresado', 'cancelar una aplicación', 'anular una recepción', 'registré dos veces', 'quitar algo que guardé mal'],
    pasos: ['Fertirriego › Bitácora › toca el registro.', 'Toca «Anular», escribe el motivo y confirma.', 'No se borra: queda el original y el movimiento contrario.', 'Puedes anular lo tuyo del día; lo demás, tu jefe.'],
    ir: FERT, abrir: [tab('bitacora')], permiso: ['fertirriego:ver'],
  },
  {
    id: 'corregir', modulo: 'fertirriego', pregunta: '¿Cómo cambio o corrijo un registro?',
    otras: ['puse un número en vez de otro', 'en vez de 50 puse 500', 'cómo lo cambio', 'editar lo que ingresé', 'puse mal la cantidad', 'modificar un registro', 'escribí otro número', 'cambiar el turno de un registro', 'arreglar un dato'],
    pasos: ['Fertirriego › Bitácora › toca el registro.', 'Si sale «Corregir», cambia el dato y guarda.', 'Si no sale, anúlalo y vuelve a registrarlo, o pide ayuda a tu jefe.'],
    ir: FERT, abrir: [tab('bitacora')], permiso: ['fertirriego:ver'],
  },
  {
    id: 'fecha', modulo: 'fertirriego', pregunta: '¿Dónde cambio la fecha de un registro?',
    otras: ['que fue otro día y no hoy', 'registrar lo de ayer', 'poner otra fecha', 'se me olvidó anotar el día pasado', 'ingresar algo atrasado', 'cambiar el día', 'registrar un día anterior'],
    pasos: ['Antes de guardar: cambia la fecha en el primer paso (Recibir: «Fecha y hora»; Aplicar: el día; Regar: la fecha).', 'No se puede poner una fecha futura.', 'Si ya está guardado: Bitácora › el registro › «Corregir».'],
    ir: FERT, abrir: [tab('estacion')],
  },
  {
    id: 'bitacora', modulo: 'fertirriego', pregunta: '¿Dónde veo lo que ya se registró?',
    otras: ['revisar lo que hizo mi compañero ayer', 'quién ingresó ese registro', 'qué apliqué la semana pasada', 'historial de movimientos', 'ver la bitácora', 'qué se aplicó ayer', 'buscar un registro', 'quién registró esto', 'ver lo anulado'],
    pasos: ['Fertirriego › Bitácora.', 'Usa «Filtrar» para periodo, turno o producto.', 'Lo anulado se ve con «Ver anulados y corregidos».'],
    ir: FERT, abrir: [tab('bitacora')], permiso: ['fertirriego:ver'],
  },
  {
    id: 'saldo', modulo: 'fertirriego', pregunta: '¿Cuánto producto hay en mi estación?',
    otras: ['ver el saldo', 'existencia en bodega', 'cuánto queda de calcio', 'ver el inventario de la estación'],
    pasos: ['Fertirriego › Bodega.', 'Abajo, «En bodega», está cada producto y cuánto hay.'],
    ir: FERT, abrir: [tab('estacion')], senalar: '[data-bodega-general]', permiso: ['fertirriego:ver'],
  },
  {
    id: 'negativo', modulo: 'fertirriego', pregunta: '¿Por qué no me deja guardar por falta de saldo?',
    otras: ['saldo negativo', 'producto en rojo', 'dice solo hay tanto en bodega', 'no alcanza el producto', 'no me deja aplicar'],
    pasos: ['La bodega no tiene esa cantidad según el sistema.', 'Falta anotar una recepción o hacer un conteo.', 'Avísale a tu jefe: no inventes números.'],
    ir: FERT, abrir: [tab('estacion')], senalar: '[data-bodega-general]',
  },
  {
    id: 'entregar', modulo: 'fertirriego', pregunta: '¿Cómo entrego la estación a mi compañero?',
    otras: ['cómo le paso la estación al de la noche', 'cambio de turno de trabajo', 'ya me voy quién queda', 'entregar la jornada', 'hacer el relevo', 'generar el código de entrega'],
    pasos: ['En la franja «A cargo: Tú» toca «Entregar».', 'Marca cómo dejas cada turno y escribe novedades.', 'Toca «Entregar y mostrar mi código» y pásale los 6 números.'],
    ir: FERT, permiso: ['fertirriego:relevo'],
  },
  {
    id: 'recibir-estacion', modulo: 'fertirriego', pregunta: '¿Cómo recibo la estación con el código?',
    otras: ['soy el de la noche, cómo agarro la estación', 'agarrar la estación', 'estoy llegando a trabajar, cómo tomo la estación', 'me dieron un código', 'tomar la estación', 'dice que no estoy a cargo', 'quiero ser el encargado', 'el código no pasa', 'no puedo registrar porque otro está a cargo'],
    pasos: ['Toca «Recibir» (o «Recibir la estación»).', 'Escribe el código de 6 números de quien entrega (vale 24 horas).', 'Revisa si la bodega cuadra y confirma.', 'Si no hay quien entregue, tu jefe la asigna.'],
    ir: FERT, permiso: ['fertirriego:relevo'],
  },
  {
    id: 'equipo', modulo: 'fertirriego', pregunta: '¿Cómo sumo a otra persona a mi estación?',
    otras: ['agregar a alguien para que me ayude', 'equipo de apoyo', 'mi compañero me va a ayudar', 'agregar ayudante', 'que otro pueda registrar en mi estación', 'salir del equipo'],
    pasos: ['El titular toca «Equipo» en la franja «A cargo».', 'Toca «Sumar» junto al nombre.', 'El apoyo registra todo menos entregar la estación.'],
    ir: FERT, senalar: '[data-equipo]',
  },
  {
    id: 'asignar', modulo: 'fertirriego', pregunta: '¿Cómo se asigna una estación a una persona?',
    otras: ['quién me puede poner a cargo', 'dice a cargo nadie', 'quién puede asignar la estación', 'cambiar el encargado de la estación', 'no tengo estaciones asignadas', 'no me sale mi estación'],
    pasos: ['Primero la persona se marca en Usuarios › «Estaciones de riego».', 'Después, en Fertirriego, tu jefe toca «Asignar» y escribe el motivo.'],
    ir: FERT,
  },
  {
    id: 'traslado', modulo: 'fertirriego', pregunta: '¿Cómo mando producto a otra estación?',
    otras: ['la otra estación no tiene, cómo le paso', 'hacer un traslado', 'prestar producto a otra estación', 'pasar fertilizante a otra bodega', 'enviar producto'],
    pasos: ['Fertirriego › Traslados › «+ Nuevo traslado».', 'Destino, productos, quién autoriza y motivo.', 'La bodega se mueve cuando lo autoricen.'],
    ir: FERT, abrir: [tab('traslados')], permiso: ['fertirriego:trasladar'],
  },
  {
    id: 'autorizar', modulo: 'fertirriego', pregunta: '¿Cómo autorizo o recibo un traslado?',
    otras: ['me toca autorizar', 'viene producto en camino', 'recibir un traslado', 'aprobar traslado', 'rechazar un traslado', 'llegó menos de lo que mandaron'],
    pasos: ['Fertirriego › Traslados.', 'Autorizar: en «Te toca autorizar».', 'Recibir: en «Viene en camino», marca completo o menos.'],
    ir: FERT, abrir: [tab('traslados')], permiso: ['fertirriego:autorizar_traslado', 'fertirriego:trasladar'],
  },
  {
    id: 'plan', modulo: 'fertirriego', pregunta: '¿Dónde veo lo que toca aplicar (el plan)?',
    otras: ['qué me toca hoy', 'ver el plan de fertilización', 'qué lleva cada turno', 'dosis del día', 'aplicaciones atrasadas'],
    pasos: ['Fertirriego › Por turno: cada hoja trae DDT, plan y lo real.', 'Puedes tocar «Aplicar» desde la misma hoja.'],
    ir: FERT, abrir: [tab('turnos')], permiso: ['fertirriego:ver'],
  },
  {
    id: 'capacidades', modulo: 'fertirriego', pregunta: '¿Cuánto le cabe a cada tanque?',
    otras: ['capacidad de los tanques', 'cuánto puedo recibir', 'ver los tanques de solución'],
    pasos: ['Fertirriego › Capacidades.', 'Muestra cuánto hay, cuánto cabe y cuánto puede recibir.'],
    ir: FERT, abrir: [tab('general')], permiso: ['fertirriego:pestana_general', 'fertirriego:ver'],
  },
  {
    id: 'producto-falta', modulo: 'fertirriego', pregunta: 'No encuentro un producto, turno o estación en la lista',
    otras: ['quién va a meter los turnos', 'quién ingresa los turnos', 'falta un producto', 'no sale el turno', 'no aparece el fertilizante', 'quién mete los turnos', 'quién crea los turnos', 'cómo agrego un turno nuevo', 'no hay turnos en la estación'],
    pasos: ['Los turnos, productos y planes se cargan en la oficina (AGL) y se publican al teléfono.', 'Producto: «+ Agregar otro producto» y búscalo por nombre.', 'Turno: cambia de estación; si no está, avisa a Torre de Control.'],
    ir: FERT,
  },
  {
    id: 'chofer', modulo: 'fertirriego', pregunta: '¿Cómo agrego un chofer o un vehículo que no está?',
    otras: ['el chofer que vino no está en la lista', 'el chofer no aparece', 'vehículo nuevo', 'poner otra placa', 'corregir nombre del chofer'],
    pasos: ['Al «Recibir», en la lista toca «Agregar chofer» o agrega el vehículo.', 'Para corregir nombres: Administración › «Choferes y catálogos de campo».'],
    ir: FERT, permiso: ['fertirriego:recibir', 'fertirriego:gestionar_choferes'],
  },
  {
    id: 'por-otro', modulo: 'fertirriego', pregunta: '¿Cómo registro a nombre de otra persona?',
    otras: ['mi compañero no tiene teléfono', 'registrar por otro', 'anotar por el estacionero'],
    pasos: ['Con el permiso «Registrar por otro» sale «¿A nombre de quién?» arriba del formulario.', 'Queda anotado que lo hiciste tú.'],
    permiso: ['fertirriego:en_nombre_de'],
  },
  {
    id: 'historico', modulo: 'fertirriego', pregunta: '¿Cómo registro aplicaciones antiguas (histórico)?',
    otras: ['registro histórico', 'cargar lo que se aplicó antes del sistema', 'aplicaciones de meses pasados'],
    pasos: ['El administrador da el permiso en «Registro histórico».', 'En tu estación aparece «Registrar histórico».', 'No mueve el inventario.'],
    ir: FERT, senalar: acc('historico'),
  },
  {
    id: 'tablero', modulo: 'fertirriego', pregunta: '¿Dónde veo cómo va mi estación en la semana?',
    otras: ['errores de la semana', 'tablero semanal', 'en qué estoy fallando', 'días sin registro'],
    pasos: ['Fertirriego › Tablero.', 'Muestra anulados, corregidos, diferencias y días sin registro.'],
    ir: FERT, abrir: [tab('tablero')], permiso: ['fertirriego:ver'],
  },

  // ------------------------------------------------------------------ Motores
  {
    id: 'mot-pantallas', modulo: 'motores', pregunta: '¿Para qué sirve Motores y combustible?',
    otras: ['explícame la pantalla de motores', 'qué se hace en motores', 'dónde están los motores'],
    pasos: ['Campo › Motores.', 'Motores: registrar el día de cada motor.', 'Historial: lo registrado. Tanques: el diésel.'],
    ir: MOT, senalar: '[data-pestanas="motores"]', permiso: ['motores:ver'],
  },
  {
    id: 'mot-dia', modulo: 'motores', pregunta: '¿Cómo registro las horas de un motor?',
    otras: ['dónde pongo las rpm', 'anotar el horómetro del motor', 'registrar el día de trabajo del motor', 'poner las revoluciones', 'cuánto trabajó la bomba', 'registrar el visor de diésel'],
    pasos: ['Motores › toca el motor.', '«Registrar el día de trabajo»: horómetro al empezar y terminar, RPM y visor.', 'Guardar.'],
    ir: MOT, abrir: [tab('motores')], permiso: ['motores:registrar'],
  },
  {
    id: 'mot-diesel', modulo: 'motores', pregunta: '¿Cómo recibo diésel en un tanque?',
    otras: ['llegó el combustible', 'registrar galones', 'descargaron diésel', 'recibir combustible'],
    pasos: ['Motores › Tanques › «Recibir diésel».', 'Elige el tanque y escribe los galones.', 'Guardar.'],
    ir: MOT, abrir: [tab('tanques')], permiso: ['motores:registrar'],
  },
  {
    id: 'mot-devolver', modulo: 'motores', pregunta: '¿Cómo devuelvo diésel a bodega?',
    otras: ['sacar combustible del tanque', 'devolver galones', 'regresar el diésel'],
    pasos: ['Motores › Tanques › «Devolver a bodega».', 'Tanque, galones y a dónde va.'],
    ir: MOT, abrir: [tab('tanques')], permiso: ['motores:registrar'],
  },
  {
    id: 'mot-falla', modulo: 'motores', pregunta: '¿Cómo reporto una falla o un mantenimiento de un motor?',
    otras: ['el motor está botando aceite', 'el motor se arruinó', 'se rompió una banda', 'cambio de aceite', 'fuga en el motor', 'registrar reparación', 'poner otro motor porque se dañó'],
    pasos: ['Motores › el motor › «¿Qué más puedo hacer?».', '«Falla o arreglo»: no reinicia las horas.', '«Mantenimiento programado»: sí las reinicia.', 'Si se dañó: «Motor dañado: poner otro».'],
    ir: MOT, abrir: [tab('motores')], permiso: ['motores:registrar', 'motores:motor_mantenimiento'],
  },
  {
    id: 'mot-mover', modulo: 'motores', pregunta: '¿Cómo muevo o saco un motor de una estación?',
    otras: ['pasar el motor a otra estación', 'retirar motor', 'instalar un motor', 'cambiar de tanque el motor'],
    pasos: ['Motores › el motor › «¿Qué más puedo hacer?».', 'Elige «Pasar el motor a otra estación» o «Sacar el motor de la estación».'],
    ir: MOT, abrir: [tab('motores')], permiso: ['motores:motor_mover', 'motores:motor_retirar', 'motores:motor_recibir', 'motores:motor_cambiar_tanque'],
  },
  {
    id: 'mot-corregir', modulo: 'motores', pregunta: '¿Cómo anulo o corrijo un registro de motor o de diésel?',
    otras: ['me equivoqué en el horómetro', 'borrar registro del motor', 'corregir los galones', 'anular diésel'],
    pasos: ['Motores › Historial › toca el registro.', 'Toca «Corregir» o «Anular» y escribe el motivo.'],
    ir: MOT, abrir: [tab('historial')], permiso: ['motores:ver'],
  },

  // ------------------------------------------------------------------ Inyección
  {
    id: 'iny-donde', modulo: 'inyeccion', pregunta: '¿Dónde va lo de inyección?',
    otras: ['dónde va lo de inyección', 'para qué sirve inyección', 'dónde está la inyección', 'explícame inyección', 'aplicaciones por lote'],
    pasos: ['Campo › Inyección (las pestañas verdes de arriba).', 'Elige la zona y luego el lote. Historial: lo hecho.', 'Lo que se aplica directo al lote va aquí, no en Fertirriego.'],
    ir: INY, senalar: '[data-pestanas="inyeccion"]', permiso: ['inyeccion:ver'],
  },
  {
    id: 'iny-anotar', modulo: 'inyeccion', pregunta: '¿Cómo anoto una aplicación de inyección?',
    otras: ['echamos un producto por el goteo a un lote', 'cómo registro una inyección', 'registrar inyección a un lote', 'apliqué un producto al lote', 'anotar aplicación', 'hice drench o foliar'],
    pasos: ['Campo › Inyección › «Aplicar por lote».', 'Elige el lote, los productos, el área y la cantidad.', 'Guardar.'],
    ir: INY, permiso: ['inyeccion:registrar'],
  },
  {
    id: 'iny-anular', modulo: 'inyeccion', pregunta: '¿Cómo anulo o corrijo una inyección?',
    otras: ['borrar una aplicación de inyección', 'me equivoqué de lote en inyección', 'corregir inyección'],
    pasos: ['Inyección › Historial › abre el registro.', 'Toca «Corregir» o «Anular».'],
    ir: INY, abrir: [tab('historial')], permiso: ['inyeccion:ver'],
  },

  // ------------------------------------------------------------------ Análisis (AgroMétricas)
  {
    id: 'parametros', modulo: 'analisis', pregunta: '¿Dónde van los datos de los parametristas?',
    otras: ['dónde va lo de los parametristas', 'registrar parámetros de riego', 'donde anoto tensiómetros', 'ingresar ce y ph', 'qué llena el parametrista', 'índice de crecimiento', 'calicata'],
    pasos: ['Menú › Parámetros de riego.', 'Elige el turno, llena las lecturas y guarda.'],
    ir: '/agrometricas/parametros', permiso: ['agrometricas:registrar_parametros'],
  },
  {
    id: 'ver-parametros', modulo: 'analisis', pregunta: '¿Dónde veo los parámetros ya registrados?',
    otras: ['ver registros de parámetros', 'gráficas de tensiómetros', 'historial de calicatas', 'informe de parámetros'],
    pasos: ['Menú › Registros de parámetros.', 'Hay resumen, tabla y gráficas.'],
    ir: '/agrometricas/registros', permiso: ['agrometricas:ver_registros'],
  },
  {
    id: 'analisis', modulo: 'analisis', pregunta: '¿Dónde van los análisis de extractor y savia?',
    otras: ['ingresar muestras de laboratorio', 'análisis horiba', 'resultados de savia', 'agenda de análisis', 'informe de análisis'],
    pasos: ['Menú › Análisis.', 'Seguimiento: la agenda. Muestras: ingresar. Resultados: ver e imprimir.'],
    ir: ANA, senalar: '[data-pestana="seguimiento"]', permiso: ['agrometricas_analisis:ver'],
  },

  // ------------------------------------------------------------------ Maquinaria
  {
    id: 'ticket', modulo: 'maquinaria', pregunta: '¿Cómo registro las labores de una máquina (tractor)?',
    otras: ['crear un ticket', 'anotar horómetro del tractor', 'registrar maquinaria', 'ingresar labor del operador', 'nuevo ticket', 'donde meto las horas máquina'],
    pasos: ['Menú › Tickets › crea o abre el ticket.', 'Agrega el horómetro (equipo, operador, inicial y final).', 'Dentro, agrega las labores y lotes.'],
    ir: '/tickets', permiso: ['tickets:crear', 'tickets:editar', 'tickets:ver'],
  },
  {
    id: 'ticket-estados', modulo: 'maquinaria', pregunta: '¿Qué significan los estados del ticket?',
    otras: ['qué es revisando', 'listo para notificar', 'no puedo editar el ticket', 'quién aprueba el ticket', 'notificado en sap'],
    pasos: ['Registrado: campo está capturando.', 'Revisando: Torre de Control valida; campo ya no edita.', 'Listo para notificar: aprobado.', 'Notificado: ya está en SAP.'],
    ir: '/tickets', permiso: ['tickets:ver'],
  },
  {
    id: 'horometros', modulo: 'maquinaria', pregunta: '¿Dónde reviso los horómetros?',
    otras: ['control de horómetros', 'no cuadra el horómetro', 'desfase de horómetro', 'corregir varios horómetros'],
    pasos: ['Menú › Horómetros.', 'La lectura inicial debe seguir donde terminó la anterior.'],
    ir: '/horometros', permiso: ['horometros:ver'],
  },
  {
    id: 'labores-maq', modulo: 'maquinaria', pregunta: '¿Dónde reviso las labores de maquinaria?',
    otras: ['control de labores', 'ver labores por lote', 'exportar labores'],
    pasos: ['Menú › Labores.', 'Filtra, revisa y exporta.'],
    ir: '/labores', permiso: ['labores:ver'],
  },
  {
    id: 'labores-culturales', modulo: 'labores', pregunta: '¿Dónde registro las labores culturales (gente)?',
    otras: ['anotar jornales', 'deshierbe poda labores de campo', 'cuánta gente trabajó en el lote', 'labor cultural'],
    pasos: ['Menú › Labores culturales.', 'Elige el lote, la labor y cuánta gente.'],
    ir: '/labores-culturales', permiso: ['labores_culturales:ver', 'labores_culturales:registrar'],
  },

  // ------------------------------------------------------------------ Controles
  {
    id: 'desinfeccion', modulo: 'controles', pregunta: '¿Dónde va la desinfección de suelo?',
    otras: ['registrar desinfección', 'preriego de desinfección', 'aplicación y lavado', 'metam sodio'],
    pasos: ['Menú › Controles › Desinfección de suelo.', 'Plan, ejecución y reporte.'],
    ir: '/controles/desinfeccion', permiso: ['desinfeccion_ejecucion:ver', 'desinfeccion_plan:ver'],
  },
  {
    id: 'rotacion', modulo: 'controles', pregunta: '¿Dónde van los cultivos de rotación?',
    otras: ['avance de rotación', 'registrar siembra de rotación', 'plan de rotación'],
    pasos: ['Menú › Controles › Cultivos de Rotación.', '«Registrar avance» anota lo sembrado.'],
    ir: '/controles/rotacion', permiso: ['rotacion:ver'],
  },
  {
    id: 'emplasticado', modulo: 'controles', pregunta: '¿Dónde veo el avance de emplasticado?',
    otras: ['plástico y manguera', 'avance del emplasticado', 'plan aps'],
    pasos: ['Menú › Controles › Emplasticado.', 'Avance por zona, etapa y proveedor.'],
    ir: '/plan/APS', permiso: ['plan_aps:ver'],
  },

  // ------------------------------------------------------------------ Administración
  {
    id: 'usuarios', modulo: 'admin', pregunta: '¿Cómo creo un usuario nuevo?',
    otras: ['dar de alta a una persona', 'agregar un estacionero', 'desactivar un usuario', 'poner whatsapp a una persona'],
    pasos: ['Administración › Usuarios › nueva persona.', 'Rol, zonas y estaciones; Guardar.', 'Revisa «Qué puede hacer».'],
    ir: '/admin/usuarios', permiso: ['usuarios:crear', 'usuarios:editar'],
  },
  {
    id: 'permisos', modulo: 'admin', pregunta: '¿Cómo doy o quito un permiso?',
    otras: ['cambiar lo que puede hacer un rol', 'que el jefe pueda anular', 'crear un rol', 'dar acceso a un módulo'],
    pasos: ['Administración › Permisos.', 'Elige el rol, la pantalla, el nivel y el alcance.', 'La persona cierra y vuelve a entrar.'],
    ir: '/admin/permisos', permiso: ['permisos:ver'],
  },
  {
    id: 'whatsapp', modulo: 'fertirriego', pregunta: '¿Cómo le escribo al encargado de una estación?',
    otras: ['mandar whatsapp al encargado', 'mensaje al encargado', 'contactar por whatsapp', 'quién está a cargo de la estación', 'número del estacionero'],
    pasos: ['En Fertirriego, la franja «A cargo» dice quién es.', 'Con permiso sale el botón «WhatsApp».'],
    ir: FERT,
  },
]
