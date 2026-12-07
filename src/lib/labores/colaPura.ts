/**
 * Labores Culturales sin señal · lógica PURA de la cola (sin red, sin almacenamiento, sin React): se prueba con node --test.
 * Lo registrado sin señal espera en el teléfono con su UUID; la base es idempotente por ese UUID (fn_lab_guardar), así que
 * reenviar nunca duplica. Un registro NO sale de la cola hasta que la base lo confirma o lo rechaza por algo que reintentar
 * no arregla (permiso, dato inválido): entonces pasa a «rechazados» con el mensaje; nunca se pierde en silencio.
 */

export interface DatosPendiente { id: string; ciclo: string; variedad?: string | null; lote: string; labor_id: string; fecha: string; personas: number; area_mz: number; nota?: string }
export interface PendienteLabor { id: string; datos: DatosPendiente; creado_en: string }
export interface RechazadoLabor extends PendienteLabor { mensaje: string }

export interface OperacionesCola {
  /** Manda uno a la base. Lanza con `red: true` si no llegó; con `codigo` si la base lo rechazó. */
  enviar: (datos: DatosPendiente) => Promise<unknown>
  quitar: (id: string) => void
  rechazar: (r: RechazadoLabor) => void
}

/** Agrega (o reemplaza, mismo id) conservando el orden de llegada. */
export function agregarPorId(lista: PendienteLabor[], p: PendienteLabor): PendienteLabor[] {
  const i = lista.findIndex((x) => x.id === p.id)
  if (i < 0) return [...lista, p]
  const copia = lista.slice(); copia[i] = p
  return copia
}

/** Envía en orden. Se detiene al primer fallo de red (se reintenta luego). -> cuántos se enviaron o quedaron resueltos. */
export async function procesarCola(lista: PendienteLabor[], ops: OperacionesCola): Promise<number> {
  let n = 0
  for (const p of lista) {
    try {
      await ops.enviar(p.datos)
      ops.quitar(p.id); n += 1
    } catch (e) {
      const o = e as { red?: boolean; codigo?: string; message?: string }
      if (o?.red || !o?.codigo) break   // sin señal o error desconocido: queda en la cola y se reintenta
      ops.rechazar({ ...p, mensaje: o.message || 'La base no aceptó este registro.' })
      ops.quitar(p.id); n += 1
    }
  }
  return n
}
