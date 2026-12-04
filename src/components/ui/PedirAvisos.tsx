'use client'

/**
 * Mensaje flotante para activar los avisos del teléfono (diseño 2026-12-04): le sale a TODA persona que aún no los tiene, en cualquier
 * pantalla, hasta que los active. Sin módulo aparte: el botón «Permitir avisos» es el clic que el navegador exige para pedir el permiso.
 * Se puede posponer unas horas (no descartar para siempre). Iphone: guía a instalar la app; bloqueado: pasos para desbloquear.
 */

import { useCallback, useEffect, useState } from 'react'
import { Boton } from '@/components/ui/Primitivos'
import { activarPush, estadoPushActual, type EstadoPush } from '@/lib/alertas/push'

const CLAVE = 'avisos-pospuesto-hasta'
const HORAS_POSPUESTO = 4

export function PedirAvisos() {
  const [estado, setEstado] = useState<EstadoPush>('cargando')
  const [oculto, setOculto] = useState(true)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const revisar = useCallback(async () => {
    const e = await estadoPushActual()
    setEstado(e)
    let hasta = 0
    try {
      hasta = Number(localStorage.getItem(CLAVE) ?? 0)
    } catch {
      /* sin almacenamiento: se muestra */
    }
    setOculto(Date.now() < hasta)
  }, [])

  // bucle-ok: una sola revisión al abrir la app (y otra al volver a la pestaña); sin sondeos
  useEffect(() => {
    const t = setTimeout(() => void revisar(), 2500)
    const alVolver = () => {
      if (document.visibilityState === 'visible') void revisar()
    }
    document.addEventListener('visibilitychange', alVolver)
    return () => {
      clearTimeout(t)
      document.removeEventListener('visibilitychange', alVolver)
    }
  }, [revisar])

  async function permitir() {
    setOcupado(true)
    setError(null)
    try {
      await activarPush()
    } catch (e) {
      setError((e as Error).message)
    }
    setOcupado(false)
    await revisar()
  }

  function mas_tarde() {
    try {
      localStorage.setItem(CLAVE, String(Date.now() + HORAS_POSPUESTO * 3600_000))
    } catch {
      /* sin almacenamiento: solo se oculta ahora */
    }
    setOculto(true)
  }

  if (oculto || (estado !== 'inactivo' && estado !== 'bloqueado' && estado !== 'instalar_ios')) return null

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[60] flex justify-center px-3 pb-3 sm:pb-6" data-pedir-avisos>
      <div role="alertdialog" aria-label="Activar avisos" className="anim-aparecer pointer-events-auto w-full max-w-md rounded-2xl bg-white p-4 shadow-2xl ring-1 ring-slate-300">
        <p className="text-base font-bold text-slate-900">Activa los avisos en tu teléfono</p>
        <p className="mt-1 text-sm text-slate-700">
          Es importante: así te llegan al instante los problemas con el combustible y lo que hay que revisar.
        </p>
        {estado === 'inactivo' && (
          <>
            {error && <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" role="alert">{error}</p>}
            <Boton className="mt-3 min-h-14 w-full text-base" onClick={permitir} disabled={ocupado} data-permitir-avisos>
              {ocupado ? 'Activando…' : 'Permitir avisos'}
            </Boton>
          </>
        )}
        {estado === 'bloqueado' && (
          <>
            <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-avisos-bloqueados>
              Los bloqueaste. Toca el candado (o los tres puntos) junto a la dirección › Permisos › Notificaciones › Permitir. Luego toca «Ya lo desbloqueé».
            </p>
            <Boton className="mt-3 min-h-14 w-full text-base" onClick={() => void revisar()}>
              Ya lo desbloqueé
            </Boton>
          </>
        )}
        {estado === 'instalar_ios' && (
          <p className="mt-2 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900" data-avisos-instalar>
            En iPhone primero instala la app: Compartir › «Agregar a pantalla de inicio». Ábrela desde ese ícono y aquí te saldrá «Permitir avisos».
          </p>
        )}
        <Boton variante="fantasma" className="mt-1 min-h-11 w-full" onClick={mas_tarde} data-avisos-mas-tarde>
          Más tarde
        </Boton>
      </div>
    </div>
  )
}
