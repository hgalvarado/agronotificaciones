'use client'

/**
 * Observación técnica con formato sencillo: botones Negrita / Cursiva / Título / Lista que escriben markdown
 * (**negrita**, *cursiva*, ### título, - lista) y una vista previa con el lector propio del proyecto (sin librerías).
 */

import { useRef, useState } from 'react'
import { AreaTexto } from '@/components/ui/Primitivos'
import { renderizar } from '@/lib/manual/markdown'

type Accion = { clave: string; texto: string; etiqueta: string; aplicar: (t: string, a: number, b: number) => { t: string; a: number; b: number } }

const envolver = (marca: string) => (t: string, a: number, b: number) => {
  const sel = t.slice(a, b) || 'texto'
  const nuevo = `${t.slice(0, a)}${marca}${sel}${marca}${t.slice(b)}`
  return { t: nuevo, a: a + marca.length, b: a + marca.length + sel.length }
}
/** Pone (o quita) un prefijo al inicio de cada línea seleccionada. */
const prefijar = (pre: string) => (t: string, a: number, b: number) => {
  const ini = t.lastIndexOf('\n', a - 1) + 1
  const finRel = t.indexOf('\n', b)
  const fin = finRel < 0 ? t.length : finRel
  const lineas = t.slice(ini, fin).split('\n')
  const todas = lineas.every((l) => l.startsWith(pre))
  const hechas = lineas.map((l) => (todas ? l.slice(pre.length) : l.startsWith(pre) ? l : pre + l)).join('\n')
  return { t: t.slice(0, ini) + hechas + t.slice(fin), a: ini, b: ini + hechas.length }
}

const ACCIONES: Accion[] = [
  { clave: 'negrita', texto: 'N', etiqueta: 'Negrita', aplicar: envolver('**') },
  { clave: 'cursiva', texto: 'C', etiqueta: 'Cursiva', aplicar: envolver('*') },
  { clave: 'titulo', texto: 'T', etiqueta: 'Título', aplicar: prefijar('### ') },
  { clave: 'lista', texto: '•', etiqueta: 'Lista', aplicar: prefijar('- ') },
]

export function EditorObservacion({ valor, onCambiar, disabled }: { valor: string; onCambiar: (v: string) => void; disabled?: boolean }) {
  const area = useRef<HTMLTextAreaElement>(null)
  const [vista, setVista] = useState(false)

  function aplicar(acc: Accion) {
    const el = area.current
    const a = el?.selectionStart ?? valor.length
    const b = el?.selectionEnd ?? valor.length
    const r = acc.aplicar(valor, a, b)
    onCambiar(r.t)
    requestAnimationFrame(() => { if (el) { el.focus(); el.setSelectionRange(r.a, r.b) } })
  }

  return (
    <div className="flex flex-col gap-2" data-editor-observacion>
      <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Formato">
        {ACCIONES.map((acc) => (
          <button key={acc.clave} type="button" disabled={disabled || vista} onClick={() => aplicar(acc)} title={acc.etiqueta}
            aria-label={acc.etiqueta} data-formato={acc.clave}
            className={`min-h-11 min-w-11 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 hover:bg-slate-50 disabled:opacity-50 ${acc.clave === 'negrita' ? 'font-semibold' : ''} ${acc.clave === 'cursiva' ? 'italic' : ''}`}>
            {acc.texto}
          </button>
        ))}
        <button type="button" onClick={() => setVista((v) => !v)} aria-pressed={vista} data-vista-previa
          className="ml-auto min-h-11 rounded-lg px-3 text-sm font-medium text-brand-700 hover:bg-brand-50">
          {vista ? 'Escribir' : 'Vista previa'}
        </button>
      </div>
      {vista
        ? <div className="flex min-h-24 flex-col gap-2 rounded-xl border border-slate-200 bg-white px-3.5 py-3" data-previa>
            {valor.trim() ? renderizar(valor) : <p className="text-sm text-slate-500">Sin observación.</p>}
          </div>
        : <AreaTexto ref={area} rows={5} value={valor} onChange={(e) => onCambiar(e.target.value)} disabled={disabled}
            placeholder="Observación técnica (opcional)" data-observacion />}
    </div>
  )
}
