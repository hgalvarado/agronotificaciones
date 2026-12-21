'use client'

/**
 * Cuadro de texto con DICTADO POR VOZ para personas que casi no escriben: un botón grande «Hablar», se habla y se hace una pausa al terminar cada idea;
 * lo dicho se escribe solo, con mayúsculas y puntos (lib/voz/dictado.ts), y siempre se puede corregir con el teclado. Usa el reconocimiento de voz del
 * teléfono (Chrome/Android y Safari/iPhone): necesita señal y el permiso del micrófono; si no se puede, avisa y deja escribir.
 */

import { useEffect, useRef, useState } from 'react'
import { AreaTexto } from '@/components/ui/Primitivos'
import { extraerDictado, mensajeErrorDictado, unirDictado } from '@/lib/voz/dictado'

type Reconocimiento = {
  lang: string
  continuous: boolean
  interimResults: boolean
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null
  onerror: ((e: { error: string }) => void) | null
  onend: (() => void) | null
  start: () => void
  stop: () => void
}
type Constructor = new () => Reconocimiento

function constructorVoz(): Constructor | null {
  if (typeof window === 'undefined') return null
  const w = window as unknown as { SpeechRecognition?: Constructor; webkitSpeechRecognition?: Constructor }
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null
}

export function CampoDictado({
  value,
  onChange,
  placeholder,
  rows = 4,
  maxLength = 600,
}: {
  value: string
  onChange: (t: string) => void
  placeholder?: string
  rows?: number
  maxLength?: number
}) {
  const [escuchando, setEscuchando] = useState(false)
  const [parcial, setParcial] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)
  const [hablo, setHablo] = useState(false)
  const [soporta, setSoporta] = useState(true)
  const reco = useRef<Reconocimiento | null>(null)
  const ultimo = useRef(value)
  ultimo.current = value
  useEffect(() => {
    setSoporta(constructorVoz() !== null)
    return () => reco.current?.stop()
  }, [])

  function empezar() {
    const Voz = constructorVoz()
    if (!Voz) return setAviso('Este teléfono no puede dictar aquí. Usa el micrófono de tu teclado o escribe.')
    setAviso(null)
    let idioma = 'es-HN'
    const iniciar = () => {
      const r = new Voz()
      const vistos = new Set<number>()
      r.lang = idioma
      r.continuous = true
      r.interimResults = true
      r.onresult = (e) => {
        // cada frase final se escribe UNA vez (Chrome en Android a veces entrega la lista completa otra vez)
        const { nuevas, parcial: medio } = extraerDictado(e.results, vistos)
        for (const f of nuevas) {
          const nuevo = unirDictado(ultimo.current, f)
          ultimo.current = nuevo
          onChange(nuevo.slice(0, maxLength))
          setHablo(true)
        }
        setParcial(medio)
      }
      r.onerror = (e) => {
        if (e.error === 'language-not-supported' && idioma !== 'es-419') {
          idioma = 'es-419'
          return iniciar()
        }
        if (e.error !== 'aborted') setAviso(mensajeErrorDictado(e.error))
      }
      r.onend = () => {
        setEscuchando(false)
        setParcial('')
      }
      reco.current = r
      try {
        r.start()
        setEscuchando(true)
      } catch {
        setAviso(mensajeErrorDictado('otro'))
      }
    }
    iniciar()
  }

  function parar() {
    reco.current?.stop()
    setEscuchando(false)
  }

  return (
    <div className="flex flex-col gap-2" data-campo-dictado>
      <AreaTexto value={value} onChange={(e) => onChange(e.target.value)} rows={rows} maxLength={maxLength} placeholder={placeholder} data-nota />
      {soporta ? (
        <button
          type="button"
          onClick={escuchando ? parar : empezar}
          aria-pressed={escuchando}
          data-dictado={escuchando ? 'escuchando' : 'quieto'}
          className={`flex min-h-14 w-full items-center justify-center gap-3 rounded-xl px-4 text-lg font-bold ring-2 ring-inset ${escuchando ? 'bg-red-600 text-white ring-red-600' : 'bg-white text-brand-800 ring-brand-600/60'}`}
        >
          <svg viewBox="0 0 24 24" className={`h-7 w-7 ${escuchando ? 'animate-pulse' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="9" y="3" width="6" height="12" rx="3" />
            <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
          </svg>
          {escuchando ? 'Listo, terminé de hablar' : value.trim() ? 'Hablar para agregar más' : 'Hablar en lugar de escribir'}
        </button>
      ) : (
        <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700 ring-1 ring-inset ring-slate-200">Para hablar, toca el micrófono de tu teclado y dicta.</p>
      )}
      {escuchando && (
        <p className="rounded-xl bg-red-50 p-3 text-base text-red-900 ring-1 ring-inset ring-red-200" role="status" data-dictado-estado>
          Te escucho. Habla y haz una pausa al terminar cada idea.
          {parcial ? <span className="mt-1 block text-slate-600">{parcial}</span> : null}
        </p>
      )}
      {!escuchando && hablo && !aviso && <p className="text-sm font-medium text-brand-900">Lee lo que quedó escrito y corrígelo con el teclado si hace falta.</p>}
      {aviso && <p className="text-sm font-medium text-amber-900" role="alert">{aviso}</p>}
    </div>
  )
}
