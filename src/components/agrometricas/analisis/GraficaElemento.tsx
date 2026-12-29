'use client'

/**
 * Gráfica pequeña de UN elemento de un tipo en un turno, a lo largo de TODO el ciclo (DDT 0 → fin del plan): la banda
 * mínimo–máximo se dibuja siempre (escalonada si el rango cambia por tramo de DDT), aunque haya 0 o 1 muestra, para ver
 * el rango hacia adelante. Línea suave (cúbica monótona, sin sobrepasar los datos), valor rotulado en cada punto y el de
 * la ÚLTIMA muestra grande y con aro. Lo que no cumple se ve a simple vista: ▲ rojo «alto», ▼ ámbar «bajo»; lo que
 * cumple, ● verde. Colores: variables `--ga-*` de globals.css (claro, oscuro y papel).
 * La usan la pestaña Análisis de resultados y el Informe gerencial (mismo componente).
 */

import { evaluar, numAnalisis, rangoPara, serieElemento, textoRango, type Estado, type MuestraVista, type Rango } from '@/lib/agrometricas/analisisPuro'
import type { Elemento } from '@/lib/agrometricas/analisis'

const ANCHO = 150, ALTO = 76
const IZQ = 6, DER = 8, ARR = 21, ABA = 13
const W = ANCHO - IZQ - DER, H = ALTO - ARR - ABA
const r1 = (n: number) => Math.round(n * 10) / 10
const igual = (a: string, b: string) => a.trim().toUpperCase() === b.trim().toUpperCase()

const COLOR: Partial<Record<Estado, string>> = {
  dentro: 'var(--ga-dentro)', alto: 'var(--ga-alto)', bajo: 'var(--ga-bajo)', sin_referencia: 'var(--ga-sin)',
}
const PALABRA: Partial<Record<Estado, string>> = { alto: '↑ alto', bajo: '↓ bajo' }

/** Tramos de la banda dentro de [0, fin], ordenados (solo los que tienen mínimo y máximo). */
function tramosDe(rangos: Rango[], tipo: string, codigo: string, fin: number) {
  return rangos
    .filter((r) => igual(r.tipo, tipo) && igual(r.elemento, codigo) && r.minimo !== null && r.maximo !== null)
    .map((r) => ({ desde: Math.max(0, Number(r.ddt_desde)), hasta: Math.min(fin, Number(r.ddt_hasta)), min: Number(r.minimo), max: Number(r.maximo) }))
    .filter((t) => t.hasta >= t.desde)
    .sort((a, b) => a.desde - b.desde)
}

/** Curva cúbica monótona (Fritsch–Carlson): suave y sin inventar picos entre muestras. */
function curva(p: { x: number; y: number }[]): string {
  if (p.length < 2) return ''
  if (p.length === 2) return `M${p[0].x} ${p[0].y} L${p[1].x} ${p[1].y}`
  const n = p.length
  const d = p.slice(0, -1).map((a, i) => (p[i + 1].y - a.y) / (p[i + 1].x - a.x || 1))
  const m = p.map((_, i) => (i === 0 ? d[0] : i === n - 1 ? d[n - 2] : d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2))
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i] }
  }
  let out = `M${p[0].x} ${p[0].y}`
  for (let i = 0; i < n - 1; i++) {
    const h = (p[i + 1].x - p[i].x) / 3
    out += ` C${r1(p[i].x + h)} ${r1(p[i].y + m[i] * h)} ${r1(p[i + 1].x - h)} ${r1(p[i + 1].y - m[i + 1] * h)} ${p[i + 1].x} ${p[i + 1].y}`
  }
  return out
}

function Marca({ estado, x, y, grande }: { estado: Estado; x: number; y: number; grande: boolean }) {
  const k = grande ? 1.25 : 1
  const estilo = { fill: COLOR[estado] ?? 'var(--ga-sin)', stroke: 'var(--ga-aro)', strokeWidth: 1.3 }
  if (estado === 'alto') return <path d={`M${x} ${y - 5.2 * k} L${x + 4.8 * k} ${y + 3.4 * k} L${x - 4.8 * k} ${y + 3.4 * k} Z`} style={estilo} />
  if (estado === 'bajo') return <path d={`M${x} ${y + 5.2 * k} L${x + 4.8 * k} ${y - 3.4 * k} L${x - 4.8 * k} ${y - 3.4 * k} Z`} style={estilo} />
  if (estado === 'sin_referencia') return <path d={`M${x} ${y - 4 * k} L${x + 4 * k} ${y} L${x} ${y + 4 * k} L${x - 4 * k} ${y} Z`} style={estilo} />
  return <circle cx={x} cy={y} r={3.5 * k} style={estilo} />
}

export function GraficaElemento({ muestras, elemento, tipo, rangos, fin, etiquetaTipo }: {
  muestras: MuestraVista[]; elemento: Elemento; tipo: string; rangos: Rango[]
  /** Nombre del tipo, cuando el turno trae varios (las gráficas de todos van en una sola cuadrícula). */
  etiquetaTipo?: string
  /** Último DDT del ciclo (plan de la variedad o fin de los rangos): la banda llega hasta aquí. */
  fin: number
}) {
  const { puntos } = serieElemento(muestras, elemento.columna, elemento.codigo, tipo, rangos)
  const finEje = Math.max(fin, ...puntos.map((p) => p.x), 1)
  const tramos = tramosDe(rangos, tipo, elemento.codigo, finEje)
  if (!puntos.length) return null
  const unidad = elemento.unidad ?? ''
  const ordenados = puntos.slice().sort((a, b) => a.x - b.x || a.fecha.localeCompare(b.fecha))
  const ultimo = ordenados.length ? ordenados[ordenados.length - 1] : null
  const conEstado = ordenados.map((p) => ({ ...p, estado: evaluar(p.y, rangoPara(rangos, tipo, elemento.codigo, p.x)).estado }))

  // Escala: X desde DDT 20 (o la primera muestra) → fin del ciclo; Y abarca banda y puntos con aire arriba (para los rótulos) y abajo.
  const ys = [...ordenados.map((p) => p.y), ...tramos.flatMap((t) => [t.min, t.max])]
  let y0 = Math.min(...ys), y1 = Math.max(...ys)
  if (y0 === y1) { const d = Math.abs(y0) * 0.15 || 1; y0 -= d; y1 += d }
  const aire = (y1 - y0) * 0.14
  y0 = y0 >= 0 && y0 - aire < 0 ? 0 : y0 - aire
  y1 += aire
  const x0 = Math.min(20, ...ordenados.map((p) => p.x))
  const cx = (x: number) => r1(IZQ + ((Math.max(x, x0) - x0) / (finEje - x0 || 1)) * W)
  const cy = (y: number) => r1(ARR + (1 - (y - y0) / (y1 - y0)) * H)

  // Banda escalonada: un rectángulo por tramo.
  const banda = tramos.map((t) => ({ x: cx(t.desde), w: Math.max(1, cx(t.hasta) - cx(t.desde)), y: cy(t.max), h: Math.max(1, cy(t.min) - cy(t.max)) }))
  const rangoUlt = ultimo ? rangoPara(rangos, tipo, elemento.codigo, ultimo.x) : null
  const ultTramo = tramos.length ? tramos[tramos.length - 1] : null
  const ref = rangoUlt ?? (ultTramo ? { tipo, elemento: elemento.codigo, ddt_desde: ultTramo.desde, ddt_hasta: ultTramo.hasta, minimo: ultTramo.min, maximo: ultTramo.max } : null)

  // Marcas del eje X: los DDT muestreados que no choquen y el fin.
  const ticks: number[] = []
  for (const x of [...new Set(ordenados.map((p) => p.x))]) if (ticks.every((t) => Math.abs(cx(t) - cx(x)) > 12)) ticks.push(x)
  if (ticks.every((t) => Math.abs(cx(t) - cx(finEje)) > 12)) ticks.push(finEje)

  const pts = conEstado.map((p) => ({ x: cx(p.x), y: cy(p.y) }))
  const ultimoEstado = conEstado.length ? conEstado[conEstado.length - 1].estado : null

  return (
    <figure className="grafica-analisis flex min-w-0 flex-col gap-0.5 rounded-lg border border-slate-200 bg-white px-1.5 pb-1 pt-1.5" data-grafica-elemento={elemento.codigo}>
      <figcaption className="flex flex-col px-0.5 leading-tight">
        <span className="leading-tight text-xs font-semibold text-slate-900">
          {etiquetaTipo && <span className="mr-1 text-[10px] font-semibold uppercase tracking-[0.1em] text-brand-800">{etiquetaTipo}</span>}
          {elemento.nombre}{unidad ? <span className="font-normal text-slate-500"> {unidad}</span> : null}
        </span>
        <span className="flex items-baseline justify-between gap-1 text-[11px] tabular-nums text-slate-600">
          <span className="leading-tight" data-rango-grafica>
            {ref && ref.minimo !== null && ref.maximo !== null
              ? <>Mín <span className="font-semibold text-slate-800">{numAnalisis(ref.minimo)}</span> · Máx <span className="font-semibold text-slate-800">{numAnalisis(ref.maximo)}</span></>
              : ref ? textoRango(ref) : 'Sin referencia'}
          </span>
          {ultimoEstado && PALABRA[ultimoEstado] && (
            <span className={`shrink-0 font-semibold ${ultimoEstado === 'alto' ? 'text-red-700' : 'text-amber-700'}`} data-aviso-ultima>{PALABRA[ultimoEstado]}</span>
          )}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${ANCHO} ${ALTO}`} role="img" aria-label={`${elemento.nombre} por DDT, de ${x0} a ${finEje}`} className="h-auto w-full">
        <line x1={IZQ} x2={ANCHO - DER} y1={ALTO - ABA} y2={ALTO - ABA} style={{ stroke: 'var(--ga-eje)' }} strokeWidth={0.8} />
        {banda.map((b, i) => (
          <g key={i} data-banda>
            <rect x={b.x} y={b.y} width={b.w} height={b.h} style={{ fill: 'var(--ga-banda)' }} />
            <line x1={b.x} x2={b.x + b.w} y1={b.y} y2={b.y} style={{ stroke: 'var(--ga-banda-borde)' }} strokeWidth={0.9} strokeDasharray="3 2" />
            <line x1={b.x} x2={b.x + b.w} y1={b.y + b.h} y2={b.y + b.h} style={{ stroke: 'var(--ga-banda-borde)' }} strokeWidth={0.9} strokeDasharray="3 2" />
          </g>
        ))}
        {ticks.map((t) => (
          <text key={t} x={cx(t)} y={ALTO - 4} textAnchor={t === finEje ? 'end' : 'middle'} fontSize={9}
            style={{ fill: 'var(--ga-texto)' }}>{t}</text>
        ))}
        {pts.length > 1 && <path d={curva(pts)} fill="none" style={{ stroke: 'var(--ga-linea)' }} strokeWidth={2} strokeLinecap="round" />}
        {!pts.length && (
          <text x={IZQ + W / 2} y={ARR + H / 2 + 3} textAnchor="middle" fontSize={10} style={{ fill: 'var(--ga-texto)' }}>Sin muestra</text>
        )}
        {conEstado.map((p, i) => {
          const esUlt = i === conEstado.length - 1
          const x = cx(p.x), y = cy(p.y)
          // La última: valor grande encima (o debajo si no cabe). Las anteriores: valor pequeño a la izquierda del punto.
          const ancla = esUlt ? (x > ANCHO - DER - 22 ? 'end' : x < IZQ + 22 ? 'start' : 'middle') : (x < IZQ + 30 ? 'start' : 'end')
          const tx = esUlt ? (ancla === 'end' ? x + 5 : ancla === 'start' ? x - 5 : x) : (ancla === 'start' ? x + 6 : x - 6)
          const arriba = y - 9 > 11
          const fuera = p.estado === 'alto' || p.estado === 'bajo'
          // Un valor anterior solo se escribe si no choca con sus vecinos (el dato completo está en la tabla y al pasar el ratón).
          const lejos = (j: number) => j < 0 || j >= pts.length || Math.abs(pts[j].x - x) >= 22 || Math.abs(pts[j].y - y) >= 12
          const rotular = esUlt || (lejos(i - 1) && lejos(i + 1))
          return (
            <g key={i} data-ultima={esUlt ? '' : undefined}>
              {esUlt && <circle cx={x} cy={y} r={7.5} fill="none" style={{ stroke: COLOR[p.estado] ?? 'var(--ga-linea)' }} strokeWidth={1.3} strokeOpacity={0.55} />}
              <Marca estado={p.estado} x={x} y={y} grande={esUlt} />
              {rotular && <text x={tx} y={esUlt ? (arriba ? y - 9.5 : y + 18) : y + 3.5} textAnchor={ancla}
                fontSize={esUlt ? 12.5 : 9.5} fontWeight={esUlt ? 700 : 500}
                style={{ fill: fuera ? COLOR[p.estado] : esUlt ? 'var(--ga-valor)' : 'var(--ga-texto)' }}>
                {numAnalisis(p.y)}
              </text>}
              <title>{`${elemento.nombre}: ${numAnalisis(p.y)}${unidad ? ` ${unidad}` : ''} · DDT ${p.x} · ${p.fecha}${esUlt ? ' · última' : ''}`}</title>
            </g>
          )
        })}
      </svg>
    </figure>
  )
}

/** Leyenda de las gráficas, en una línea junto al título de la sección (no ocupa una celda de la cuadrícula). */
export function LeyendaGraficas() {
  const item = 'inline-flex items-center gap-1 whitespace-nowrap'
  return (
    <span className="grafica-analisis flex flex-wrap items-center justify-end gap-x-2.5 gap-y-0.5 text-[11px] font-normal normal-case tracking-normal text-slate-600" data-leyenda-graficas>
      <span className={item}><svg viewBox="0 0 16 10" className="h-2.5 w-4 shrink-0" aria-hidden="true"><rect x="0.5" y="1" width="15" height="8" style={{ fill: 'var(--ga-banda)', stroke: 'var(--ga-banda-borde)' }} strokeDasharray="3 2" /></svg>Rango mín–máx</span>
      <span className={item}><svg viewBox="0 0 10 10" className="h-2.5 w-2.5 shrink-0" aria-hidden="true"><circle cx="5" cy="5" r="4" style={{ fill: 'var(--ga-dentro)' }} /></svg>Cumple</span>
      <span className={item}><svg viewBox="0 0 10 10" className="h-2.5 w-2.5 shrink-0" aria-hidden="true"><path d="M5 0.5 L9.5 9 L0.5 9 Z" style={{ fill: 'var(--ga-alto)' }} /></svg>Alto</span>
      <span className={item}><svg viewBox="0 0 10 10" className="h-2.5 w-2.5 shrink-0" aria-hidden="true"><path d="M5 9.5 L9.5 1 L0.5 1 Z" style={{ fill: 'var(--ga-bajo)' }} /></svg>Bajo</span>
      <span className={item}><svg viewBox="0 0 12 12" className="h-3 w-3 shrink-0" aria-hidden="true"><circle cx="6" cy="6" r="5" fill="none" style={{ stroke: 'var(--ga-linea)' }} strokeWidth="1.3" /><circle cx="6" cy="6" r="2.5" style={{ fill: 'var(--ga-linea)' }} /></svg>Última (valor grande)</span>
    </span>
  )
}
