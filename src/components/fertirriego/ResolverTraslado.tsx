'use client'

/**
 * Las decisiones sobre un traslado:
 *   autorizar / no autorizar (quien autoriza) · recibir con lo que llegó / rechazar (la estación de destino)
 *   · cancelar (quien lo creó, antes de que lo autoricen).
 * La base vuelve a revisar todo (quién, en qué estado está, cantidades).
 */

import { useState } from 'react'
import { AreaTexto, Campo } from '@/components/ui/Primitivos'
import { cantidad } from '@/lib/fertirriego/calculos'
import { crearOperacion } from '@/lib/fertirriego/operaciones'
import type { EstadoCampo, Estacion, Operacion, Persona, Traslado } from '@/lib/fertirriego/tipos'
import { BotonCalculadora } from './Calculadora'
import { Ticket } from '@/components/campo/kit'
import { MarcoRegistro } from './MarcoRegistro'

export type AccionTraslado = 'autorizar' | 'no_autorizar' | 'aceptar' | 'rechazar' | 'cancelar'

/** Lo que se va a hacer, en una frase (para que se entienda QUÉ se está decidiendo). */
const FRASE: Record<AccionTraslado, string> = {
  autorizar: 'Vas a AUTORIZAR que salgan estos productos.',
  no_autorizar: 'Vas a NO AUTORIZAR este traslado. No sale nada.',
  aceptar: 'Vas a RECIBIR estos productos en tu bodega.',
  rechazar: 'Vas a RECHAZAR este traslado. Los productos vuelven a la estación que los mandó.',
  cancelar: 'Vas a CANCELAR este traslado.',
}
const BOTON: Record<AccionTraslado, string> = {
  autorizar: '✔ Autorizar',
  no_autorizar: '✖ No autorizar',
  aceptar: '✔ Recibir',
  rechazar: '✖ Rechazar',
  cancelar: 'Cancelar traslado',
}
const NEGATIVA = (a: AccionTraslado) => a === 'no_autorizar' || a === 'rechazar' || a === 'cancelar'

const TITULO: Record<AccionTraslado, string> = {
  autorizar: 'Autorizar traslado',
  no_autorizar: 'No autorizar traslado',
  aceptar: 'Recibir traslado',
  rechazar: 'Rechazar traslado',
  cancelar: 'Cancelar traslado',
}

export function ResolverTraslado({
  estado,
  estacion,
  yo,
  traslado,
  accion,
  registrar,
  onCerrar,
  onGuardado,
}: {
  estado: EstadoCampo
  /** La estación sobre la que se actúa (origen para autorizar/cancelar; destino para recibir/rechazar). */
  estacion: Estacion
  yo: Persona
  traslado: Traslado
  accion: AccionTraslado
  registrar: (...ops: Operacion[]) => Promise<void>
  onCerrar: () => void
  onGuardado: (m: string) => void
}) {
  const [nota, setNota] = useState('')
  const [recibido, setRecibido] = useState<Record<string, string>>(() =>
    Object.fromEntries((traslado.lineas ?? []).map((l) => [l.material_id, String(l.cantidad_enviada)]))
  )
  const material = (id: string) => estado.materiales.find((m) => m.id === id)
  const sinCustodia = accion === 'autorizar' || accion === 'no_autorizar' || accion === 'cancelar'

  return (
    <MarcoRegistro
      titulo={TITULO[accion]}
      estacion={estacion}
      yo={yo}
      sinCustodia={sinCustodia}
      permiso={accion === 'cancelar' ? 'trasladar' : 'autorizar_traslado'}
      registrar={registrar}
      onCerrar={onCerrar}
      onGuardado={onGuardado}
      textoGuardar={BOTON[accion]}
      fondoSuave
      construir={({ ubicacion, enNombreDe }) => {
        if ((accion === 'rechazar' || accion === 'no_autorizar') && !nota.trim()) return 'Escribe el motivo.'
        const base = { traslado_id: traslado.id, nota: nota.trim() || null }
        const resumen = `${TITULO[accion]} · ${traslado.origen} → ${traslado.destino}`
        switch (accion) {
          case 'autorizar':
          case 'no_autorizar':
            return [crearOperacion('traslado_autorizar', { ...base, aprobar: accion === 'autorizar' }, { ubicacion, resumen })]
          case 'cancelar':
            return [crearOperacion('traslado_cancelar', { ...base, motivo: nota.trim() || null }, { ubicacion, resumen })]
          case 'rechazar':
            return [crearOperacion('traslado_rechazar', { ...base, estacion_id: estacion.id }, { ubicacion, enNombreDe, resumen })]
          case 'aceptar': {
            const lineas = []
            for (const l of traslado.lineas ?? []) {
              const n = Number((recibido[l.material_id] ?? '').replace(',', '.'))
              if (!Number.isFinite(n) || n < 0 || n > l.cantidad_enviada) {
                return `Lo recibido de ${material(l.material_id)?.descripcion ?? 'un producto'} debe estar entre 0 y ${cantidad(l.cantidad_enviada)}.`
              }
              lineas.push({ material_id: l.material_id, cantidad_recibida: Math.round(n * 10000) / 10000 })
            }
            return [crearOperacion('traslado_aceptar', { ...base, estacion_id: estacion.id, lineas }, { ubicacion, enNombreDe, resumen })]
          }
        }
      }}
    >
      <p className={`rounded-xl px-3.5 py-3 text-lg font-bold ring-2 ring-inset ${NEGATIVA(accion) ? 'bg-red-50 text-red-900 ring-red-400' : 'bg-brand-50 text-slate-900 ring-brand-600/50'}`} data-frase-traslado>
        {FRASE[accion]}
      </p>
      <div data-detalle-traslado>
        <Ticket
          titulo="Traslado de productos"
          filas={[
            { etiqueta: 'De', valor: traslado.origen },
            { etiqueta: 'A', valor: traslado.destino },
            { etiqueta: 'Motivo', valor: traslado.motivo },
            { etiqueta: 'Lo pidió', valor: traslado.creador ?? '—' },
            { etiqueta: 'Autoriza', valor: traslado.autorizador ?? '—' },
          ]}
          encabezadoLineas={accion === 'aceptar' ? 'Producto · enviado' : 'Producto · cantidad'}
          lineas={(traslado.lineas ?? []).map((l) => ({
            nombre: material(l.material_id)?.descripcion ?? 'Producto',
            cantidad: `${cantidad(l.cantidad_enviada)} ${material(l.material_id)?.unidad ?? ''}`.trim(),
          }))}
        />
      </div>

      {accion === 'aceptar' && (
        <Campo etiqueta="¿Cuánto llegó de cada uno?" requerido como="div">
          <div className="flex flex-col gap-3">
            {(traslado.lineas ?? []).map((l, i) => {
              const completo = (recibido[l.material_id] ?? '') === String(l.cantidad_enviada)
              return (
                <div key={l.material_id} className={`flex flex-col gap-2 rounded-xl bg-white p-3 shadow-sm ring-2 ring-inset ${completo ? 'ring-slate-300' : 'ring-red-400'}`}>
                  <p className="flex items-baseline justify-between gap-2">
                    <span className="min-w-0 break-words text-lg font-bold text-slate-900">{material(l.material_id)?.descripcion}</span>
                    <span className="shrink-0 text-xl font-extrabold tabular-nums text-slate-900">
                      {cantidad(l.cantidad_enviada)} <span className="text-base font-bold text-slate-700">{material(l.material_id)?.unidad}</span>
                    </span>
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button type="button" aria-pressed={completo} onClick={() => setRecibido({ ...recibido, [l.material_id]: String(l.cantidad_enviada) })} className={`min-h-14 rounded-xl text-base font-bold ring-2 ring-inset ${completo ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-800 ring-slate-300'}`}>
                      ✔ Llegó completo
                    </button>
                    <button type="button" aria-pressed={!completo} onClick={() => setRecibido({ ...recibido, [l.material_id]: completo ? '' : recibido[l.material_id] })} className={`min-h-14 rounded-xl text-base font-bold ring-2 ring-inset ${!completo ? 'bg-red-700 text-white ring-red-700' : 'bg-white text-red-800 ring-red-300'}`}>
                      ✖ Llegó menos
                    </button>
                  </div>
                  {!completo && (
                    <div className="flex items-center gap-2">
                      <span className="text-base font-bold text-slate-900">Llegó</span>
                      <input
                        inputMode="decimal"
                        value={recibido[l.material_id] ?? ''}
                        onChange={(e) => setRecibido({ ...recibido, [l.material_id]: e.target.value.replace(/[^\d.,]/g, '') })}
                        data-recibido={i}
                        placeholder="0"
                        className="min-h-12 w-28 rounded-xl border-2 border-red-300 bg-white px-3 text-right text-xl font-bold tabular-nums"
                      />
                      <BotonCalculadora unidad={material(l.material_id)?.unidad} onUsar={(valor) => setRecibido((r2) => ({ ...r2, [l.material_id]: valor }))} />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </Campo>
      )}

      <Campo etiqueta={accion === 'rechazar' || accion === 'no_autorizar' ? 'Motivo' : 'Nota (opcional)'} requerido={accion === 'rechazar' || accion === 'no_autorizar'}>
        <AreaTexto value={nota} onChange={(e) => setNota(e.target.value)} rows={2} data-nota-traslado />
      </Campo>
    </MarcoRegistro>
  )
}
