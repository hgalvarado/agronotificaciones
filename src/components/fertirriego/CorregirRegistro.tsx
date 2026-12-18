'use client'

/**
 * sql/170 · «Corregir» un registro de Fertirriego: abre el MISMO formulario del tipo, lleno con el original, dentro de
 * ProveedorCorreccion (MarcoRegistro pide el motivo y guarda en línea con fn_fert_corregir).
 * Tipos: aplicación (también histórica), recepción (con envases), envases sueltos y conteo. Las horas se corrigen
 * desde su propio formulario (FormBitacora).
 */

import { useEffect, useMemo } from 'react'
import { aEntradaLocal, hoyIso } from '@/lib/fechas/zona'
import { fijosDe, inicialAplicacion, inicialConteo, inicialRecepcion, type LlamadaCorregir, type TipoCorregible } from '@/lib/fertirriego/corregir'
import { nuevoId } from '@/lib/fertirriego/operaciones'
import type { Chofer, EstadoCampo, Estacion, Operacion, Persona, Vehiculo } from '@/lib/fertirriego/tipos'
import { ProveedorCorreccion, type ContextoCorreccion } from './Correccion'
import { useEsAdmin } from '@/lib/fertirriego/useEsAdmin'
import { FormAplicacion } from './FormAplicacion'
import { FormConteo } from './FormConteo'
import { FormEnvases } from './FormEnvases'
import { FormRecepcion } from './FormRecepcion'
import { movimientosConocidos } from '@/lib/fertirriego/porPartes'

export function CorregirRegistro({
  estado,
  estacion,
  yo,
  cola,
  saldos,
  saldosEnvases,
  choferesPendientes,
  vehiculosPendientes,
  documentoTipo,
  documentoId,
  corregir,
  registrar,
  onCerrar,
  onGuardado,
  cargarTurno,
}: {
  estado: EstadoCampo
  estacion: Estacion
  yo: Persona
  cola: Operacion[]
  saldos: Map<string, number>
  saldosEnvases?: Map<string, number>
  choferesPendientes: Chofer[]
  vehiculosPendientes: Vehiculo[]
  documentoTipo: string
  documentoId: string
  corregir: (llamada: LlamadaCorregir) => Promise<void>
  registrar: (...ops: Operacion[]) => Promise<void>
  onCerrar: () => void
  onGuardado: (m: string) => void
  /** 232: baja el plan y las aplicaciones completos del turno que se corrige. */
  cargarTurno?: (turnoId: string) => void
}) {
  const aplicacion = documentoTipo === 'aplicacion' ? estado.aplicaciones.find((a) => a.id === documentoId) : undefined
  const recepcion = documentoTipo === 'recepcion' ? estado.recepciones.find((r) => r.id === documentoId) : undefined
  const conteo = documentoTipo === 'conteo' ? (estado.conteos ?? []).find((c) => c.id === documentoId) : undefined
  const tipo: TipoCorregible | null = aplicacion ? (aplicacion.historica ? 'aplicacion_historica' : 'aplicacion') : recepcion ? 'recepcion' : conteo ? 'conteo' : null
  const doc = aplicacion ?? recepcion ?? conteo
  const esAdmin = useEsAdmin()

  // Se calcula UNA vez al abrir: el formulario guarda lo que se escribe en su propio estado
  const valor = useMemo<ContextoCorreccion | null>(
    () =>
      tipo && doc
        ? { tipo, documentoId, ejecutor: aplicacion?.ejecutor_id ?? null, fijos: fijosDe(tipo, doc), motivoOpcional: esAdmin, enviar: corregir }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tipo, documentoId, esAdmin]
  )
  const inicial = useMemo(() => {
    if (aplicacion) return { aplicacion: inicialAplicacion(aplicacion, nuevoId) }
    if (recepcion) {
      const lineas = movimientosConocidos(estado)
        .filter((m) => m.documento_id === recepcion.id && m.tipo === 'RECEPCION')
        .map((m) => ({ material_id: m.material_id, cantidad: m.cantidad }))
      return { recepcion: inicialRecepcion(recepcion, lineas, nuevoId, (iso) => aEntradaLocal(iso)) }
    }
    if (conteo) {
      const envases = [...new Set((estado.envases_movimientos ?? []).filter((m) => m.documento_id === conteo.id && m.motivo === 'CONTEO').map((m) => m.envase_id))]
      return { conteo: inicialConteo(conteo, envases, saldosEnvases) }
    }
    return null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentoId])

  const falta = !valor || !inicial
  useEffect(() => {
    if (!falta) return
    onGuardado('Ese registro ya no está en el teléfono: actualiza y vuelve a intentarlo.')
    onCerrar()
    // solo al abrir
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])
  if (falta) return null

  const permisoHistorico = aplicacion?.historica
    ? { id: 'corregir', estacion_id: estacion.id, hasta: hoyIso(), dias_restantes: 0, nota: null }
    : undefined

  return (
    <ProveedorCorreccion valor={valor}>
      {inicial.aplicacion && (
        <FormAplicacion
          estado={estado}
          cola={cola}
          estacion={estacion}
          yo={yo}
          saldos={saldos}
          historico={permisoHistorico}
          inicial={inicial.aplicacion}
          registrar={registrar}
          onCerrar={onCerrar}
          onGuardado={onGuardado}
          cargarTurno={cargarTurno}
        />
      )}
      {inicial.recepcion &&
        (recepcion?.solo_envases ? (
          <FormEnvases
            estado={estado}
            estacion={estacion}
            yo={yo}
            saldosEnvases={saldosEnvases}
            choferesPendientes={choferesPendientes}
            vehiculosPendientes={vehiculosPendientes}
            inicial={inicial.recepcion}
            registrar={registrar}
            onCerrar={onCerrar}
            onGuardado={onGuardado}
          />
        ) : (
          <FormRecepcion
            estado={estado}
            estacion={estacion}
            yo={yo}
            saldos={saldos}
            saldosEnvases={saldosEnvases}
            choferesPendientes={choferesPendientes}
            vehiculosPendientes={vehiculosPendientes}
            inicial={inicial.recepcion}
            registrar={registrar}
            onCerrar={onCerrar}
            onGuardado={onGuardado}
          />
        ))}
      {inicial.conteo && (
        <FormConteo
          estado={estado}
          estacion={estacion}
          yo={yo}
          saldos={saldos}
          saldosEnvases={saldosEnvases}
          inicial={inicial.conteo}
          registrar={registrar}
          onCerrar={onCerrar}
          onGuardado={onGuardado}
        />
      )}
    </ProveedorCorreccion>
  )
}
