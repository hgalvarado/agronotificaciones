'use client'

/**
 * Traslados: lo que toca autorizar, lo que viene en camino a esta estación, lo enviado y el historial.
 */

import { TituloSeccion } from '@/components/campo/kit'
import { formatearFechaHoraCorta } from '@/lib/estados'
import { cantidad } from '@/lib/fertirriego/calculos'
import type { EstadoCampo, Estacion, Operacion, Persona, Traslado } from '@/lib/fertirriego/tipos'
import type { AccionTraslado } from './ResolverTraslado'

const ESTADO: Record<Traslado['estado'], { texto: string; clase: string; icono: string }> = {
  POR_AUTORIZAR: { texto: 'Esperando autorización', clase: 'bg-amber-100 text-amber-900', icono: '⏳' },
  EN_TRANSITO: { texto: 'En camino', clase: 'bg-sky-100 text-sky-900', icono: '🚚' },
  ACEPTADO: { texto: 'Recibido', clase: 'bg-brand-100 text-slate-900', icono: '✔' },
  RECHAZADO: { texto: 'Rechazado (volvió)', clase: 'bg-red-100 text-red-900', icono: '✖' },
  ANULADO: { texto: 'Cancelado', clase: 'bg-slate-200 text-slate-800', icono: '—' },
}

export function VistaTraslados({
  estado,
  cola,
  estacion,
  yo,
  puedeRegistrar,
  onNuevo,
  onAccion,
}: {
  estado: EstadoCampo
  cola: Operacion[]
  estacion: Estacion
  yo: Persona
  puedeRegistrar: boolean
  onNuevo: () => void
  onAccion: (t: Traslado, a: AccionTraslado) => void
}) {
  const todos = estado.traslados ?? []
  const pendientesLocales = cola.filter((o) => o.estado_local === 'PENDIENTE' && o.tipo.startsWith('traslado_'))
  const enCola = new Set(pendientesLocales.map((o) => String(o.datos.traslado_id ?? '')))
  const material = (id: string) => estado.materiales.find((m) => m.id === id)

  const porAutorizar = todos.filter((t) => t.estado === 'POR_AUTORIZAR' && (t.creado_por !== yo.id || estacion.permisos.autorizar_propio) && (t.autorizador_id === yo.id || (t.origen_id === estacion.id && estacion.permisos.autorizar_traslado)))
  const llegando = todos.filter((t) => t.estado === 'EN_TRANSITO' && t.destino_id === estacion.id)
  const resto0 = todos.filter((t) => !porAutorizar.includes(t) && !llegando.includes(t) && (t.origen_id === estacion.id || t.destino_id === estacion.id))
  // Lo que YO pedí y todavía espera autorización no es historial: va en su propia sección, con «Cancelar»
  const esperando = resto0.filter((t) => t.estado === 'POR_AUTORIZAR' && t.creado_por === yo.id)
  const resto = resto0.filter((t) => !esperando.includes(t))

  const tarjeta = (t: Traslado, acciones: { a: AccionTraslado; texto: string; tono?: 'bueno' | 'malo' }[]) => {
    const e = ESTADO[t.estado]
    return (
      <div key={t.id} className="flex flex-col gap-2 rounded-xl bg-white px-3.5 py-3 shadow-sm ring-1 ring-inset ring-slate-300" data-traslado={t.estado}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-lg font-bold leading-snug text-slate-900">
            {t.origen} → {t.destino}
          </p>
          <span className={`rounded-full px-2.5 py-0.5 text-sm font-bold ${e.clase}`}>
            {e.icono} {e.texto}
          </span>
        </div>
        <p className="text-base text-slate-800">Motivo: {t.motivo}</p>
        <ul className="border-t border-dotted border-slate-300 pt-1">
          {(t.lineas ?? []).map((l) => (
            <li key={l.material_id} className="flex items-baseline justify-between gap-2 py-0.5 text-base">
              <span className="min-w-0 font-semibold text-slate-900">{material(l.material_id)?.descripcion ?? 'Producto'}</span>
              <span className="shrink-0 font-extrabold tabular-nums text-slate-900">
                {cantidad(l.cantidad_enviada)} {material(l.material_id)?.unidad}
                {l.cantidad_recibida !== null && l.cantidad_recibida !== undefined ? <span className="block text-right text-sm font-bold text-slate-700">llegó {cantidad(l.cantidad_recibida)}</span> : null}
              </span>
            </li>
          ))}
        </ul>
        <p className="text-sm text-slate-700">
          {formatearFechaHoraCorta(t.creado_at)} · pidió {t.creador ?? '—'} · autoriza {t.autorizador ?? '—'}
          {t.nota_autorizacion ? ` · «${t.nota_autorizacion}»` : ''}
          {t.nota_resolucion ? ` · «${t.nota_resolucion}»` : ''}
        </p>
        {enCola.has(t.id) ? (
          <p className="text-sm font-bold text-amber-800">Tu respuesta está guardada en el teléfono, por enviar.</p>
        ) : (
          acciones.length > 0 && (
            <div className={`grid gap-2 ${acciones.length > 1 ? 'grid-cols-2' : 'grid-cols-1'}`}>
              {acciones.map((x) => (
                <button
                  key={x.a}
                  type="button"
                  onClick={() => onAccion(t, x.a)}
                  data-accion-traslado={x.a}
                  className={`min-h-14 rounded-xl px-3 text-lg font-bold ring-2 ring-inset ${x.tono === 'malo' ? 'bg-white text-red-800 ring-red-400 hover:bg-red-50' : 'bg-brand-700 text-white ring-brand-700 hover:bg-brand-800'}`}
                >
                  {x.texto}
                </button>
              ))}
            </div>
          )
        )}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      {estacion.permisos.trasladar && (
        <button type="button" onClick={onNuevo} disabled={!puedeRegistrar} className="min-h-16 rounded-2xl bg-brand-700 text-xl font-bold text-white shadow-sm hover:bg-brand-800 disabled:opacity-50" data-nuevo-traslado>
          + Nuevo traslado
        </button>
      )}
      {pendientesLocales.filter((o) => o.tipo === 'traslado_crear').map((o) => (
        <div key={o.id} className="rounded-xl bg-amber-50 p-3 text-sm ring-1 ring-inset ring-amber-200">
          <p className="font-semibold text-amber-800">{o.resumen}</p>
          <p className="text-xs text-slate-500">Guardado en el teléfono, por enviar.</p>
        </div>
      ))}
      {porAutorizar.length > 0 && (
        <div>
          <div className="mb-2"><TituloSeccion texto="Te toca autorizar" cuenta={String(porAutorizar.length)} /></div>
          <div className="grid grid-cols-1 items-start gap-2 lg:grid-cols-2" data-por-autorizar>
            {porAutorizar.map((t) => tarjeta(t, estacion.permisos.autorizar_traslado ? [{ a: 'autorizar' as const, texto: '✔ Autorizar' }, { a: 'no_autorizar' as const, texto: '✖ No autorizar', tono: 'malo' as const }, ...(t.creado_por === yo.id ? [{ a: 'cancelar' as const, texto: 'Cancelar traslado', tono: 'malo' as const }] : [])] : []))}
            {!estacion.permisos.autorizar_traslado && <p className="text-base font-semibold text-amber-900">Tu rol no puede autorizar traslados. Avísale a quien sí puede.</p>}
          </div>
        </div>
      )}
      {llegando.length > 0 && (
        <div>
          <div className="mb-2"><TituloSeccion texto="Viene en camino" cuenta={String(llegando.length)} /></div>
          <div className="grid grid-cols-1 items-start gap-2 lg:grid-cols-2" data-llegando>
            {llegando.map((t) => tarjeta(t, estacion.permisos.trasladar ? [{ a: 'aceptar', texto: '✔ Recibir' }, { a: 'rechazar', texto: '✖ Rechazar', tono: 'malo' }] : []))}
          </div>
        </div>
      )}
      {esperando.length > 0 && (
        <div>
          <div className="mb-2"><TituloSeccion texto="Esperan autorización" cuenta={String(esperando.length)} /></div>
          <div className="grid grid-cols-1 items-start gap-2 lg:grid-cols-2" data-esperando-autorizacion>
            {esperando.map((t) => tarjeta(t, [{ a: 'cancelar', texto: 'Cancelar traslado', tono: 'malo' }]))}
          </div>
        </div>
      )}
      <div>
        <div className="mb-2"><TituloSeccion texto="Historial" /></div>
        {resto.length === 0 ? (
          <p className="rounded-xl bg-white px-4 py-5 text-center text-lg text-slate-700 ring-1 ring-inset ring-slate-300">No hay traslados.</p>
        ) : (
          <div className="grid grid-cols-1 items-start gap-2 lg:grid-cols-2">
            {resto.map((t) => tarjeta(t, t.estado === 'POR_AUTORIZAR' && t.creado_por === yo.id ? [{ a: 'cancelar', texto: 'Cancelar traslado', tono: 'malo' }] : []))}
          </div>
        )}
      </div>
    </div>
  )
}
