'use client'

/** Alertas: avisos en este teléfono, horas de recordatorio, desde cuándo cuenta la bitácora y cómo llega el aviso. */

import { useEffect, useState } from 'react'
import { Boton, Entrada } from '@/components/ui/Primitivos'
import { activarPush, estadoPushActual, type EstadoPush } from '@/lib/alertas/push'
import type { Ajustes } from '@/lib/agrometricas/agenda'

const TEXTO_PUSH: Record<EstadoPush, string> = {
  cargando: 'Revisando…', activo: '✓ Avisos activados en este teléfono.', inactivo: 'Este teléfono aún no recibe avisos.',
  bloqueado: 'Los avisos están bloqueados. Actívalos en los ajustes del navegador.',
  instalar_ios: 'En iPhone primero agrega la app a la pantalla de inicio.', no_soportado: 'Este equipo no permite avisos.',
}
/** La base revisa cada 15 minutos. */
const alCuarto = (h: string) => {
  const [hh, mm] = h.split(':').map(Number)
  return `${String(hh).padStart(2, '0')}:${String(Math.floor(mm / 15) * 15).padStart(2, '0')}`
}

export function VistaAvisos({ horas, desde, hoy, aviso, onAjustar }: {
  horas: string[]; desde: string; hoy: string; aviso: { titulo: string; cuerpo: string } | null; onAjustar: (cambio: (a: Ajustes) => Ajustes) => void
}) {
  const [push, setPush] = useState<EstadoPush>('cargando')
  const [fallo, setFallo] = useState<string | null>(null)
  const [nueva, setNueva] = useState('15:00')
  useEffect(() => { void estadoPushActual().then(setPush) }, [])
  const activar = async () => {
    setFallo(null)
    try { await activarPush() } catch (e) { setFallo((e as Error).message) }
    setPush(await estadoPushActual())
  }
  return (
    <div className="flex flex-col gap-3">
      <section className="rounded-2xl border border-slate-200 bg-white p-3">
        <p className="text-sm font-semibold text-slate-900">{TEXTO_PUSH[push]}</p>
        {push === 'inactivo' && <Boton type="button" className="mt-2 w-full" onClick={activar}>Activar avisos</Boton>}
        {fallo && <p role="alert" className="mt-1 text-sm text-red-600">{fallo}</p>}
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-3">
        <h3 className="text-base font-semibold text-slate-900">Mis recordatorios diarios</h3>
        <ul className="mt-2 flex flex-wrap gap-2">
          {horas.map((h) => (
            <li key={h} className="flex items-center rounded-xl border-2 border-brand-700 pl-3 text-base font-bold tabular-nums text-slate-900">
              {h}
              <button type="button" aria-label={`Quitar recordatorio de las ${h}`} onClick={() => onAjustar((a) => ({ ...a, horas: a.horas.filter((x) => x !== h) }))} className="min-h-11 w-11 text-slate-500">✕</button>
            </li>
          ))}
          {!horas.length && <li className="text-sm text-red-600">Sin recordatorios.</li>}
        </ul>
        {horas.length < 4 && (
          <div className="mt-2 flex gap-2">
            <Entrada type="time" step={900} aria-label="Nueva hora" value={nueva} onChange={(e) => setNueva(e.target.value)} />
            <Boton type="button" variante="secundario" onClick={() => nueva && onAjustar((a) => ({ ...a, horas: [...new Set([...a.horas, alCuarto(nueva)])].sort() }))}>Agregar</Boton>
          </div>
        )}
      </section>
      <section className="rounded-2xl border border-slate-200 bg-white p-3">
        <label className="flex flex-col gap-1 text-sm font-medium text-slate-700">Mi bitácora empieza el
          <Entrada type="date" max={hoy} value={desde} onChange={(e) => e.target.value && onAjustar((a) => ({ ...a, desde: e.target.value }))} />
        </label>
        <p className="mt-1 text-xs text-slate-500">Lo anterior a esta fecha no cuenta como atrasado.</p>
      </section>
      <section className="flex flex-col gap-1">
        <h3 className="px-1 text-xs font-semibold text-slate-500">Así llega el aviso</h3>
        <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-md">
          <p className="text-[15px] font-semibold text-slate-900">{aviso?.titulo ?? 'Nada que avisar'}</p>
          {aviso && <p className="whitespace-pre-line text-sm text-slate-700">{aviso.cuerpo}</p>}
        </div>
      </section>
    </div>
  )
}
