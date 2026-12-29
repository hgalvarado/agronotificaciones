'use client'

/**
 * Informe gerencial de análisis (papel o PDF): UNA hoja por turno con membrete (logos), el mismo BloqueTurno de la
 * pantalla y pie con ondas. La vista previa mide lo mismo que la hoja carta; si un turno no cabe se reduce un poco.
 * La hoja resumen (última muestra de cada turno) es opcional y sale apagada.
 */

import { useEffect, useRef, useState } from 'react'
import { agruparPorTurno, capturaDudosa, numAnalisis, textoRango, type GrupoTurno } from '@/lib/agrometricas/analisisPuro'
import type { ConfigAnalisis, Muestra } from '@/lib/agrometricas/analisis'
import { BloqueTurno, PieOndas } from './BloqueTurno'
import { estadosDe } from './ListaMuestras'

/** Alto útil de una hoja carta con márgenes de 8 mm, en px (96 por pulgada). */
const ALTO_HOJA = 993   // 262 mm = 990 px: el mínimo de la hoja no debe contar como exceso
const ANCHO_MM = 196, ALTO_MM = 262
/** Turnos por hoja del resumen. */
const FILAS_RESUMEN = 25

function Membrete({ detalle }: { detalle: string }) {
  return (
    <header className="membrete-informe flex items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element -- logo local en hoja de papel */}
      <img src="/marca/montelibano.png" alt="Agropecuaria Montelíbano" className="w-44" />
      <div className="min-w-0 flex-1 text-center">
        <p className="text-base font-bold text-slate-900">Resultados de análisis</p>
        <p className="text-[11px] text-slate-600">{detalle}</p>
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/marca/agrolibano.jpg" alt="Grupo Agrolíbano" className="w-28" />
    </header>
  )
}

const ICONO = { dentro: '✓', alto: '↑', bajo: '↓' } as const
const TONO = { dentro: '', alto: 'bg-red-50 text-red-700', bajo: 'bg-amber-50 text-amber-700' } as const

/** Última muestra de cada turno; debajo de cada valor, su referencia. */
function HojaResumen({ grupos, todos, config, detalle }: { grupos: GrupoTurno<Muestra>[]; todos: GrupoTurno<Muestra>[]; config: ConfigAnalisis; detalle: string }) {
  const tipos = config.tipos.filter((t) => todos.some((g) => g.tipos.some((x) => x.tipo === t.codigo)))
  const ultima = (g: GrupoTurno<Muestra>, tipo: string) => g.tipos.find((t) => t.tipo === tipo)?.muestras.at(-1)
  const columnas = tipos.map((t) => ({
    tipo: t,
    elementos: config.elementos.slice().sort((a, b) => a.orden - b.orden).filter((e) => todos.some((g) => {
      const u = ultima(g, t.codigo)
      return !!u && u[e.columna] !== null
    })),
  }))
  return (
    <section className="hoja-pagina hoja-resumen" data-hoja>
      <Membrete detalle={detalle} />
      <p className="text-sm font-semibold text-slate-900">Hoja resumen <span className="font-normal text-slate-600">· última muestra de cada turno y su referencia</span></p>
      <table className="w-full border-collapse text-[12px]">
        <thead className="bg-brand-700 text-white">
          <tr>
            <th rowSpan={2} className="px-2 py-1 text-left">Turno</th>
            {columnas.map((c) => <th key={c.tipo.codigo} colSpan={c.elementos.length} className="border-l border-white/30 px-2">{c.tipo.nombre}</th>)}
          </tr>
          <tr>{columnas.map((c) => c.elementos.map((e) => <th key={c.tipo.codigo + e.codigo} className="px-2 text-right">{e.nombre}</th>))}</tr>
        </thead>
        <tbody>
          {grupos.map((g) => (
            <tr key={g.turno_ciclo_id} className="border-b border-slate-200">
              <th className="px-2 text-left">{g.turno} <span className="font-normal text-slate-500">{g.zona}</span></th>
              {columnas.map((c) => c.elementos.map((e) => {
                const u = ultima(g, c.tipo.codigo)
                const x = u ? estadosDe(u, config).find((v) => v.codigo === e.codigo) : undefined
                if (!u || !x || x.valor === null || x.valor === undefined) return <td key={c.tipo.codigo + e.codigo} className="px-2 text-right text-slate-400">—</td>
                const dudosa = capturaDudosa(u, config.rangos)
                const estado = x.ev.estado === 'alto' || x.ev.estado === 'bajo' || x.ev.estado === 'dentro' ? x.ev.estado : null
                return (
                  <td key={c.tipo.codigo + e.codigo} className={`px-2 text-right tabular-nums ${dudosa ? 'bg-slate-100' : estado ? TONO[estado] : ''}`}>
                    <span className="whitespace-nowrap"><span className="font-semibold">{numAnalisis(x.valor)}</span> {dudosa ? '⚠' : estado ? ICONO[estado] : ''}</span>
                    <span className="block whitespace-nowrap text-[9px] tracking-tight text-slate-500">{textoRango(x.rango)}</span>
                  </td>
                )
              }))}
            </tr>
          ))}
        </tbody>
      </table>
      <PieOndas />
    </section>
  )
}

export function InformeAnalisis({ muestras, config, temporada, generado, total }: {
  muestras: Muestra[]; config: ConfigAnalisis; temporada: string; generado: string; total: number
}) {
  const grupos = agruparPorTurno(muestras)
  const [conResumen, setConResumen] = useState(false)
  const raiz = useRef<HTMLDivElement>(null)
  const textoTemporada = /^(sin|temporada)/i.test(temporada) ? temporada : `Temporada ${temporada}`
  const detalle = `Laboratorio Nutrición Valle · ${textoTemporada} · Generado ${generado}`

  // El informe es papel: en esta página manda el tema claro (el oscuro dejaría letra clara sobre la hoja blanca).
  useEffect(() => {
    const html = document.documentElement
    const antes = html.getAttribute('data-tema')
    html.setAttribute('data-tema', 'claro')
    return () => { if (antes) html.setAttribute('data-tema', antes); else html.removeAttribute('data-tema') }
  }, [])

  // Un turno = una hoja: lo que no cabe se reduce (tope 70 %). Se mide cuando ya cargaron letra y logos.
  useEffect(() => {
    let vigente = true
    const imagenes = Array.from(raiz.current?.querySelectorAll('img') ?? [])
    Promise.all([document.fonts.ready, ...imagenes.map((i) => i.decode().catch(() => {}))]).then(() => {
      if (!vigente) return
      for (const hoja of raiz.current?.querySelectorAll<HTMLElement>('[data-hoja]:not(.hoja-resumen)') ?? []) {
        hoja.classList.remove('densa')
        hoja.style.zoom = hoja.style.width = hoja.style.minHeight = ''
        let z = 1
        while (hoja.getBoundingClientRect().height > ALTO_HOJA && z > 0.7) {
          z -= 0.025
          hoja.classList.add('densa')
          hoja.style.zoom = String(z)
          hoja.style.width = `${ANCHO_MM / z}mm`
          hoja.style.minHeight = `${ALTO_MM / z}mm`
        }
      }
    })
    return () => { vigente = false }
  }, [muestras, config])

  return (
    <div className="flex flex-col gap-2" data-informe-analisis>
      <label className="no-imprimir flex min-h-11 items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" className="h-5 w-5" checked={conResumen} onChange={(e) => setConResumen(e.target.checked)} />
        Incluir hoja resumen
      </label>
      {total > muestras.length && <p className="no-imprimir text-sm text-amber-700">El informe trae {muestras.length} de {total} muestras: usa los filtros.</p>}
      <div ref={raiz} className="hoja-informe flex flex-col gap-4 overflow-x-auto print:block print:overflow-visible">
        {!grupos.length && <p className="text-center text-sm text-slate-500">No hay análisis con estos filtros.</p>}
        {conResumen && Array.from({ length: Math.ceil(grupos.length / FILAS_RESUMEN) }, (_, i) => (
          <HojaResumen key={i} grupos={grupos.slice(i * FILAS_RESUMEN, (i + 1) * FILAS_RESUMEN)} todos={grupos} config={config} detalle={detalle} />
        ))}
        {grupos.map((g, i) => (
          <section key={g.turno_ciclo_id} className="hoja-pagina" data-hoja>
            <Membrete detalle={detalle} />
            <BloqueTurno grupo={g} config={config} impresion numero={i + 1} />
            <PieOndas />
          </section>
        ))}
      </div>
    </div>
  )
}
