/**
 * Guías por PASO con globitos flotantes que señalan un botón o campo (nada de párrafos: pensado para quien lee poco).
 * Cada globito: un icono y UNA frase corta (máx. ~45 letras). `objetivo` = selector CSS de lo que se señala; si ese elemento no está
 * en pantalla (por ejemplo por permisos) el globito se salta solo. `respaldo`: solo se usa si ninguno de los otros del paso está a la
 * vista (señala el título del paso). Texto puro: pesa unos KB, viaja con la app y funciona sin señal.
 * Inyección queda fuera a propósito (se rediseña aparte).
 */

export type Burbuja = { objetivo: string; texto: string; respaldo?: boolean }

const GUARDAR = '[data-guardar-registro]'
const AGREGAR = '[data-agregar-linea]'
const TITULO = '[data-k="paso"]'
const guardar = (verbo = 'Guardar'): Burbuja => ({ objetivo: GUARDAR, texto: `✅ Si todo está bien, toca ${verbo}` })
const FECHA: Burbuja = { objetivo: '[data-fecha-hora]', texto: '📅 Cuándo fue: fecha y hora' }

export const GUIAS: Record<string, Record<string, Burbuja[]>> = {
  // ---------------------------------------------------------------- Fertirriego
  recibir: {
    quien: [
      { objetivo: '[data-selector-chofer]', texto: '👤 Elige quién trajo el producto' },
      { objetivo: '[data-selector-vehiculo]', texto: '🚚 Y en qué vehículo vino' },
    ],
    que: [
      { objetivo: '[data-cantidad]', texto: '🔢 Escribe cuánto llegó de cada uno' },
      { objetivo: AGREGAR, texto: '➕ ¿Llegó otro? Búscalo aquí' },
    ],
    envases: [{ objetivo: '[data-sin-envases]', texto: '📦 ¿No hubo envases? Déjalo así' }],
    revisa: [guardar()],
  },
  aplicar: {
    ddt: [
      { objetivo: '[data-selector-turno]', texto: '🌱 Elige el turno que vas a regar' },
      { objetivo: '[data-ddts]', texto: '📅 Y el día del plan' },
    ],
    productos: [
      { objetivo: '[data-aplicado]', texto: '🔢 Escribe lo que echaste al tanque' },
      { objetivo: AGREGAR, texto: '➕ ¿Echaste otro? Agrégalo aquí' },
    ],
    horas: [{ objetivo: TITULO, texto: '⏱ Anota las horas de riego' }],
    revisa: [guardar()],
  },
  contar: {
    productos: [{ objetivo: '[data-conteo-material]', texto: '🔢 Escribe lo que hay en la bodega' }],
    envases: [{ objetivo: '[data-conteo-envases]', texto: '📦 Cuenta los envases' }],
    revisa: [guardar()],
  },
  envases: {
    '1': [{ objetivo: '[data-selector-chofer]', texto: '👤 Elige quién entrega o recibe' }, FECHA],
    '2': [{ objetivo: TITULO, texto: '🔢 Escribe cuántos envases', respaldo: true }],
    '3': [guardar()],
  },
  devolver: {
    '1': [
      { objetivo: '[data-destinos-devolucion]', texto: '📍 ¿A dónde se devuelve?' },
      { objetivo: '[data-vehiculo-elegido]', texto: '🚚 Y en qué vehículo va' },
    ],
    '2': [{ objetivo: '[data-cantidad]', texto: '🔢 Escribe cuánto devuelves' }, { objetivo: TITULO, texto: '🔢 Escribe cuánto devuelves', respaldo: true }],
    '3': [{ objetivo: '[data-motivo-devolucion]', texto: '✍️ Di por qué lo devuelves' }, guardar()],
  },
  entregar: {
    '1': [
      { objetivo: '[data-novedades]', texto: '📝 Anota cómo deja cada turno' },
      { objetivo: '[data-ver-otros-turnos]', texto: '👀 ¿Falta un turno? Míralo aquí' },
    ],
    '2': [{ objetivo: '[data-nota-relevo]', texto: '✍️ Deja una nota para quien recibe' }, guardar('Entregar')],
  },
  recibir_estacion: {
    '1': [{ objetivo: '[data-codigo-recibir]', texto: '🔑 Escribe el código que te dieron' }],
    '2': [{ objetivo: '[data-cuadre-relevo]', texto: '⚖️ Cuenta y marca si cuadra o no' }],
    '3': [guardar('Recibir')],
  },
  traslado: {
    '1': [{ objetivo: '[data-selector-destino]', texto: '📍 ¿A qué estación lo mandas?' }],
    '2': [{ objetivo: TITULO, texto: '🔢 Elige qué productos y cuánto', respaldo: true }],
    '3': [
      { objetivo: '[data-selector-autorizador]', texto: '👤 Elige quién lo autoriza' },
      { objetivo: '[data-motivo-traslado]', texto: '✍️ Escribe por qué lo mandas' },
    ],
    '4': [guardar('Enviar')],
  },
  equipo: {
    '1': [{ objetivo: '[data-equipo-persona]', texto: '👥 Elige a quién sumas al equipo' }],
  },
  custodia: {
    '1': [
      { objetivo: '[data-selector-custodio]', texto: '👤 Elige quién queda a cargo' },
      { objetivo: '[data-motivo-custodia]', texto: '✍️ Di por qué' },
    ],
  },
  capacidad: {
    '1': [{ objetivo: '[data-capacidad-material]', texto: '🔢 Escribe cuánto cabe de cada uno' }],
  },
  // ---------------------------------------------------------------- Motores
  motor_dia: {
    '1': [
      { objetivo: '[data-medidores-abrir]', texto: '⚠ ¿Se dañó un medidor? Avisa aquí' },
      { objetivo: '[data-horo-ini]', texto: '⏱ Horómetro con que empezó' },
      { objetivo: '[data-horo-fin]', texto: '⏱ Horómetro con que terminó' },
      { objetivo: '[data-rpm]', texto: '🔄 Anota las revoluciones (RPM)' },
      { objetivo: '[data-visor-ini]', texto: '⛽ Galones del visor al empezar' },
      { objetivo: '[data-visor-fin]', texto: '⛽ Galones del visor al terminar' },
      { objetivo: '[data-comentario]', texto: '✍️ ¿Pasó algo? Anótalo aquí' },
    ],
  },
  motor_diesel: {
    '1': [
      { objetivo: '[data-selector-tanque-diesel]', texto: '🛢 ¿En qué tanque se descargó?' },
      { objetivo: '[data-galones]', texto: '🔢 Escribe los galones que llegaron' },
    ],
  },
  motor_falla: {
    '1': [
      { objetivo: '[data-horometro]', texto: '⏱ Horómetro de hoy' },
      { objetivo: '[data-hecho-por]', texto: '👤 ¿Lo arregló otra persona? Anótalo' },
    ],
  },
  motor_mantenimiento: {
    '1': [
      { objetivo: '[data-horometro]', texto: '⏱ Horómetro de hoy' },
      { objetivo: '[data-hecho-por]', texto: '👤 ¿Lo hizo otra persona? Anótalo' },
    ],
  },
  motor_reemplazo: {
    '1': [
      { objetivo: '[data-selector-sustituto]', texto: '🔧 Elige el motor que lo reemplaza' },
      { objetivo: '[data-horometro-reemplazo]', texto: '⏱ Horómetro del motor que entra' },
      { objetivo: '[data-motivo-reemplazo]', texto: '✍️ Cuenta qué le pasó al motor' },
    ],
  },
  motor_mover: { '1': [{ objetivo: '[data-selector-destino]', texto: '📍 ¿A qué estación va el motor?' }] },
  motor_retirar: { '1': [{ objetivo: '[data-motivo-codigo]', texto: '❓ Elige por qué lo sacas' }] },
  motor_recibir: {
    '1': [
      { objetivo: '[data-selector-tanque]', texto: '🛢 Elige el tanque donde trabajará' },
      { objetivo: '[data-horometro-recibir]', texto: '⏱ Horómetro del motor' },
    ],
  },
  motor_devolver: {
    '1': [
      { objetivo: '[data-selector-tanque-devolver]', texto: '🛢 ¿De qué tanque sacas el diésel?' },
      { objetivo: '[data-galones-devolver]', texto: '🔢 Cuántos galones devuelves' },
      { objetivo: '[data-devolver-todo]', texto: '👆 ¿Todo? Devuélvelo con un toque' },
      { objetivo: '[data-destinos-devolucion]', texto: '📍 ¿A dónde va?' },
    ],
  },
  motor_tanque: {
    '1': [
      { objetivo: '[data-selector-motor-tanque]', texto: '🔧 Elige el motor que cambia de tanque' },
      { objetivo: '[data-motivo-cambio-tanque]', texto: '✍️ Di por qué lo cambias' },
    ],
  },
}

export function burbujasDe(id: string, paso: string): Burbuja[] {
  return GUIAS[id]?.[paso] ?? []
}
