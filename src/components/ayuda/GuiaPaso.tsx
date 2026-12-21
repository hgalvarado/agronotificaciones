'use client'

/**
 * Ayuda corta del paso en que está la persona: una tarjeta con lo que se hace ahí (y qué hacer si pasa algo común). Sale sola las
 * primeras 2 veces que se ve cada paso y después queda el botón «Ayuda» SIEMPRE disponible para volver a verla. Si el paso señala
 * un botón (`objetivo`), ese botón titila mientras la ayuda está abierta. Todo se recuerda en el teléfono (cero base de datos).
 */
import { useEffect, useState } from 'react'
import { pasoGuia } from '@/lib/ayuda/guias'

const CLAVE = 'guias-vistas'
const VECES = 2

function leer(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(CLAVE) ?? '{}') as Record<string, number>
  } catch {
    return {}
  }
}

export function GuiaPaso({ id, paso }: { id: string; paso: string }) {
  const g = pasoGuia(id, paso)
  const llave = `${id}.${paso}`
  const [abierta, setAbierta] = useState(false)

  // Primera(s) vez(veces): se abre sola y se cuenta. Después queda cerrada hasta que la persona la pida.
  useEffect(() => {
    if (!g) return
    const v = leer()
    const n = v[llave] ?? 0
    // eslint-disable-next-line react-hooks/set-state-in-effect -- depende de lo guardado en el teléfono, que no existe al renderizar en el servidor
    setAbierta(n < VECES)
    if (n < VECES) {
      try { localStorage.setItem(CLAVE, JSON.stringify({ ...v, [llave]: n + 1 })) } catch { /* sin almacenamiento: la ayuda sigue disponible con el botón */ }
    }
  }, [g, llave])

  // El botón señalado titila mientras la ayuda está abierta
  const objetivo = g?.objetivo
  useEffect(() => {
    if (!abierta || !objetivo) return
    const el = document.querySelector<HTMLElement>(objetivo)
    el?.classList.add('guia-pulso')
    return () => el?.classList.remove('guia-pulso')
  }, [abierta, objetivo, paso])

  if (!g) return null
  if (!abierta) {
    return (
      <button type="button" onClick={() => setAbierta(true)} data-guia-abrir className="inline-flex min-h-11 items-center gap-2 self-start rounded-xl border-2 border-amber-400 bg-amber-50 px-3.5 text-sm font-bold text-amber-950 active:bg-amber-100">
        <span aria-hidden="true">💡</span> Ayuda de este paso
      </button>
    )
  }
  return (
    <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 px-3 py-2.5 text-amber-950" role="note" data-guia={`${id}.${paso}`}>
      <p className="text-[15px] font-semibold leading-snug">
        <span aria-hidden="true">💡 </span>
        {g.texto}
      </p>
      {g.si?.map((x) => (
        <p key={x.cuando} className="mt-2 text-sm leading-snug">
          <strong className="font-bold">{x.cuando}:</strong> {x.haz}
        </p>
      ))}
      {g.objetivo && (
        <button type="button" onClick={() => document.querySelector(g.objetivo!)?.scrollIntoView({ behavior: 'smooth', block: 'center' })} data-guia-mostrar className="mt-1 mr-4 min-h-11 text-sm font-bold underline">
          Mostrarme dónde
        </button>
      )}
      <button type="button" onClick={() => setAbierta(false)} data-guia-cerrar className="-mb-1 mt-0.5 min-h-11 text-sm font-bold underline">
        Entendido
      </button>
    </div>
  )
}
