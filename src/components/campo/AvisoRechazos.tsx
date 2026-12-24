'use client'

import { EVENTO_ABRIR_ENVIOS } from '@/lib/campo/eventos'
import { fraseCorta } from '@/lib/fertirriego/errorEnvio'
import type { EstadoCampo, Operacion } from '@/lib/fertirriego/tipos'
import { OrigenEnvio } from './OrigenEnvio'

/**
 * Aviso fijo cuando la base RECHAZÓ un registro al sincronizar (antes solo quedaba «1 con error» en la cabecera y el saldo
 * volvía sin explicación). Dice qué fue y por qué en una frase; el registro queda en «Envíos» y el administrador lo ve.
 */

export function AvisoRechazos({
  rechazos,
  cola,
  estado,
  onCerrar,
  avisos = [],
  onCerrarAviso,
}: {
  rechazos: { id: string; resumen: string; mensaje: string }[]
  cola: Operacion[]
  estado: EstadoCampo | null | undefined
  onCerrar: (id: string) => void
  /** 190: avisos informativos (no son error): p. ej. «Se ajustó el tanque X: −N gal.» */
  avisos?: { id: string; texto: string }[]
  onCerrarAviso?: (id: string) => void
}) {
  if (rechazos.length === 0 && avisos.length === 0) return null
  return (
    <div className="flex flex-col gap-2" data-aviso-rechazos>
      {avisos.map((a) => (
        <div key={a.id} role="status" className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950 ring-1 ring-inset ring-amber-600/30" data-aviso-cuadre={a.id}>
          <p className="font-semibold">{a.texto}</p>
          <button type="button" className="mt-2 min-h-11 w-full rounded-xl border border-amber-400 bg-white px-4 text-sm font-semibold text-amber-900" onClick={() => onCerrarAviso?.(a.id)}>
            Entendido
          </button>
        </div>
      ))}
      {rechazos.map((r) => (
        <div key={r.id} role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-900 ring-1 ring-inset ring-red-600/20" data-rechazo={r.id}>
          <p className="text-base font-extrabold">NO ENTRÓ. Todavía no está registrado.</p>
          {(() => {
            const op = cola.find((o) => o.id === r.id)
            return op ? <OrigenEnvio op={op} estado={estado} /> : <p>{r.resumen}</p>
          })()}
          <p className="mt-0.5 text-base font-bold">{fraseCorta(r.mensaje)}</p>
          <div className="mt-2 flex gap-2">
            <button type="button" className="min-h-12 flex-1 rounded-xl bg-red-800 px-4 text-base font-bold text-white" onClick={() => { onCerrar(r.id); window.dispatchEvent(new Event(EVENTO_ABRIR_ENVIOS, { cancelable: true })) }} data-ver-rechazo>
              Ver y corregir
            </button>
            <button type="button" className="min-h-12 rounded-xl border border-red-300 bg-white px-4 text-sm font-semibold text-red-800" onClick={() => onCerrar(r.id)}>
              Después
            </button>
          </div>
        </div>
      ))}
    </div>
  )
}
