'use client'

/**
 * Asistente de ayuda: se le pregunta escribiendo o manteniendo presionado el micrófono. Contesta con pasos cortos y «Llévame ahí».
 * Las respuestas fijas viven en el código (funciona sin señal). Lo que no sabe NO lo inventa: avisa al administrador (267).
 */
import { useEffect, useMemo, useRef, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { Modal } from '@/components/ui/Modal'
import { BotonHablar } from '@/components/ui/BotonHablar'
import { Boton } from '@/components/ui/Primitivos'
import { puede } from '@/lib/permisos/puede'
import { armarIndice, moduloDeRuta, responder, type Resultado } from '@/lib/asistente/buscar'
import { TEMAS, type Tema } from '@/lib/asistente/temas'
import { aprendidoGuardado, avisarDuda, bajarAprendido, enviarPendientes, type Aprendido } from '@/lib/asistente/datos'
import { llevarA } from '@/lib/asistente/llevar'

export function Asistente({ usuarioId, permisos, variante }: { usuarioId: string; permisos: string[]; variante: 'compacto' | 'lateral' }) {
  const [abierto, setAbierto] = useState(false)
  // Este botón siempre está montado: lo que quedó sin enviar sale al entrar o al volver la señal.
  useEffect(() => {
    const enviar = () => void enviarPendientes(usuarioId)
    enviar()
    window.addEventListener('online', enviar)
    return () => window.removeEventListener('online', enviar)
  }, [usuarioId])
  return (
    <>
      <button
        type="button"
        onClick={() => setAbierto(true)}
        aria-label="Ayuda: pregúntame"
        data-abrir-asistente
        className={
          variante === 'compacto'
            ? 'inline-flex min-h-11 min-w-11 items-center justify-center rounded-lg text-brand-700 active:bg-slate-100'
            : 'flex min-h-11 w-full items-center gap-2.5 rounded-xl px-3 text-sm font-semibold text-brand-800 hover:bg-brand-50'
        }
      >
        <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1.2-4.6A8 8 0 1 1 21 12Z" />
          <path d="M9.6 9.4a2.5 2.5 0 0 1 4.8.9c0 1.6-2.4 2-2.4 3.2M12 16.4v.1" />
        </svg>
        {variante === 'lateral' && 'Ayuda'}
      </button>
      {abierto && <Ventana usuarioId={usuarioId} permisos={permisos} onCerrar={() => setAbierto(false)} />}
    </>
  )
}

function Ventana({ usuarioId, permisos, onCerrar }: { usuarioId: string; permisos: string[]; onCerrar: () => void }) {
  const ruta = usePathname()
  const router = useRouter()
  const [texto, setTexto] = useState('')
  const [preguntado, setPreguntado] = useState('')
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [avisado, setAvisado] = useState(false)
  const [aprendido, setAprendido] = useState<Aprendido>(() => aprendidoGuardado(usuarioId))

  useEffect(() => {
    let vivo = true
    void enviarPendientes(usuarioId)
      .then(() => bajarAprendido(usuarioId))
      .then((a) => vivo && setAprendido(a))
    return () => {
      vivo = false
    }
  }, [usuarioId])

  // Si ofreció opciones y la persona se va sin elegir ninguna, también es algo que no supo.
  const sinElegir = useRef('')
  const soltarDuda = () => {
    if (sinElegir.current) void avisarDuda(usuarioId, sinElegir.current, ruta, 'sin_respuesta')
    sinElegir.current = ''
  }

  const indice = useMemo(
    () => armarIndice([...TEMAS, ...aprendido.aprendidas.map((a): Tema => ({ id: `a:${a.id}`, modulo: 'general', pregunta: a.pregunta, otras: [], pasos: a.respuesta.split('\n').filter(Boolean) }))]),
    [aprendido]
  )
  const modulo = moduloDeRuta(ruta)
  const puedeTema = (t: Tema) => !t.permiso || t.permiso.some((p) => puede(permisos, p.split(':')[0], p.split(':')[1]))
  const sugerencias = useMemo(() => {
    const deAqui = TEMAS.filter((t) => t.modulo === (modulo ?? 'general') && puedeTema(t))
    return (deAqui.length >= 3 ? deAqui : [...deAqui, ...TEMAS.filter((t) => t.modulo === 'general')]).slice(0, 6)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modulo, permisos])

  function preguntar(q: string) {
    const limpio = q.trim()
    if (limpio.length < 3) return
    soltarDuda()
    setTexto(limpio)
    setPreguntado(limpio)
    setAvisado(false)
    const pestana = document.querySelector<HTMLElement>('[data-pestanas] [aria-selected="true"]')?.dataset.pestana
    const r = responder(indice, limpio, modulo, pestana)
    setResultado(r)
    if (r.tipo === 'no_se') avisar(limpio, 'sin_respuesta')
    if (r.tipo === 'duda') sinElegir.current = limpio
  }

  function avisar(q: string, motivo: 'sin_respuesta' | 'no_sirvio') {
    sinElegir.current = ''
    setAvisado(true)
    void avisarDuda(usuarioId, q, ruta, motivo)
  }

  function ver(t: Tema) {
    sinElegir.current = ''
    setResultado({ tipo: 'seguro', tema: t, puntos: 1, parecidos: [] })
    setPreguntado(preguntado || t.pregunta)
    setAvisado(false)
  }

  function cerrar() {
    soltarDuda()
    onCerrar()
  }

  function ir(t: Tema) {
    onCerrar()
    if (t.ir && t.ir !== ruta) router.push(t.ir)
    void llevarA(t)
  }

  const lista = (temas: Tema[]) => (
    <div className="flex flex-col gap-2">
      {temas.map((t) => (
        <button key={t.id} type="button" onClick={() => ver(t)} data-tema={t.id} className="min-h-12 rounded-xl bg-white px-4 py-2 text-left text-base font-semibold text-slate-800 ring-1 ring-inset ring-slate-300 hover:ring-brand-500">
          {t.pregunta}
        </button>
      ))}
    </div>
  )

  const aviso = () => (navigator.onLine ? 'Le avisé al administrador.' : 'Se le avisará cuando vuelva la señal.')

  const respondidas = aprendido.mias.filter((m) => m.estado === 'respondida' && m.respuesta)

  return (
    <Modal abierto onCerrar={cerrar} titulo="¿En qué te ayudo?" fondoSuave>
      <div className="flex flex-col gap-3" data-asistente>
        <BotonHablar onFrase={setTexto} onFin={preguntar} />
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            preguntar(texto)
          }}
        >
          <input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="O escríbelo aquí…"
            aria-label="Tu pregunta"
            enterKeyHint="search"
            data-pregunta
            className="min-h-12 min-w-0 flex-1 rounded-xl border-2 border-slate-300 bg-white px-3 text-base text-slate-900"
          />
          <Boton type="submit" className="min-h-12">
            Preguntar
          </Boton>
        </form>

        {resultado?.tipo === 'seguro' && (
          <section className="flex flex-col gap-2 rounded-2xl bg-white p-4 ring-2 ring-inset ring-brand-600/40" data-respuesta={resultado.tema.id} aria-live="polite">
            <h3 className="text-base font-extrabold text-slate-900">{resultado.tema.pregunta}</h3>
            <ol className="flex flex-col gap-1.5">
              {resultado.tema.pasos.map((p, i) => (
                <li key={i} className="flex gap-2 text-base text-slate-800">
                  {resultado.tema.pasos.length > 1 && <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-700 text-sm font-bold text-white">{i + 1}</span>}
                  <span>{p}</span>
                </li>
              ))}
            </ol>
            {!puedeTema(resultado.tema) ? (
              <p className="rounded-lg bg-amber-50 p-2 text-sm font-semibold text-amber-900">Tu usuario no tiene permiso para esto. Si lo necesitas, pídelo al administrador.</p>
            ) : (
              resultado.tema.ir && (
                <Boton className="min-h-12 w-full" onClick={() => ir(resultado.tema)} data-llevame>
                  Llévame ahí
                </Boton>
              )
            )}
            {avisado ? (
              <p className="text-sm font-semibold text-emerald-800">{aviso()}</p>
            ) : (
              <button type="button" className="min-h-11 self-start text-sm font-semibold text-slate-600 underline" onClick={() => avisar(preguntado, 'no_sirvio')} data-no-sirvio>
                No me sirvió
              </button>
            )}
          </section>
        )}
        {resultado?.tipo === 'seguro' && resultado.parecidos.length > 0 && (
          <>
            <p className="text-sm font-semibold text-slate-600">¿O era esto?</p>
            {lista(resultado.parecidos)}
          </>
        )}
        {resultado?.tipo === 'duda' && (
          <div className="flex flex-col gap-2" data-duda aria-live="polite">
            <p className="text-base font-bold text-slate-900">¿Qué quieres saber?</p>
            {lista(resultado.opciones)}
            {avisado ? (
              <p className="text-sm font-semibold text-emerald-800">{aviso()} Aquí verás su respuesta.</p>
            ) : (
              <Boton variante="secundario" className="min-h-12" onClick={() => avisar(preguntado, 'sin_respuesta')} data-ninguna>
                Ninguna: avisar al administrador
              </Boton>
            )}
          </div>
        )}
        {resultado?.tipo === 'no_se' && (
          <p className="rounded-2xl bg-amber-50 p-4 text-base font-semibold text-amber-900" data-no-se aria-live="polite">
            Eso no lo sé todavía. {aviso()} Cuando conteste, aquí verás la respuesta.
          </p>
        )}

        {!resultado && (
          <>
            {respondidas.length > 0 && (
              <div className="flex flex-col gap-2" data-mis-respuestas>
                <p className="text-sm font-semibold text-slate-600">Te contestaron</p>
                {lista(respondidas.map((m): Tema => ({ id: `a:${m.id}`, modulo: 'general', pregunta: m.pregunta, otras: [], pasos: (m.respuesta ?? '').split('\n').filter(Boolean) })))}
              </div>
            )}
            <p className="text-sm font-semibold text-slate-600">Preguntas frecuentes</p>
            {lista(sugerencias)}
          </>
        )}
        {resultado && (
          <button type="button" className="min-h-11 self-center text-sm font-semibold text-brand-800 underline" onClick={() => { soltarDuda(); setResultado(null); setTexto(''); setPreguntado('') }}>
            Otra pregunta
          </button>
        )}
      </div>
    </Modal>
  )
}
