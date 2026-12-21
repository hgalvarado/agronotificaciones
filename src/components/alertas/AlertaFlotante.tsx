'use client'

/**
 * Alerta flotante «Revisar urgente» (sql/188): sale en CUALQUIER pantalla, por Realtime sobre `alertas`, para quien tiene
 * «Alertas · Ver». Una ventana por alerta de descuadre abierta; se queda hasta que alguien la atiende («Atender» con nota,
 * «Alinear con el visor» o «Ir al registro»). «Cerrar» la baja a un botón fijo abajo, no la descarta.
 * Frenos: `useAvisosCambios` (mínimo 15 s entre consultas, disyuntor); una sola consulta liviana por aviso.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import { Alerta, AreaTexto, Boton } from '@/components/ui/Primitivos'
import { Modal } from '@/components/ui/Modal'
import { AvisoFlotante, useAvisoFlotante } from '@/components/ui/AvisoFlotante'
import { AlinearVisor } from '@/components/motores/AlinearVisor'
import { useAvisosCambios } from '@/lib/datos/useAvisosCambios'
import { haceCuanto, urlDeAlerta, type DestinoAlerta } from '@/lib/alertas/destinos'
import { esAutorAlerta, textoAlerta } from '@/lib/motores/cuadre'
import { useAccionUnica } from '@/lib/ui/useAccionUnica'

type AlertaUrgente = {
  id: string
  titulo: string
  cuerpo: string
  url: string
  destino: DestinoAlerta | null
  /** 193: la explicación única del cuadre (mismos números que el aviso al autor y la ventana) */
  datos?: unknown
  creada_at: string
  /** 194: sube cuando cambia el valor de la alerta; la ventana vuelve a salir */
  version?: number
  /** 194: última vez que cambió (el «hace N min» se cuenta desde aquí) */
  actualizada_at?: string
  estado_usuario: 'nueva' | 'leida' | 'atendida'
}

/** Identidad de una alerta para «ya la vi»: id + versión (si la base no la trae, la fecha). */
const claveVista = (a: AlertaUrgente) => `${a.id}|${a.version ?? a.creada_at}`

const TIPO = 'descuadre_combustible'

export function AlertaFlotante({ yoId, puedeVer, puedeAlinear }: { yoId?: string; puedeVer: boolean; puedeAlinear: boolean }) {
  const supabase = useMemo(() => createClient(), [])
  const [alertas, setAlertas] = useState<AlertaUrgente[]>([])
  const [minimizada, setMinimizada] = useState(false)
  const [indice, setIndice] = useState(0) // cuál de las alertas urgentes se está viendo
  const [atendiendo, setAtendiendo] = useState(false)
  const [nota, setNota] = useState('')
  const { ocupado, ejecutar } = useAccionUnica()
  const [error, setError] = useState<string | null>(null)
  const [alinear, setAlinear] = useState<string | null>(null)
  const [activo, setActivo] = useState(puedeVer)
  const { aviso, mostrar } = useAvisoFlotante()
  const vistas = useRef<Set<string>>(new Set())
  const ultima = useRef(0)

  const cargar = useCallback(async () => {
    ultima.current = Date.now()
    const { data, error: e } = await supabase.rpc('fn_alertas_listar', { p: { tipo: [TIPO], estado: ['nueva'], limite: 10 } })
    if (e) {
      // sin permiso: se apaga para esta sesión (no se insiste); otros errores (señal): se ignoran, volverá a intentar con el próximo aviso
      if (e.code === '42501') setActivo(false)
      return
    }
    // 194: quien causó el descuadre no recibe «Revisar urgente» de su propia operación (ya tiene su aviso ámbar)
    const filas = ((data as AlertaUrgente[]) ?? []).filter((a) => a.estado_usuario !== 'atendida' && !esAutorAlerta(a, yoId))
    // una alerta nueva (o la misma con otro valor: versión nueva) vuelve a abrir la ventana aunque estuviera minimizada
    const nueva = filas.some((a) => !vistas.current.has(claveVista(a)))
    for (const a of filas) vistas.current.add(claveVista(a))
    setAlertas(filas)
    // si la persona ya tiene otra ventana abierta (p. ej. «Revisa antes de guardar»), no se le monta encima: queda el botón rojo
    if (nueva) setMinimizada(typeof document !== 'undefined' && document.querySelector('[role="dialog"][aria-modal="true"]') !== null)
  }, [supabase, yoId])

  // bucle-ok: una carga al abrir la app; después solo cuando Realtime avisa (con freno) o al volver a la ventana
  useEffect(() => {
    if (!activo) return
    const t = setTimeout(() => void cargar(), 3000)
    return () => clearTimeout(t)
  }, [activo, cargar])
  useAvisosCambios({ tablas: ['alertas'], alCambiar: cargar, habilitado: activo, ultima: () => ultima.current })

  const actual = alertas[Math.min(indice, Math.max(alertas.length - 1, 0))] ?? null
  // F5: con el botón rojo a la vista la página reserva espacio abajo (no tapa «Recibir combustible» ni los botones de la estación)
  const chip = activo && Boolean(actual) && minimizada && !alinear
  useEffect(() => {
    if (!chip) return
    const previo = document.body.style.paddingBottom
    document.body.style.paddingBottom = '4.5rem'
    return () => {
      document.body.style.paddingBottom = previo
    }
  }, [chip])
  if (!activo) return null
  if (!actual) return <AvisoFlotante aviso={aviso} />   // la alerta ya se atendió: queda solo el aviso «Listo»
  const tanqueId = actual.destino?.tanque_id ?? null

  function atender() {
    return ejecutar(async () => {
      if (!actual) return
      setError(null)
      const { error: e } = await supabase.rpc('fn_alertas_marcar', { p_ids: [actual.id], p_accion: 'atendida', p_nota: nota.trim() || null })
      if (e) {
        setError(/propia operación/.test(e.message) ? 'Este aviso es de tu propia operación: lo revisa tu supervisor.' : 'No se pudo guardar. Intenta de nuevo.')
        return
      }
      setAtendiendo(false)
      setNota('')
      await cargar()
    })
  }

  async function marcarLeida() {
    if (!actual) return
    await supabase.rpc('fn_alertas_marcar', { p_ids: [actual.id], p_accion: 'leida', p_nota: null })
  }

  return (
    <>
      {minimizada && !alinear && (
        <button
          type="button"
          onClick={() => setMinimizada(false)}
          className="fixed bottom-20 right-3 z-30 flex min-h-11 items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white shadow-lg lg:bottom-4"
          data-alerta-flotante-chip
        >
          Revisar urgente · {alertas.length}
        </button>
      )}
      <Modal abierto={!minimizada && !alinear} titulo="Revisar urgente" onCerrar={() => setMinimizada(true)}>
        <div className="flex flex-col gap-3" data-alerta-flotante={actual.id}>
          {alertas.length > 1 && (
            <div className="flex flex-col gap-1.5" data-alertas-lista>
              <p className="text-sm font-bold text-slate-900">{alertas.length} alertas urgentes. Toca una para verla:</p>
              {alertas.map((a, i) => {
                const es = a.id === actual.id
                return (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => { setIndice(i); setAtendiendo(false); setError(null) }}
                    aria-pressed={es}
                    data-alerta-item={a.id}
                    className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-3 py-1.5 text-left text-sm ring-1 ring-inset ${es ? 'bg-red-600 font-bold text-white ring-red-700' : 'bg-white font-semibold text-slate-900 ring-slate-300 active:bg-slate-50'}`}
                  >
                    <span className="min-w-0">{tituloAlerta(a.titulo)}</span>
                    <span className={`shrink-0 text-xs font-normal ${es ? 'text-red-50' : 'text-slate-600'}`}>{haceCuanto(a.actualizada_at ?? a.creada_at)}</span>
                  </button>
                )
              })}
            </div>
          )}
          <div className="rounded-xl bg-red-50 p-3 ring-1 ring-inset ring-red-600/20" role="alert">
            <p className="text-base font-semibold text-red-900">{tituloAlerta(actual.titulo)}</p>
            <p className="mt-1 text-sm text-red-900" data-alerta-explicacion>{textoAlerta(actual)}</p>
            <p className="mt-1 text-xs text-red-800">
              {haceCuanto(actual.actualizada_at ?? actual.creada_at)}
            </p>
          </div>
          {error && <Alerta tono="rojo">{error}</Alerta>}
          {atendiendo ? (
            <>
              <label className="flex flex-col gap-1 text-sm font-semibold text-slate-700">
                Nota (qué se hizo)
                <AreaTexto rows={3} value={nota} onChange={(e) => setNota(e.target.value)} maxLength={200} data-alerta-nota />
              </label>
              <Boton className="min-h-14 w-full text-base" disabled={ocupado} onClick={() => void atender()} data-alerta-atender-guardar>
                {ocupado ? 'Guardando…' : 'Guardar'}
              </Boton>
              <Boton variante="fantasma" className="min-h-11" onClick={() => setAtendiendo(false)}>
                Regresar
              </Boton>
            </>
          ) : (
            <>
              <Link
                href={urlDeAlerta(actual)}
                onClick={() => {
                  void marcarLeida()
                  setMinimizada(true)
                }}
                className="inline-flex min-h-14 w-full items-center justify-center rounded-xl bg-brand-700 px-5 text-base font-semibold text-white shadow-[var(--shadow-raised)] hover:bg-brand-800"
                data-alerta-ir
              >
                Ir al registro
              </Link>
              {puedeAlinear && tanqueId && (
                <Boton variante="secundario" className="min-h-11 w-full" onClick={() => setAlinear(tanqueId)} data-alerta-alinear>
                  Alinear con el visor
                </Boton>
              )}
              <Boton variante="secundario" className="min-h-11 w-full" onClick={() => setAtendiendo(true)} data-alerta-atender>
                Atender
              </Boton>
              <Boton variante="fantasma" className="min-h-11" onClick={() => setMinimizada(true)} data-alerta-cerrar>
                Cerrar
              </Boton>
            </>
          )}
        </div>
      </Modal>
      {alinear && (
        <AlinearVisor
          tanqueId={alinear}
          onCerrar={() => setAlinear(null)}
          onAlineado={() => {
            // la confirmación solo existe si había diferencia: el resultado siempre es «quedó igual al visor» (F8)
            mostrar('Listo: el tanque quedó igual al visor.')
            void cargar()
          }}
        />
      )}
      <AvisoFlotante aviso={aviso} />
    </>
  )
}

/** «Revisar urgente: descuadre en X» (alertas viejas) → «Descuadre en X»: sin el prefijo y con mayúscula. */
export function tituloAlerta(t: string): string {
  const x = t.replace(/^Revisar urgente:\s*/i, '')
  return x.charAt(0).toLocaleUpperCase('es') + x.slice(1)
}
