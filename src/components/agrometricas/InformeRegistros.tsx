/**
 * Informe para imprimir de «Registros de parámetros» (carta horizontal). Sin estado ni efectos: lo dibuja el servidor y el
 * navegador lo imprime o lo guarda como PDF. Colores en estilo en línea: la hoja se ve igual en tema claro u oscuro y en papel.
 * Por turno: gráficas por fecha (una por parámetro, sin dos ejes) y la tabla del día a día. Diseño:
 * docs/superpowers/specs/2026-11-29-registros-parametros-horas-pdf-design.md
 */

import type { CSSProperties, ReactNode } from 'react'
import { CORP } from '@/lib/formato/reporte'
import { GRUPOS, horaHonduras, nombreZona, type GrupoParametro, type Registro } from '@/lib/agrometricas/registrosPura'
import {
  escalaFecha, estadistica, etiquetaDiaCorta, fmt, num, porTurno, seriesPorFecha, type FiltrosInforme, type SerieFecha,
} from '@/lib/agrometricas/informeRegistros'
import { unaPorTurnoYDia } from '@/lib/agrometricas/subturnos'

/** Paleta de series (orden fijo; validada: daltonismo y contraste sobre blanco). La 24 cm va además punteada. */
const SERIES = ['#2E7D32', '#7C4DCC', '#E8621A', '#1E6FB8']
const TINTA = '#0F172A'
const GRIS = '#475569'
const TENUE = '#94A3B8'
const REJILLA = '#E2E8F0'
const ALERTA = '#C2410C'
const EXACTO: CSSProperties = { WebkitPrintColorAdjust: 'exact', printColorAdjust: 'exact' }
const punteada = (campo: string) => campo.includes('_24_')

/** Columnas de la tabla por turno: [encabezado corto, campo, decimales]. */
const COLUMNAS: [string, string, number][] = [
  ['T12 AM', 'tensiometro_12_am', 1], ['T24 AM', 'tensiometro_24_am', 1], ['T12 PM', 'tensiometro_12_pm', 1], ['T24 PM', 'tensiometro_24_pm', 1],
  ['CE agua', 'ce_agua', 2], ['CE got.', 'ce_gotero', 2], ['CE ext.', 'ce_extractor', 2],
  ['pH agua', 'ph_agua', 2], ['pH got.', 'ph_gotero', 2], ['pH ext.', 'ph_extractor', 2],
  ['Cl cinta', 'cloro_cinta', 2], ['Cl cinta F', 'ppm_cloro_campo', 2], ['Cl cabezal', 'ppm_cloro_cabezal', 2],
]
const COLUMNAS_RIEGO: [string, string, number][] = [['H riego', 'horas_riego', 1], ['H fert.', 'horas_fertilizacion', 1], ['% fert.', 'pct_fertilizacion', 1]]

export function InformeRegistros({ registros, filtros, total, generado, zonas }: {
  registros: Registro[]
  filtros: FiltrosInforme
  /** Total que dijo la base (si es mayor que lo traído, se avisa). */
  total: number
  /** «29/11/2026 14:05» (hora de Honduras). */
  generado: string
  /** Nombre de cada zona elegida, para el encabezado. */
  zonas: string[]
}) {
  const turnos = porTurno(registros)
  const fechas = registros.map((r) => r.fecha).sort()
  const rango = filtros.desde || filtros.hasta
    ? `Del ${filtros.desde ? dmy(filtros.desde) : 'inicio'} al ${filtros.hasta ? dmy(filtros.hasta) : 'último registro'}`
    : fechas.length ? `Del ${dmy(fechas[0])} al ${dmy(fechas[fechas.length - 1])}` : 'Sin registros'
  const lineas = [
    filtros.temporada.length ? `Temporada ${filtros.temporada.join(', ')}` : '',
    zonas.length ? zonas.join(', ') : '',
    filtros.turno.length ? `Turno ${filtros.turno.join(', ')}` : '',
    filtros.lotes.length ? `Lote ${filtros.lotes.join(', ')}` : '',
    filtros.texto ? `Buscar «${filtros.texto}»` : '',
  ].filter(Boolean)
  const dias = new Set(registros.map((r) => r.fecha)).size
  const fuera = registros.filter((r) => (r.fuera_rango ?? []).length > 0).length
  const delTurno = unaPorTurnoYDia(registros)   // horas y % son del turno: no se cuentan una vez por subturno
  const hRiego = estadistica(delTurno, 'horas_riego')
  const pctF = estadistica(delTurno, 'pct_fertilizacion')

  return (
    <article className="hoja-informe mx-auto flex max-w-[1100px] flex-col gap-4 rounded-xl p-4 sm:p-6 print:max-w-none print:rounded-none print:p-0"
      style={{ background: '#fff', color: TINTA, ...EXACTO }} data-informe>{/* ui-ok: hoja de papel, igual en claro y oscuro */}
      <header className="break-inside-avoid overflow-hidden rounded-lg border print:rounded-none" style={{ borderColor: REJILLA }}>
        <div className="h-1.5" style={{ background: CORP.verde, ...EXACTO }} />
        <div className="flex flex-wrap items-end justify-between gap-2 px-4 py-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.2em]" style={{ color: GRIS }}>Agropecuaria Montelíbano S.A. · AgroMétricas</p>
            <h1 className="text-xl font-black" style={{ color: CORP.verde }}>Registros de parámetros</h1>
            <p className="text-sm font-semibold">{rango}</p>
            {lineas.length > 0 && <p className="text-xs" style={{ color: GRIS }}>{lineas.join(' · ')}</p>}
          </div>
          <p className="text-xs" style={{ color: GRIS }}>Generado {generado}</p>
        </div>
      </header>

      {total > registros.length && (
        <p className="rounded-lg border px-3 py-2 text-sm font-semibold" style={{ borderColor: ALERTA, color: ALERTA }} data-informe-incompleto>
          Salen {registros.length} de {total} registros. Elige menos turnos o un rango de fechas más corto.
        </p>
      )}

      <section className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6 print:grid-cols-6" data-informe-kpis>
        <Kpi etiqueta="Registros" valor={String(registros.length)} />
        <Kpi etiqueta="Turnos" valor={String(turnos.length)} />
        <Kpi etiqueta="Días" valor={String(dias)} />
        <Kpi etiqueta="Fuera de rango" valor={String(fuera)} alerta={fuera > 0} />
        <Kpi etiqueta="Horas de riego" valor={hRiego.suma === null ? '—' : `${fmt(hRiego.suma, 1)} h`} nota={hRiego.prom === null ? '' : `${fmt(hRiego.prom, 1)} h por día`} />
        <Kpi etiqueta="% fertilización" valor={pctF.prom === null ? '—' : `${fmt(pctF.prom, 1)} %`} nota="promedio" />
      </section>

      {turnos.length > 1 && <ResumenTurnos turnos={turnos} />}

      {turnos.map((t, i) => <SeccionTurno key={t.turno} turno={t.turno} filas={t.filas} nueva={i > 0 || turnos.length > 1} />)}

      {!turnos.length && <p className="py-10 text-center text-sm" style={{ color: GRIS }}>No hay registros con estos filtros.</p>}

      <p className="text-[10px]" style={{ color: TENUE }}>
        Cl cinta = cloro en cinta (Parámetros) · Cl cinta F = cloro en cinta (Fertirriego › Horas) · Valor en naranja = fuera de rango al guardar.
        Horas, cloro, % e inicio/fin salen de Fertirriego del mismo turno y día.
      </p>
    </article>
  )
}

function Kpi({ etiqueta, valor, nota, alerta }: { etiqueta: string; valor: string; nota?: string; alerta?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-lg border px-3 py-2" style={{ borderColor: REJILLA, borderTop: `3px solid ${alerta ? ALERTA : CORP.verde}`, ...EXACTO }}>
      <span className="text-[10px] font-bold uppercase tracking-wide" style={{ color: GRIS }}>{etiqueta}</span>
      <span className="text-lg font-bold tabular-nums" style={{ color: alerta ? ALERTA : TINTA }}>{valor}</span>
      {nota && <span className="text-[10px]" style={{ color: GRIS }}>{nota}</span>}
    </div>
  )
}

/** Una fila por turno con los promedios (horas: total). */
function ResumenTurnos({ turnos }: { turnos: { turno: string; filas: Registro[] }[] }) {
  const cols: [string, string, 'prom' | 'suma', number][] = [
    ['CE gotero', 'ce_gotero', 'prom', 2], ['pH gotero', 'ph_gotero', 'prom', 2], ['Cl cinta', 'cloro_cinta', 'prom', 2],
    ['Cl cabezal', 'ppm_cloro_cabezal', 'prom', 2], ['H riego (total)', 'horas_riego', 'suma', 1], ['H fert. (total)', 'horas_fertilizacion', 'suma', 1],
    ['% fert.', 'pct_fertilizacion', 'prom', 1],
  ]
  return (
    <section className="flex flex-col gap-2" data-informe-resumen>
      <Titulo>Resumen por turno (promedios)</Titulo>
      <div className="overflow-x-auto print:overflow-visible">
        <table className="w-full min-w-[720px] border-collapse text-xs print:min-w-0">
          <Cabecera columnas={['Turno', 'Lotes', 'Estación', 'Días', ...cols.map((c) => c[0])]} />
          <tbody>
            {turnos.map((t) => {
              const r0 = t.filas[0]
              return (
                <tr key={t.turno} className="border-b" style={{ borderColor: REJILLA }}>
                  <Td fuerte>{t.turno}</Td>
                  <Td>{lotesDe(r0)}</Td>
                  <Td>{r0?.estacion ?? ''}</Td>
                  <Td num>{new Set(t.filas.map((f) => f.fecha)).size}</Td>
                  {cols.map(([, campo, tipo, dec]) => {
                    const e = estadistica(t.filas, campo)
                    return <Td key={campo} num>{fmt(tipo === 'suma' ? e.suma : e.prom, dec)}</Td>
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function SeccionTurno({ turno, filas, nueva }: { turno: string; filas: Registro[]; nueva: boolean }) {
  const r0 = filas[0]
  const graficas = GRUPOS.map((g) => ({ g, series: seriesPorFecha(filas, g.campos) })).filter((x) => x.series.length)
  return (
    <section className={`flex flex-col gap-3 ${nueva ? 'print:break-before-page' : ''}`} data-informe-turno={turno}>
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b pb-1" style={{ borderColor: CORP.verde }}>
        <h2 className="text-base font-black" style={{ color: CORP.verde }}>{turno}</h2>
        <p className="text-xs" style={{ color: GRIS }}>
          {[lotesDe(r0) && `Lotes ${lotesDe(r0)}`, r0?.estacion, nombreZona(r0?.zona), r0?.temporada, r0?.ciclo].filter(Boolean).join(' · ')}
        </p>
      </div>
      {graficas.length > 0 && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-3">
          {graficas.map(({ g, series }) => <GraficaFecha key={g.clave} grupo={g} series={series} turno={turno} />)}
        </div>
      )}
      <TablaTurno filas={filas} />
    </section>
  )
}

/** Gráfica de líneas por fecha en SVG: una escala, rejilla tenue, leyenda arriba si hay 2 o más series. */
function GraficaFecha({ grupo, series, turno }: { grupo: GrupoParametro; series: SerieFecha[]; turno: string }) {
  const caja = { ancho: 300, alto: 130, izq: 30, der: 8, arr: 8, aba: 18 }
  const e = escalaFecha(series, caja)
  if (!e) return null
  const color = (campo: string) => SERIES[Math.max(0, grupo.campos.findIndex((c) => c.clave === campo)) % SERIES.length]
  return (
    <figure className="break-inside-avoid rounded-lg border p-2" style={{ borderColor: REJILLA }} data-informe-grafica={grupo.clave}>
      <figcaption className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5">
        <span className="text-xs font-bold">{grupo.etiqueta}{grupo.unidad ? ` (${grupo.unidad})` : ''}</span>
        {series.length > 1 && (
          <span className="flex flex-wrap gap-x-2.5 text-[10px]" style={{ color: GRIS }}>
            {series.map((s) => (
              <span key={s.campo} className="inline-flex items-center gap-1">
                <svg width="14" height="6" aria-hidden style={EXACTO}>
                  <line x1="0" y1="3" x2="14" y2="3" stroke={color(s.campo)} strokeWidth="2" strokeDasharray={punteada(s.campo) ? '3 2' : undefined} />
                </svg>
                {s.etiqueta}
              </span>
            ))}
          </span>
        )}
      </figcaption>
      <svg viewBox={`0 0 ${caja.ancho} ${caja.alto}`} className="mt-1 h-auto w-full" role="img" style={EXACTO}
        aria-label={`${grupo.etiqueta} por fecha, turno ${turno}`}>
        {e.ticksY.map((t, i) => (
          <g key={i}>
            <line x1={caja.izq} x2={caja.ancho - caja.der} y1={e.cy(t)} y2={e.cy(t)} stroke={REJILLA} strokeWidth={0.6} />
            <text x={caja.izq - 3} y={e.cy(t) + 2.5} textAnchor="end" fontSize={7} fill={GRIS}>{fmt(t, grupo.decimales > 1 ? 2 : 1)}</text>
          </g>
        ))}
        {e.ticksX.map((t, i, a) => (
          <text key={t} x={e.cx(t)} y={caja.alto - 5} fontSize={7} fill={GRIS}
            textAnchor={a.length > 1 && i === 0 ? 'start' : i === a.length - 1 && a.length > 1 ? 'end' : 'middle'}>{etiquetaDiaCorta(t)}</text>
        ))}
        {series.map((s) => {
          const c = color(s.campo)
          return (
            <g key={s.campo}>
              {s.puntos.length > 1 && (
                <path d={s.puntos.map((p, i) => `${i ? 'L' : 'M'}${e.cx(p.x)} ${e.cy(p.y)}`).join(' ')} fill="none" stroke={c} strokeWidth={1.6}
                  strokeLinejoin="round" strokeLinecap="round" strokeDasharray={punteada(s.campo) ? '4 3' : undefined} />
              )}
              {s.puntos.map((p, i) => (
                <circle key={i} cx={e.cx(p.x)} cy={e.cy(p.y)} r={p.fuera ? 3 : s.puntos.length > 40 ? 1.4 : 2.2}
                  fill={p.fuera ? ALERTA : c} stroke="#fff" strokeWidth={p.fuera ? 0.8 : 0.5}>
                  <title>{`${s.etiqueta}: ${p.y} · ${p.fecha}${p.fuera ? ' · fuera de rango' : ''}`}</title>
                </circle>
              ))}
            </g>
          )
        })}
      </svg>
    </figure>
  )
}

/** El día a día del turno; el valor fuera de rango va en naranja y negrita. */
function TablaTurno({ filas }: { filas: Registro[] }) {
  const usadas = [...COLUMNAS, ...COLUMNAS_RIEGO].filter(([, campo]) => filas.some((f) => num(f, campo) !== null))
  const param = usadas.filter((c) => !COLUMNAS_RIEGO.includes(c))
  const riego = usadas.filter((c) => COLUMNAS_RIEGO.includes(c))
  const conHoras = filas.some((f) => horaHonduras(f.hora_inicio) || horaHonduras(f.hora_fin))
  return (
    <div className="overflow-x-auto print:overflow-visible">
      <table className="w-full min-w-[760px] border-collapse text-[11px] print:min-w-0 print:text-[8pt]" data-informe-tabla>
        <Cabecera columnas={['Fecha', 'DDT', ...param.map((c) => c[0]), ...(conHoras ? ['Inicio', 'Fin'] : []), ...riego.map((c) => c[0])]} />
        <tbody>
          {filas.map((f) => (
            <tr key={f.id} className="border-b" style={{ borderColor: REJILLA }}>
              <Td fuerte>{dmy(f.fecha)}</Td>
              <Td num>{f.ddt ?? ''}</Td>
              {param.map(([, campo, dec]) => (
                <Td key={campo} num alerta={(f.fuera_rango ?? []).includes(campo)}>{num(f, campo) === null ? '' : fmt(num(f, campo), dec)}</Td>
              ))}
              {conHoras && <><Td num>{horaHonduras(f.hora_inicio)}</Td><Td num>{horaHonduras(f.hora_fin)}</Td></>}
              {riego.map(([, campo, dec]) => (
                <Td key={campo} num>{num(f, campo) === null ? '' : fmt(num(f, campo), dec)}</Td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Titulo({ children }: { children: ReactNode }) {
  return <h2 className="text-xs font-bold uppercase tracking-wide" style={{ color: CORP.verde }}>{children}</h2>
}

function Cabecera({ columnas }: { columnas: string[] }) {
  return (
    <thead className="table-header-group">
      <tr style={{ background: CORP.verde, color: '#fff', ...EXACTO }}>{/* ui-ok: cabecera corporativa del papel */}
        {columnas.map((c, i) => <th key={`${c}${i}`} className="px-1.5 py-1 text-left text-[10px] font-semibold uppercase tracking-wide">{c}</th>)}
      </tr>
    </thead>
  )
}

function Td({ children, num: esNum, fuerte, alerta }: { children: ReactNode; num?: boolean; fuerte?: boolean; alerta?: boolean }) {
  return (
    <td className={`px-1.5 py-0.5 ${esNum ? 'text-right tabular-nums' : ''} ${fuerte || alerta ? 'font-bold' : ''}`}
      style={{ color: alerta ? ALERTA : TINTA }}>
      {children}
    </td>
  )
}

const lotesDe = (r: Registro | undefined) => (r?.lotes ?? []).map((l) => l.lote).join(', ')
const dmy = (f: string) => (/^(\d{4})-(\d{2})-(\d{2})/.test(f) ? `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}` : f)
