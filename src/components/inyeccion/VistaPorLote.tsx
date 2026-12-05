'use client'

/**
 * «Por lote»: la ficha de UN lote. Arriba qué es (variedades, ciclos, área, avance y atrasos); abajo su calendario por
 * CICLO, DDT por DDT (fecha del plan, días que faltan o pasaron, productos con dosis y cantidad, si ya se aplicó o sigue
 * pendiente y el botón para aplicarlo), y lo ya aplicado. El turno es solo una referencia, no el eje. «Ver todos los
 * lotes» muestra el avance de cada uno para saltar al que se atrasa. Solo lotes de las zonas de la persona.
 */

import { useMemo, useState } from 'react'
import { InsigniaSobria } from '@/components/ui/Banda'
import { Boton } from '@/components/ui/Primitivos'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { hoyIso } from '@/lib/fechas/zona'
import { cantidad } from '@/lib/fertirriego/calculos'
import type { Operacion } from '@/lib/fertirriego/tipos'
import { formatearFechaHoraCorta } from '@/lib/estados'
import { lotesConPlanDe, objetivosDeLinea, planesAplicados, type EstadoInyeccion } from '@/lib/inyeccion/estado'
import type { FilaPlanInyeccion } from '@/lib/inyeccion/aplicarLote'
import { agruparPorCiclo, lotesDelPlan, planDeLote, resumenDeLote, siguientePlanDeLote, type EstadoPlanLote } from '@/lib/inyeccion/planGeneral'
import { normLote, rotuloLote } from '@/lib/inyeccion/lotes'

const fechaCorta = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-HN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : 'sin fecha')

const ETIQUETA: Record<EstadoPlanLote, { tono: 'verde' | 'rojo' | 'ambar' | 'gris'; texto: (dias: number | null) => string }> = {
  hecho: { tono: 'verde', texto: () => 'Aplicado' },
  atrasado: { tono: 'rojo', texto: (d) => `Atrasado ${Math.abs(d ?? 0)} día(s)` },
  hoy: { tono: 'ambar', texto: () => 'Toca hoy' },
  proximo: { tono: 'gris', texto: (d) => `En ${d} día(s)` },
  sin_fecha: { tono: 'gris', texto: () => 'Sin fecha' },
}

export function VistaPorLote({
  estado,
  cola,
  lineas,
  puedeRegistrar,
  onAplicar,
}: {
  estado: EstadoInyeccion
  cola: Operacion[]
  /** sql/166: el plan de la zona elegida (categorías activas). */
  lineas: FilaPlanInyeccion[]
  puedeRegistrar: boolean
  onAplicar: (lote: string, categoria: string) => void
}) {
  const hoy = hoyIso()
  const hechos = useMemo(() => planesAplicados(lineas, estado.aplicaciones, cola), [lineas, estado.aplicaciones, cola])
  const lotes = useMemo(() => lotesDelPlan(lineas), [lineas])
  // El lote que se abre solo: el primero con algo pendiente (mismo orden que usa la pantalla principal)
  const sugerido = useMemo(() => lotesConPlanDe(lineas, estado, cola, hoy)[0]?.lote ?? lotes[0] ?? '', [lineas, estado, cola, hoy, lotes])
  const [elegido, setElegido] = useState('')
  const [verTodos, setVerTodos] = useState(false)
  const lote = elegido && lotes.includes(elegido) ? elegido : sugerido
  const propias = useMemo(() => (lote ? lineas.filter((l) => normLote(l.lote) === normLote(lote)) : []), [lineas, lote])
  const planes = useMemo(() => (lote ? planDeLote(lineas, lote, hechos, hoy) : []), [lineas, lote, hechos, hoy])
  const resumen = useMemo(() => resumenDeLote(propias, planes), [propias, planes])
  const ciclos = useMemo(() => agruparPorCiclo(planes), [planes])
  const siguiente = useMemo(() => siguientePlanDeLote(planes), [planes])
  // Avance de cada lote de la zona (para «Ver todos»): primero los más atrasados
  const panorama = useMemo(
    () =>
      lotes
        .map((l) => {
          const ps = planDeLote(lineas, l, hechos, hoy)
          return { lote: l, r: resumenDeLote(lineas.filter((x) => normLote(x.lote) === normLote(l)), ps) }
        })
        .sort((a, b) => b.r.atrasados - a.r.atrasados || a.r.pct - b.r.pct || a.lote.localeCompare(b.lote, 'es', { numeric: true })),
    [lotes, lineas, hechos, hoy]
  )
  const nombre = (id: string) => estado.materiales.find((m) => m.id === id)?.descripcion ?? estado.materiales.find((m) => m.id === id)?.codigo ?? 'Producto'
  const unidad = (id: string) => estado.materiales.find((m) => m.id === id)?.unidad ?? ''
  const categoriaDe = (turno: string, ddt: number | null) => lineas.find((l) => l.turno_agl_id === turno && l.ddt === ddt)?.categoria_clave ?? ''
  const aplicaciones = useMemo(
    () => estado.aplicaciones.filter((a) => !a.anulado_at && normLote(a.lote) === normLote(lote)).sort((a, b) => b.fecha_hora.localeCompare(a.fecha_hora)),
    [estado.aplicaciones, lote]
  )

  if (lotes.length === 0) {
    return (
      <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500 ring-1 ring-inset ring-slate-200" data-por-lote-vacio>
        Esta zona no tiene lotes con plan de inyección.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-3" data-por-lote>
      <div className="flex flex-wrap items-center gap-2">
        <div className="min-w-0 flex-1 basis-56" data-selector-lote-plan>
          <SelectorBuscable
            valor={lote}
            opciones={lotes.map((l) => ({ id: l, titulo: rotuloLote(estado.lotes, l) }))}
            onCambiar={(v) => {
              setElegido(v)
              setVerTodos(false)
            }}
            placeholder="Elegir lote…"
            etiquetaBusqueda="Buscar lote"
            permitirVacio={false}
          />
        </div>
        <button
          type="button"
          aria-pressed={verTodos}
          onClick={() => setVerTodos((v) => !v)}
          className="min-h-11 rounded-xl px-3 text-sm font-semibold text-brand-700 ring-1 ring-inset ring-brand-600/30"
          data-ver-todos-lotes
        >
          {verTodos ? 'Ocultar la lista' : `Ver los ${lotes.length} lotes`}
        </button>
      </div>

      {verTodos && (
        <ul className="divide-y divide-slate-100 rounded-xl bg-white ring-1 ring-inset ring-slate-200" data-panorama-lotes>
          {panorama.map(({ lote: l, r }) => (
            <li key={l}>
              <button
                type="button"
                onClick={() => {
                  setElegido(l)
                  setVerTodos(false)
                }}
                className="flex min-h-14 w-full items-center gap-3 px-3 py-2 text-left"
                data-panorama-lote={l}
              >
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium text-slate-900">{rotuloLote(estado.lotes, l)}</span>
                  <span className="block truncate text-xs text-slate-500">{r.variedades.join(', ') || 'Sin variedad'}{r.ciclos.length ? ` · ${r.ciclos.join(', ')}` : ''}</span>
                  <Barra pct={r.pct} />
                </span>
                <span className="flex shrink-0 flex-col items-end gap-1">
                  <span className="text-xs tabular-nums text-slate-600">{r.hechos}/{r.total}</span>
                  {r.atrasados > 0 ? <InsigniaSobria tono="rojo">{r.atrasados} atrasado(s)</InsigniaSobria> : r.pendientes === 0 ? <InsigniaSobria tono="verde">Al día</InsigniaSobria> : null}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* Ficha del lote: qué es y cómo va */}
      <div className="rounded-2xl bg-white p-3 ring-1 ring-inset ring-slate-200" data-ficha-lote>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-semibold text-slate-900">{rotuloLote(estado.lotes, lote)}</h2>
            <p className="text-xs text-slate-600" data-ficha-lote-datos>
              {resumen.variedades.length ? resumen.variedades.join(' · ') : 'Sin variedad'}
              {resumen.area_mz !== null ? ` · ${cantidad(resumen.area_mz)} mz` : ''}
              {resumen.ciclos.length ? ` · ${resumen.ciclos.join(', ')}` : ''}
            </p>
            {resumen.turnos.length > 0 && <p className="text-[11px] text-slate-400">Turno{resumen.turnos.length > 1 ? 's' : ''}: {resumen.turnos.join(', ')}</p>}
          </div>
          <div className="flex flex-col items-end gap-1">
            {resumen.atrasados > 0 ? <InsigniaSobria tono="rojo">{resumen.atrasados} atrasado(s)</InsigniaSobria> : resumen.pendientes === 0 ? <InsigniaSobria tono="verde">Todo aplicado</InsigniaSobria> : <InsigniaSobria tono="gris">Al día</InsigniaSobria>}
          </div>
        </div>
        <div className="mt-2" data-avance-lote>
          <div className="flex items-baseline justify-between text-xs text-slate-600">
            <span>{resumen.hechos} de {resumen.total} aplicaciones del plan</span>
            <span className="font-semibold tabular-nums text-slate-900">{resumen.pct} %</span>
          </div>
          <Barra pct={resumen.pct} grande />
        </div>
        {siguiente && siguiente.estado !== 'hecho' && (
          <p className="mt-2 text-sm text-slate-700" data-por-lote-resumen>
            {siguiente.estado === 'atrasado' ? 'Pendiente' : 'Sigue'}: <strong>DDT {siguiente.ddt ?? '—'}</strong> · {siguiente.fecha_estimada ? '≈ ' : ''}{fechaCorta(siguiente.fecha_plan)} ({ETIQUETA[siguiente.estado].texto(siguiente.dias).toLowerCase()})
          </p>
        )}
      </div>

      {/* Calendario del lote, por ciclo */}
      {ciclos.map((g) => (
        <section key={g.ciclo ?? 'sin'} className="flex flex-col gap-2" data-ciclo-lote={g.ciclo ?? ''}>
          <h3 className="flex items-baseline justify-between px-1 text-sm font-semibold text-brand-700">
            <span>{g.ciclo ?? 'Sin ciclo'}</span>
            <span className="text-xs font-normal text-slate-500">{g.hechos} de {g.planes.length}{g.atrasados > 0 ? ` · ${g.atrasados} atrasado(s)` : ''}</span>
          </h3>
          {g.planes.map((p) => {
            const e = ETIQUETA[p.estado]
            return (
              <div key={`${p.turno_agl_id}|${p.ddt}`} className="rounded-xl bg-white p-3 ring-1 ring-inset ring-slate-200" data-plan-lote-ddt={p.ddt ?? ''} data-estado-plan={p.estado}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-base font-semibold text-slate-900">
                    DDT {p.ddt ?? '—'} <span className="text-sm font-normal text-slate-500">· {p.fecha_estimada ? '≈ ' : ''}{fechaCorta(p.fecha_plan)}</span>
                    {p.fecha_estimada && <span className="ml-1 text-xs font-medium text-slate-500" data-fecha-estimada>(fecha estimada)</span>}
                  </p>
                  <InsigniaSobria tono={e.tono}>{e.texto(p.dias)}</InsigniaSobria>
                </div>
                <ul className="mt-2 flex flex-col gap-2">
                  {p.productos.map((x) => (
                    <li key={x.material_id} className="text-sm text-slate-800">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                        <span className="text-[15px] font-medium text-slate-900">{nombre(x.material_id)}</span>
                        <span className="text-[15px] font-semibold tabular-nums text-slate-900">
                          {x.dosis_mz !== null ? `${cantidad(x.dosis_mz)} ${unidad(x.material_id)}/mz · ` : ''}
                          {cantidad(x.cantidad_plan)} {unidad(x.material_id)}
                        </span>
                      </div>
                      {x.controla && <p className="text-xs text-slate-600">Controla: {x.controla}</p>}
                      {x.observaciones && <p className="mt-0.5 rounded-lg px-2 py-1 text-xs text-amber-900 ring-1 ring-inset ring-amber-600/30">{x.observaciones}</p>}
                    </li>
                  ))}
                </ul>
                {puedeRegistrar && p.estado !== 'hecho' && (
                  <Boton className="mt-2 min-h-11 w-full" variante="secundario" onClick={() => onAplicar(lote, categoriaDe(p.turno_agl_id, p.ddt))} data-aplicar-este-ddt>
                    Aplicar este lote
                  </Boton>
                )}
              </div>
            )
          })}
        </section>
      ))}

      <div data-por-lote-aplicado>
        <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Lo aplicado en {rotuloLote(estado.lotes, lote)}</p>
        {aplicaciones.length === 0 ? (
          <p className="text-sm text-slate-500">Todavía no se ha registrado nada en este lote.</p>
        ) : (
          <ul className="flex flex-col gap-1.5">
            {aplicaciones.slice(0, 6).map((a) => (
              <li key={a.id} className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700 ring-1 ring-inset ring-slate-200">
                <strong>{formatearFechaHoraCorta(a.fecha_hora)}</strong> · {cantidad(a.area_mz)} mz
                {a.lineas.map((l) => (
                  <span key={l.material_id} className="block">
                    {nombre(l.material_id)}: {cantidad(l.cantidad)} {unidad(l.material_id)}
                    {objetivosDeLinea(a, l).length > 0 ? ` · ${objetivosDeLinea(a, l).join(', ')}` : ''}
                  </span>
                ))}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}

/** Barra de avance (el color no es lo único: el número va al lado). */
function Barra({ pct, grande = false }: { pct: number; grande?: boolean }) {
  return (
    <span className={`mt-1 block w-full overflow-hidden rounded-full bg-slate-100 ${grande ? 'h-2.5' : 'h-1.5'}`} role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
      <span className={`block h-full rounded-full ${'bg-brand-600'}`} style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </span>
  )
}
