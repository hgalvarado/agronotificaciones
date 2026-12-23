'use client'

/**
 * AgroMétricas › Análisis de extractor y savia. Pestañas según la matriz de permisos (la base vuelve a decidir todo):
 * Seguimiento («Ver»; con «Mi agenda de análisis» esa pestaña ES la agenda), Muestras («Registrar»), Resultados («Ver resultados») y Configuración («Configurar»).
 * En línea: sin señal, «Necesitas señal».
 */

import { useCallback, useEffect, useState } from 'react'
import { Alerta, Boton, BotonLink, ListaEsqueleto } from '@/components/ui/Primitivos'
import { AvisoFlotante, useAvisoFlotante } from '@/components/ui/AvisoFlotante'
import { EncabezadoModulo } from '@/components/campo/EncabezadoModulo'
import { useMemoria } from '@/lib/memoria/useMemoria'
import { leerConfig, leerTurnos, mensajeError, type ConfigAnalisis as Config, type Muestra, type TurnoAnalisis } from '@/lib/agrometricas/analisis'
import { FormMuestra, type Prefill } from './FormMuestra'
import { ListaMuestras } from './ListaMuestras'
import { ConfigAnalisis } from './ConfigAnalisis'
import { Seguimiento } from './Seguimiento'
import { PantallaAgenda } from '../agenda/PantallaAgenda'
import { Resultados } from './Resultados'

export type Pestana = 'seguimiento' | 'muestras' | 'resultados' | 'configuracion'
export interface Puede { ver: boolean; registrar: boolean; verResultados: boolean; configurar: boolean; agenda: boolean }

const PESTANAS: { clave: Pestana; texto: string; permiso: keyof Puede }[] = [
  { clave: 'seguimiento', texto: 'Seguimiento', permiso: 'ver' },
  { clave: 'muestras', texto: 'Muestras', permiso: 'registrar' },
  { clave: 'resultados', texto: 'Resultados', permiso: 'verResultados' },
  { clave: 'configuracion', texto: 'Configuración', permiso: 'configurar' },
]

export function PantallaAnalisis({ puede, perfilId }: { puede: Puede; perfilId: string }) {
  const visibles = PESTANAS.filter((p) => puede[p.permiso] || (p.clave === 'seguimiento' && puede.agenda))
  const [guardada, setPestana] = useMemoria<Pestana>('agrometricas:analisis:pestana', visibles[0]?.clave ?? 'seguimiento')
  const pestana: Pestana = visibles.some((p) => p.clave === guardada) ? guardada : visibles[0]?.clave ?? 'seguimiento'
  const [config, setConfig] = useState<Config | null>(null)
  const [turnos, setTurnos] = useState<TurnoAnalisis[]>([])
  const [error, setError] = useState<string | null>(null)
  const [prefill, setPrefill] = useState<Prefill | null>(null)
  const [editando, setEditando] = useState<Muestra | null>(null)
  const [formClave, setFormClave] = useState(0)   // reinicia el formulario después de guardar
  const [recarga, setRecarga] = useState(0)
  const { aviso, mostrar } = useAvisoFlotante()

  const cargar = useCallback(async () => {
    setError(null)
    try {
      const [c, t] = await Promise.all([leerConfig(), leerTurnos()])
      setConfig(c); setTurnos(t.turnos ?? [])
    } catch (e) {
      setError(mensajeError(e))
    }
  }, [])

  useEffect(() => {
    const t = setTimeout(() => { cargar() }, 0)
    const alVolver = () => { cargar() }
    window.addEventListener('online', alVolver)
    return () => { clearTimeout(t); window.removeEventListener('online', alVolver) }
  }, [cargar])

  // El aviso del teléfono llega con ?avisos=1: tiene que caer en la agenda aunque la última pestaña fuera otra.
  useEffect(() => {
    if (!puede.agenda || new URLSearchParams(window.location.search).get('avisos') !== '1') return
    const t = setTimeout(() => setPestana('seguimiento'), 0)
    return () => clearTimeout(t)
  }, [puede.agenda, setPestana])

  // La agenda trae sus propios datos y funciona sin señal: no espera a la configuración ni muestra sus errores.
  const enAgenda = puede.agenda && pestana === 'seguimiento'

  const abrirMuestras = (p: Prefill) => {
    setEditando(null); setPrefill(p); setFormClave((n) => n + 1); setPestana('muestras')
  }
  const editar = (m: Muestra) => {
    setPrefill(null); setEditando(m); setFormClave((n) => n + 1)
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  return (
    <div className="campo-legible flex flex-col gap-3" data-analisis>
      <BotonLink href="/campo" variante="secundario" tamano="md" className="self-start">← Regresar a Campo</BotonLink>
      <EncabezadoModulo compacto={enAgenda} titulo="Análisis de extractor y savia" icono="gauge" subtitulo="Ca, K, Na, NO3, pH, CE y P por turno" />

      {visibles.length > 1 && (
        <div role="tablist" aria-label="Pestañas" className="flex flex-wrap gap-1 self-start rounded-xl bg-slate-100 p-1" data-pestanas>
          {visibles.map((p) => (
            <button key={p.clave} type="button" role="tab" aria-selected={pestana === p.clave} onClick={() => setPestana(p.clave)} data-pestana={p.clave}
              className={`min-h-11 rounded-lg px-3 text-sm font-semibold transition-colors ${pestana === p.clave ? 'bg-white text-brand-800 shadow-sm' : 'text-slate-600'}`}>
              {p.texto}
            </button>
          ))}
        </div>
      )}

      {enAgenda && <PantallaAgenda perfilId={perfilId} />}

      {!enAgenda && error && (
        <div className="flex flex-col gap-2" data-error>
          <Alerta tono="rojo">{error}</Alerta>
          <Boton type="button" variante="secundario" className="self-start" onClick={cargar}>Reintentar</Boton>
        </div>
      )}
      {!enAgenda && !error && !config && <ListaEsqueleto filas={4} />}

      {config && !enAgenda && pestana === 'seguimiento' && (
        <Seguimiento config={config} puedeRegistrar={puede.registrar} onAbrir={abrirMuestras} />
      )}

      {config && pestana === 'muestras' && (
        <div className="flex flex-col gap-4">
          <section className="rounded-2xl border border-slate-200/80 bg-white p-3" data-seccion-form>
            <h2 className="mb-2 text-base font-semibold text-slate-900">{editando ? `Editar muestra · ${editando.turno}` : 'Nueva muestra'}</h2>
            <FormMuestra key={formClave} config={config} turnos={turnos} prefill={prefill} editando={editando}
              onCancelar={editando ? () => { setEditando(null); setFormClave((n) => n + 1) } : undefined}
              onGuardado={(msg) => { mostrar(msg); setEditando(null); setPrefill(null); setFormClave((n) => n + 1); setRecarga((n) => n + 1) }} />
          </section>
          <ListaMuestras config={config} recarga={recarga} onEditar={editar} onAviso={(t) => mostrar(t)} />
        </div>
      )}

      {config && pestana === 'resultados' && <Resultados config={config} turnos={turnos} />}

      {config && pestana === 'configuracion' && (
        <ConfigAnalisis config={config} turnos={turnos}
          onGuardada={(c, n) => { setConfig(c); mostrar(n ? `Configuración guardada (${n} ${n === 1 ? 'cambio' : 'cambios'}).` : 'Sin cambios.') }} />
      )}

      <AvisoFlotante aviso={aviso} />
    </div>
  )
}
