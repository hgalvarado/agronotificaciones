'use client'

/**
 * Ayuda por GLOBITOS: señalan un botón o campo con una frase corta y un icono, uno a la vez (nada de tarjetas grandes que tapen el
 * formulario). Salen solos UNA sola vez por paso (pedido del usuario: repetidos molestan); el botón redondo «?» (en el encabezado del paso) los vuelve a
 * mostrar SIEMPRE. Tocar el globito pasa al siguiente. Se recuerda en el teléfono (cero base de datos).
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { burbujasDe } from '@/lib/ayuda/guias'

const CLAVE = 'guias-vistas'
const VECES = 1

function leer(): Record<string, number> {
  try {
    return JSON.parse(localStorage.getItem(CLAVE) ?? '{}') as Record<string, number>
  } catch {
    return {}
  }
}

type Pos = { top: number; left: number; flecha: number; abajo: boolean }

/** Globito flotante pegado al elemento señalado: debajo si cabe (si no, arriba) y con la flechita apuntando a él. */
function Globito({ el, texto, ultimo, onSiguiente }: { el: HTMLElement; texto: string; ultimo: boolean; onSiguiente: () => void }) {
  const caja = useRef<HTMLButtonElement>(null)
  const [pos, setPos] = useState<Pos | null>(null)
  const medir = useCallback(() => {
    const b = caja.current
    if (!b) return
    const r = el.getBoundingClientRect()
    const w = b.offsetWidth
    const h = b.offsetHeight
    const vv = window.visualViewport
    const alto = vv?.height ?? window.innerHeight
    const ancho = window.innerWidth
    const abajo = r.bottom + 12 + h <= alto - 110 // deja libre el pie con «Siguiente / Guardar»
    const top = abajo ? r.bottom + 12 : Math.max(8, r.top - 12 - h)
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), ancho - w - 8)
    const flecha = Math.min(Math.max(18, r.left + r.width / 2 - left), w - 18)
    setPos((p) => (p && p.top === top && p.left === left && p.abajo === abajo && p.flecha === flecha ? p : { top, left, flecha, abajo }))
  }, [el])
  useLayoutEffect(() => {
    // sigue al elemento mientras la pantalla se desplaza o cambia (barato: una lectura por cuadro mientras el globito está a la vista)
    let raf = 0
    const ciclo = () => {
      medir()
      raf = requestAnimationFrame(ciclo)
    }
    raf = requestAnimationFrame(ciclo)
    return () => cancelAnimationFrame(raf)
  }, [medir])
  return createPortal(
    <button
      ref={caja}
      type="button"
      onClick={onSiguiente}
      data-globito
      style={{ top: pos?.top ?? -999, left: pos?.left ?? -999, visibility: pos ? 'visible' : 'hidden' }}
      className="fixed z-[70] flex w-[min(17rem,calc(100vw-16px))] flex-col items-stretch rounded-2xl bg-amber-300 px-4 py-3 text-left text-[17px] font-bold leading-snug text-slate-900 shadow-[0_6px_20px_rgba(0,0,0,0.35)] ring-2 ring-amber-500"
    >
      {pos && (
        <span
          aria-hidden="true"
          className="absolute h-4 w-4 rotate-45 bg-amber-300 ring-amber-500"
          style={{ left: pos.flecha - 8, [pos.abajo ? 'top' : 'bottom']: -7, boxShadow: pos.abajo ? '-2px -2px 0 0 #f59e0b' : '2px 2px 0 0 #f59e0b' }}
        />
      )}
      <span>{texto}</span>
      <span className="mt-1 self-end text-sm font-extrabold underline">{ultimo ? 'Entendido 👍' : 'Siguiente ›'}</span>
    </button>,
    document.body
  )
}

type Paso = { texto: string; el: HTMLElement }

export function GuiaPaso({ id, paso }: { id: string; paso: string }) {
  const llave = `${id}.${paso}`
  const [cola, setCola] = useState<Paso[]>([])
  const [i, setI] = useState(0)
  const abierto = cola.length > 0

  /** Arma la fila de globitos de lo que HAY en pantalla ahora (lo que falta, por permisos, se salta; el respaldo solo si no hay otro). */
  const armar = useCallback((): Paso[] => {
    const hallar = (respaldo: boolean) =>
      burbujasDe(id, paso)
        .filter((b) => Boolean(b.respaldo) === respaldo)
        .flatMap((b) => {
          const el = document.querySelector<HTMLElement>(b.objetivo)
          return el && el.offsetParent !== null ? [{ texto: b.texto, el }] : []
        })
    const normales = hallar(false)
    return normales.length > 0 ? normales : hallar(true)
  }, [id, paso])
  const mostrar = useCallback(() => {
    const c = armar()
    setCola(c)
    setI(0)
    c[0]?.el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [armar])
  const cerrar = useCallback(() => setCola([]), [])

  // La primera vez que se ve el paso, los globitos salen solos (con un respiro para que el paso termine de pintarse)
  useEffect(() => {
    if (burbujasDe(id, paso).length === 0) return
    const v = leer()
    const n = v[llave] ?? 0
    if (n >= VECES) return
    try { localStorage.setItem(CLAVE, JSON.stringify({ ...v, [llave]: n + 1 })) } catch { /* sin almacenamiento: queda el botón «?» */ }
    const t = setTimeout(mostrar, 500)
    return () => clearTimeout(t)
  }, [id, paso, llave, mostrar])

  // El elemento señalado titila mientras su globito está a la vista
  const actual = cola[i]
  useEffect(() => {
    const el = actual?.el
    el?.classList.add('guia-pulso')
    return () => el?.classList.remove('guia-pulso')
  }, [actual])
  // Al cerrar el formulario o cambiar de paso no queda ningún globito
  useEffect(() => cerrar, [paso, cerrar])

  if (burbujasDe(id, paso).length === 0) return null
  const siguiente = () => {
    if (i + 1 < cola.length) {
      setI(i + 1)
      cola[i + 1].el.scrollIntoView({ block: 'center', behavior: 'smooth' })
    } else cerrar()
  }
  return (
    <>
      <button
        type="button"
        onClick={mostrar}
        aria-label="Ayuda de este paso"
        data-guia-abrir
        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-300 text-xl font-extrabold text-slate-900 ring-2 ring-amber-500 active:bg-amber-400"
      >
        ?
      </button>
      {abierto && actual && <Globito el={actual.el} texto={actual.texto} ultimo={i + 1 >= cola.length} onSiguiente={siguiente} />}
    </>
  )
}
