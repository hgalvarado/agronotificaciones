'use client'

/**
 * Un turno con sus muestras, igual en la pestaña Análisis de resultados (pantalla) y en el Informe gerencial (papel):
 * encabezado con número, tarjetas de cifras (zona, área, variedad, responsable del turno, última muestra, fuera de rango),
 * UNA tabla matriz por turno (filas = elementos agrupados por tipo, columnas = DDT muestreados, referencia al final;
 * la ÚLTIMA muestra resaltada), la lectura agronómica, las notas técnicas y las gráficas por elemento (banda del ciclo
 * completo). En papel la meta es 1 hoja por turno (letra ≥ 9 pt). En el teléfono la tabla se desplaza de lado con la
 * columna Elemento fija.
 */

import type { ReactNode } from 'react'
import { renderizar } from '@/lib/manual/markdown'
import { avisosRevision, capturaDudosa, ddtPlanDe, lecturaAgronomica, numAnalisis, textoRango, type GrupoTurno, type PuntoSerie } from '@/lib/agrometricas/analisisPuro'
import type { ConfigAnalisis, Muestra } from '@/lib/agrometricas/analisis'
import { estadosDe } from './ListaMuestras'
import { GraficaElemento, LeyendaGraficas } from './GraficaElemento'

const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`
const igual = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase()
/** Texto de una nota sin marcas de formato, en una sola línea (para las notas anteriores). */
const textoPlano = (md: string) => md.split(/\r?\n/).map((l) => l.replace(/^\s*(#{1,6}\s+|[-*+]\s+|\d+[.)]\s+|>\s*)/, '').replace(/\*\*|__|\*|_|`/g, '').trim())
  .filter(Boolean).join(' · ')

const ESTADO: Record<string, { icono: string; clase: string; texto: string }> = {
  dentro: { icono: '✓', clase: 'text-emerald-700', texto: 'dentro' },
  bajo: { icono: '↓', clase: 'text-amber-700', texto: 'bajo' },
  alto: { icono: '↑', clase: 'text-red-700', texto: 'alto' },
  sin_referencia: { icono: '·', clase: 'text-slate-500', texto: 'sin referencia' },
}

type Estados = ReturnType<typeof estadosDe>
type Col = { clave: number; ddt: number | null; fecha: string }

/** Último DDT del ciclo para las gráficas: plan de la variedad, fin de los rangos del tipo o la última muestra. */
export function finDelCiclo(config: ConfigAnalisis, variedad: string | null | undefined, tipo: string, muestras: Muestra[]): number {
  const plan = ddtPlanDe(config.ddt_plan, variedad)
  const rangos = config.rangos.filter((r) => igual(r.tipo, tipo)).map((r) => Number(r.ddt_hasta)).filter((n) => Number.isFinite(n) && n <= 200)
  const ddts = muestras.map((m) => m.ddt).filter((d): d is number => d !== null)
  const fin = Math.max(0, ...plan, ...rangos, ...ddts)
  return fin || 61
}

function Celda({ x, conRef, ultima, dudosa, borde = false }: { x: Estados[number] | undefined; conRef: boolean; ultima: boolean; dudosa: boolean; borde?: boolean }) {
  const marco = `${ultima ? 'celda-ultima border-x-2 border-brand-600 bg-brand-50' : ''} ${borde && !ultima ? 'border-l border-slate-200' : ''}`   // ui-ok: columna «Última» resaltada (pedido del usuario)
  if (!x || x.valor === null || x.valor === undefined) return <td className={`celda-informe px-2 py-1 text-right text-slate-400 ${marco}`}>—</td>
  if (dudosa) return (
    <td className={`celda-informe bg-slate-100 px-2 py-1 text-right text-slate-700 ${marco}`} data-estado="revisar" title="Captura por revisar">
      <span className="whitespace-nowrap tabular-nums">{numAnalisis(x.valor)} <span aria-hidden="true">⚠</span><span className="sr-only">por revisar</span></span>
    </td>
  )
  const e = ESTADO[x.ev.estado]
  const desv = x.ev.desviacionPct
  const fuera = x.ev.estado === 'alto' || x.ev.estado === 'bajo'
  return (
    <td className={`celda-informe px-2 py-1 text-right align-middle ${marco}`} data-estado={x.ev.estado}>
      <span className="inline-flex flex-wrap items-baseline justify-end gap-x-1">
        <span className="whitespace-nowrap">
          <span className={`tabular-nums ${ultima ? 'text-[14px] font-semibold' : 'font-medium'} ${fuera && e ? e.clase : 'text-slate-900'}`}>{numAnalisis(x.valor)}</span>
          {e && <span className={`ml-1 font-semibold ${e.clase}`} title={e.texto}><span aria-hidden="true">{e.icono}</span><span className="sr-only">{e.texto}</span></span>}
        </span>
        {desv !== null && fuera && e && <span className={`whitespace-nowrap text-[11px] tabular-nums ${e.clase}`}>{desv > 0 ? '+' : '−'}{numAnalisis(Math.abs(desv), 1)} %</span>}
      </span>
      {conRef && <span className="block whitespace-nowrap text-[11px] leading-tight tabular-nums text-slate-500">{textoRango(x.rango)}</span>}
    </td>
  )
}

type ColM = Col & { dudosa: boolean }

/** Una columna por muestra, de menor a mayor DDT (los repetidos se ven, no se esconden). */
function colsTipo(muestras: Muestra[], rangos: ConfigAnalisis['rangos']): ColM[] {
  return muestras.map((m, i) => ({ clave: i, ddt: m.ddt, fecha: m.fecha, dudosa: capturaDudosa(m, rangos) }))
}

/** Máximo de columnas (DDT + referencia de todos los tipos) para ponerlos lado a lado; si hay más, se apilan. */
const LADO_A_LADO_MAX = 10

/** En el teléfono la tabla abre mostrando la última muestra junto a su referencia. */
const alFinal = (nodo: HTMLDivElement | null) => { if (nodo) nodo.scrollLeft = nodo.scrollWidth }

function CabezaDdt({ c, ultima, borde }: { c: Col; ultima: boolean; borde?: boolean }) {
  return (
    <th scope="col" data-ddt={c.ddt ?? ''} data-ultima={ultima ? '' : undefined}
      className={`px-2 py-1 text-right text-[11px] font-semibold uppercase tracking-wide ${ultima ? 'bg-brand-800' : ''} ${borde ? 'border-l border-white/30' : ''}`}>
      <span className="flex items-center justify-end gap-1 whitespace-nowrap">
        {ultima && <span className="marca-ultima rounded px-1 text-[10px] font-semibold normal-case tracking-normal">Última</span>}
        DDT {c.ddt ?? '—'}
      </span>
      <span className="block whitespace-nowrap text-[11px] font-normal normal-case tracking-normal text-white">{fechaCorta(c.fecha)}</span>
    </th>
  )
}

/** Celdas de un elemento en un tipo: una por DDT y la referencia (la de la última muestra con valor). */
function celdasDe(grupoClave: string, cols: ColM[], porCol: Map<number, Estados>, codigo: string, conBorde: boolean) {
  const ultima = cols.length ? cols[cols.length - 1].clave : null
  const xs = cols.map((c) => porCol.get(c.clave)?.find((x) => x.codigo === codigo))
  const conValor = xs.filter((x, k) => x && x.valor !== null && x.valor !== undefined && !cols[k].dudosa)
  const refs = [...new Set(conValor.map((x) => textoRango(x!.rango)))]
  const refUlt = conValor.length ? textoRango(conValor[conValor.length - 1]!.rango) : '—'
  const varias = refs.length > 1
  return [
    ...xs.map((x, k) => (
      <Celda key={`${grupoClave}-c${k}`} x={x} conRef={varias && textoRango(x?.rango ?? null) !== refUlt} ultima={cols[k].clave === ultima} dudosa={cols[k].dudosa}
        borde={conBorde && k === 0} />
    )),
    <td key={`${grupoClave}-ref`} className="col-ref whitespace-nowrap px-2 py-1 text-right font-bold tabular-nums">{refUlt}</td>,
  ]
}

/**
 * UNA tabla por turno: filas = elementos, columnas = DDT muestreados y referencia. Con extractor y savia, cada tipo es
 * un grupo de columnas lado a lado (7 filas, no 14: cabe en la hoja); si son demasiadas columnas, los tipos se apilan.
 * La última muestra de cada tipo va resaltada.
 */
export function TablaTurno({ grupo, config }: { grupo: GrupoTurno<Muestra>; config: ConfigAnalisis }) {
  const elementos = config.elementos.slice().sort((a, b) => a.orden - b.orden)
  const tipos = grupo.tipos.map((t) => {
    const porCol = new Map<number, Estados>()
    t.muestras.forEach((m, i) => porCol.set(i, estadosDe(m, config)))
    const cols = colsTipo(t.muestras, config.rangos)
    const conValor = (codigo: string) => [...porCol.values()].some((es) => {
      const v = es.find((x) => x.codigo === codigo)?.valor
      return v !== null && v !== undefined
    })
    return { t, porCol, cols, conValor }
  })
  const fija = 'sticky left-0 z-10'
  const ladoALado = tipos.reduce((s, x) => s + x.cols.length + 1, 0) <= LADO_A_LADO_MAX
  const nombreFila = (el: (typeof elementos)[number]) => (
    <th scope="row" className={`${fija} bg-white px-2 py-1 text-left font-medium text-slate-900`}>
      {el.nombre}{el.unidad ? <span className="ml-1 text-[11px] font-normal text-slate-500">{el.unidad}</span> : null}
    </th>
  )
  const cabezaElemento = (rowSpan?: number) => (
    <th scope="col" rowSpan={rowSpan} className={`${fija} bg-brand-700 px-2 py-1.5 text-left align-bottom text-[11px] font-semibold uppercase tracking-wide`}>Elemento</th>
  )

  if (ladoALado) {
    const filas = elementos.filter((el) => tipos.some((x) => x.conValor(el.codigo)))
    return (
      <div ref={alFinal} className="tabla-informe relative overflow-x-auto rounded-lg border border-slate-200" data-tabla-turno="lado">
        <table className="w-full border-collapse text-[13px]" data-tabla-matriz>
          <thead className="bg-brand-700 text-white">
            {tipos.length > 1 && (
              <tr>
                {cabezaElemento(2)}
                {tipos.map(({ t, cols }, i) => (
                  <th key={t.tipo} scope="colgroup" colSpan={cols.length + 1}
                    className={`px-2 pb-0.5 pt-1.5 text-center text-[11px] font-semibold uppercase tracking-[0.16em] text-lima-300 ${i ? 'border-l border-white/30' : ''}`}>
                    {t.tipo_nombre}
                  </th>
                ))}
              </tr>
            )}
            <tr>
              {tipos.length === 1 && cabezaElemento()}
              {tipos.map(({ t, cols }, i) => [
                ...cols.map((c, k) => <CabezaDdt key={`${t.tipo}-${c.clave}`} c={c} ultima={k === cols.length - 1} borde={i > 0 && k === 0} />),
                <th key={`${t.tipo}-ref`} scope="col" className="cab-ref px-2 py-1 text-right text-[11px] font-semibold uppercase tracking-wide">Referencia<span className="block font-normal normal-case tracking-normal">de la última</span></th>,
              ])}
            </tr>
          </thead>
          <tbody>
            {filas.map((el) => (
              <tr key={el.codigo} className="fila-informe border-t border-slate-100">
                {nombreFila(el)}
                {tipos.flatMap(({ cols, porCol }, i) => celdasDe(tipos[i].t.tipo, cols, porCol, el.codigo, i > 0))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2" data-tabla-turno="apilada">
      {tipos.map(({ t, cols, porCol, conValor }) => {
        const filas = elementos.filter((el) => conValor(el.codigo))
        if (!filas.length) return null
        return (
          <div ref={alFinal} key={t.tipo} className="tabla-informe relative overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full border-collapse text-[13px]" data-tabla-matriz>
              <thead className="bg-brand-700 text-white">
                <tr>
                  <th scope="col" className={`${fija} bg-brand-700 px-2 py-1.5 text-left text-[11px] font-semibold uppercase tracking-wide`}>
                    <span className="text-lima-300">{t.tipo_nombre}</span>
                  </th>
                  {cols.map((c, k) => <CabezaDdt key={c.clave} c={c} ultima={k === cols.length - 1} />)}
                  <th scope="col" className="cab-ref px-2 py-1 text-right text-[11px] font-semibold uppercase tracking-wide">Referencia<span className="block font-normal normal-case tracking-normal">de la última</span></th>
                </tr>
              </thead>
              <tbody>
                {filas.map((el) => (
                  <tr key={el.codigo} className="fila-informe border-t border-slate-100">
                    {nombreFila(el)}
                    {celdasDe(t.tipo, cols, porCol, el.codigo, false)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )
      })}
    </div>
  )
}

function Cifra({ etiqueta, children, tono = 'lima' }: { etiqueta: string; children: ReactNode; tono?: 'lima' | 'verde' | 'rojo' }) {
  const borde = tono === 'rojo' ? 'border-t-red-600' : tono === 'verde' ? 'border-t-brand-700' : 'border-t-lima-500'
  return (
    <div className={`cifra-informe min-w-0 rounded-lg border border-t-[3px] border-slate-200 ${borde} bg-white px-2 py-1`}>
      <dt className="text-[10px] font-semibold uppercase leading-tight tracking-normal text-slate-500">{etiqueta}</dt>
      <dd className="break-words text-[13px] font-semibold leading-tight tabular-nums text-slate-900">{children}</dd>
    </div>
  )
}

/** Pie con ondas en los colores de la empresa; el número de hoja lo pone la hoja de estilos del informe. */
export function PieOndas() {
  return (
    <footer className="pie-informe mt-auto text-[11px] text-slate-600">
      <svg viewBox="0 0 1200 30" preserveAspectRatio="none" className="block h-4 w-full" aria-hidden="true">
        <path d="M0 18C200 6 420 14 600 16S1000 0 1200 10V30H0Z" fill="#00913a" />
        <path d="M0 23C220 15 430 20 640 21S1020 9 1200 16V30H0Z" fill="#ffcc00" />
        <path d="M0 27C240 23 450 26 700 26S1060 18 1200 23V30H0Z" fill="#e8641e" />
      </svg>
      <p className="flex justify-between gap-2"><span>Agropecuaria Montelíbano S.A. de C.V. · Grupo Agrolíbano · Laboratorio Nutrición Valle</span><span className="num-hoja" /></p>
    </footer>
  )
}

export function BloqueTurno({ grupo, config, impresion = false, numero }: {
  grupo: GrupoTurno<Muestra>; config: ConfigAnalisis; impresion?: boolean; numero?: number
}) {
  const nombres = Object.fromEntries(config.elementos.map((e) => [e.codigo, e.nombre]))
  const elementos = config.elementos.slice().sort((a, b) => a.orden - b.orden)
  const todas = grupo.tipos.flatMap((t) => t.muestras)
  const n = todas.length
  const ultimaM = todas.slice().sort((a, b) => (a.ddt ?? -1) - (b.ddt ?? -1) || a.fecha.localeCompare(b.fecha)).at(-1)
  // Fuera de rango en la última muestra de cada tipo.
  let fuera = 0, medidos = 0
  for (const t of grupo.tipos) {
    const u = t.muestras.at(-1)
    if (!u || capturaDudosa(u, config.rangos)) continue
    for (const x of estadosDe(u, config)) {
      if (x.valor === null || x.valor === undefined) continue
      if (x.ev.estado === 'alto' || x.ev.estado === 'bajo') fuera++
      if (x.ev.estado !== 'sin_referencia') medidos++
    }
  }
  const variedad = grupo.variedades[0] ?? null
  const lecturas = grupo.tipos.map((t) => {
    const serie: PuntoSerie[] = t.muestras.filter((m) => !capturaDudosa(m, config.rangos)).flatMap((m) =>
      m.ddt === null ? [] : estadosDe(m, config).map((x) => ({ ddt: m.ddt as number, elemento: x.codigo, estado: x.ev.estado, valor: x.valor })))
    return { tipo: t.tipo_nombre, frases: lecturaAgronomica(serie, nombres) }
  })
  // Notas: la de la ÚLTIMA muestra de cada tipo destacada; las anteriores completas, de la más nueva a la más vieja.
  const notasUltimas = grupo.tipos.flatMap((t) => {
    const u = t.muestras.at(-1)
    return u && u.observacion ? [{ m: u, tipo: t.tipo_nombre }] : []
  })
  const notasAnteriores = grupo.tipos.map((t) => ({ tipo: t.tipo_nombre, ms: t.muestras.slice(0, -1).filter((m) => m.observacion).reverse() }))
    .filter((x) => x.ms.length)
  const hayNotas = notasUltimas.length + notasAnteriores.length > 0
  const avisos = impresion ? [] : avisosRevision(grupo, config.rangos)
  const columnas = [['ca', 'Ca'], ['no3', 'NO3'], ['ph', 'pH']] as const
  const sinMedir = columnas.filter(([c]) => todas.every((m) => m[c] === null)).map(([, etiqueta]) => etiqueta)

  return (
    <section className={`turno-informe flex flex-col gap-2.5 ${impresion ? '' : 'rounded-2xl border border-slate-200/80 bg-white p-3'}`} data-turno={grupo.turno_ciclo_id}>
      <header className="cabeza-turno flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b-2 border-slate-800 pb-1.5">
        <h3 className="flex items-center gap-2 text-base font-semibold text-slate-900">
          {numero !== undefined && <span className="inline-grid h-6 min-w-6 place-items-center rounded-md bg-brand-700 px-1 text-xs font-semibold text-white">{numero}</span>}
          <span>{grupo.turno}{grupo.ciclo ? <span className="font-normal text-slate-600"> · {grupo.ciclo}</span> : null}</span>
        </h3>
        <p className="text-xs font-medium uppercase tracking-[0.12em] text-slate-500">{grupo.temporada}</p>
      </header>

      <dl className="cifras-informe grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-6 print:grid-cols-6">
        <Cifra etiqueta="Zona">{grupo.zona ?? 'Sin zona'}</Cifra>
        <Cifra etiqueta="Área">{grupo.area_mz !== null ? `${numAnalisis(grupo.area_mz, 2)} mz` : '—'}</Cifra>
        <Cifra etiqueta="Variedad">{grupo.variedades.length ? grupo.variedades.join(', ') : '—'}</Cifra>
        <Cifra etiqueta="Responsable">{grupo.responsable || '—'}</Cifra>
        <Cifra etiqueta="Última" tono="verde">{ultimaM ? `DDT ${ultimaM.ddt ?? '—'} · ${fechaCorta(ultimaM.fecha)}` : '—'}<span className="ml-1 text-[11px] font-normal text-slate-500">({n})</span></Cifra>
        <Cifra etiqueta="Fuera de rango" tono={fuera ? 'rojo' : 'verde'}>
          {medidos
            ? <span className={fuera ? 'text-red-700' : 'text-emerald-700'}>{fuera ? `↑↓ ${fuera} de ${medidos}` : `✓ 0 de ${medidos}`}</span>
            : <span className="text-slate-500">Sin referencia</span>}
        </Cifra>
      </dl>

      {avisos.length > 0 && (
        <div className="rounded-md border-l-4 border-amber-500 bg-amber-50 px-3 py-1 text-[13px] text-slate-800" data-avisos>
          <p className="font-semibold">⚠ Revisar antes de enviar</p>
          <ul className="list-disc pl-5">{avisos.map((a, i) => <li key={i}>{a}</li>)}</ul>
        </div>
      )}

      <TablaTurno grupo={grupo} config={config} />

      <div className="lectura-informe flex flex-col gap-0.5 border-l-[3px] border-lima-500 pl-2.5 text-[13px] leading-snug text-slate-700" data-lectura>
        {lecturas.map((l) => (
          <p key={l.tipo}><span className="font-semibold text-slate-900">{l.tipo}: </span>
            {l.frases.length ? l.frases.map((frase, i) => {
              const tono = frase.startsWith('Alto:') ? 'text-red-700' : frase.startsWith('Bajo:') ? 'text-amber-700' : ''
              return tono ? <span key={i}><span className={`font-semibold ${tono}`}>{frase.slice(0, 5)}</span>{frase.slice(5)} </span> : <span key={i}>{frase} </span>
            }) : '—'}
          </p>
        ))}
      </div>

      {hayNotas && (
        <div className="flex flex-col gap-1">
          <h4 className="titulo-notas flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-800">
            Notas técnicas<span className="h-px flex-1 bg-slate-200" aria-hidden="true" />
          </h4>
          {notasUltimas.length > 0 && (
            <div className="notas-informe grid grid-cols-1 gap-1.5 sm:grid-cols-2" data-notas>
              {notasUltimas.map(({ m, tipo }) => (
                <article key={m.id} className="ddt-informe nota-informe rounded-md border border-slate-200 border-l-[3px] border-l-brand-600 px-2 py-1 text-[13px] leading-snug" data-ddt={m.ddt ?? ''}>
                  <p className="flex items-center gap-1.5 truncate text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <span className="marca-ultima rounded px-1 text-[10px] normal-case tracking-normal">Última</span>
                    {tipo} · DDT {m.ddt ?? '—'} · {fechaCorta(m.fecha)}
                  </p>
                  <div className="flex flex-col gap-0.5 [&_h2]:mt-0.5 [&_h2]:text-[13px] [&_h3]:mt-0.5 [&_h3]:text-[13px] [&_h4]:text-[13px] [&_li]:text-[13px] [&_p]:text-[13px]">{renderizar(m.observacion as string)}</div>
                </article>
              ))}
            </div>
          )}
          {notasAnteriores.length > 0 && (
            <div className="notas-anteriores grid grid-cols-1 gap-1.5 text-[12px] leading-snug text-slate-600 sm:grid-cols-2" data-notas-anteriores>
              {notasAnteriores.map(({ tipo, ms }) => (
                <ul key={tipo}>
                  <li className="font-semibold text-slate-500">{tipo}, anteriores</li>
                  {ms.map((m) => (
                    <li key={m.id} className="ddt-informe"><span className="font-semibold text-slate-700">DDT {m.ddt ?? '—'}:</span> {textoPlano(m.observacion as string)}</li>
                  ))}
                </ul>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="graficas-turno flex flex-col gap-1">
        <div className="titulo-graficas flex flex-wrap items-center gap-x-2 gap-y-0.5">
          <h4 className="text-[11px] font-semibold uppercase tracking-[0.14em] text-brand-800">Gráficas por elemento</h4>
          <span className="hidden h-px min-w-4 flex-1 bg-slate-200 sm:block print:block" aria-hidden="true" />
          <LeyendaGraficas />
          {sinMedir.length > 0 && <span className="text-[11px] text-slate-600">Sin mediciones: {sinMedir.join(', ')}</span>}
        </div>
        <div className="graficas-informe grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-5 print:grid-cols-5">
          {grupo.tipos.flatMap((t) => {
            const fin = finDelCiclo(config, variedad, t.tipo, t.muestras)
            const validas = t.muestras.filter((m) => !capturaDudosa(m, config.rangos))
            return elementos.map((e) => (
              <GraficaElemento key={`${t.tipo}-${e.codigo}`} muestras={validas} elemento={e} tipo={t.tipo} rangos={config.rangos} fin={fin}
                etiquetaTipo={grupo.tipos.length > 1 ? t.tipo_nombre : undefined} />
            ))
          })}
        </div>
      </div>

    </section>
  )
}
