/**
 * Foto de la HOJA de papel de cada motor (sql/271). Se guarda primero en el teléfono (IndexedDB, por persona) y se envía
 * cuando hay señal: sube la foto y la registra. Solo sale de la cola cuando la base confirma: nunca se pierde en silencio.
 * Va aparte de la cola de registros: una foto que falla no frena ni rechaza el día del motor.
 */

import { createClient } from '@/lib/supabase/client'
import { dataUrlABlob } from '@/lib/agrometricas/colaPura'

export type HojaPendiente = { id: string; equipo_id: string; estacion_id: string; tomada_en: string; foto: Blob; error?: string }
export type HojaUltima = { id: string; ruta: string; tomada_en: string; quien: string | null }

export const EVENTO_HOJAS = 'agn:motores-hojas'

function base(usuario: string): Promise<IDBDatabase> {
  return new Promise((ok, mal) => {
    const s = indexedDB.open(`agn-hojas-${usuario}`, 1)
    s.onupgradeneeded = () => { if (!s.result.objectStoreNames.contains('cola')) s.result.createObjectStore('cola', { keyPath: 'id' }) }
    s.onsuccess = () => ok(s.result)
    s.onerror = () => mal(s.error)
  })
}

async function enAlmacen<T>(usuario: string, modo: IDBTransactionMode, accion: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await base(usuario)
  try {
    return await new Promise<T>((ok, mal) => {
      const tx = db.transaction('cola', modo)
      const r = accion(tx.objectStore('cola'))
      tx.oncomplete = () => ok(r.result)
      tx.onerror = () => mal(tx.error)
      tx.onabort = () => mal(tx.error)
    })
  } finally {
    db.close()
  }
}

export async function hojasPendientes(usuario: string): Promise<HojaPendiente[]> {
  try { return await enAlmacen<HojaPendiente[]>(usuario, 'readonly', (s) => s.getAll()) } catch { return [] }
}

/** La etiqueta «NUEVO» se quita cuando este teléfono ya mandó su primera hoja. */
const USADA = 'agn-hoja-usada'
export const hojaEsNueva = () => { try { return !localStorage.getItem(USADA) } catch { return false } }

/** -> true solo cuando el teléfono confirmó que la guardó. */
export async function guardarHoja(usuario: string, equipoId: string, estacionId: string, fotoDataUrl: string): Promise<boolean> {
  const foto = dataUrlABlob(fotoDataUrl)
  if (!foto) return false
  try {
    await enAlmacen(usuario, 'readwrite', (s) => s.put({ id: crypto.randomUUID(), equipo_id: equipoId, estacion_id: estacionId, tomada_en: new Date().toISOString(), foto } satisfies HojaPendiente))
    try { localStorage.setItem(USADA, '1') } catch {}
    window.dispatchEvent(new Event(EVENTO_HOJAS))
    return true
  } catch {
    return false
  }
}

const rutaHoja = (p: { equipo_id: string; id: string }) => `hojas/${p.equipo_id}/${p.id}.jpg`

let enviando: Promise<void> | null = null
let reintento: ReturnType<typeof setTimeout> | null = null
const REINTENTO_MS = 60_000

async function enviarUna(usuario: string, p: HojaPendiente): Promise<void> {
  const supabase = createClient()
  const subida = await supabase.storage.from('motores').upload(rutaHoja(p), p.foto, { upsert: true, contentType: 'image/jpeg' })
  const error = subida.error ?? (await supabase.rpc('fn_mot_hoja_registrar', {
    p: { id: p.id, equipo_id: p.equipo_id, estacion_id: p.estacion_id, tomada_en: p.tomada_en, bytes: p.foto.size },
  })).error
  if (error) await enAlmacen(usuario, 'readwrite', (s) => s.put({ ...p, error: error.message }))
  else await enAlmacen(usuario, 'readwrite', (s) => s.delete(p.id))
  window.dispatchEvent(new Event(EVENTO_HOJAS))
}

/** Envía lo pendiente, incluidas las fotos tomadas mientras se enviaba. Si algo queda, reintenta UNA vez por minuto. */
export function enviarHojas(usuario: string): Promise<void> {
  enviando ??= (async () => {
    const intentadas = new Set<string>()
    while (navigator.onLine) {
      const p = (await hojasPendientes(usuario))
        .filter((x) => !intentadas.has(x.id))
        .sort((a, b) => a.tomada_en.localeCompare(b.tomada_en))[0]
      if (!p) break
      intentadas.add(p.id)   // lo que falla no se repite en esta vuelta
      await enviarUna(usuario, p)
    }
  })().catch(() => {}).finally(async () => {
    enviando = null
    // señal débil: el teléfono dice «en línea» y la subida falla. Un solo reloj, y solo mientras quede algo.
    if (!reintento && (await hojasPendientes(usuario)).length) {
      reintento = setTimeout(() => { reintento = null; void enviarHojas(usuario) }, REINTENTO_MS)   // bucle-ok: 1 por minuto y solo con cola
    }
  })
  return enviando
}

/** La última hoja de este motor que ya está en la nube (null = no hay). Lanza si no se pudo consultar. */
export async function hojaUltima(equipoId: string): Promise<HojaUltima | null> {
  const { data, error } = await createClient().rpc('fn_mot_hoja_ultima', { p_equipo: equipoId })
  if (error) throw error
  return (data as HojaUltima | null) ?? null
}

export async function enlaceHoja(ruta: string): Promise<string | null> {
  const { data } = await createClient().storage.from('motores').createSignedUrl(ruta, 300)
  return data?.signedUrl ?? null
}
