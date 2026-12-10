/**
 * Vigilante de la versión de acceso (puro, sin React ni red; probado en pruebas/unit/vigilante_version.test.mjs).
 *
 * La base (migración 175) sube un número cada vez que cambia algo que afecta lo que ve una persona (menú, permisos,
 * roles, pantallas). La app arma el menú con la versión que leyó el layout y la vuelve a preguntar de vez en cuando:
 * si difiere, pide el menú otra vez. Este módulo decide CUÁNDO preguntar (con freno) y compara el resultado:
 *  - nunca con la pestaña oculta ni sin red, nunca dos preguntas a la vez;
 *  - ruta y foco: como mucho una cada `minimoMs`; reloj: una cada `periodoMs`;
 *  - tras un fallo la espera se duplica por cada fallo seguido (con tope) y un acierto la reinicia;
 *  - sin versión inicial (la función no está instalada) queda apagado.
 */

export type Motivo = 'ruta' | 'foco' | 'reloj'
export type Consulta = { ahora: number; visible: boolean; enLinea: boolean; motivo: Motivo }
export type Veredicto = 'igual' | 'cambio' | 'fallo'
export type OpcionesVigilante = {
  periodoMs?: number
  minimoMs?: number
  topeEsperaMs?: number
  /** Hora (ms) en que se leyó la versión inicial: la primera consulta espera lo que toque desde ahí. */
  desde?: number
}

export type EntornoRefresco = { escribiendo: boolean; visible: boolean; enLinea: boolean; esperasEscribiendo: number }

/** Máximo de esperas (de 2,5 s) mientras la persona escribe; pasado eso el refresco se difiere (no se fuerza). */
export const MAX_ESPERAS_ESCRITURA = 20

/**
 * ¿Se puede pedir el layout de nuevo YA? Sin red o con la app oculta NO: si el fetch del refresco falla, Next 16 hace
 * una navegación completa del navegador (página de error y se pierde lo escrito). Tampoco se FUERZA después de esperar
 * a que la persona termine de escribir: con señal débil `navigator.onLine` sigue en true y el refresco fallaría igual.
 * `'diferir'` = queda pendiente y se aplica en el próximo cambio de pantalla o al volver a la app (con un sondeo antes).
 */
export function decidirRefresco({ escribiendo, visible, enLinea, esperasEscribiendo }: EntornoRefresco): 'ahora' | 'esperar-escritura' | 'diferir' {
  if (!enLinea || !visible) return 'diferir'
  if (escribiendo) return esperasEscribiendo < MAX_ESPERAS_ESCRITURA ? 'esperar-escritura' : 'diferir'
  return 'ahora'
}

export function crearVigilanteVersion(
  inicial: number | null,
  { periodoMs = 120_000, minimoMs = 5_000, topeEsperaMs = 300_000, desde = Number.NEGATIVE_INFINITY }: OpcionesVigilante = {},
) {
  let conocida = inicial
  let ultima = desde
  let enCurso = false
  let fallos = 0

  return {
    debeConsultar({ ahora, visible, enLinea, motivo }: Consulta): boolean {
      if (conocida === null || !visible || !enLinea || enCurso) return false
      const base = motivo === 'reloj' ? periodoMs : minimoMs
      const espera = fallos > 0 ? Math.max(base, Math.min(minimoMs * 2 ** fallos, topeEsperaMs)) : base
      if (ahora - ultima < espera) return false
      ultima = ahora
      enCurso = true
      return true
    },

    /** Lo que devolvió la base (`null` = la consulta falló). */
    resultado(valor: number | null, ahora: number): Veredicto {
      enCurso = false
      ultima = ahora
      if (valor === null) {
        fallos++
        return 'fallo'
      }
      fallos = 0
      if (conocida === null || valor === conocida) return 'igual'
      conocida = valor
      return 'cambio'
    },

    /** El layout trajo una versión nueva (p. ej. tras un `router.refresh()`); `null` apaga el vigilante. */
    sincronizar(version: number | null) {
      conocida = version
    },

    /**
     * Lo que trae el layout en cada render: una versión nueva se toma (y enciende un vigilante que arrancó sin
     * versión); un `null` (falla pasajera al leerla) NO borra la que ya se conocía, para no apagar el refresco en vivo.
     */
    adoptar(llegada: number | null) {
      if (llegada !== null) conocida = llegada
    },

    conocida(): number | null {
      return conocida
    },
  }
}
