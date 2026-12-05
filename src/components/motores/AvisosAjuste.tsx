'use client'

/** Avisos vigentes de ajuste del tanque (sql/198): compactos, con «Descartar» (por persona; no reaparecen). No son alertas. */

import type { AvisoAjuste } from '@/lib/motores/estado'
import { textoAvisoAjuste } from '@/lib/motores/movimientos'

export function AvisosAjuste({ avisos, onDescartar }: { avisos: AvisoAjuste[]; onDescartar: (clave: string, valor: number) => void }) {
  if (avisos.length === 0) return null
  return (
    <div className="flex flex-col gap-1.5" data-avisos-ajuste>
      {avisos.map((a) => (
        // ui-ok: es un aviso descartable (como ConfirmarSuma), no una fila de lista
        <div
          key={a.clave}
          className="flex items-center gap-2 rounded-xl bg-amber-50 px-3 py-1.5 text-sm text-amber-900 ring-1 ring-inset ring-amber-600/25"
          data-aviso-ajuste={a.clave}
        >
          <span className="min-w-0 flex-1">{textoAvisoAjuste(a)}</span>
          <button
            type="button"
            onClick={() => onDescartar(a.clave, a.cantidad)}
            className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-semibold text-amber-900 ring-1 ring-inset ring-amber-700/40"
            data-descartar-aviso
          >
            Descartar
          </button>
        </div>
      ))}
    </div>
  )
}
