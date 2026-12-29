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
      // solo se muestran los mensajes propios (en español); un error técnico del navegador se cambia por uno claro
      const m = (e as Error).message ?? ''
      setError(/^(Los avisos|No diste|No se pudo guardar)/.test(m) ? m : 'No se pudieron activar los avisos. Intenta de nuevo.')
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
    <div className="print:hidden px-2 py-1.5 lg:pointer-events-none lg:fixed lg:bottom-4 lg:right-4 lg:z-40 lg:w-96 lg:p-0" data-pedir-avisos>
      <div role="region" aria-label="Activar avisos" className="anim-aparecer pointer-events-auto mx-auto w-full max-w-md rounded-xl bg-white px-3 py-2 shadow-lg ring-1 ring-slate-300">
        {estado === 'inactivo' && (
          <>
            <p className="text-sm font-semibold text-slate-900">Activa los avisos para enterarte de lo urgente.</p>
            {error && <p className="mt-1 rounded-lg bg-red-50 px-2 py-1 text-xs text-red-800" role="alert">{error}</p>}
            <div className="mt-1.5 flex gap-2">
              <Boton className="min-h-11 flex-1" onClick={permitir} disabled={ocupado} data-permitir-avisos>
                {ocupado ? 'Activando…' : 'Permitir avisos'}
              </Boton>
              <Boton variante="fantasma" className="min-h-11" onClick={mas_tarde} data-avisos-mas-tarde>
                Más tarde
              </Boton>
            </div>
          </>
        )}
        {estado === 'bloqueado' && (
          <>
            <p className="text-sm text-amber-900" data-avisos-bloqueados>
              Bloqueaste los avisos. Candado junto a la dirección › Permisos › Notificaciones › Permitir.
            </p>
            <div className="mt-1.5 flex gap-2">
              <Boton className="min-h-11 flex-1" onClick={() => void revisar()}>
                Ya lo desbloqueé
              </Boton>
              <Boton variante="fantasma" className="min-h-11" onClick={mas_tarde} data-avisos-mas-tarde>
                Más tarde
              </Boton>
            </div>
          </>
        )}
        {estado === 'instalar_ios' && (
          <>
            <p className="text-sm text-sky-900" data-avisos-instalar>
              iPhone: Compartir › «Agregar a pantalla de inicio» y ábrela desde ese ícono.
            </p>
            <Boton variante="fantasma" className="mt-1.5 min-h-11 w-full" onClick={mas_tarde} data-avisos-mas-tarde>
              Más tarde
            </Boton>
          </>
        )}
      </div>
    </div>
  )
}
