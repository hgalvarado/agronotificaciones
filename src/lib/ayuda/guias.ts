/**
 * Guías paso a paso (ayuda corta por PASO, no por campo). Texto puro: pesa unos KB, viaja con la app, funciona sin señal y se edita
 * junto a la pantalla que explica. `objetivo` = selector CSS del botón o zona que se resalta mientras la ayuda está abierta.
 * Una prueba unitaria revisa que cada paso tenga texto. Frases cortas y en lenguaje de campo.
 */

export type PasoGuia = {
  texto: string
  /** «Si pasa tal cosa, haz tal otra». */
  si?: { cuando: string; haz: string }[]
  objetivo?: string
}

const AGREGAR = '[data-agregar-linea]'

export const GUIAS: Record<string, Record<string, PasoGuia>> = {
  recibir: {
    quien: { texto: 'Aquí anotas quién entregó el producto (el chofer) y en qué vehículo. Si no aparece en la lista, búscalo o agrégalo ahí mismo.' },
    que: {
      texto: 'Aquí se anotan todos los productos que estás recibiendo. Escribe cuánto llegó de cada uno; los que no llegaron, déjalos vacíos.',
      si: [{ cuando: 'Un producto no está en la lista', haz: 'Toca «Agregar producto», búscalo y escribe cuánto llegó.' }],
      objetivo: AGREGAR,
    },
    envases: { texto: 'Aquí dices qué pasó con los envases vacíos. Si no hubo envases, deja «Sin envases».' },
    revisa: { texto: 'Mira que todo esté bien y toca Guardar. Si algo está mal, regresa con «Atrás». Ya guardado, solo se cambia corrigiendo o anulando el registro.' },
  },
  aplicar: {
    ddt: { texto: 'Elige el turno que vas a regar y el día del plan (DDT). El plan dice qué productos tocan ese día.' },
    productos: {
      texto: 'Aquí van los productos que echaste al tanque. Ya vienen los del plan; escribe lo que realmente usaste.',
      si: [{ cuando: 'Echaste un producto que no está en el plan', haz: 'Toca «Agregar producto» y escríbelo; queda como fuera del plan.' }],
      objetivo: AGREGAR,
    },
    horas: { texto: 'Anota las horas que duró el riego de este turno.' },
    revisa: { texto: 'Revisa todo y toca Guardar. Si algo está mal, regresa con «Atrás».' },
  },
  contar: {
    productos: { texto: 'Cuenta lo que hay en la bodega y escríbelo. Lo que no cuentes, déjalo vacío. Si no coincide con el sistema, se hace un ajuste y queda anotado.' },
    envases: { texto: 'Cuenta los envases que hay y escríbelos.' },
    revisa: { texto: 'Mira las diferencias y toca Guardar. Si algo está mal, regresa con «Atrás».' },
  },
}

export function pasoGuia(id: string, paso: string): PasoGuia | null {
  return GUIAS[id]?.[paso] ?? null
}
