'use client'

/**
 * «Quién tiene la estación»: una franja compacta, SIEMPRE visible arriba (en todas las pestañas), con el botón que
 * toca según el caso (Entregar / Mostrar mi código / Recibir). Antes era una tarjeta grande dentro de «Bodega».
 */

import { Boton } from '@/components/ui/Primitivos'
import { formatearFechaHoraCorta } from '@/lib/estados'
import { useBorradoresEstacion } from '@/lib/fertirriego/borrador'
import type { Estacion, Persona } from '@/lib/fertirriego/tipos'
import type { Accion } from './PanelEstacion'

export function BarraCustodia({
  estacion,
  yo,
  regla,
  enLinea,
  tieneEntregaPendiente,
  onAccion,
}: {
  estacion: Estacion
  yo: Persona
  regla: { si: boolean; porOtro: boolean; motivo: string | null }
  enLinea: boolean
  tieneEntregaPendiente: boolean
  onAccion: (a: Accion) => void
}) {
  const borradores = useBorradoresEstacion(yo.id, estacion.id)
  const mia = estacion.custodio_id === yo.id
  const entregando = mia && estacion.custodia_estado === 'EN_ENTREGA'
  const quien = mia ? 'Tú' : estacion.custodio_id ? (estacion.custodio ?? 'Otra persona') : 'Nadie'
  return (
    <div
      className={`flex flex-col gap-2 rounded-xl px-3.5 py-2.5 ring-2 ring-inset ${mia ? 'bg-brand-50 ring-brand-600/40' : estacion.custodio_id ? 'bg-amber-50 ring-amber-500/50' : 'bg-red-50 ring-red-400/60'}`}
      data-custodia
    >
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-wide text-slate-700">Estación a cargo de</p>
          <p className="truncate text-lg font-bold text-slate-900" data-custodio>
            {quien}
          </p>
          {estacion.custodia_desde && <p className="text-xs text-slate-600">Desde {formatearFechaHoraCorta(estacion.custodia_desde)}</p>}
        </div>
        <div className="flex shrink-0 flex-col gap-1.5">
          {estacion.permisos.relevo && mia && estacion.custodia_estado === 'ACTIVA' && (
            <Boton tamano="md" variante="secundario" className="min-h-12" onClick={() => onAccion('entregar')} data-entregar-estacion>
              Entregar{borradores.has('relevo') ? ' (borrador)' : ''}
            </Boton>
          )}
          {entregando && (
            <Boton tamano="md" className="min-h-12" onClick={() => onAccion('codigo')} data-ver-codigo>
              Mi código
            </Boton>
          )}
          {estacion.permisos.relevo && !mia && (
            <Boton tamano="md" className="min-h-12" onClick={() => onAccion('recibir_relevo')} data-recibir-estacion>
              {tieneEntregaPendiente ? 'Recibir (te la entregaron)' : 'Recibir estación'}
            </Boton>
          )}
        </div>
      </div>
      {!regla.si && regla.motivo && <p className="text-sm font-medium text-amber-900">{regla.motivo}</p>}
      {regla.porOtro && <p className="text-sm text-amber-900">Puedes registrar a nombre de un estacionero de la estación.</p>}
      {entregando && <p className="text-sm text-amber-900">Entregaste la estación: no puedes registrar hasta que la vuelvas a recibir.</p>}
      {estacion.permisos.administrar && (
        <button
          type="button"
          disabled={!enLinea}
          onClick={() => onAccion('custodia')}
          data-asignar-custodia
          className="min-h-11 w-fit text-sm font-bold text-brand-800 underline disabled:text-slate-400"
        >
          {enLinea ? 'Asignar la estación a una persona' : 'Asignar la estación (necesita señal)'}
        </button>
      )}
    </div>
  )
}
