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
import { autorTxt, fraseCambio, fraseDentroVisor, leerExplicacion, numTxt } from '@/lib/motores/cuadre'

type AlertaUrgente = {
  id: string
  titulo: string
  cuerpo: string
  url: string
  destino: DestinoAlerta | null
  /** 193: la explicación única del cuadre (mismos números que el aviso al autor y la ventana) */
  datos?: unknown
  creada_at: string
  estado_usuario: 'nueva' | 'leida' | 'atendida'
}

const TIPO = 'descuadre_combustible'

export function AlertaFlotante({ puedeVer, puedeAlinear }: { puedeVer: boolean; puedeAlinear: boolean }) {
  const supabase = useMemo(() => createClient(), [])
  const [alertas, setAlertas] = useState<AlertaUrgente[]>([])
  const [minimizada, setMinimizada] = useState(false)
  const [atendiendo, setAtendiendo] = useState(false)
  const [nota, setNota] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [alinear, setAlinear] = useState<string | null>(null)
  const [activo, setActivo] = useState(puedeVer)
  const { aviso, mostrar } = useAvisoFlotante()
  const vistas = useRef<Set<string>>(new Set())
  const ultima = useRef(0)

  const cargar = useCallback(async () => {
    ultima.current = Date.now()
    const { data, error: e } = await supabase.rpc('fn_alertas_listar', { p: { tipo: [TIPO], estado: ['nueva', 'leida'], limite: 10 } })
    if (e) {
      // sin permiso: se apaga para esta sesión (no se insiste); otros errores (señal): se ignoran, volverá a intentar con el próximo aviso
      if (e.code === '42501') setActivo(false)
      return
    }
    const filas = ((data as AlertaUrgente[]) ?? []).filter((a) => a.estado_usuario !== 'atendida')
    // una alerta nueva (o reabierta con otro valor) vuelve a abrir la ventana aunque estuviera minimizada
    const nueva = filas.some((a) => !vistas.current.has(`${a.id}|${a.creada_at}`))
    for (const a of filas) vistas.current.add(`${a.id}|${a.creada_at}`)
    setAlertas(filas)
    // si la persona ya tiene otra ventana abierta (p. ej. «Revisa antes de guardar»), no se le monta encima: queda el botón rojo
    if (nueva) setMinimizada(typeof document !== 'undefined' && document.querySelector('[role="dialog"][aria-modal="true"]') !== null)
  }, [supabase])

  // bucle-ok: una carga al abrir la app; después solo cuando Realtime avisa (con freno) o al volver a la ventana
  useEffect(() => {
    if (!activo) return
    const t = setTimeout(() => void cargar(), 3000)
    return () => clearTimeout(t)
  }, [activo, cargar])
  useAvisosCambios({ tablas: ['alertas'], alCambiar: cargar, habilitado: activo, ultima: () => ultima.current })

  const actual = alertas[0] ?? null
  if (!activo) return null
  if (!actual) return <AvisoFlotante aviso={aviso} />   // la alerta ya se atendió: queda solo el aviso «Listo»
  const tanqueId = actual.destino?.tanque_id ?? null

  async function atender() {
    if (!actual || ocupado) return
    setOcupado(true)
    setError(null)
    const { error: e } = await supabase.rpc('fn_alertas_marcar', { p_ids: [actual.id], p_accion: 'atendida', p_nota: nota.trim() || null })
    setOcupado(false)
    if (e) {
      setError('No se pudo guardar. Intenta de nuevo.')
      return
    }
    setAtendiendo(false)
    setNota('')
    await cargar()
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
          className="fixed inset-x-3 bottom-20 z-30 mx-auto flex min-h-11 max-w-md items-center justify-center gap-2 rounded-xl bg-red-600 px-4 text-sm font-semibold text-white shadow-lg"
          data-alerta-flotante-chip
        >
          Revisar urgente · {alertas.length}
        </button>
      )}
      <Modal abierto={!minimizada && !alinear} titulo="Revisar urgente" onCerrar={() => setMinimizada(true)}>
        <div className="flex flex-col gap-3" data-alerta-flotante={actual.id}>
          <div className="rounded-xl bg-red-50 p-3 ring-1 ring-inset ring-red-600/20" role="alert">
            <p className="text-base font-semibold text-red-900">{tituloAlerta(actual.titulo)}</p>
            <ExplicacionAlerta datos={actual.datos} cuerpo={actual.cuerpo} />
            <p className="mt-1 text-xs text-red-800">
              {haceCuanto(actual.creada_at)}
              {alertas.length > 1 ? ` · 1 de ${alertas.length}` : ''}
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
          onAlineado={(a) => {
            mostrar(a === 0 ? 'Ya cuadraba: no hubo nada que alinear.' : 'Listo: el tanque quedó igual al visor.')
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

/** Cifra titular (cuánto cambió el tanque) y el detalle, de `alertas.datos`; si la alerta es vieja, su texto. */
function ExplicacionAlerta({ datos, cuerpo }: { datos: unknown; cuerpo: string }) {
  const e = leerExplicacion(datos)
  if (!e) return <p className="mt-1 text-sm text-red-900">{cuerpo}</p>
  const sinCuadrar = Math.abs(e.ajuste) < 0.005 && e.diferencia !== undefined && Math.abs(e.diferencia) > 0.005
  return (
    <div className="mt-1 flex flex-col gap-1 text-sm text-red-900" data-alerta-explicacion>
      <p className="text-base font-bold" data-alerta-cambio={e.cambio}>
        {sinCuadrar
          ? `Tiene ${numTxt(e.saldo_despues)} gal y el visor dice ${numTxt(e.visor ?? 0)} (${(e.diferencia ?? 0) < 0 ? 'faltan' : 'sobran'} ${numTxt(Math.abs(e.diferencia ?? 0))}).`
          : `El tanque ${fraseCambio(e)}.`}
      </p>
      {fraseDentroVisor(e, false) && <p>{fraseDentroVisor(e, false)}</p>}
      <p>
        {e.verbo ?? 'Operación'} de {autorTxt(e.autor)}
        {e.a_nombre_de ? ` (a nombre de ${e.a_nombre_de})` : ''}
        {e.recibido ? ` · ${numTxt(Math.abs(e.recibido))} gal` : ''}
      </p>
    </div>
  )
}
