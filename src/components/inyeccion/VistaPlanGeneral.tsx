'use client'

/**
 * «Plan» de Inyección de la estación, agrupado por DDT como en AGL › Plan general: por cada DDT, sus productos con la
 * dosis por mz, qué controla, las observaciones del LTP, las variedades con su % de aplicación del LTP y los lotes (con cuántos ya se
 * aplicaron). Para decidir en campo qué toca y qué falta. «Expandir todo / Contraer todo»; sin gráficas ni tablas.
 * Solo trae lo de las zonas de la persona (la base ya lo recorta).
 */

import { useMemo, useState } from 'react'
import { BandaLateral, InsigniaSobria } from '@/components/ui/Banda'
import { puntoCategoria } from './ChipsCategoria'
import { FiltrosPlanRapidos } from './FiltrosPlanRapidos'
import { cantidad } from '@/lib/fertirriego/calculos'
import { planesAplicados, type EstadoInyeccion } from '@/lib/inyeccion/estado'
import { rotuloLote } from '@/lib/inyeccion/lotes'
import { planGeneralPorDdt, type GrupoDdt } from '@/lib/inyeccion/planGeneral'
import type { FilaPlanInyeccion } from '@/lib/inyeccion/aplicarLote'
import { SIN_FILTRO_PLAN, aplicarFiltroPlan, opcionesFiltroPlan, type FiltroPlan } from '@/lib/inyeccion/filtrosPlan'
import type { Operacion } from '@/lib/fertirriego/tipos'

const fechaCorta = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-HN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : '')

export function VistaPlanGeneral({
  estado,
  cola,
  lineas,
  onFicha,
}: {
  estado: EstadoInyeccion
  cola: Operacion[]
  /** sql/166: el plan de la zona elegida (categorías activas). */
  lineas: FilaPlanInyeccion[]
  /** Abre la ficha técnica de un producto. */
  onFicha: (materialId: string) => void
}) {
  // Filtros rápidos (tipo, ciclo, variedad, DDT): vacío = todo
  const [filtro, setFiltro] = useState<FiltroPlan>(SIN_FILTRO_PLAN)
  const opciones = useMemo(() => opcionesFiltroPlan(lineas), [lineas])
  const hechosZona = useMemo(() => planesAplicados(lineas, estado.aplicaciones, cola), [lineas, estado.aplicaciones, cola])
  const grupos = useMemo<GrupoDdt[]>(() => planGeneralPorDdt(aplicarFiltroPlan(lineas, filtro), hechosZona), [lineas, filtro, hechosZona])
  const ciclos = useMemo(() => [...new Set(grupos.map((g) => g.ciclo ?? ''))], [grupos])
  const claveDe = (g: GrupoDdt) => `${g.ciclo ?? ''}|${g.ddt}`
  const material = (id: string) => estado.materiales.find((m) => m.id === id)
  // Por defecto: con pocos grupos todos abiertos; con muchos, solo el primero que aún tiene lotes por aplicar
  const primero = grupos.findIndex((g) => !g.completo)
  const inicial = useMemo(() => new Set(grupos.filter((g, i) => grupos.length <= 3 || i === Math.max(primero, 0)).map((g) => `${g.ciclo ?? ''}|${g.ddt}`)), [grupos, primero])
  const [abiertos, setAbiertos] = useState<Set<string> | null>(null)
  const [productosAbiertos, setProductosAbiertos] = useState<Set<string>>(new Set())
  const alternarProducto = (k: string) =>
    setProductosAbiertos((p) => {
      const n = new Set(p)
      if (n.has(k)) n.delete(k)
      else n.add(k)
      return n
    })
  const catDe = useMemo(() => {
    const m = new Map<string, string>()
    for (const f of estado.plan) if (!m.has(f.material_id)) m.set(f.material_id, f.categoria_clave)
    return m
  }, [estado.plan])
  const actual = abiertos ?? inicial

  if (lineas.length === 0) {
    return (
      <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500 ring-1 ring-inset ring-slate-200" data-plan-vacio>
        Esta zona no tiene plan de inyección publicado.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-2" data-plan-general>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => setAbiertos(new Set(grupos.map(claveDe)))} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-brand-700 ring-1 ring-inset ring-brand-600/30" data-plan-expandir>
          Expandir todo
        </button>
        <button type="button" onClick={() => setAbiertos(new Set())} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-slate-700 ring-1 ring-inset ring-slate-300" data-plan-contraer>
          Contraer todo
        </button>
        <span className="text-xs text-slate-500">
          {grupos.length} DDT · {actual.size} abierto(s)
        </span>
      </div>
      <FiltrosPlanRapidos opciones={opciones} valor={filtro} onCambiar={setFiltro} categorias={estado.categorias} />
      {grupos.length === 0 && (
        <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500 ring-1 ring-inset ring-slate-200" data-plan-filtro-vacio>
          Nada con esos filtros.
        </p>
      )}
      {grupos.map((g, i) => {
        const clave = claveDe(g)
        const encabezadoCiclo = ciclos.length > 1 && (i === 0 || (grupos[i - 1].ciclo ?? '') !== (g.ciclo ?? ''))
        const fechas = g.fecha_desde ? `${g.fecha_estimada ? '≈ ' : ''}${g.fecha_desde === g.fecha_hasta ? fechaCorta(g.fecha_desde) : `${fechaCorta(g.fecha_desde)} – ${fechaCorta(g.fecha_hasta)}`}` : ''
        return (
          <div key={clave} className="flex flex-col gap-2">
          {encabezadoCiclo && <h3 className="pt-1 text-base font-semibold text-brand-700" data-plan-ciclo-titulo>{g.ciclo ?? 'Sin ciclo'}</h3>}
          <details
            open={actual.has(clave)}
            onToggle={(e) => {
              const abierto = (e.currentTarget as HTMLDetailsElement).open
              setAbiertos((prev) => {
                const base = new Set(prev ?? inicial)
                if (abierto) base.add(clave)
                else base.delete(clave)
                return base
              })
            }}
            className="rounded-xl bg-white ring-1 ring-inset ring-slate-200"
            data-plan-ddt={g.ddt}
          >
            <summary className="flex min-h-11 cursor-pointer list-none flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2">
              <span className="text-base font-semibold text-slate-900">DDT {g.ddt ?? 'sin dato'}</span>
              <span className="flex flex-wrap items-center gap-1.5">
                {g.completo ? <InsigniaSobria tono="verde">✔ Todo aplicado</InsigniaSobria> : <InsigniaSobria tono="ambar">{g.n_lotes - g.n_lotes_hechos} por aplicar</InsigniaSobria>}
              </span>
              <span className="w-full text-xs text-slate-500">
                {fechas ? `${fechas} · ` : ''}
                {g.productos.length} producto(s) · {g.n_lotes} lote(s) · {cantidad(g.area_mz)} mz
              </span>
            </summary>
            <div className="divide-y divide-slate-100 border-t border-slate-100">
              {g.productos
                .map((p) => ({ p, m: material(p.material_id) }))
                .sort((a, b) => (a.m?.descripcion ?? a.m?.codigo ?? '').localeCompare(b.m?.descripcion ?? b.m?.codigo ?? '', 'es'))
                .map(({ p, m }) => {
                  const controla = p.controla ?? m?.plagas_controla ?? null
                  const ab = productosAbiertos.has(`${clave}|${p.material_id}`)
                  return (
                    <div key={p.material_id} data-plan-producto={p.material_id}>
                      <button type="button" aria-expanded={ab} onClick={() => alternarProducto(`${clave}|${p.material_id}`)} className="flex min-h-14 w-full items-stretch gap-2.5 px-3 py-2 text-left">
                        <BandaLateral clase={puntoCategoria(estado.categorias, catDe.get(p.material_id) ?? null)} />
                        <span className="min-w-0 flex-1">
                          <span className="flex items-baseline justify-between gap-2">
                            <span className="min-w-0 truncate text-[15px] font-medium leading-tight text-slate-900">{m?.descripcion ?? m?.codigo ?? 'Producto'}</span>
                            <span className="shrink-0 text-[15px] font-semibold leading-tight tabular-nums text-slate-900">{p.dosis_mz !== null ? `${cantidad(p.dosis_mz)} ${m?.unidad ?? ''}/mz` : 'sin dosis'}</span>
                          </span>
                          <span className="block truncate text-xs tabular-nums text-slate-600">
                            {cantidad(p.area_mz)} mz · {cantidad(p.cantidad)} {m?.unidad ?? ''} · {p.lotes.length} lote(s)
                            {p.lotes_hechos > 0 ? ` (${p.lotes_hechos} aplicado(s))` : ''}
                            {controla ? ` · ${controla}` : ''}
                          </span>
                        </span>
                      </button>
                      {ab && (
                        <div className="flex flex-col gap-1 px-3 pb-3 pl-8">
                          {controla && <p className="text-xs text-slate-700">Controla: {controla}</p>}
                          {p.observaciones.map((o) => (
                            <p key={o} className="rounded-lg px-2 py-1 text-xs text-amber-900 ring-1 ring-inset ring-amber-600/30" data-plan-observacion>
                              {o}
                            </p>
                          ))}
                          <div className="flex flex-wrap gap-1.5" data-plan-variedades>
                            {p.variedades.map((v) => (
                              <span key={v.variedad} className="rounded-full px-2 py-0.5 text-xs font-medium text-slate-700 ring-1 ring-inset ring-slate-300">
                                {v.variedad}{' '}
                                {v.pct === null ? 'sin % en el LTP' : v.pct_max !== null && v.pct_max !== v.pct ? `${cantidad(v.pct)}–${cantidad(v.pct_max)} % del área` : `${cantidad(v.pct)} % del área`}
                              </span>
                            ))}
                          </div>
                          <p className="text-xs text-slate-500">
                            Lotes: {p.lotes.slice(0, 8).map((l) => rotuloLote(estado.lotes, l)).join(', ')}
                            {p.lotes.length > 8 ? ` y ${p.lotes.length - 8} más` : ''}
                          </p>
                          {m && (
                            <button type="button" onClick={() => onFicha(p.material_id)} className="min-h-11 w-fit rounded-lg px-1 text-sm font-semibold text-brand-700 underline" data-plan-ver-ficha>
                              Ver ficha técnica
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  )
                })}
            </div>
          </details>
          </div>
        )
      })}
    </div>
  )
}
