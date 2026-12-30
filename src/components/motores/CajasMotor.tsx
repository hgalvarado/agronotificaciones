'use client'

import type { ReactNode } from 'react'

/** Las piezas visuales de los formularios de campo de Motores: las cajas de lectura y las de resultado. */

/** Un solo tamaño para todos los números y uno solo para todos los rótulos. */
const ROTULO = 'text-center text-[11px] font-bold uppercase leading-tight'
const NUMERO = 'text-center text-xl leading-7 font-bold tabular-nums'

/** Franja del nombre: verde para el horómetro, el turquesa de la marca para el combustible. */
const FRANJA = { verde: ['border-brand-700', 'bg-brand-700'], agua: ['border-sky-700', 'bg-sky-700'] } as const

/** Las tres lecturas de una misma cosa, con su icono, su nombre y su unidad arriba. */
export function GrupoLecturas({ titulo, color = 'verde', children }: { titulo: string; color?: keyof typeof FRANJA; children: ReactNode }) {
  return (
    <section className={`overflow-hidden rounded-xl border ${FRANJA[color][0]}`}>
      <h4 className={`${FRANJA[color][1]} px-2 py-1 text-center text-xs font-bold uppercase text-white`}>{titulo}</h4>
      <div className={`${FILA} p-1`}>{children}</div>
    </section>
  )
}

/** Lo que la pantalla calcula sola: va al lado de la lectura, en la misma línea. */
export function CajaResultado({ etiqueta, valor, mal = false, ...resto }: { etiqueta: string; valor: string; mal?: boolean } & Record<`data-${string}`, boolean | string>) {
  return (
    <div className={`flex min-h-14 min-w-0 flex-col items-center justify-center rounded-xl px-1 ${mal ? 'bg-red-50 text-red-800' : 'bg-slate-50 text-slate-900'}`} {...resto}>
      <span className={ROTULO}>{etiqueta}</span>
      <span className={mal ? 'text-center text-xs font-bold leading-tight' : NUMERO}>{valor}</span>
    </div>
  )
}

/** Inicial (pequeña), final (grande) y resultado, los tres en una línea. */
// en proporción: con cualquier ancho o tamaño de letra las tres caben sin desbordar
export const FILA = 'grid grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)_minmax(0,1fr)] gap-1.5'

/**
 * Una lectura escrita a mano. `grande` es la que importa (la final): caja con borde verde de la marca mientras falta, rellena al anotarla,
 * roja si no cuadra. La otra (la inicial, que ya viene propuesta) va pequeña pero se puede cambiar.
 */
export function CajaLectura({
  etiqueta,
  aria,
  valor,
  onCambiar,
  dato,
  grande = false,
  mal = false,
  deshabilitado = false,
  marcador = '?',
  porRevisar = false,
  onEscribiendo,
}: {
  etiqueta: string
  aria: string
  valor: string
  onCambiar: (v: string) => void
  dato: string
  grande?: boolean
  mal?: boolean
  deshabilitado?: boolean
  marcador?: string
  /** Lo escrito todavía no cuadra (se está escribiendo): ni verde ni rojo. */
  porRevisar?: boolean
  onEscribiendo?: (si: boolean) => void
}) {
  const tono = !grande
    ? 'border border-slate-200 bg-white text-slate-900'
    : mal
      ? 'border-2 border-red-600 bg-red-50 text-red-800'
      : valor && !porRevisar
        ? 'border-2 border-brand-700 bg-white text-brand-800'
        : 'border-2 border-brand-600 bg-white text-brand-800'
  return (
    <label className={`flex min-h-14 min-w-0 flex-col items-center justify-center rounded-xl px-1 focus-within:ring-2 focus-within:ring-brand-600 ${tono} ${deshabilitado ? 'opacity-60' : ''}`}>
      <span className={ROTULO}>{etiqueta}</span>
      <input
        inputMode="decimal"
        onFocus={(e) => {
          e.currentTarget.select()
          onEscribiendo?.(true)
        }}
        onBlur={() => onEscribiendo?.(false)}
        aria-label={aria}
        value={valor}
        disabled={deshabilitado}
        onChange={(e) => onCambiar(e.target.value.replace(/[^\d.,]/g, ''))}
        placeholder={marcador}
        {...{ [dato]: true }}
        className={`caja-limpia w-full min-w-0 bg-transparent text-center tabular-nums text-slate-900 placeholder:text-brand-600 focus:outline-none ${NUMERO}`}
      />
    </label>
  )
}
