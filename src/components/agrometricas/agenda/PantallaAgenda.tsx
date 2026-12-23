'use client'

/** «Mi agenda» de análisis de extractor y savia: Agenda · Hoja · Alertas (se pasa deslizando). */

import { useMemo, useRef, useState, useSyncExternalStore, type TouchEvent } from 'react'
import { EncabezadoModulo } from '@/components/campo/EncabezadoModulo'
import { RegistroServiceWorker } from '@/components/fertirriego/RegistroServiceWorker'
import { Entrada, EstadoVacio } from '@/components/ui/Primitivos'
import { useAgenda } from '@/lib/agrometricas/agenda'
import { armarItems, estadoDe, lunesDe, textoAviso, type Item } from '@/lib/agrometricas/agendaPura'
import { hoyIso } from '@/lib/fechas/zona'
import { DetalleAnalisis } from './DetalleAnalisis'
import { VentanaProximos } from './VentanaProximos'
import { VistaAvisos } from './VistaAvisos'
import { VistaHoja } from './VistaHoja'
import { VistaSemana } from './VistaSemana'
import type { Acciones } from './tipos'

type Vista = 'agenda' | 'hoja' | 'avisos'
const PESTANAS: [Vista, string][] = [['agenda', 'Agenda'], ['hoja', 'Hoja'], ['avisos', 'Alertas']]
const RUTAS_SIN_SENAL = ['/agrometricas/agenda']
const sinSuscripcion = () => () => {}

export function PantallaAgenda({ perfilId }: { perfilId: string }) {
  // Lo guardado vive en el teléfono: se dibuja solo en el navegador.
  const montado = useSyncExternalStore(sinSuscripcion, () => true, () => false)
  return montado ? <Agenda perfilId={perfilId} /> : null
}

function Agenda({ perfilId }: { perfilId: string }) {
  const { estado, error, marcaDe, marcar, ajustar, sinEnviar } = useAgenda(perfilId)
  const hoy = hoyIso()
  const [vista, setVista] = useState<Vista>('agenda')
  const [semana, setSemana] = useState(() => lunesDe(hoyIso()))
  const [busqueda, setBusqueda] = useState('')
  const [detalle, setDetalle] = useState<Item | null>(null)
  const [ventana, setVentana] = useState(() => new URLSearchParams(window.location.search).get('avisos') === '1')
  const [armado, setArmado] = useState<string | null>(null) // candado: lo hecho pide un segundo toque para quitarse
  const reloj = useRef<number | undefined>(undefined)
  const toque = useRef<{ x: number; y: number } | null>(null)

  const items = useMemo(() => armarItems(estado?.turnos ?? []), [estado])
  const desde = estado?.desde ?? hoy
  const q = busqueda.trim().toUpperCase()
  const visibles = q ? items.filter((i) => `${i.t.turno} ${i.t.variedad ?? ''} ${i.t.lotes.join(' ')} ${i.t.zona}`.toUpperCase().includes(q)) : items
  const hecho = (i: Item) => marcaDe(i.clave).fecha !== null

  const acciones: Acciones = {
    estadoDe: (i) => estadoDe(i, hecho(i), hoy, desde),
    armado,
    abrir: setDetalle,
    alternar: (i) => {
      window.clearTimeout(reloj.current)
      const m = marcaDe(i.clave)
      if (m.fecha !== null && armado !== i.clave) {
        setArmado(i.clave)
        reloj.current = window.setTimeout(() => setArmado(null), 3000)
        return false
      }
      setArmado(null)
      marcar(i.t.id, i.ddt, { fecha: m.fecha !== null ? null : hoy, nota: m.nota })
      return true
    },
  }

  const cerrarVentana = () => {
    setVentana(false)
    window.history.replaceState(null, '', window.location.pathname) // al recargar ya no vuelve a salir
  }
  const tocar = (e: TouchEvent) => { toque.current = { x: e.touches[0].clientX, y: e.touches[0].clientY } }
  const soltar = (e: TouchEvent) => {
    const a = toque.current
    toque.current = null
    if (!a) return
    const dx = e.changedTouches[0].clientX - a.x
    const dy = e.changedTouches[0].clientY - a.y
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return
    const k = PESTANAS.findIndex(([v]) => v === vista) + (dx < 0 ? 1 : -1)
    if (PESTANAS[k]) setVista(PESTANAS[k][0])
  }

  return (
    <div className="campo-legible flex flex-col gap-3">
      <RegistroServiceWorker rutas={RUTAS_SIN_SENAL} />
      <EncabezadoModulo compacto titulo="Mi agenda de análisis" icono="gauge" subtitulo="Extractor y savia" />
      <div role="tablist" aria-label="Vistas" className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
        {PESTANAS.map(([v, texto]) => (
          <button key={v} type="button" role="tab" aria-selected={vista === v} onClick={() => setVista(v)}
            className={`min-h-11 rounded-lg text-sm font-semibold ${vista === v ? 'bg-white text-brand-800 shadow-sm' : 'text-slate-600'}`}>{texto}</button>
        ))}
      </div>
      {error && <p role="alert" className="rounded-xl border-2 border-amber-500 bg-white px-3 py-2 text-sm font-semibold text-slate-900">{error}</p>}
      {sinEnviar > 0 && <p role="status" className="text-sm text-amber-700">{sinEnviar} sin enviar: se guardan al volver la señal.</p>}
      {vista !== 'avisos' && <Entrada type="search" value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar turno, variedad o zona" aria-label="Buscar turno, variedad o zona" />}

      <div className="min-h-[60vh] touch-pan-y" onTouchStart={tocar} onTouchEnd={soltar}>
        {!estado ? <EstadoVacio titulo="Cargando tu agenda…" descripcion="" />
          : !estado.turnos.length ? <EstadoVacio titulo="Sin turnos" descripcion="No hay turnos sembrados en tus zonas." />
          : vista === 'agenda' ? <VistaSemana items={visibles} hoy={hoy} semana={semana} onSemana={setSemana} acciones={acciones} />
          : vista === 'hoja' ? <VistaHoja items={visibles} buscando={!!q} acciones={acciones} />
          : <VistaAvisos horas={estado.horas} desde={desde} hoy={hoy} aviso={textoAviso(items, hecho, hoy, desde)} onAjustar={(d, h) => void ajustar(d, h)} />}
      </div>

      {estado && <VentanaProximos abierto={ventana} onCerrar={cerrarVentana} items={items} hoy={hoy} marcadoHoy={(i) => marcaDe(i.clave).fecha === hoy} acciones={acciones} />}
      {detalle && (
        <DetalleAnalisis key={detalle.clave} i={detalle} items={items} hoy={hoy} marca={marcaDe(detalle.clave)}
          onMarca={(m) => marcar(detalle.t.id, detalle.ddt, m)} onCerrar={() => setDetalle(null)} acciones={acciones} />
      )}
    </div>
  )
}
