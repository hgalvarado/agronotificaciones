'use client'

/**
 * «Envíos»: lo que está guardado en el teléfono esperando señal, lo que la base rechazó y lo que llegó con
 * observaciones (marcas para revisar). Un rechazo muestra UNA frase y sus botones (Corregir, Enviar otra vez, Quitar de mi
 * lista). Al administrador le llega solo (sql/253): no hay que pedir ayuda.
 */

import { useState } from 'react'
import { Alerta, Boton, Insignia } from '@/components/ui/Primitivos'
import { fechaDelHecho, fechaHoraHonduras } from '@/lib/campo/fechaHecho'
import { explicarEnvio, fraseCorta } from '@/lib/fertirriego/errorEnvio'
import { nombreObservacion, observacionesVisibles } from '@/lib/fertirriego/operaciones'
import type { EstadoCampo, Operacion } from '@/lib/fertirriego/tipos'

export const NOMBRE_TIPO: Record<string, string> = {
  recepcion: 'Recepción',
  aplicacion: 'Aplicación',
  aplicacion_historica: 'Aplicación histórica (registro inicial)',
  bitacora: 'Bitácora de riego',
  conteo: 'Conteo',
  devolucion: 'Devolución',
  devolucion_bodega: 'Devolución a bodega',
  aplicacion_lote: 'Aplicación por lote',
  correccion: 'Corrección',
  motor_asignar: 'Movimiento de motor',
  motor_retiro: 'Retiro de motor',
  motor_registro_diario: 'Registro diario del motor',
  motor_mantenimiento: 'Mantenimiento de motor',
  diesel_recibir: 'Diésel recibido',
  diesel_devolver: 'Diésel devuelto a bodega',
  anulacion: 'Anulación',
  chofer: 'Chofer nuevo',
  vehiculo: 'Vehículo nuevo',
  relevo_entregar: 'Entrega de estación',
  relevo_recibir: 'Recepción de estación',
  relevo_cancelar: 'Cancelar entrega',
  relevo_rechazar: 'No recibir la estación',
  traslado_crear: 'Traslado',
  traslado_autorizar: 'Autorización de traslado',
  traslado_aceptar: 'Recepción de traslado',
  traslado_rechazar: 'Rechazo de traslado',
  traslado_cancelar: 'Cancelar traslado',
}

export function VistaEnvios({
  estado,
  cola,
  enLinea,
  sincronizando,
  onSincronizar,
  onDescartar,
  onReintentar,
  onCorregir,
}: {
  estado: EstadoCampo | null
  cola: Operacion[]
  enLinea: boolean
  sincronizando: boolean
  onSincronizar: () => void
  onDescartar: (id: string) => void
  onReintentar?: (id: string) => void
  /** Abre el formulario de ese tipo para volver a registrarlo bien. Si no se da, el botón no sale. */
  onCorregir?: (o: Operacion) => void
}) {
  const [confirmando, setConfirmando] = useState<string | null>(null)
  const pendientes = cola.filter((o) => o.estado_local === 'PENDIENTE')
  const rechazados = cola.filter((o) => o.estado_local === 'RECHAZADO')
  const observados = (estado?.mis_operaciones ?? []).filter((o) => o.resultado === 'ACEPTADO_CON_OBSERVACIONES').slice(0, 20)

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">
          {pendientes.length ? `${pendientes.length} por enviar (esperan señal).` : rechazados.length ? 'Nada por enviar.' : 'Todo se envió.'}
        </p>
        <Boton tamano="sm" variante="secundario" onClick={onSincronizar} disabled={sincronizando} data-sincronizar className="min-h-11">
          {sincronizando ? 'Enviando…' : enLinea ? 'Enviar ahora' : 'Reintentar'}
        </Boton>
      </div>

      {pendientes.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-xl bg-white ring-1 ring-inset ring-slate-200" data-pendientes>
          {pendientes.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <span className="min-w-0">
                <span className="block break-words text-sm font-semibold text-slate-800">{o.resumen}</span>
                <span className="block break-words text-xs text-slate-500">
                  {fechaDelHecho(o)}
                  {o.intentos ? ` · ${o.intentos} intento(s)` : ''}
                </span>
                {o.intentos >= 5 && (
                  <span className="mt-0.5 block break-words text-xs font-semibold text-amber-700">
                    Varios intentos sin enviarse: toca «Enviar ahora» con buena señal o avisa al administrador.
                  </span>
                )}
              </span>
              <Insignia tono="ambar">por enviar</Insignia>
            </li>
          ))}
        </ul>
      )}

      {rechazados.length > 0 && (
        <div data-rechazados>
          <Alerta>
            {rechazados.length === 1 ? '1 registro no se guardó.' : `${rechazados.length} registros no se guardaron.`}
          </Alerta>
          <ul className="mt-2 flex flex-col gap-2">
            {rechazados.map((o) => {
              const d = explicarEnvio({ mensaje: o.mensaje, tipo: o.tipo, observaciones: o.observaciones })
              const puedeCorregir = d.acciones.includes('corregir') && Boolean(onCorregir)
              return (
                <li key={o.id} className="rounded-xl bg-white px-3 py-3 ring-1 ring-inset ring-red-200" data-envio-rechazado={o.tipo}>
                  <p className="break-words text-sm font-bold text-slate-900">
                    {NOMBRE_TIPO[o.tipo] ?? o.tipo} · {fechaDelHecho(o)}
                  </p>
                  <p className="mt-0.5 break-words text-sm text-slate-700">{o.resumen}</p>
                  <p className="mt-1 break-words text-base font-bold text-red-800" data-motivo>{fraseCorta(o.mensaje)}</p>
                  <p className="mt-0.5 text-xs text-slate-500">El administrador ya lo puede ver.</p>

                  {confirmando === o.id ? (
                    <div className="mt-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-700" data-confirmar-descartar>
                      <p className="font-semibold">¿Quitar de tu lista? Este registro no queda guardado.</p>
                      <div className="mt-2 flex gap-2">
                        <Boton
                          tamano="sm"
                          variante="peligro"
                          className="min-h-11 flex-1"
                          onClick={() => {
                            setConfirmando(null)
                            onDescartar(o.id)
                          }}
                          data-descartar-si
                        >
                          Quitar
                        </Boton>
                        <Boton tamano="sm" variante="secundario" className="min-h-11 flex-1" onClick={() => setConfirmando(null)}>
                          Regresar
                        </Boton>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2 flex flex-col gap-2">
                      {puedeCorregir && (
                        <Boton className="min-h-12 w-full" onClick={() => onCorregir?.(o)} data-corregir>
                          Corregir
                        </Boton>
                      )}
                      {onReintentar && d.acciones.includes('reintentar') && (
                        <Boton variante={puedeCorregir ? 'secundario' : 'primario'} className="min-h-12 w-full" onClick={() => onReintentar(o.id)} data-reintentar>
                          Enviar otra vez
                        </Boton>
                      )}
                      <Boton tamano="sm" variante="secundario" className="min-h-11" onClick={() => setConfirmando(o.id)} data-descartar>
                        Quitar de mi lista
                      </Boton>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      )}

      {observados.length > 0 && (
        <div>
          <p className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-400">Llegaron con observaciones</p>
          <ul className="divide-y divide-slate-100 rounded-xl bg-white ring-1 ring-inset ring-slate-200" data-observados>
            {observados.map((o) => (
              <li key={o.id} className="px-3 py-2">
                <p className="text-sm font-semibold text-slate-800">
                  {NOMBRE_TIPO[o.tipo] ?? o.tipo} · {fechaHoraHonduras(o.recibido_en)}
                </p>
                <p className="text-xs text-amber-700">{observacionesVisibles(o.observaciones).map((x) => nombreObservacion(x)).join(' · ')}</p>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
