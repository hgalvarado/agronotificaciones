'use client'

/**
 * Lo registrado (más reciente primero): filas compactas con banda de color según el peor resultado; tocar abre el
 * detalle con los valores, la referencia y la observación. Editar / Eliminar solo si la base dice `puede_editar`.
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { Alerta, AreaTexto, Boton, Campo, EstadoVacio, ListaEsqueleto } from '@/components/ui/Primitivos'
import { Modal } from '@/components/ui/Modal'
import { BandaLateral } from '@/components/ui/Banda'
import { renderizar } from '@/lib/manual/markdown'
import { ELEMENTOS, evaluar, rangoPara, textoRango } from '@/lib/agrometricas/analisisPuro'
import { eliminarMuestra, listarMuestras, mensajeError, type ConfigAnalisis, type Muestra } from '@/lib/agrometricas/analisis'
import { SemaforoValor, claseBanda } from './Semaforo'

const POR_PAGINA = 30
const MOTIVO_MINIMO = 10
const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const num = (v: number | null) => (v === null ? '—' : String(Number(v)).replace('.', ','))

export function estadosDe(m: Muestra, config: ConfigAnalisis) {
  return ELEMENTOS.map((e) => {
    const rango = rangoPara(config.rangos, m.tipo, e.codigo, m.ddt)
    return { ...e, valor: m[e.columna], rango, ev: evaluar(m[e.columna], rango) }
  })
}

export function ListaMuestras({ config, recarga, onEditar, onAviso }: {
  config: ConfigAnalisis
  /** Cambia para volver a pedir (después de guardar). */
  recarga: number
  onEditar: (m: Muestra) => void
  onAviso: (texto: string) => void
}) {
  const [filas, setFilas] = useState<Muestra[]>([])
  const [total, setTotal] = useState(0)
  const [pagina, setPagina] = useState(0)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [abierta, setAbierta] = useState<Muestra | null>(null)
  const [eliminando, setEliminando] = useState<Muestra | null>(null)
  const lectura = useRef(0)

  const cargar = useCallback(async (pag: number) => {
    const mia = ++lectura.current
    setCargando(true); setError(null)
    try {
      const r = await listarMuestras({ limite: POR_PAGINA, pagina: pag, orden: 'desc' })
      if (mia !== lectura.current) return
      setFilas((prev) => (pag === 0 ? r.filas : [...prev, ...r.filas.filter((f) => !prev.some((p) => p.id === f.id))]))
      setTotal(r.total); setPagina(pag)
    } catch (e) {
      if (mia === lectura.current) setError(mensajeError(e))
    } finally {
      if (mia === lectura.current) setCargando(false)
    }
  }, [])

  useEffect(() => {
    const t = setTimeout(() => { cargar(0) }, 0)
    return () => clearTimeout(t)
  }, [recarga, cargar])

  return (
    <section className="flex flex-col gap-2" data-lista-muestras>
      <h2 className="text-sm font-semibold text-slate-700">Lo registrado <span className="font-normal text-slate-500">({total})</span></h2>
      {error && (
        <div className="flex flex-col gap-2">
          <Alerta tono="rojo">{error}</Alerta>
          <Boton type="button" variante="secundario" className="self-start" onClick={() => cargar(0)}>Reintentar</Boton>
        </div>
      )}
      {!error && cargando && !filas.length && <ListaEsqueleto filas={3} />}
      {!error && !cargando && !filas.length && <EstadoVacio titulo="Sin muestras" descripcion="Aún no hay análisis registrados en tus zonas." />}
      {filas.length > 0 && (
        <ul className="flex flex-col divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-white">
          {filas.map((m) => {
            const est = estadosDe(m, config)
            const fuera = est.filter((x) => x.ev.estado === 'alto' || x.ev.estado === 'bajo')
            return (
              <li key={m.id}>
                <button type="button" onClick={() => setAbierta(m)} data-muestra={m.id}
                  className="relative flex min-h-14 w-full items-center gap-3 py-2 pl-4 pr-3 text-left hover:bg-slate-50">
                  <BandaLateral absoluta clase={claseBanda(est.map((x) => x.ev.estado))} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-medium text-slate-900">{m.turno} · {m.tipo_nombre}</span>
                    <span className="block truncate text-[13px] text-slate-600">DDT {m.ddt ?? '—'} · {fechaCorta(m.fecha)} · {m.zona ?? 'Sin zona'}</span>
                  </span>
                  <span className="shrink-0 text-right text-xs text-slate-600">
                    {fuera.length ? `${fuera.length} fuera` : 'En rango'}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {filas.length < total && (
        <Boton type="button" variante="secundario" disabled={cargando} onClick={() => cargar(pagina + 1)} data-ver-mas>
          {cargando ? 'Cargando…' : `Ver más (${total - filas.length})`}
        </Boton>
      )}

      {abierta && !eliminando && (
        <DetalleMuestra muestra={abierta} config={config} onCerrar={() => setAbierta(null)}
          onEditar={() => { const m = abierta; setAbierta(null); onEditar(m) }}
          onEliminar={() => setEliminando(abierta)} />
      )}
      {eliminando && (
        <ModalEliminarMuestra muestra={eliminando} onCerrar={() => setEliminando(null)}
          onEliminada={() => {
            setFilas((prev) => prev.filter((f) => f.id !== eliminando.id)); setTotal((t) => Math.max(0, t - 1))
            setEliminando(null); setAbierta(null); onAviso('Muestra eliminada.')
          }} />
      )}
    </section>
  )
}

export function DetalleMuestra({ muestra: m, config, onCerrar, onEditar, onEliminar }: {
  muestra: Muestra; config: ConfigAnalisis; onCerrar: () => void; onEditar?: () => void; onEliminar?: () => void
}) {
  const est = estadosDe(m, config)
  return (
    <Modal abierto onCerrar={onCerrar} titulo={`${m.turno} · ${m.tipo_nombre}`}
      pie={m.puede_editar && (onEditar || onEliminar) ? (
        <div className="flex flex-wrap justify-end gap-2">
          {onEliminar && <Boton type="button" variante="peligro" onClick={onEliminar} data-eliminar-muestra>Eliminar</Boton>}
          {onEditar && <Boton type="button" onClick={onEditar} data-editar-muestra>Editar</Boton>}
        </div>
      ) : undefined}>
      <div className="flex flex-col gap-3" data-detalle-muestra>
        <p className="text-sm text-slate-600">
          DDT {m.ddt ?? '—'} · {fechaCorta(m.fecha)} · {m.zona ?? 'Sin zona'}{m.variedad ? ` · ${m.variedad}` : ''}
        </p>
        <table className="w-full text-sm">
          <thead className="text-left text-xs text-slate-500">
            <tr><th className="py-1 font-medium">Elemento</th><th className="py-1 text-right font-medium">Resultado</th><th className="py-1 text-right font-medium">Referencia</th><th className="py-1 pl-2 font-medium">Estado</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {est.filter((x) => x.valor !== null).map((x) => (
              <tr key={x.codigo}>
                <td className="py-1.5 font-medium text-slate-800">{x.nombre}</td>
                <td className="py-1.5 text-right font-semibold text-slate-900">{num(x.valor)}</td>
                <td className="py-1.5 text-right text-slate-600">{textoRango(x.rango)}</td>
                <td className="py-1.5 pl-2"><SemaforoValor evaluacion={x.ev} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {m.observacion && <div className="flex flex-col gap-1.5 rounded-xl border border-slate-200 px-3 py-2">{renderizar(m.observacion)}</div>}
        <p className="text-xs text-slate-500">
          Registró {m.creado_por_nombre ?? '—'}{m.editado_en ? ` · editó ${m.editado_por_nombre ?? '—'}` : ''}{m.origen === 'APPSHEET' ? ' · de AppSheet' : ''}
        </p>
      </div>
    </Modal>
  )
}

function ModalEliminarMuestra({ muestra, onCerrar, onEliminada }: { muestra: Muestra; onCerrar: () => void; onEliminada: () => void }) {
  const [motivo, setMotivo] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const limpio = motivo.trim()
  const faltan = Math.max(0, MOTIVO_MINIMO - limpio.length)

  async function eliminar() {
    setTrabajando(true); setError(null)
    try { await eliminarMuestra(muestra.id, limpio); onEliminada() } catch (e) { setError(mensajeError(e)); setTrabajando(false) }
  }

  return (
    <Modal abierto onCerrar={trabajando ? () => {} : onCerrar} titulo="Eliminar muestra"
      pie={
        <div className="flex flex-wrap justify-end gap-2">
          <Boton type="button" variante="secundario" onClick={onCerrar} disabled={trabajando}>Cancelar</Boton>
          <Boton type="button" variante="peligro" onClick={eliminar} disabled={faltan > 0 || trabajando} data-confirmar-eliminar>
            {trabajando ? 'Eliminando…' : 'Eliminar'}
          </Boton>
        </div>
      }>
      <div className="flex flex-col gap-3">
        {error && <Alerta tono="rojo">{error}</Alerta>}
        <Alerta tono="ambar">Se eliminará la muestra de {muestra.turno} del {fechaCorta(muestra.fecha)}. AGL conserva la copia.</Alerta>
        <Campo etiqueta="Motivo" requerido error={limpio && faltan ? `Faltan ${faltan} letras (mínimo ${MOTIVO_MINIMO}).` : null}>
          <AreaTexto rows={3} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Explica por qué se elimina" data-motivo />
        </Campo>
      </div>
    </Modal>
  )
}
