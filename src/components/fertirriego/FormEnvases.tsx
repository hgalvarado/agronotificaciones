'use client'

/**
 * «Envases» (piloto 2, punto 4): el camión pasa a llevarse vacíos o a dejar envases SIN entregar producto. Queda con
 * chofer (obligatorio), vehículo, quién lo registró, la hora y la ubicación. Va a la base como una recepción sin
 * productos (`lineas: []`, `envases`, `solo_envases: true`; la base lo acepta desde la 99).
 */

import { useMemo, useState } from 'react'
import { AreaTexto, Campo, Entrada } from '@/components/ui/Primitivos'
import { aEntradaLocal, ahoraIso, deEntradaLocal } from '@/lib/fechas/zona'
import { claveBorrador, useAutoguardado, useBorrador } from '@/lib/fertirriego/borrador'
import { leerEnvases } from '@/lib/fertirriego/envases'
import { crearOperacion } from '@/lib/fertirriego/operaciones'
import type { Chofer, EnvaseTipo, EstadoCampo, Estacion, Operacion, Persona, Vehiculo } from '@/lib/fertirriego/tipos'
import { BloqueEnvases, SelectorChofer, SelectorVehiculo, type ValoresEnvases } from './ChoferVehiculo'
import { MarcoRegistro } from './MarcoRegistro'
import { Ticket, fechaLegible } from '@/components/campo/kit'
import { useCorreccion } from './Correccion'

type DatosEnvases = {
  fechaHora: string
  chofer: string
  vehiculo: string
  comentario: string
  envases: ValoresEnvases
  nuevos: Operacion[]
  choferesAqui: Chofer[]
  vehiculosAqui: Vehiculo[]
  envasesAqui: EnvaseTipo[]
}

export function FormEnvases({
  estado,
  estacion,
  yo,
  saldosEnvases,
  choferesPendientes,
  vehiculosPendientes,
  inicial,
  registrar,
  onCerrar,
  onGuardado,
}: {
  /** sql/170 · Corregir: la recepción de solo envases original (dentro de ProveedorCorreccion). */
  inicial?: Pick<DatosEnvases, 'fechaHora' | 'chofer' | 'vehiculo' | 'comentario' | 'envases'>
  estado: EstadoCampo
  estacion: Estacion
  yo: Persona
  saldosEnvases?: Map<string, number>
  choferesPendientes: Chofer[]
  vehiculosPendientes: Vehiculo[]
  registrar: (...ops: Operacion[]) => Promise<void>
  onCerrar: () => void
  onGuardado: (m: string) => void
}) {
  const correccion = useCorreccion()
  const borrador = useBorrador<DatosEnvases>(claveBorrador('envases', yo.id, estacion.id, correccion ? `corregir@${correccion.documentoId}` : ''))
  const b: Partial<DatosEnvases> | undefined = borrador.inicial ?? inicial
  const [fechaHora, setFechaHora] = useState(b?.fechaHora ?? aEntradaLocal(ahoraIso()))
  const [chofer, setChofer] = useState(b?.chofer ?? '')
  const [vehiculo, setVehiculo] = useState(b?.vehiculo ?? '')
  const [comentario, setComentario] = useState(b?.comentario ?? '')
  const [envases, setEnvases] = useState<ValoresEnvases>(b?.envases ?? {})
  const [nuevos, setNuevos] = useState<Operacion[]>(b?.nuevos ?? [])
  const [choferesAqui, setChoferesAqui] = useState<Chofer[]>(b?.choferesAqui ?? [])
  const [vehiculosAqui, setVehiculosAqui] = useState<Vehiculo[]>(b?.vehiculosAqui ?? [])
  const [envasesAqui, setEnvasesAqui] = useState<EnvaseTipo[]>(b?.envasesAqui ?? [])
  useAutoguardado(borrador, { fechaHora, chofer, vehiculo, comentario, envases, nuevos, choferesAqui, vehiculosAqui, envasesAqui })

  const choferes = useMemo(() => [...estado.choferes, ...choferesPendientes, ...choferesAqui], [estado.choferes, choferesPendientes, choferesAqui])
  const vehiculos = useMemo(() => [...estado.vehiculos, ...vehiculosPendientes, ...vehiculosAqui], [estado.vehiculos, vehiculosPendientes, vehiculosAqui])
  const tipos = useMemo(
    () => [...(estado.envases_tipos ?? []), ...envasesAqui.filter((e) => !(estado.envases_tipos ?? []).some((x) => x.id === e.id))],
    [estado.envases_tipos, envasesAqui]
  )

  // ---- Asistente: quién y cuándo → envases → recibo ----
  const [pasoN, setPasoN] = useState(correccion ? 3 : 1)
  const fh = deEntradaLocal(fechaHora)
  const futura = fh ? Date.parse(fh) > Date.now() + 5 * 60_000 : false
  const lectura = leerEnvases(tipos.map((t) => ({ envase_id: t.id, recibidos: envases[t.id]?.recibidos ?? '', entregados: envases[t.id]?.entregados ?? '' })))
  const seguir: Record<1 | 2 | 3, { ok: boolean; motivo: string }> = {
    1: { ok: Boolean(chofer) && Boolean(fh) && !futura, motivo: !chofer ? 'Elige el chofer' : 'Revisa la fecha' },
    2: { ok: 'envases' in lectura && lectura.envases.length > 0, motivo: 'Escribe cuántos envases salen o entran' },
    3: { ok: true, motivo: '' },
  }
  const PREGUNTA = { 1: '¿Quién y cuándo?', 2: '¿Cuántos envases?', 3: 'Revisa y guarda' } as const

  return (
    <MarcoRegistro
      titulo="Envases"
      estacion={estacion}
      yo={yo}
      registrar={registrar}
      onCerrar={onCerrar}
      onGuardado={onGuardado}
      borrador={borrador}
      rapido
      asistente={{
        actual: pasoN,
        total: 3,
        pregunta: PREGUNTA[pasoN as 1 | 2 | 3],
        guia: { id: 'envases', paso: String(pasoN) },
        nota: pasoN === 1 ? 'Para cuando el camión solo deja o se lleva envases. Si trae producto, usa Recibir.' : undefined,
        puedeSeguir: seguir[pasoN as 1 | 2 | 3].ok,
        motivo: seguir[pasoN as 1 | 2 | 3].motivo,
        onAtras: () => setPasoN((n) => Math.max(1, n - 1)),
        onSiguiente: () => setPasoN((n) => Math.min(3, n + 1)),
      }}
      construir={({ ubicacion, enNombreDe }) => {
        if (!chofer) return 'Indica el chofer que se lleva o deja los envases.'
        const fh = deEntradaLocal(fechaHora)
        if (!fh) return 'Indica la fecha y hora.'
        if (Date.parse(fh) > Date.now() + 5 * 60_000) return 'La fecha no puede ser en el futuro.'
        const e = leerEnvases(tipos.map((t) => ({ envase_id: t.id, recibidos: envases[t.id]?.recibidos ?? '', entregados: envases[t.id]?.entregados ?? '' })))
        if ('error' in e) return e.error
        if (e.envases.length === 0) return 'Escribe cuántos envases se entregaron o se recibieron.'
        const entregados = e.envases.reduce((s, x) => s + x.entregados, 0)
        const recibidos = e.envases.reduce((s, x) => s + x.recibidos, 0)
        const op = crearOperacion(
          'recepcion',
          {
            estacion_id: estacion.id,
            fecha_hora: fh,
            chofer_id: chofer,
            vehiculo_id: vehiculo || null,
            lugar: estacion.nombre,
            documento: null,
            comentario: comentario.trim() || null,
            turnos: [],
            lineas: [],
            envases: e.envases,
            solo_envases: true,
          },
          { ubicacion, enNombreDe, resumen: `Envases · ${entregados} entregado(s), ${recibidos} recibido(s)` }
        )
        // Choferes y vehículos nuevos van siempre; los tipos de envase nuevos, solo si se usan
        const usados = new Set(e.envases.map((x) => x.envase_id))
        const previos = nuevos.filter((n) => n.tipo !== 'envase_tipo' || usados.has(String(n.datos.envase_id)))
        return [...previos, op].map((n) => ({ ...n, ubicacion }))
      }}
    >
      {pasoN === 1 && (
        <>
      <Campo etiqueta="Fecha y hora" requerido>
        <Entrada type="datetime-local" value={fechaHora} onChange={(e) => setFechaHora(e.target.value)} data-fecha-hora />
      </Campo>
      <Campo etiqueta="Chofer" requerido>
        <SelectorChofer
          valor={chofer}
          onCambiar={setChofer}
          choferes={choferes}
          onNuevo={(op, c) => {
            setNuevos((n) => [...n, op])
            setChoferesAqui((x) => [...x, c])
          }}
        />
      </Campo>
      <Campo etiqueta="Vehículo">
        <SelectorVehiculo
          valor={vehiculo}
          onCambiar={setVehiculo}
          vehiculos={vehiculos}
          chofer={chofer}
          choferesVehiculos={estado.choferes_vehiculos}
          onNuevo={(op, v) => {
            setNuevos((n) => [...n, op])
            setVehiculosAqui((x) => [...x, v])
          }}
        />
      </Campo>
        </>
      )}

      {pasoN === 2 && (
        <>
      <Campo etiqueta="Envases" requerido como="div">
        <BloqueEnvases
          tipos={tipos}
          valores={envases}
          onCambiar={setEnvases}
          saldos={saldosEnvases}
          onNuevoTipo={(op, t) => {
            setNuevos((n) => [...n, op])
            setEnvasesAqui((x) => [...x, t])
          }}
        />
      </Campo>
        </>
      )}

      {pasoN === 3 && (
        <>
      <Ticket
        titulo="Recibo de envases"
        subtitulo={estacion.nombre}
        filas={[
          { etiqueta: 'Chofer', valor: choferes.find((c) => c.id === chofer)?.nombre ?? '—' },
          { etiqueta: 'Vehículo', valor: vehiculos.find((v) => v.id === vehiculo)?.placa ?? '—' },
          { etiqueta: 'Cuándo', valor: fechaLegible(fechaHora) },
        ]}
        encabezadoLineas="Envase · llegaron llenos / se llevó vacíos"
        lineas={'envases' in lectura ? lectura.envases.map((x) => ({ nombre: tipos.find((t) => t.id === x.envase_id)?.nombre ?? 'Envase', detalle: `Llegaron llenos ${x.recibidos} · Se llevó vacíos ${x.entregados}`, cantidad: `${x.recibidos}/${x.entregados}` })) : []}
        total={{ etiqueta: 'Tipos de envase', valor: String('envases' in lectura ? lectura.envases.length : 0) }}
      />
      <Campo etiqueta="Comentario (opcional)">
        <AreaTexto value={comentario} onChange={(e) => setComentario(e.target.value)} rows={2} placeholder="Ej. se llevó 4 barriles vacíos y 1 roto" data-comentario-envases />
      </Campo>
        </>
      )}
    </MarcoRegistro>
  )
}
