'use client'

/**
 * «Quién tiene la estación»: UNA línea compacta arriba (sobre las pestañas), siempre visible. A la izquierda quién la
 * tiene (color: verde = tú, ámbar = otra persona, rojo = nadie); a la derecha los botones que tocan según el caso
 * (Entregar / Mi código / Recibir / Asignar). Los avisos solo salen cuando hay algo que explicar.
 */

import { useEffect, useState } from 'react'
import { useBorradoresEstacion } from '@/lib/fertirriego/borrador'
import type { Estacion, Persona } from '@/lib/fertirriego/tipos'
import type { Accion } from './PanelEstacion'

const BTN = 'min-h-11 shrink-0 rounded-lg px-2.5 text-sm font-bold ring-2 ring-inset disabled:opacity-50'

export function BarraCustodia({
  estacion,
  yo,
  regla,
  enLinea,
  tieneEntregaPendiente,
  onAccion,
  onContactar,
}: {
  estacion: Estacion
  yo: Persona
  regla: { si: boolean; porOtro: boolean; motivo: string | null }
  enLinea: boolean
  tieneEntregaPendiente: boolean
  onAccion: (a: Accion) => void
  /** sql/230: abre WhatsApp con quien tiene la estación (solo si hay permiso «Contactar por WhatsApp»). */
  onContactar?: () => void
}) {
  const borradores = useBorradoresEstacion(yo.id, estacion.id)
  // «Salir del equipo» pide un segundo toque (una salida sin querer deja a la persona sin poder registrar)
  const [confirmaSalida, setConfirmaSalida] = useState(false)
  useEffect(() => {
    if (!confirmaSalida) return
    const t = setTimeout(() => setConfirmaSalida(false), 4000)
    return () => clearTimeout(t)
  }, [confirmaSalida])
  const mia = estacion.custodio_id === yo.id
  const entregando = mia && estacion.custodia_estado === 'EN_ENTREGA'
  const apoyo = !mia && (estacion.apoyos ?? []).some((a) => a.id === yo.id)
  const quien = mia ? 'Tú ✓' : estacion.custodio_id ? (estacion.custodio ?? 'Otra persona') : 'Nadie'
  const equipo = (estacion.apoyos ?? []).map((a) => a.nombre)
  const puedeEquipo = Boolean(estacion.custodio_id) && (estacion.permisos.equipo ?? (mia && estacion.custodia_estado === 'ACTIVA'))
  const aviso = entregando
    ? 'Entregaste la estación: no puedes registrar hasta recibirla de nuevo.'
    : apoyo
      ? null
      : !regla.si && regla.motivo
      ? (estacion.custodio_id ? regla.motivo : 'Recíbela para poder registrar.')
      : regla.porOtro
        ? 'Puedes registrar a nombre de un estacionero.'
        : null
  return (
    <div
      className={`rounded-xl px-3 py-2 ring-2 ring-inset ${mia || apoyo ? 'bg-brand-50 ring-brand-600/40' : estacion.custodio_id ? 'bg-amber-50 ring-amber-500/50' : 'bg-red-50 ring-red-400/60'}`}
      data-custodia
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <p className="flex min-w-0 flex-1 basis-40 items-baseline gap-1.5">
          <span className="shrink-0 text-xs font-bold uppercase tracking-wide text-slate-700">A cargo:</span>
          <span className="truncate text-lg font-bold text-slate-900" data-custodio>
            {quien}
          </span>
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {onContactar && estacion.permisos.contactar && estacion.custodio_id && !mia && (
            <button
              type="button"
              disabled={!enLinea}
              onClick={onContactar}
              data-contactar-custodio
              className={`${BTN} bg-white text-brand-800 ring-brand-600/50`}
              title={enLinea ? `Escribirle por WhatsApp a ${quien}` : 'Necesita señal'}
            >
              WhatsApp
            </button>
          )}
          {apoyo && (
            <button type="button" disabled={!enLinea} onClick={() => { if (confirmaSalida) { setConfirmaSalida(false); onAccion('salir_equipo') } else setConfirmaSalida(true) }} data-salir-equipo className={`${BTN} ${confirmaSalida ? 'bg-red-600 text-white ring-red-600' : 'bg-white text-slate-900 ring-slate-400'}`} title={enLinea ? undefined : 'Necesita señal'}>
              {confirmaSalida ? 'Toca otra vez para salir' : 'Salir del equipo'}
            </button>
          )}
          {puedeEquipo && (
            <button type="button" disabled={!enLinea} onClick={() => onAccion('equipo')} data-equipo className={`${BTN} bg-white text-brand-800 ring-brand-600/50`} title={enLinea ? undefined : 'Necesita señal'}>
              Equipo{equipo.length ? ` (${equipo.length})` : ''}
            </button>
          )}
          {estacion.permisos.administrar && (
            <button type="button" disabled={!enLinea} onClick={() => onAccion('custodia')} data-asignar-custodia className={`${BTN} bg-white text-brand-800 ring-brand-600/50`} title={enLinea ? undefined : 'Necesita señal'}>
              Asignar
            </button>
          )}
          {estacion.permisos.relevo && mia && estacion.custodia_estado === 'ACTIVA' && (
            <button type="button" onClick={() => onAccion('entregar')} data-entregar-estacion className={`${BTN} bg-white text-slate-900 ring-slate-400`}>
              Entregar{borradores.has('relevo') ? ' (borrador)' : ''}
            </button>
          )}
          {entregando && (
            <button type="button" onClick={() => onAccion('codigo')} data-ver-codigo className={`${BTN} bg-brand-700 text-white ring-brand-700`}>
              Mi código
            </button>
          )}
          {estacion.permisos.relevo && !mia && (!apoyo || tieneEntregaPendiente) && (
            <button type="button" onClick={() => onAccion('recibir_relevo')} data-recibir-estacion className={`${BTN} bg-brand-700 text-white ring-brand-700`}>
              {tieneEntregaPendiente ? 'Recibir (te la entregaron)' : 'Recibir'}
            </button>
          )}
        </div>
      </div>
      {apoyo && <p className="mt-0.5 text-sm font-medium text-brand-900" data-apoyo-de>Eres apoyo: puedes registrar todo menos entregar la estación.</p>}
      {mia && equipo.length > 0 && <p className="mt-0.5 truncate text-sm text-slate-700" data-equipo-lista>Te cubren: {equipo.join(', ')}</p>}
      {aviso && <p className="mt-1 text-sm font-medium text-amber-900">{aviso}</p>}
    </div>
  )
}
