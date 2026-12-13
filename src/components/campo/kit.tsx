'use client'

/**
 * Piezas comunes del kit de Campo (K1–K10 del análisis `docs/superpowers/specs/2026-12-13-campo-ux-analisis.md`).
 * Reglas: icono + palabra, un solo botón principal por pantalla, objetivos ≥ 48 px, mensajes de una línea,
 * el paso actual y el estado con fondo suave (excepción aprobada: usabilidad antes que elegancia).
 */

import type { ReactNode } from 'react'
import { IconChevronLeft, IconChevronRight, IconGota } from '@/components/ui/Icons'

/* ---------- iconos propios del kit (trazo grueso, se leen al sol) ---------- */
type P = { className?: string }
const base = { fill: 'none', stroke: 'currentColor', strokeWidth: 2.2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const, 'aria-hidden': true }
export const IcoRecibir = ({ className = 'h-7 w-7' }: P) => (
  <svg viewBox="0 0 24 24" className={className} {...base}>
    <path d="M12 3v11" />
    <path d="m7 10 5 5 5-5" />
    <path d="M4 18h16" />
  </svg>
)
export const IcoAplicar = ({ className = 'h-7 w-7' }: P) => <IconGota className={className} />
export const IcoContar = ({ className = 'h-7 w-7' }: P) => (
  <svg viewBox="0 0 24 24" className={className} {...base}>
    <path d="M9 6h11M9 12h11M9 18h11" />
    <path d="m3.5 6 1 1 2-2M3.5 12l1 1 2-2M3.5 18l1 1 2-2" />
  </svg>
)
export const IcoDevolver = ({ className = 'h-7 w-7' }: P) => (
  <svg viewBox="0 0 24 24" className={className} {...base}>
    <path d="M9 7 4 12l5 5" />
    <path d="M4 12h11a5 5 0 0 1 0 10h-2" transform="translate(0 -5)" />
  </svg>
)
export const IcoOk = ({ className = 'h-5 w-5' }: P) => (
  <svg viewBox="0 0 24 24" className={className} {...base}>
    <path d="m5 13 4 4 10-10" />
  </svg>
)
export const IcoAviso = ({ className = 'h-5 w-5' }: P) => (
  <svg viewBox="0 0 24 24" className={className} {...base}>
    <path d="M12 4 2.5 20h19L12 4Z" />
    <path d="M12 10v4M12 17.5v.01" />
  </svg>
)

/* ---------- K1 · barra de contexto compacta ---------- */
export function BarraContexto({ modulo, estacion, derecha, selector }: { modulo: string; estacion: string; derecha?: ReactNode; selector?: ReactNode }) {
  return (
    <header className="sticky top-0 z-20 -mx-3 flex min-h-14 items-center gap-2 border-b border-slate-200 bg-white/95 px-3 backdrop-blur" data-k="contexto">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-100 text-brand-800">
        <IconGota className="h-5 w-5" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{modulo}</p>
        {selector ?? <p className="truncate text-base font-semibold text-slate-900">{estacion}</p>}
      </div>
      {derecha}
    </header>
  )
}

/* ---------- K9 · estado de envío, neutro (no rojo) ---------- */
export function EstadoEnvio({ porEnviar, enLinea }: { porEnviar: number; enLinea: boolean }) {
  const texto = !enLinea ? 'Sin señal' : porEnviar > 0 ? `${porEnviar} por enviar` : 'Todo guardado'
  return (
    <span
      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-sky-50 px-3 text-xs font-semibold text-sky-800 ring-1 ring-inset ring-sky-600/20"
      data-k="envio"
      title={!enLinea ? 'Lo que registres se guarda en el teléfono y se envía cuando haya señal.' : undefined}
    >
      <span className={`h-2 w-2 rounded-full ${enLinea ? 'bg-brand-600' : 'bg-slate-400'}`} aria-hidden="true" />
      {texto}
    </span>
  )
}

/* ---------- K2 · barra de estado ---------- */
export type ItemEstado = { texto: string; tono: 'ambar' | 'rojo' | 'azul' }
export function BarraEstado({ items }: { items: ItemEstado[] }) {
  if (!items.length) {
    return (
      <div className="flex min-h-12 items-center gap-2 rounded-xl bg-brand-50 px-3.5 py-2.5 text-brand-800 ring-1 ring-inset ring-brand-600/20" data-k="estado" data-estado="ok">
        <IcoOk />
        <p className="text-base font-semibold">Todo al día</p>
      </div>
    )
  }
  const clase: Record<ItemEstado['tono'], string> = {
    ambar: 'bg-amber-50 text-amber-900 ring-amber-600/25',
    rojo: 'bg-red-50 text-red-800 ring-red-600/25',
    azul: 'bg-sky-50 text-sky-900 ring-sky-600/25',
  }
  return (
    <div className="flex flex-col gap-1.5" data-k="estado" data-estado="pendientes">
      {items.map((i) => (
        <div key={i.texto} className={`flex min-h-12 items-center gap-2 rounded-xl px-3.5 py-2.5 ring-1 ring-inset ${clase[i.tono]}`}>
          <IcoAviso />
          <p className="text-sm font-semibold">{i.texto}</p>
        </div>
      ))}
    </div>
  )
}

/* ---------- K3 · mosaico de acción ---------- */
export function Mosaico({ icono, texto, principal = false, onClick, ayuda, disabled = false, accion, marca }: { icono: ReactNode; texto: string; principal?: boolean; onClick: () => void; ayuda?: string; disabled?: boolean; accion?: string; marca?: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      data-mosaico={texto}
      data-accion={accion}
      className={`flex min-h-28 flex-col items-center justify-center gap-2 rounded-2xl px-3 py-3 text-center ring-1 ring-inset transition-colors active:scale-[0.98] disabled:opacity-50 ${
        principal ? 'bg-brand-700 text-white ring-brand-700 hover:bg-brand-800' : 'bg-white text-brand-800 ring-brand-300 hover:bg-brand-50'
      }`}
    >
      {icono}
      <span className="text-lg font-semibold leading-tight">{texto}</span>
      {ayuda ? <span className={`text-xs ${principal ? 'text-white/85' : 'text-slate-500'}`}>{ayuda}</span> : null}
      {marca}
    </button>
  )
}

/* ---------- K4 · encabezado de paso y pie del asistente ---------- */
export function EncabezadoPaso({ actual, total, pregunta, nota }: { actual: number; total: number; pregunta: string; nota?: string }) {
  return (
    <div className="rounded-2xl bg-brand-50 px-4 py-3 ring-1 ring-inset ring-brand-600/20" data-k="paso" data-paso={actual}>
      <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-brand-800">
        <span>
          Paso {actual} de {total}
        </span>
        <span className="flex gap-1" aria-hidden="true">
          {Array.from({ length: total }, (_, i) => (
            <span key={i} className={`h-1.5 w-6 rounded-full ${i < actual ? 'bg-brand-700' : 'bg-brand-200'}`} />
          ))}
        </span>
      </div>
      <h2 className="mt-1.5 text-xl font-semibold leading-snug text-slate-900">{pregunta}</h2>
      {nota ? <p className="mt-0.5 text-sm text-slate-600">{nota}</p> : null}
    </div>
  )
}

export function PieAsistente({
  onAtras,
  onSiguiente,
  siguiente,
  deshabilitado = false,
  motivo,
}: {
  onAtras?: () => void
  onSiguiente: () => void
  siguiente: string
  deshabilitado?: boolean
  motivo?: string
}) {
  return (
    <div className="sticky bottom-0 z-20 -mx-3 border-t border-slate-200 bg-white/95 px-3 pb-3 pt-2 backdrop-blur" data-k="pie">
      {deshabilitado && motivo ? <p className="mb-1.5 text-center text-sm font-medium text-amber-800">{motivo}</p> : null}
      <div className="flex gap-2">
        {onAtras ? (
          <button
            type="button"
            onClick={onAtras}
            className="flex min-h-14 items-center gap-1 rounded-xl px-4 text-base font-semibold text-brand-800 ring-1 ring-inset ring-brand-300 hover:bg-brand-50"
            data-atras
          >
            <IconChevronLeft className="h-5 w-5" /> Atrás
          </button>
        ) : null}
        <button
          type="button"
          onClick={onSiguiente}
          disabled={deshabilitado}
          data-siguiente
          className="flex min-h-14 flex-1 items-center justify-center gap-1 rounded-xl bg-brand-700 px-4 text-lg font-semibold text-white shadow-sm hover:bg-brand-800 disabled:bg-slate-200 disabled:text-slate-500"
        >
          {siguiente} {siguiente !== 'Guardar' ? <IconChevronRight className="h-5 w-5" /> : null}
        </button>
      </div>
    </div>
  )
}

/* ---------- contador − / + (sin teclear) ---------- */
export function Contador({ valor, onCambiar, min = 0, paso = 1, etiqueta }: { valor: number; onCambiar: (n: number) => void; min?: number; paso?: number; etiqueta: string }) {
  const menos = () => onCambiar(Math.max(min, Math.round((valor - paso) * 1000) / 1000))
  const mas = () => onCambiar(Math.round((valor + paso) * 1000) / 1000)
  return (
    <div className="flex items-center gap-1.5" role="group" aria-label={etiqueta}>
      <button type="button" onClick={menos} disabled={valor <= min} aria-label={`Menos ${etiqueta}`} className="h-12 w-12 rounded-xl text-2xl font-semibold text-brand-800 ring-1 ring-inset ring-brand-300 hover:bg-brand-50 disabled:opacity-40">
        −
      </button>
      <input
        inputMode="decimal"
        value={String(valor)}
        onChange={(e) => {
          const n = Number(e.target.value.replace(',', '.'))
          if (Number.isFinite(n) && n >= min) onCambiar(n)
        }}
        aria-label={etiqueta}
        className="h-12 w-16 rounded-xl bg-white text-center text-xl font-semibold text-slate-900 ring-1 ring-inset ring-slate-300"
      />
      <button type="button" onClick={mas} aria-label={`Más ${etiqueta}`} className="h-12 w-12 rounded-xl bg-brand-700 text-2xl font-semibold text-white hover:bg-brand-800">
        +
      </button>
    </div>
  )
}

/** Título de sección con marco y franja de color: se distingue sin leer (para quien ve poco o lee poco). */
export function TituloSeccion({ texto, id, cuenta }: { texto: string; id?: string; cuenta?: string }) {
  return (
    <h2 id={id} className="flex items-center justify-between gap-2 rounded-lg border-l-4 border-brand-600 bg-brand-100 px-3 py-2.5 text-base font-bold uppercase tracking-wide text-slate-900 ring-1 ring-inset ring-brand-600/25" data-titulo-seccion>
      <span>{texto}</span>
      {cuenta ? <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-sm font-bold normal-case tracking-normal text-slate-900 ring-1 ring-inset ring-brand-600/30">{cuenta}</span> : null}
    </h2>
  )
}
