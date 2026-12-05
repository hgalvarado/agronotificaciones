/**
 * Un botón de acción = UNA acción (3.ª QA, F8/F10): el primer clic la lanza y los clics extra, mientras está en vuelo, NO hacen nada
 * ni pisan el mensaje del primero («Listo»). Puro (sin React) para probarlo aparte; el hook es `useAccionUnica`.
 * La guarda es SÍNCRONA (una variable, no el estado de React): dos clics en el mismo cuadro ya no pasan los dos.
 */
export type AccionUnica = {
  /** Corre `fn` si no hay otra en vuelo; si la hay, devuelve `undefined` sin llamar a `fn`. */
  ejecutar<T>(fn: () => Promise<T>): Promise<T | undefined>
  enVuelo(): boolean
}

export function crearAccionUnica(alCambiar?: (ocupado: boolean) => void): AccionUnica {
  let vuelo = false
  return {
    async ejecutar<T>(fn: () => Promise<T>): Promise<T | undefined> {
      if (vuelo) return undefined
      vuelo = true
      alCambiar?.(true)
      try {
        return await fn()
      } finally {
        vuelo = false
        alCambiar?.(false)
      }
    },
    enVuelo: () => vuelo,
  }
}
