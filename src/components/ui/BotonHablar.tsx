'use client'

/** «Mantén presionado y habla», como el audio de WhatsApp. Cada vez que se suelta queda una frase nueva. */
import { useEffect, useRef, useState } from 'react'
import { extraerDictado, mensajeErrorDictado, unirDictado } from '@/lib/voz/dictado'

type Reconocimiento = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: { results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}
type Constructor = new () => Reconocimiento

/** `onFrase` llega mientras habla (texto acumulado); `onFin` una sola vez, al terminar. */
export function BotonHablar({ onFrase, onFin }: { onFrase: (texto: string) => void; onFin?: (texto: string) => void }) {
  const [apretado, setApretado] = useState(false)
  const [oyendo, setOyendo] = useState('')
  const [aviso, setAviso] = useState('')
  const reco = useRef<Reconocimiento | null>(null)
  useEffect(() => () => reco.current?.stop(), [])

  function empezar() {
    if (apretado) return
    const w = window as unknown as { SpeechRecognition?: Constructor; webkitSpeechRecognition?: Constructor }
    const Voz = w.SpeechRecognition ?? w.webkitSpeechRecognition
    if (!Voz) return setAviso('Este teléfono no puede dictar aquí. Toca los botones.')
    const r = new Voz()
    const vistos = new Set<number>()
    let texto = ''
    r.lang = 'es-HN'
    r.continuous = true
    r.interimResults = true
    r.onresult = (e) => {
      const { nuevas, parcial } = extraerDictado(e.results, vistos)
      for (const f of nuevas) texto = unirDictado(texto, f)
      if (nuevas.length) onFrase(texto)
      setOyendo(`${texto} ${parcial}`.trim())
    }
    r.onerror = (e) => {
      if (e.error !== 'aborted') setAviso(mensajeErrorDictado(e.error))
    }
    r.onend = () => {
      setApretado(false)
      if (texto) onFin?.(texto)
    }
    reco.current = r
    setAviso('')
    setOyendo('')
    try {
      r.start()
      setApretado(true)
    } catch {
      setAviso(mensajeErrorDictado('otro'))
    }
  }

  function soltar() {
    reco.current?.stop()
    setApretado(false)
  }

  return (
    <div className="flex flex-col gap-1.5">
      {oyendo && <p className="line-clamp-2 text-center text-sm text-slate-700" role="status">«{oyendo}»</p>}
      {aviso && <p className="text-center text-sm font-medium text-amber-800" role="alert">{aviso}</p>}
      <button
        type="button"
        aria-pressed={apretado}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          empezar()
        }}
        onPointerUp={soltar}
        onPointerCancel={soltar}
        onContextMenu={(e) => e.preventDefault()}
        onKeyDown={(e) => {
          if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) {
            e.preventDefault()
            empezar()
          }
        }}
        onKeyUp={(e) => (e.key === ' ' || e.key === 'Enter') && soltar()}
        className={`flex min-h-16 w-full touch-none select-none items-center justify-center gap-3 rounded-xl px-4 text-lg font-bold ring-2 ring-inset ${apretado ? 'bg-red-600 text-white ring-red-600' : 'bg-white text-brand-800 ring-brand-600/60'}`}
        data-hablar
      >
        <svg viewBox="0 0 24 24" className={`h-7 w-7 ${apretado ? 'animate-pulse' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="9" y="3" width="6" height="12" rx="3" />
          <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
        </svg>
        {apretado ? 'Te escucho… suelta al terminar' : 'Mantén presionado y habla'}
      </button>
    </div>
  )
}
