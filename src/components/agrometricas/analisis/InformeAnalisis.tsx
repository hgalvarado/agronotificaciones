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

/** Carta completa en px (96 por pulgada): 216 × 278 mm con los márgenes incluidos. */
const ALTO_HOJA = 1054   // 278 mm = 1051 px: el mínimo de la hoja no debe contar como exceso
const ANCHO_MM = 216, ALTO_MM = 278, ANCHO_PX = 816
const EMPRESA = 'Agropecuaria Montelíbano S.A. de C.V.'
/** Turnos por hoja del resumen. */
const FILAS_RESUMEN = 25

function Membrete({ detalle, analista }: { detalle: string; analista: string }) {
  return (
    <header className="membrete-informe flex items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element -- logo local en hoja de papel */}
      <img src="/marca/montelibano.png" alt="" className="w-36" />
      <div className="min-w-0 flex-1 text-center">
        <p className="font-display text-[14px] font-bold leading-tight text-slate-900">{EMPRESA}</p>
        <p className="text-[11px] font-semibold text-slate-700">{detalle}</p>
        <p className="text-[13px] font-bold text-brand-700">Resultados de análisis de extractor y savia</p>
        {analista && <p className="text-[11px] text-slate-700">Analizado por: <span className="font-semibold">{analista}</span></p>}
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/marca/agrolibano.jpg" alt="Grupo Agrolíbano" className="w-24" />
    </header>
  )
}

const unicos = (valores: (string | null | undefined)[]) => [...new Set(valores.filter((v): v is string => !!v))].join(', ')
/** Quien registró las muestras (la ingeniera del laboratorio). */
const analistas = (grupos: GrupoTurno<Muestra>[]) => unicos(grupos.flatMap((g) => g.tipos.flatMap((t) => t.muestras.map((m) => m.creado_por_nombre))))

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
      <Membrete detalle={detalle} analista={analistas(todos)} />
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

export function InformeAnalisis({ muestras, config, fincas, temporada, generado, total }: {
  muestras: Muestra[]; config: ConfigAnalisis; fincas: Record<string, string>; temporada: string; generado: string; total: number
}) {
  const grupos = agruparPorTurno(muestras)
  const [conResumen, setConResumen] = useState(false)
  const raiz = useRef<HTMLDivElement>(null)
  const textoTemporada = /^(sin|temporada)/i.test(temporada) ? temporada : `Temporada ${temporada}`
  const unica = unicos(Object.values(fincas))
  /** Finca de los lotes de esos turnos; si no se sabe y solo hay una, esa. */
  const detalle = (gs: GrupoTurno<Muestra>[]) => {
    const finca = unicos(gs.flatMap((g) => g.lotes.map((l) => fincas[l.lote]))) || (unica.includes(',') ? '' : unica)
    return `${finca ? `Finca ${finca} · ` : ''}Laboratorio Nutrición Valle · ${textoTemporada} · Generado ${generado}`
  }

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
    const caja = raiz.current
    /** En una pantalla angosta la hoja completa se reduce para verse entera. */
    const escalar = () => caja?.style.setProperty('--escala', String(Math.min(1, caja.clientWidth / ANCHO_PX)))
    caja?.style.setProperty('--escala', '1')
    const observador = new ResizeObserver(escalar)
    Promise.all([document.fonts.ready, ...imagenes.map((i) => i.decode().catch(() => {}))]).then(() => {
      if (!vigente) return
      for (const hoja of raiz.current?.querySelectorAll<HTMLElement>('[data-hoja]:not(.hoja-resumen)') ?? []) {
        hoja.classList.remove('densa')
        hoja.style.zoom = hoja.style.width = hoja.style.minHeight = ''
        hoja.style.removeProperty('--z')
        let z = 1
        while (hoja.getBoundingClientRect().height > ALTO_HOJA && z > 0.7) {
          z -= 0.025
          hoja.classList.add('densa')
          hoja.style.zoom = String(z)
          hoja.style.setProperty('--z', String(z))
          hoja.style.width = `${ANCHO_MM / z}mm`
          hoja.style.minHeight = `${ALTO_MM / z}mm`
        }
      }
      if (caja) observador.observe(caja)
    })
    return () => { vigente = false; observador.disconnect() }
  }, [muestras, config])

  return (
    <div className="flex flex-col gap-2" data-informe-analisis>
      <label className="no-imprimir flex min-h-11 items-center gap-2 text-sm text-slate-700">
        <input type="checkbox" className="h-5 w-5" checked={conResumen} onChange={(e) => setConResumen(e.target.checked)} />
        Incluir hoja resumen
      </label>
      {total > muestras.length && <p className="no-imprimir text-sm text-amber-700">El informe trae {muestras.length} de {total} muestras: usa los filtros.</p>}
      <div ref={raiz} className="hoja-informe">
        <div className="hojas">
        {!grupos.length && <p className="text-center text-sm text-slate-500">No hay análisis con estos filtros.</p>}
        {conResumen && Array.from({ length: Math.ceil(grupos.length / FILAS_RESUMEN) }, (_, i) => (
          <HojaResumen key={i} grupos={grupos.slice(i * FILAS_RESUMEN, (i + 1) * FILAS_RESUMEN)} todos={grupos} config={config} detalle={detalle(grupos)} />
        ))}
        {grupos.map((g, i) => (
          <section key={g.turno_ciclo_id} className="hoja-pagina" data-hoja>
            <Membrete detalle={detalle([g])} analista={analistas([g])} />
            <BloqueTurno grupo={g} config={config} impresion numero={i + 1} />
            <PieOndas />
          </section>
        ))}
        </div>
      </div>
    </div>
  )
}
