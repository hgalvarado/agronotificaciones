'use client'

/**
 * Seguimiento («Ver») en MATRIZ (sql/172; pedido 2026-11-30: la lista por semana «confunde»).
 * Todos los turnos de la temporada activa que la persona ve, agrupados Ciclo → Zona (plegables, con «hechos/total»).
 * Una fila por turno: Turno (fija a la izquierda) · Siembra · Lote(s) · Variedad · DDT actual · una columna por DDT plan.
 * Celda: ✓ hecho (tocar = resultado), ⚠ pendiente (tocar = Muestras lleno, con «Registrar»), ● toca esta semana,
 * · aún no, vacía = ese DDT no está en el plan de la variedad. Una sola consulta por tipo; la zona se filtra aquí.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Alerta, Boton, EstadoVacio, ListaEsqueleto } from '@/components/ui/Primitivos'
import { InsigniaSobria } from '@/components/ui/Banda'
import { Acordeon } from '@/components/ui/Acordeon'
import { Modal } from '@/components/ui/Modal'
import { SelectorMultiple } from '@/components/ui/SelectorMultiple'
import { useMemoria } from '@/lib/memoria/useMemoria'
import { hoyIso } from '@/lib/fechas/zona'
import {
  agruparMatriz, columnaCercana, columnasDdt, evaluar, rangoPara, type CeldaMatriz, type EstadoCelda,
} from '@/lib/agrometricas/analisisPuro'
import { leerSeguimiento, mensajeError, type ConfigAnalisis, type FilaSeguimiento, type Seguimiento as Datos } from '@/lib/agrometricas/analisis'
import { SemaforoValor } from './Semaforo'
import type { Prefill } from './FormMuestra'

const fechaLarga = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : '—')
const fechaCorta = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—')
const num = (v: number | null | undefined) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('es-HN', { maximumFractionDigits: 3 }))

const CELDA: Record<EstadoCelda, { icono: string; texto: string; clase: string }> = {
  hecho: { icono: '✓', texto: 'Hecho', clase: 'text-emerald-700' },
  pendiente: { icono: '⚠', texto: 'Pendiente', clase: 'text-red-600' },
  toca: { icono: '●', texto: 'Toca esta semana', clase: 'text-amber-700' },
  futuro: { icono: '·', texto: 'Aún no', clase: 'text-slate-400' },
}

interface Prefs { tipo: string | null; zonas: string[]; soloPendientes: boolean; cerrados: string[] }
const PREFS: Prefs = { tipo: null, zonas: [], soloPendientes: false, cerrados: [] }
interface Detalle { fila: FilaSeguimiento; celda: CeldaMatriz }

export function Seguimiento({ config, puedeRegistrar, onAbrir }: {
  config: ConfigAnalisis; puedeRegistrar: boolean; onAbrir: (p: Prefill) => void
}) {
  const [guardadas, setPrefs] = useMemoria<Prefs>('agrometricas:analisis:seguimiento-matriz', PREFS)
  const pr: Prefs = { ...PREFS, ...guardadas }
  const [datos, setDatos] = useState<Datos | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const [intento, setIntento] = useState(0)
  const [detalle, setDetalle] = useState<Detalle | null>(null)
  const lectura = useRef(0)
  const tiposActivos = config.tipos.filter((t) => t.activo).sort((a, b) => a.orden - b.orden)
  const tipoPedido = pr.tipo && tiposActivos.some((t) => t.codigo === pr.tipo) ? pr.tipo : null

  useEffect(() => {
    const mia = ++lectura.current
    const t = setTimeout(async () => {   // bucle-ok: una lectura por cambio de tipo o «Reintentar»; sin reintento automático
      setCargando(true); setError(null)
      try {
        const r = await leerSeguimiento(tipoPedido)
        if (mia === lectura.current) setDatos({ ...r, filas: r.filas ?? [], tipos: r.tipos ?? [] })
      } catch (e) {
        if (mia === lectura.current) setError(mensajeError(e))
      } finally {
        if (mia === lectura.current) setCargando(false)
      }
    }, 0)
    return () => clearTimeout(t)
  }, [tipoPedido, intento])

  const filas = useMemo(() => datos?.filas ?? [], [datos])
  const hoy = datos?.hoy ?? hoyIso()
  const tipoActual = datos?.tipo ?? tipoPedido
  const tipoNombre = datos?.tipo_nombre ?? tiposActivos.find((t) => t.codigo === tipoActual)?.nombre ?? ''
  const opcionesZona = useMemo(() => [...new Map(filas.filter((x) => x.zona_id).map((x) => [x.zona_id as string, x.zona ?? 'Sin zona'])).entries()]
    .sort((a, b) => a[1].localeCompare(b[1])).map(([valor, etiqueta]) => ({ valor, etiqueta })), [filas])
  const visibles = useMemo(() => filas.filter((x) => !pr.zonas.length || (x.zona_id !== null && pr.zonas.includes(x.zona_id))),
    [filas, pr.zonas])
  const columnas = useMemo(() => columnasDdt(visibles), [visibles])
  const grupos = useMemo(() => agruparMatriz(visibles, pr.soloPendientes), [visibles, pr.soloPendientes])

  const alternar = (clave: string) => setPrefs({ ...pr, cerrados: pr.cerrados.includes(clave) ? pr.cerrados.filter((c) => c !== clave) : [...pr.cerrados, clave] })
  const abierto = (clave: string) => !pr.cerrados.includes(clave)

  const tocar = (fila: FilaSeguimiento, c: CeldaMatriz) => {
    if (c.estado === 'hecho') { setDetalle({ fila, celda: c }); return }
    if ((c.estado === 'pendiente' || c.estado === 'toca') && puedeRegistrar && fila.puede_registrar && tipoActual) {
      const fecha = c.fecha_plan && c.fecha_plan < hoy ? c.fecha_plan : hoy
      onAbrir({ turnoId: fila.turno_ciclo_id, tipo: tipoActual, fecha })
    }
  }

  const celda = (fila: FilaSeguimiento, ddt: number, cercana: boolean) => {
    const c = fila.celdas.find((x) => Number(x.ddt) === ddt)
    const marco = cercana ? 'bg-brand-50' : ''
    if (!c) return <td key={ddt} className={`border-l border-slate-100 ${marco}`} data-celda="fuera" aria-label="No está en el plan" />
    const e = CELDA[c.estado]
    const ayuda = c.estado === 'hecho'
      ? `Hecho · ${fechaLarga(c.fecha_muestra)} (DDT ${c.ddt_muestra ?? '—'})`
      : `${e.texto} · fecha plan ${fechaLarga(c.fecha_plan)}`
    const accion = c.estado === 'hecho' || ((c.estado === 'pendiente' || c.estado === 'toca') && puedeRegistrar && fila.puede_registrar)
    const dibujo = <span aria-hidden="true" className={`text-base leading-none ${e.clase}`}>{e.icono}</span>
    return (
      <td key={ddt} className={`border-l border-slate-100 p-0 text-center ${marco}`} data-celda={c.estado} data-ddt={ddt}>
        {accion ? (
          <button type="button" title={ayuda} aria-label={`DDT ${ddt}: ${ayuda}`} onClick={() => tocar(fila, c)}
            className="flex h-11 w-full min-w-11 items-center justify-center hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-brand-600">
            {dibujo}
          </button>
        ) : (
          <span title={ayuda} aria-label={`DDT ${ddt}: ${ayuda}`} className="flex h-11 min-w-11 items-center justify-center">{dibujo}</span>
        )}
      </td>
    )
  }

  const tabla = (lista: FilaSeguimiento[]) => (
    <div className="-mx-3.5 overflow-x-auto" data-matriz>
      <table className="w-full border-collapse text-[13px]">
        <thead className="text-xs text-slate-500">
          <tr className="border-b border-slate-200">
            <th scope="col" className="sticky left-0 z-10 bg-white px-2 py-1.5 text-left font-medium">Turno</th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium whitespace-nowrap">Siembra</th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">Lote(s)</th>
            <th scope="col" className="px-2 py-1.5 text-left font-medium">Variedad</th>
            <th scope="col" className="px-2 py-1.5 text-right font-medium whitespace-nowrap">DDT hoy</th>
            {columnas.map((d) => <th key={d} scope="col" className="min-w-11 border-l border-slate-100 px-1 py-1.5 text-center font-medium">{d}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {lista.map((f) => {
            const cercana = columnaCercana(f.celdas.map((c) => Number(c.ddt)), f.ddt_actual)
            return (
              <tr key={f.turno_ciclo_id} data-fila-turno={f.turno}>
                <th scope="row" className="sticky left-0 z-10 bg-white px-2 py-1 text-left font-medium whitespace-nowrap text-slate-900">{f.turno}</th>
                <td className="px-2 py-1 whitespace-nowrap text-slate-700">{fechaLarga(f.fecha_siembra)}</td>
                <td className="max-w-40 truncate px-2 py-1 font-medium text-slate-800" title={f.lotes.join(', ')}>{f.lotes.length ? f.lotes.join(', ') : '—'}</td>
                <td className="max-w-32 truncate px-2 py-1 text-slate-700" title={f.variedad ?? ''}>{f.variedad ?? '—'}</td>
                <td className="px-2 py-1 text-right font-semibold text-slate-900">{f.ddt_actual ?? '—'}</td>
                {columnas.map((d) => celda(f, d, d === cercana))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )

  const contador = (g: { hechos: number; total: number; pendientes: number }) => (
    <span className="flex flex-wrap items-center gap-1">
      <InsigniaSobria tono="verde"><span aria-hidden="true">✓</span>{g.hechos}/{g.total}</InsigniaSobria>
      {g.pendientes > 0 && <InsigniaSobria tono="rojo"><span aria-hidden="true">⚠</span>{g.pendientes}</InsigniaSobria>}
    </span>
  )

  return (
    <div className="flex flex-col gap-3" data-seguimiento>
      {tiposActivos.length > 1 && (
        <div role="tablist" aria-label="Tipo de muestra" className="flex gap-1 self-start rounded-xl bg-slate-100 p-1" data-tipos>
          {tiposActivos.map((t) => (
            <button key={t.codigo} type="button" role="tab" aria-selected={tipoActual === t.codigo} data-tipo-seg={t.codigo}
              onClick={() => setPrefs({ ...pr, tipo: t.codigo })}
              className={`min-h-11 rounded-lg px-4 text-sm font-semibold transition-colors ${tipoActual === t.codigo ? 'bg-white text-brand-800 shadow-sm' : 'text-slate-600'}`}>
              {t.nombre}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <SelectorMultiple etiqueta="Zona" opciones={opcionesZona} valores={pr.zonas} onCambiar={(v) => setPrefs({ ...pr, zonas: v })} />
        <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" className="h-5 w-5" checked={pr.soloPendientes} data-solo-pendientes
            onChange={(e) => setPrefs({ ...pr, soloPendientes: e.target.checked })} />
          Solo con pendientes
        </label>
      </div>

      <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-600" data-leyenda>
        {(['hecho', 'pendiente', 'toca', 'futuro'] as EstadoCelda[]).map((k) => (
          <span key={k} className="inline-flex items-center gap-1"><span aria-hidden="true" className={`text-sm ${CELDA[k].clase}`}>{CELDA[k].icono}</span>{CELDA[k].texto}</span>
        ))}
        <span>Vacía = no está en el plan</span>
      </p>

      {error && (
        <div className="flex flex-col gap-2">
          <Alerta tono="rojo">{error}</Alerta>
          <Boton type="button" variante="secundario" className="self-start" onClick={() => setIntento((n) => n + 1)}>Reintentar</Boton>
        </div>
      )}
      {!error && cargando && <ListaEsqueleto filas={4} />}
      {!error && !cargando && !grupos.length && (
        <EstadoVacio titulo={pr.soloPendientes ? 'Sin pendientes' : 'Sin turnos'}
          descripcion={pr.soloPendientes ? `Ningún turno tiene ${tipoNombre || 'muestras'} pendientes.` : 'No hay turnos activos en tus zonas para esta temporada.'} />
      )}

      {!error && !cargando && grupos.map((g) => {
        const claveC = `c:${g.ciclo}`
        return (
          <div key={claveC} data-grupo-ciclo={g.ciclo}>
            <Acordeon titulo={g.ciclo} resumen={contador(g)} abierto={abierto(claveC)} onAlternar={() => alternar(claveC)}>
              <div className="flex flex-col gap-2">
                {g.zonas.map((z) => {
                  const claveZ = `${claveC}|z:${z.zona}`
                  return (
                    <div key={claveZ} data-grupo-zona={z.zona}>
                      <Acordeon titulo={z.zona} descripcion={`${z.filas.length} ${z.filas.length === 1 ? 'turno' : 'turnos'}`}
                        resumen={contador(z)} abierto={abierto(claveZ)} onAlternar={() => alternar(claveZ)}>
                        {tabla(z.filas)}
                      </Acordeon>
                    </div>
                  )
                })}
              </div>
            </Acordeon>
          </div>
        )
      })}

      <Modal abierto={detalle !== null} onCerrar={() => setDetalle(null)}
        titulo={detalle ? `${detalle.fila.turno} · ${tipoNombre} · DDT ${detalle.celda.ddt}` : ''}>
        {detalle && <DetalleHecho detalle={detalle} config={config} tipo={tipoActual ?? ''} />}
      </Modal>
    </div>
  )
}

function DetalleHecho({ detalle, config, tipo }: { detalle: Detalle; config: ConfigAnalisis; tipo: string }) {
  const { fila, celda: c } = detalle
  const valores = c.valores ?? {}
  const elementos = config.elementos.slice().sort((a, b) => a.orden - b.orden).filter((e) => valores[e.columna] !== undefined)
  return (
    <div className="flex flex-col gap-3" data-detalle-hecho={c.muestra_id ?? ''}>
      <p className="text-sm text-slate-700">
        Tomada el <span className="font-semibold text-slate-900">{fechaLarga(c.fecha_muestra)}</span> (DDT {c.ddt_muestra ?? '—'}) ·
        plan {fechaCorta(c.fecha_plan)} · {fila.zona ?? 'Sin zona'}
      </p>
      {elementos.length ? (
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-slate-500">
            <tr><th className="py-1 font-medium">Elemento</th><th className="py-1 text-right font-medium">Resultado</th><th className="py-1 pl-2 font-medium">Desviación</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {elementos.map((e) => {
              const v = Number(valores[e.columna])
              const ev = evaluar(v, rangoPara(config.rangos, tipo, e.codigo, c.ddt_muestra))
              return (
                <tr key={e.codigo}>
                  <td className="py-1.5 font-medium text-slate-800">{e.nombre}</td>
                  <td className="py-1.5 text-right font-semibold text-slate-900">{num(v)}</td>
                  <td className="py-1.5 pl-2"><SemaforoValor evaluacion={ev} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      ) : <p className="text-sm text-slate-500">Sin valores.</p>}
      <p className="text-xs text-slate-500">El análisis completo está en «Resultados».</p>
    </div>
  )
}
