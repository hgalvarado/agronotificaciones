'use client'

/** Foto de la hoja de papel del motor (sql/271): se toma dentro del registro del día y se ve en el Historial. */

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { Boton } from '@/components/ui/Primitivos'
import { comprimirFoto } from '@/lib/agrometricas/gps'
import { enlaceHoja, EVENTO_HOJAS, hojaEsNueva, hojasPendientes, hojaUltima, type HojaUltima } from '@/lib/motores/fotoHoja'

const cuando = (iso: string) => new Intl.DateTimeFormat('es-HN', { timeZone: 'America/Tegucigalpa', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

const suscribir = (aviso: () => void) => {
  window.addEventListener(EVENTO_HOJAS, aviso)
  return () => window.removeEventListener(EVENTO_HOJAS, aviso)
}

/** Dentro de «Registrar el día»: la foto viaja con el mismo «Guardar». */
export function FotoEnRegistro({ foto, onFoto }: { foto: string | null; onFoto: (foto: string | null) => void }) {
  const nueva = useSyncExternalStore(suscribir, hojaEsNueva, () => false)
  const [aviso, setAviso] = useState<string | null>(null)

  const tomar = async (archivo: File | undefined) => {
    if (!archivo) return
    setAviso(null)
    // más grande que la calicata (1280/0.7): los números a mano tienen que leerse
    try { onFoto(await comprimirFoto(archivo, 1800, 0.7)) } catch { setAviso('No se pudo leer la foto. Intenta otra vez.') }
  }

  return (
    <div className="flex flex-col gap-2 rounded-xl bg-amber-50 p-3 ring-2 ring-inset ring-amber-500" data-foto-hoja>
      <p className="flex items-center gap-2 text-base font-bold text-slate-900">
        📷 Foto de la hoja
        {nueva && <span className="animate-pulse rounded-full bg-amber-400 px-2 py-0.5 text-[11px] font-extrabold text-slate-900" data-hoja-nuevo>NUEVO</span>}
      </p>
      {aviso && <p className="text-sm font-semibold text-red-800" role="alert">{aviso}</p>}
      {foto && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- foto local recién tomada */}
          <img src={foto} alt="Foto tomada de la hoja" className="max-h-44 w-full rounded-lg object-contain" />
          <p className="text-sm font-semibold text-slate-900">¿Se leen bien los números? Se envía al guardar.</p>
        </>
      )}
      <label className="relative flex min-h-12 cursor-pointer items-center justify-center rounded-lg bg-brand-700 px-4 text-base font-semibold text-white focus-within:ring-2 focus-within:ring-brand-600">
        {foto ? 'Tomar otra vez' : 'Tomar foto de la hoja'}
        <input type="file" accept="image/*" capture="environment" className="sr-only" data-hoja-tomar
          onChange={(e) => { void tomar(e.target.files?.[0]); e.target.value = '' }} />
      </label>
      {foto && <Boton variante="fantasma" className="min-h-11" onClick={() => onFoto(null)}>Quitar foto</Boton>}
    </div>
  )
}

/**
 * Las últimas hojas de los motores que se ven en el Historial: UNA consulta por motor (no por fila), y otra vez solo
 * cuando cambia la cola de fotos.
 */
export function useHojas(usuarioId: string, equipos: string[]) {
  const [ultimas, setUltimas] = useState<Record<string, HojaUltima>>({})
  const [enEspera, setEnEspera] = useState<string[]>([])
  const clave = [...new Set(equipos)].sort().join(',')

  const cargar = useCallback(async () => {
    const ids = clave ? clave.split(',') : []
    setEnEspera((await hojasPendientes(usuarioId)).map((p) => p.equipo_id))
    const hallado = await Promise.all(ids.map(async (id) => [id, await hojaUltima(id).catch(() => null)] as const))
    setUltimas(Object.fromEntries(hallado.filter((x): x is readonly [string, HojaUltima] => x[1] !== null)))
  }, [usuarioId, clave])

  useEffect(() => {
    void Promise.resolve().then(cargar)
    const alCambiar = () => void cargar()
    window.addEventListener(EVENTO_HOJAS, alCambiar)
    return () => window.removeEventListener(EVENTO_HOJAS, alCambiar)
  }, [cargar])

  return { ultimas, enEspera }
}

/** A la vista en cada registro del Historial: la última hoja de ese motor. */
export function BotonHoja({ hoja, enEspera }: { hoja?: HojaUltima; enEspera: boolean }) {
  const [abierta, setAbierta] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  if (!hoja && !enEspera) return null

  const ver = async () => {
    if (!hoja) return
    setAviso(null)
    const url = await enlaceHoja(hoja.ruta)
    if (url) setAbierta(url)
    else setAviso('No se pudo abrir la foto. Revisa la señal.')
  }

  return (
    <div className="mt-1.5 flex flex-col gap-1">
      {enEspera && <p className="text-sm font-medium text-amber-900" role="status" data-hoja-espera>Foto guardada en el teléfono. Se envía al haber señal.</p>}
      {aviso && <p className="text-sm font-semibold text-red-800" role="alert">{aviso}</p>}
      {hoja && <Boton variante="secundario" className="min-h-12" onClick={() => void ver()} data-hoja-ver>📷 Ver foto de la hoja ({cuando(hoja.tomada_en)})</Boton>}
      {abierta && <VisorFoto url={abierta} onCerrar={() => setAbierta(null)} />}
    </div>
  )
}

const MIN = 1, MAX = 5
const limitar = (z: number) => Math.min(MAX, Math.max(MIN, z))

/** Foto a pantalla completa: botones − / +, dos dedos o doble toque para acercar; arrastrando se recorre. */
function VisorFoto({ url, onCerrar }: { url: string; onCerrar: () => void }) {
  const [zoom, setZoom] = useState(1)
  const pellizco = useRef<{ distancia: number; zoom: number } | null>(null)
  const separacion = (t: React.TouchList) => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY)

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onCerrar() } }
    window.addEventListener('keydown', tecla, true)
    return () => window.removeEventListener('keydown', tecla, true)
  }, [onCerrar])

  return createPortal(
    <div role="dialog" aria-modal="true" aria-label="Foto de la hoja" className="fixed inset-0 z-[100] flex flex-col bg-black" data-visor-hoja>
      <div
        className="flex-1 overflow-auto"
        style={{ touchAction: 'pan-x pan-y' }}
        onTouchStart={(e) => { if (e.touches.length === 2) pellizco.current = { distancia: separacion(e.touches), zoom } }}
        onTouchMove={(e) => { const p = pellizco.current; if (p && e.touches.length === 2) setZoom(limitar(p.zoom * separacion(e.touches) / p.distancia)) }}
        onTouchEnd={() => { pellizco.current = null }}
        onDoubleClick={() => setZoom((z) => (z > 1 ? 1 : 2.5))}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- enlace firmado de corta duración */}
        <img src={url} alt="Última foto de la hoja del motor" draggable={false} className="max-w-none" style={{ width: `${zoom * 100}%` }} />
      </div>
      <div className="grid grid-cols-3 gap-2 p-2">
        <Boton variante="secundario" className="min-h-14 text-2xl" onClick={() => setZoom((z) => limitar(z / 1.5))} disabled={zoom <= MIN} aria-label="Alejar" data-alejar><span className="text-3xl font-bold leading-none">−</span></Boton>
        <Boton variante="secundario" className="min-h-14 text-2xl" onClick={() => setZoom((z) => limitar(z * 1.5))} disabled={zoom >= MAX} aria-label="Acercar" data-acercar><span className="text-3xl font-bold leading-none">+</span></Boton>
        <Boton className="min-h-14" onClick={onCerrar} data-cerrar-visor>Cerrar</Boton>
      </div>
    </div>,
    document.body,
  )
}
