/**
 * Dictado por voz: reglas PURAS para que lo que la persona habla quede bien escrito (sin red ni navegador, probadas en
 * pruebas/unit/voz_dictado.test.mjs). El reconocimiento de voz del teléfono entrega frases sueltas, en minúscula y sin puntuación; aquí se
 * arreglan: espacios, mayúscula inicial, punto final y unión de varias frases en un solo texto legible.
 */

/** Muletillas que no deben quedar escritas (solo cuando son una palabra suelta). */
const MULETILLAS = new Set(['eh', 'ehh', 'ehm', 'mmm', 'mm', 'esteee'])   // «este» NO: es una palabra de verdad («este motor»)

/** Una frase dictada: sin espacios de sobra, sin muletillas sueltas, con mayúscula inicial y punto final. */
export function limpiarFrase(texto: string): string {
  let t = String(texto ?? '').replace(/\s+/g, ' ').trim()
  if (!t) return ''
  t = t
    .split(' ')
    .filter((p, i, a) => !(MULETILLAS.has(p.toLowerCase()) && (i === 0 || i === a.length - 1)))
    .join(' ')
    .trim()
  if (!t) return ''
  // la voz a veces escribe la puntuación hablada: «coma», «punto» al final o entre frases
  t = t.replace(/\s+coma\b/gi, ',').replace(/\s+punto y aparte\b/gi, '. ').replace(/\s+punto\s*$/i, '.')
  t = t.replace(/\s+([,.;:?!])/g, '$1').replace(/\s{2,}/g, ' ').trim()
  t = t.replace(/^([¿¡"“(]*)(\p{L})/u, (_m, ini: string, letra: string) => ini + letra.toLocaleUpperCase('es'))
  if (!/[.!?…]$/.test(t)) t += '.'
  return t
}

/** Suma una frase dictada al texto que ya hay: queda en una sola línea corrida, cada frase con su mayúscula y su punto. */
export function unirDictado(actual: string, frase: string): string {
  const nueva = limpiarFrase(frase)
  if (!nueva) return actual
  const previo = String(actual ?? '').replace(/\s+$/, '')
  if (!previo) return nueva
  const cierre = /[.!?…]$/.test(previo) ? previo : `${previo}.`
  return `${cierre} ${nueva}`
}

/** Los errores del reconocimiento, en el lenguaje de campo. */
export function mensajeErrorDictado(codigo: string): string {
  switch (codigo) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'El teléfono no dejó usar el micrófono. Permítelo cuando te lo pida, o escribe con el teclado.'
    case 'no-speech':
      return 'No te escuché. Acércate al teléfono y habla de nuevo.'
    case 'audio-capture':
      return 'No encuentro el micrófono del teléfono.'
    case 'network':
      return 'Para hablar necesitas señal. Sin señal, escribe con el teclado.'
    case 'language-not-supported':
      return 'Tu teléfono no entiende español para dictar. Escribe con el teclado.'
    default:
      return 'No pude escucharte. Intenta de nuevo o escribe con el teclado.'
  }
}

type ResultadoVoz = { isFinal: boolean; 0: { transcript: string } }

/**
 * De lo que entrega el reconocimiento, las frases FINALES que todavía no se habían escrito (cada una una sola vez, aunque el navegador vuelva a
 * entregar la lista completa: Chrome en Android lo hace) y lo que se está diciendo ahora (parcial). `vistos` guarda los lugares ya escritos.
 */
export function extraerDictado(resultados: ArrayLike<ResultadoVoz>, vistos: Set<number>): { nuevas: string[]; parcial: string } {
  const nuevas: string[] = []
  let parcial = ''
  for (let i = 0; i < resultados.length; i++) {
    const r = resultados[i]
    if (r.isFinal) {
      if (!vistos.has(i)) {
        vistos.add(i)
        nuevas.push(r[0].transcript)
      }
    } else parcial += r[0].transcript
  }
  return { nuevas, parcial }
}
