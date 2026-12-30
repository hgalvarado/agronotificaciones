'use client'

/** Las piezas visuales de los formularios de campo de Motores: las cajas de lectura y las de resultado. */

/** Lo que la pantalla calcula sola: va al lado de la lectura, en la misma línea. */
export function CajaResultado({ etiqueta, valor, mal = false, ...resto }: { etiqueta: string; valor: string; mal?: boolean } & Record<`data-${string}`, boolean | string>) {
  return (
    <div className={`flex min-h-14 min-w-0 flex-col items-center justify-center rounded-xl px-1 ${mal ? 'bg-red-50 text-red-800' : 'bg-brand-100 text-brand-800'}`} {...resto}>
      <span className="text-center text-[11px] font-bold uppercase leading-tight">{etiqueta}</span>
      <span className={`text-center font-extrabold tabular-nums ${mal ? 'text-xs leading-tight' : 'text-xl leading-7'}`}>{valor}</span>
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
    ? 'border border-slate-200 bg-slate-50 text-slate-900'
    : mal
      ? 'border-[3px] border-red-600 bg-red-50 text-red-800'
      : valor && !porRevisar
        ? 'border-[3px] border-brand-700 bg-brand-100 text-brand-800'
        : 'border-2 border-brand-600 bg-white text-brand-800'
  return (
    <label className={`flex min-h-14 min-w-0 flex-col items-center justify-center rounded-xl px-1 focus-within:ring-2 focus-within:ring-brand-600 ${tono} ${deshabilitado ? 'opacity-60' : ''}`}>
      <span className={`text-center leading-tight ${grande ? 'text-xs font-extrabold uppercase' : 'text-[11px] text-slate-500'}`}>{etiqueta}</span>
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
        className={`caja-limpia w-full min-w-0 bg-transparent text-center tabular-nums text-slate-900 placeholder:text-brand-600 focus:outline-none ${grande ? 'text-2xl leading-7 font-extrabold' : 'text-lg font-semibold'}`}
      />
    </label>
  )
}
