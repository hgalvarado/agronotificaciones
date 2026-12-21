'use client'

/**
 * sql/179 · Cambiar el motor que usa un tanque (misma estación, sin traslado; el diésel se queda en el tanque).
 * El motor que lo tenía queda sin tanque; el tanque anterior del motor elegido queda libre. Un solo Guardar.
 */

import { useMemo, useState } from 'react'
import { AreaTexto, Campo } from '@/components/ui/Primitivos'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { aEntradaLocal, ahoraIso, deEntradaLocal } from '@/lib/fechas/zona'
import { claveBorrador, useAutoguardado, useBorrador } from '@/lib/fertirriego/borrador'
import { crearOperacion } from '@/lib/fertirriego/operaciones'
import type { Estacion, Operacion, Persona } from '@/lib/fertirriego/tipos'
import { motoresParaCambioTanque, type EstadoMotores, type TanqueFijo } from '@/lib/motores/estado'
import { armarCambioTanque } from '@/lib/motores/registroDiario'
import { MarcoRegistro } from '@/components/fertirriego/MarcoRegistro'

type Datos = { motor: string; fechaHora: string; motivo: string }

export function FormCambiarTanque({
  tanque,
  estado,
  estacion,
  yo,
  registrar,
  onCerrar,
  onGuardado,
}: {
  tanque: TanqueFijo
  estado: EstadoMotores
  estacion: Estacion
  yo: Persona
  registrar: (...ops: Operacion[]) => Promise<void>
  onCerrar: () => void
  onGuardado: (m: string) => void
}) {
  const borrador = useBorrador<Datos>(claveBorrador('motor_cambiar_tanque', yo.id, estacion.id, tanque.id))
  const b = borrador.inicial
  const [motor, setMotor] = useState(b?.motor ?? '')
  const [fechaHora, setFechaHora] = useState(b?.fechaHora ?? aEntradaLocal(ahoraIso()))
  const [motivo, setMotivo] = useState(b?.motivo ?? '')
  useAutoguardado(borrador, { motor, fechaHora, motivo })

  const actual = estado.motores.find((m) => m.equipo_id === tanque.motor_equipo_id) ?? null
  const candidatos = useMemo(() => motoresParaCambioTanque(estado, estacion.id, tanque.motor_equipo_id ?? null), [estado, estacion.id, tanque.motor_equipo_id])
  const elegido = candidatos.find((m) => m.equipo_id === motor) ?? null

  return (
    <MarcoRegistro
      titulo={`Cambiar de motor · ${tanque.nombre}`}
      guia={{ id: 'motor_tanque', paso: '1' }}
      textoGuardar="Guardar"
      textoCancelar="Regresar"
      estacion={estacion}
      yo={yo}
      registrar={registrar}
      onCerrar={onCerrar}
      onGuardado={onGuardado}
      borrador={borrador}
      sinCustodia
      construir={({ ubicacion, enNombreDe }) => {
        const fh = deEntradaLocal(fechaHora)
        if (!fh) return 'Falta la fecha y hora.'
        const a = armarCambioTanque({ tanqueId: tanque.id, equipoId: motor, estacionId: estacion.id, fechaHora: fh, motivo })
        if ('error' in a) return a.error
        return [crearOperacion(a.operacion, a.datos, { ubicacion, enNombreDe, resumen: `Cambio de tanque · ${tanque.nombre} → ${elegido?.codigo ?? ''}` })]
      }}
    >
      <p className="rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-800" data-ayuda-cambiar-tanque>
        {actual ? `${tanque.nombre} deja a ${actual.codigo} y lo usa el motor que elijas. ` : `${tanque.nombre} no tiene motor. `}
        El diésel se queda en el tanque.
      </p>

      <Campo etiqueta="Motor que usará este tanque" requerido>
        {candidatos.length > 0 ? (
          <div data-selector-motor-tanque>
            <SelectorBuscable
              valor={motor}
              opciones={candidatos.map((m) => ({ id: m.equipo_id, titulo: m.codigo, subtitulo: m.tanque ? `Hoy usa ${m.tanque.nombre}` : 'Sin tanque' }))}
              onCambiar={setMotor}
              placeholder="Elegir motor…"
              etiquetaBusqueda="Buscar motor"
              permitirVacio={false}
            />
          </div>
        ) : (
          <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-inset ring-amber-600/20" data-sin-motores-tanque>
            No hay otro motor en esta estación.
          </p>
        )}
        {elegido && (
          <p className="mt-1 text-sm text-slate-700" data-efecto-cambio>
            {elegido.tanque ? `${elegido.tanque.nombre} queda libre. ` : ''}
            {actual ? `${actual.codigo} queda sin tanque.` : ''}
          </p>
        )}
      </Campo>

      <Campo etiqueta="Motivo (opcional)">
        <AreaTexto value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} data-motivo-cambio-tanque />
      </Campo>

      <Campo etiqueta="Fecha y hora" requerido>
        <input type="datetime-local" value={fechaHora} onChange={(e) => setFechaHora(e.target.value)} aria-label="Fecha y hora" data-fecha-hora
          className="min-h-11 w-60 rounded-lg border border-slate-200 bg-white px-3 py-2 text-base focus:border-brand-600 focus:outline-none" />
      </Campo>
    </MarcoRegistro>
  )
}
