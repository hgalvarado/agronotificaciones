/**
 * Cola de marcas sin enviar de «Mi agenda» (sin React ni red propia: la red se le pasa).
 * Una marca solo sale de la cola cuando la base la guardó o la rechazó por un dato que nunca va a entrar (22023).
 * Sin señal, sesión vencida o sin permiso (42501) NO se borra nada: se reintenta después.
 */

export interface Pendiente { turno: string; ddt: number; fecha: string | null; nota: string | null }
export type Cola = Record<string, Pendiente>

export async function vaciarCola(o: {
  leer: () => Cola
  guardar: (c: Cola) => void
  enviar: (p: Pendiente) => PromiseLike<{ error: { code?: string; message?: string } | null }>
  guardado: (clave: string, p: Pendiente) => void
  rechazado: (mensaje: string) => void
  fallo: (mensaje: string) => void
}): Promise<void> {
  // Se vuelve a leer en cada vuelta: lo marcado mientras se enviaba sale en esta misma pasada.
  for (;;) {
    const entrada = Object.entries(o.leer())[0]
    if (!entrada) return
    const [clave, p] = entrada
    const { error } = await o.enviar(p)
    if (error && error.code !== '22023') {
      o.fallo(error.message ?? '')
      return
    }
    const actual = o.leer()
    if (JSON.stringify(actual[clave]) !== JSON.stringify(p)) continue // se volvió a tocar: sale lo más nuevo
    delete actual[clave]
    o.guardar(actual)
    if (error) o.rechazado(error.message ?? 'No se pudo guardar una marca.')
    else o.guardado(clave, p)
  }
}
