'use client'

/**
 * Aviso fijo cuando la base RECHAZÓ un registro al sincronizar (antes solo quedaba «1 con error» en la cabecera y el saldo
 * volvía sin explicación). Dice qué fue y por qué; el registro queda en «Envíos» para reintentarlo o pedir ayuda.
 */

export function AvisoRechazos({ rechazos, onCerrar }: { rechazos: { id: string; resumen: string; mensaje: string }[]; onCerrar: (id: string) => void }) {
  if (rechazos.length === 0) return null
  return (
    <div className="flex flex-col gap-2" data-aviso-rechazos>
      {rechazos.map((r) => (
        <div key={r.id} role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-900 ring-1 ring-inset ring-red-600/20" data-rechazo={r.id}>
          <p className="font-semibold">No se aceptó: {r.resumen}</p>
          <p className="mt-0.5 text-xs">{r.mensaje}</p>
          <p className="mt-0.5 text-xs">Quedó en «Envíos» (toca el indicador de arriba) para corregirlo o pedir ayuda.</p>
          <button type="button" className="mt-2 min-h-11 w-full rounded-xl border border-red-300 bg-white px-4 text-sm font-semibold text-red-800" onClick={() => onCerrar(r.id)}>
            Entendido
          </button>
        </div>
      ))}
    </div>
  )
}
