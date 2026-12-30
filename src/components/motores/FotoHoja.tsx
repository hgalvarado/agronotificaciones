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
  const [eligiendo, setEligiendo] = useState(false)

  const tomar = async (archivo: File | undefined) => {
    if (!archivo) return
    setAviso(null)
    setEligiendo(false)
    // más grande que la calicata (1280/0.7): los números a mano tienen que leerse
    try { onFoto(await comprimirFoto(archivo, 1800, 0.7)) } catch { setAviso('No se pudo leer la foto. Intenta otra vez.') }
  }

  return (
    <div className="flex flex-col gap-1.5" data-foto-hoja>
      {aviso && <p className="text-sm font-semibold text-red-800" role="alert">{aviso}</p>}
      {foto && (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element -- foto local recién tomada */}
          <img src={foto} alt="Foto tomada de la hoja" className="max-h-40 w-full rounded-lg object-contain" />
          <p className="text-center text-sm font-semibold text-slate-900">¿Se leen bien los números? Se envía al guardar.</p>
        </>
      )}
      {eligiendo ? (
        <div role="group" aria-label="¿De dónde sale la foto?" className="flex flex-col gap-1.5" data-hoja-origen>
          <p className="text-center text-sm font-bold text-slate-900">¿De dónde sale la foto?</p>
          <div className="grid grid-cols-2 gap-2">
            <Origen icono="📷" texto="Tomar foto" camara onArchivo={tomar} />
            <Origen icono="🖼️" texto="Elegir de galería" onArchivo={tomar} />
          </div>
          <Boton variante="fantasma" className="min-h-11" onClick={() => setEligiendo(false)}>Cancelar</Boton>
        </div>
      ) : (
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setEligiendo(true)}
            className={`relative flex min-h-13 flex-1 cursor-pointer items-center justify-center gap-2 rounded-xl px-3 text-center focus-visible:ring-2 focus-visible:ring-brand-600 ${foto ? 'border border-brand-700 bg-brand-50 text-base font-semibold text-brand-800' : 'anim-llamar bg-brand-700 text-base min-[400px]:text-lg font-extrabold uppercase text-white'}`}
            data-hoja-tomar
          >
            {!foto && <span className="text-3xl" aria-hidden>📷</span>}
            {foto ? 'Cambiar foto' : 'Toma la foto de la hoja'}
            {nueva && !foto && <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-extrabold text-brand-800" data-hoja-nuevo>NUEVO</span>}
          </button>
          {foto && <Boton variante="fantasma" className="min-h-13" onClick={() => onFoto(null)}>Quitar foto</Boton>}
        </div>
      )}
    </div>
  )
}

/** Con `camara` abre la cámara; sin ella, las fotos que ya están en el teléfono. */
function Origen({ icono, texto, camara = false, onArchivo }: { icono: string; texto: string; camara?: boolean; onArchivo: (archivo: File | undefined) => void }) {
  return (
    <label className="flex min-h-20 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-brand-700 bg-brand-50 px-2 text-center text-base font-bold text-brand-800 focus-within:ring-2 focus-within:ring-brand-600">
      <span className="text-3xl leading-none" aria-hidden>{icono}</span>
      {texto}
      <input type="file" accept="image/*" capture={camara ? 'environment' : undefined} className="sr-only" data-hoja-archivo={camara ? 'camara' : 'galeria'}
        onChange={(e) => { onArchivo(e.target.files?.[0]); e.target.value = '' }} />
    </label>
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

/** Foto a pantalla completa, entera al abrir (en la computadora no se estira a lo ancho): botones − / +, dos dedos o doble toque para acercar; arrastrando se recorre. */
function VisorFoto({ url, onCerrar }: { url: string; onCerrar: () => void }) {
  const [zoom, setZoom] = useState(1)
  const [proporcion, setProporcion] = useState(1) // ancho / alto de la foto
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
        className="flex min-h-0 flex-1 overflow-auto"
        style={{ touchAction: 'pan-x pan-y', containerType: 'size' }}
        onTouchStart={(e) => { if (e.touches.length === 2) pellizco.current = { distancia: separacion(e.touches), zoom } }}
        onTouchMove={(e) => { const p = pellizco.current; if (p && e.touches.length === 2) setZoom(limitar(p.zoom * separacion(e.touches) / p.distancia)) }}
        onTouchEnd={() => { pellizco.current = null }}
        onDoubleClick={() => setZoom((z) => (z > 1 ? 1 : 2.5))}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- enlace firmado de corta duración */}
        <img src={url} alt="Última foto de la hoja del motor" draggable={false} className="m-auto h-auto max-w-none shrink-0"
          onLoad={(e) => setProporcion(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight || 1)}
          style={{ width: `calc(min(100cqw, 100cqh * ${proporcion}) * ${zoom})` }} />
      </div>
      <div className="mx-auto grid w-full max-w-xl grid-cols-3 gap-2 p-2">
        <Boton variante="secundario" className="min-h-14 text-2xl" onClick={() => setZoom((z) => limitar(z / 1.5))} disabled={zoom <= MIN} aria-label="Alejar" data-alejar><span className="text-3xl font-bold leading-none">−</span></Boton>
        <Boton variante="secundario" className="min-h-14 text-2xl" onClick={() => setZoom((z) => limitar(z * 1.5))} disabled={zoom >= MAX} aria-label="Acercar" data-acercar><span className="text-3xl font-bold leading-none">+</span></Boton>
        <Boton className="min-h-14" onClick={onCerrar} data-cerrar-visor>Cerrar</Boton>
      </div>
    </div>,
    document.body,
  )
}
