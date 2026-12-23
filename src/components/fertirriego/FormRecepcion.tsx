'use client'

/**
 * Recibir producto en la bodega de la estación: quién entregó (chofer y vehículo), cuándo y cuánto.
 * Chofer y vehículo se eligen de la lista o se crean aquí mismo, aun sin señal (quedan «por validar»).
 *
 * Pedidos del usuario (2026-11-12):
 *   - Sin «¿Dónde?»: siempre se recibe en la bodega de ESTA estación (se guarda su nombre).
 *   - Los productos vienen por defecto: los del plan de los turnos de la estación (lo que el plan nutricional usa),
 *     con lo planificado para los próximos días como guía. Se pueden quitar o agregar otros; lo que queda vacío no
 *     se registra.
 *   - Borrador: si se sale por error, al volver sigue donde iba.
 * Piloto 1 (docs/fertirriego-piloto1.md, punto 1; sql/99):
 *   - Para qué turnos es el pedido (botones, varios), «Comentarios / problemas».
 *   - Envases recibidos / entregados por tipo, con «Agregar otro envase» sin señal.
 *   - «Agregar producto que no está en la lista» (clase, por validar).
 *   Sin la 99 en la base, envases y productos nuevos no se ofrecen; turnos y comentario viajan igual (se ignoran).
 */

import { useMemo, useState } from 'react'
import { AreaTexto, Campo, Entrada } from '@/components/ui/Primitivos'
import { ordenarTurnos } from '@/lib/fertirriego/fichaTurno'
import { FichaTurno } from './FichaTurno'
import { aEntradaLocal, ahoraIso, deEntradaLocal, hoyIso } from '@/lib/fechas/zona'
import { claveBorrador, useAutoguardado, useBorrador } from '@/lib/fertirriego/borrador'
import { useReenvio } from '@/lib/fertirriego/reenvio'
import { cantidad, productosDelPlan } from '@/lib/fertirriego/calculos'
import { capacidadesDeEstacion, excedentesDeRecepcion } from '@/lib/fertirriego/capacidad'
import { leerEnvases, type FilaEnvase } from '@/lib/fertirriego/envases'
import { crearOperacion, nuevoId } from '@/lib/fertirriego/operaciones'
import { productosUsados } from '@/lib/fertirriego/productos'
import type { Chofer, EnvaseTipo, EstadoCampo, Estacion, Operacion, Persona, Vehiculo } from '@/lib/fertirriego/tipos'
import { EditorLineas, leerLineas, SIN_LINEAS, useCrearProducto, type LineaEditable } from './EditorLineas'
import { BloqueEnvases, SelectorChofer, SelectorVehiculo } from './ChoferVehiculo'
import { TituloSeccion, Ticket, fechaLegible } from '@/components/campo/kit'
import { MarcoRegistro } from './MarcoRegistro'
import { useCorreccion } from './Correccion'

/** Días de plan que se muestran como guía junto a cada producto. */
const DIAS_PLAN = 7

type DatosRecepcion = {
  fechaHora: string
  chofer: string
  vehiculo: string
  documento: string
  lineas: LineaEditable[]
  nuevos: Operacion[]
  choferesAqui: Chofer[]
  vehiculosAqui: Vehiculo[]
  // piloto 1
  turnos?: string[]
  comentario?: string
  envases?: Record<string, { recibidos: string; entregados: string }>
  envasesAqui?: EnvaseTipo[]
  productosNuevos?: Operacion[]
}

export function FormRecepcion({
  estado,
  estacion,
  yo,
  saldos,
  saldosEnvases,
  choferesPendientes,
  vehiculosPendientes,
  inicial,
  registrar,
  onCerrar,
  onGuardado,
}: {
  /** sql/170 · Corregir: el formulario lleno con la recepción original (dentro de ProveedorCorreccion). */
  inicial?: DatosRecepcion
  estado: EstadoCampo
  estacion: Estacion
  yo: Persona
  saldos: Map<string, number>
  /** Envases por tipo en la estación (con lo pendiente). */
  saldosEnvases?: Map<string, number>
  /** Los creados en el teléfono que aún no llegan al servidor. */
  choferesPendientes: Chofer[]
  vehiculosPendientes: Vehiculo[]
  registrar: (...ops: Operacion[]) => Promise<void>
  onCerrar: () => void
  onGuardado: (m: string) => void
}) {
  // La base ya tiene la 99 (manda la lista de envases): se ofrecen envases y productos nuevos
  const con99 = Array.isArray(estado.envases_tipos)
  const turnosEstacion = useMemo(
    () => ordenarTurnos(estado.turnos.filter((t) => t.estacion_id === estacion.id && t.activo !== false), hoyIso()),
    [estado.turnos, estacion.id]
  )
  // Lo que necesitan los turnos de ESTA estación: sus productos van por defecto, con lo de los próximos días
  const { materiales: materialesPlan, proximos } = useMemo(
    () => productosDelPlan(estado.plan, estado.turnos, estacion.id, hoyIso(), DIAS_PLAN),
    [estado.plan, estado.turnos, estacion.id]
  )
  const correccion = useCorreccion()
  const reenvio = useReenvio()
  const borrador = useBorrador<DatosRecepcion>(claveBorrador('recepcion', yo.id, estacion.id, correccion ? `corregir@${correccion.documentoId}` : ''))
  const b = borrador.inicial ?? inicial
  const [fechaHora, setFechaHora] = useState(b?.fechaHora ?? aEntradaLocal(ahoraIso()))
  const [chofer, setChofer] = useState(b?.chofer ?? '')
  const [vehiculo, setVehiculo] = useState(b?.vehiculo ?? '')
  const [documento, setDocumento] = useState(b?.documento ?? '')
  const [turnos, setTurnos] = useState<string[]>(b?.turnos ?? [])
  const [comentario, setComentario] = useState(b?.comentario ?? '')
  const [lineas, setLineas] = useState<LineaEditable[]>(
    () =>
      b?.lineas ??
      (materialesPlan.length
        ? materialesPlan.map((material_id) => ({ clave: nuevoId(), material_id, cantidad: '' }))
        : [{ clave: nuevoId(), material_id: '', cantidad: '' }])
  )
  // Lo creado aquí antes de guardar (se manda junto con la recepción, en orden)
  const [nuevos, setNuevos] = useState<Operacion[]>(b?.nuevos ?? [])
  const [choferesAqui, setChoferesAqui] = useState<Chofer[]>(b?.choferesAqui ?? [])
  const [vehiculosAqui, setVehiculosAqui] = useState<Vehiculo[]>(b?.vehiculosAqui ?? [])
  const [envases, setEnvases] = useState<Record<string, { recibidos: string; entregados: string }>>(b?.envases ?? {})
  const [envasesAqui, setEnvasesAqui] = useState<EnvaseTipo[]>(b?.envasesAqui ?? [])
  const productos = useCrearProducto(estado.materiales, b?.productosNuevos, con99 && estacion.permisos.recibir)
  useAutoguardado(borrador, {
    fechaHora,
    chofer,
    vehiculo,
    documento,
    lineas,
    nuevos,
    choferesAqui,
    vehiculosAqui,
    turnos,
    comentario,
    envases,
    envasesAqui,
    productosNuevos: productos.nuevos,
  })

  // sql/152: si lo recibido pasa la capacidad de una solución, se pide confirmar (no se bloquea)
  const caps = useMemo(() => capacidadesDeEstacion(estado.capacidades, estacion.id), [estado.capacidades, estacion.id])
  const excesos = useMemo(
    () => {
      // sql/170 · Corregir: el saldo ya incluye la recepción original; se descuenta para no contarla dos veces
      let base = saldos
      if (correccion && inicial?.lineas?.length) {
        base = new Map(saldos)
        for (const l of inicial.lineas) base.set(l.material_id, (base.get(l.material_id) ?? 0) - (Number(String(l.cantidad).replace(',', '.')) || 0))
      }
      return excedentesDeRecepcion(caps, base, lineas.map((l) => ({ material_id: l.material_id, cantidad: Number(String(l.cantidad).replace(',', '.')) || 0 })))
    },
    [caps, saldos, lineas, correccion, inicial]
  )
  const firmaExceso = excesos.map((x) => `${x.material_id}:${x.exceso}`).join('|')
  const [excesoAceptado, setExcesoAceptado] = useState<string | null>(null)
  const aceptaExceso = excesos.length === 0 || excesoAceptado === firmaExceso
  const avisoExceso =
    excesos.length > 0 ? (
      <label className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900 ring-1 ring-inset ring-amber-300" role="alert" data-alerta-capacidad>
        <input type="checkbox" checked={aceptaExceso} onChange={(e) => setExcesoAceptado(e.target.checked ? firmaExceso : null)} className="h-6 w-6 shrink-0" data-acepta-exceso />
        <span className="min-w-0 flex-1 break-words leading-snug">
          {excesos.map((x) => `${estado.materiales.find((m) => m.id === x.material_id)?.descripcion ?? 'Producto'} excede la capacidad por ${cantidad(x.exceso)}`).join(' · ')}.{' '}
          <span className="font-semibold">Marca para confirmar que sí llegó.</span>
        </span>
      </label>
    ) : null

  const choferes = useMemo(
    () => [...estado.choferes, ...choferesPendientes, ...choferesAqui],
    [estado.choferes, choferesPendientes, choferesAqui]
  )
  const vehiculos = useMemo(
    () => [...estado.vehiculos, ...vehiculosPendientes, ...vehiculosAqui],
    [estado.vehiculos, vehiculosPendientes, vehiculosAqui]
  )
  const tiposEnvase = useMemo(
    () => [...(estado.envases_tipos ?? []), ...envasesAqui.filter((e) => !(estado.envases_tipos ?? []).some((x) => x.id === e.id))],
    [estado.envases_tipos, envasesAqui]
  )
  // ---- Asistente: un paso por pantalla (los mismos datos y la misma validación de siempre) ----
  const pasos = (con99 ? ['quien', 'que', 'envases', 'revisa'] : ['quien', 'que', 'revisa']) as ('quien' | 'que' | 'envases' | 'revisa')[]
  const [pasoN, setPasoN] = useState(correccion ? pasos.length : reenvio ? 2 : 1)
  const paso = pasos[Math.min(pasoN, pasos.length) - 1]
  const fhValida = deEntradaLocal(fechaHora)
  const futura = fhValida ? Date.parse(fhValida) > Date.now() + 5 * 60_000 : false
  const hayEnvases = tiposEnvase.some((t) => (Number(String(envases[t.id]?.recibidos ?? '').replace(',', '.')) || 0) > 0 || (Number(String(envases[t.id]?.entregados ?? '').replace(',', '.')) || 0) > 0)
  const lecturaLineas = leerLineas(lineas)
  const lecturaEnvases = con99 ? leerEnvases(tiposEnvase.map((t) => ({ envase_id: t.id, recibidos: envases[t.id]?.recibidos ?? '', entregados: envases[t.id]?.entregados ?? '' }))) : { envases: [] }
  const seguir: Record<typeof paso, { ok: boolean; motivo: string }> = {
    quien: { ok: Boolean(chofer) && Boolean(fhValida) && !futura, motivo: !chofer ? 'Elige quién entregó' : futura ? 'La fecha no puede ser futura' : 'Indica la fecha y hora' },
    que: { ok: !('error' in lecturaLineas), motivo: 'Escribe la cantidad de al menos un producto' },
    envases: { ok: !('error' in lecturaEnvases), motivo: 'Revisa las cantidades de envases' },
    revisa: { ok: true, motivo: '' },
  }
  const nombreProducto = (id: string) => productos.materiales.find((m) => m.id === id)?.descripcion ?? 'Producto'
  const PREGUNTA = { quien: '¿Quién entregó?', que: '¿Qué llegó?', envases: '¿Qué pasó con los envases?', revisa: 'Revisa y guarda' }
  return (
    <MarcoRegistro
      titulo="Recibir producto"
      estacion={estacion}
      yo={yo}
      registrar={registrar}
      onCerrar={onCerrar}
      onGuardado={onGuardado}
      borrador={borrador}
      rapido
      avisoPie={avisoExceso}
      asistente={{
        actual: pasoN,
        total: pasos.length,
        pregunta: PREGUNTA[paso],
        guia: { id: 'recibir', paso },
        nota: paso === 'que' ? 'Productos del plan de la estación. Si llegó otro, agrégalo abajo.' : undefined,
        puedeSeguir: seguir[paso].ok,
        motivo: seguir[paso].motivo,
        onAtras: () => setPasoN((n) => Math.max(1, n - 1)),
        onSiguiente: () => setPasoN((n) => Math.min(pasos.length, n + 1)),
      }}
      construir={({ ubicacion, enNombreDe }) => {
        if (!chofer) return 'Indica quién entregó (chofer).'
        const fh = deEntradaLocal(fechaHora)
        if (!fh) return 'Indica la fecha y hora de la entrega.'
        if (Date.parse(fh) > Date.now() + 5 * 60_000) return 'La entrega no puede ser en el futuro.'
        const r = leerLineas(lineas)
        if ('error' in r) {
          return r.error === SIN_LINEAS ? 'Escribe la cantidad de al menos un producto recibido (lo que no llegó, déjalo vacío).' : r.error
        }
        if (excesos.length > 0 && !aceptaExceso) return 'Lo recibido pasa la capacidad de una solución. Marca la casilla de abajo para confirmar, o corrige la cantidad.'
        const filas: FilaEnvase[] = tiposEnvase.map((t) => ({ envase_id: t.id, recibidos: envases[t.id]?.recibidos ?? '', entregados: envases[t.id]?.entregados ?? '' }))
        const e = con99 ? leerEnvases(filas) : { envases: [] }
        if ('error' in e) return e.error
        const datos: Record<string, unknown> = {
          estacion_id: estacion.id,
          fecha_hora: fh,
          chofer_id: chofer,
          vehiculo_id: vehiculo || null,
          lugar: estacion.nombre, // siempre se recibe en la bodega de esta estación
          documento: documento.trim() || null,
          comentario: comentario.trim() || null,
          turnos: turnos.filter((t) => turnosEstacion.some((x) => x.id === t)),
          lineas: r.lineas,
        }
        if (con99) datos.envases = e.envases
        const recepcion = crearOperacion('recepcion', datos, { ubicacion, enNombreDe, resumen: `Recepción · ${r.lineas.length} producto(s)` })
        // Lo nuevo va ANTES (la recepción lo necesita), con la misma ubicación. Envases y productos nuevos solo si
        // se usan; choferes y vehículos, siempre (como antes).
        const envasesUsados = new Set(e.envases.map((x) => x.envase_id))
        const previos = nuevos.filter((n) => n.tipo !== 'envase_tipo' || envasesUsados.has(String(n.datos.envase_id)))
        const productosNuevos = productosUsados(productos.nuevos, r.lineas.map((l) => l.material_id))
        return [...previos, ...productosNuevos, recepcion].map((n) => ({ ...n, ubicacion }))
      }}
    >
      {paso === 'quien' && (
        <>
      <Campo etiqueta="Fecha y hora de la entrega" requerido>
        <Entrada type="datetime-local" value={fechaHora} onChange={(e) => setFechaHora(e.target.value)} data-fecha-hora />
      </Campo>

      <Campo etiqueta="¿Quién entregó? (chofer)" requerido>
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

      {turnosEstacion.length > 0 && (
        <Campo etiqueta="¿Para qué turnos es? (opcional, puedes marcar varios)" como="div">
          <div className="flex flex-wrap gap-2" data-turnos-recepcion>
            {turnosEstacion.map((t) => {
              const marcado = turnos.includes(t.id)
              return (
                <FichaTurno
                  key={t.id}
                  turno={t}
                  marcado={marcado}
                  conMarca
                  onClick={() => setTurnos((x) => (marcado ? x.filter((y) => y !== t.id) : [...x, t.id]))}
                />
              )
            })}
          </div>
        </Campo>
      )}

        </>
      )}

      {paso === 'que' && (
        <>
      <Campo etiqueta="Productos recibidos" requerido como="div">
        {materialesPlan.length > 0 && (
          <p className="mb-2 text-xs text-slate-500" data-productos-del-plan>
            Vienen los productos del plan de los turnos de esta estación. Escribe lo que llegó; lo que no llegó, déjalo
            vacío o quítalo.
          </p>
        )}
        <EditorLineas
          materiales={productos.materiales}
          lineas={lineas}
          onCambiar={setLineas}
          saldos={saldos}
          plan={proximos}
          etiquetaPlan={`Plan ${DIAS_PLAN} días`}
          etiquetaCantidad="Recibido"
          estilo="asistente"
          crearProducto={productos.crearProducto}
        />
      </Campo>

        </>
      )}

      {paso === 'envases' && (
        <>
      {con99 && (
        <Campo etiqueta="Envases" como="div">
          <p className="mb-2 text-xs text-slate-500">Cuántos llegaron llenos y cuántos vacíos se llevó el chofer. Lo vacío cuenta como 0.</p>
          <button
            type="button"
            aria-pressed={!hayEnvases}
            onClick={() => setEnvases({})}
            className={`min-h-14 w-full rounded-xl text-lg font-semibold ring-1 ring-inset ${!hayEnvases ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-brand-800 ring-brand-300 hover:bg-brand-50'}`}
            data-sin-envases
          >
            {!hayEnvases ? '✓ Sin envases' : 'Sin envases (borrar lo escrito)'}
          </button>
          <BloqueEnvases
            tipos={tiposEnvase}
            valores={envases}
            onCambiar={setEnvases}
            saldos={saldosEnvases}
            onNuevoTipo={(op, t) => {
              setNuevos((n) => [...n, op])
              setEnvasesAqui((x) => [...x, t])
            }}
          />
        </Campo>
      )}

        </>
      )}

      {paso === 'revisa' && (
        <>
      <Ticket
        titulo="Recibo de entrega"
        subtitulo={estacion.nombre}
        filas={[
          { etiqueta: 'Entregó', valor: choferes.find((c) => c.id === chofer)?.nombre ?? '—' },
          { etiqueta: 'Llegó', valor: fechaLegible(fechaHora) },
          ...(vehiculo ? [{ etiqueta: 'Vehículo', valor: vehiculos.find((v) => v.id === vehiculo)?.placa ?? '—' }] : []),
          ...(turnos.length > 0 ? [{ etiqueta: 'Para', valor: turnosEstacion.filter((t) => turnos.includes(t.id)).map((t) => t.turno).join(', ') }] : []),
        ]}
        encabezadoLineas="Producto · cantidad"
        lineas={[
          ...(!('error' in lecturaLineas)
            ? lecturaLineas.lineas.map((l) => ({ nombre: nombreProducto(l.material_id), detalle: productos.materiales.find((m) => m.id === l.material_id)?.codigo ?? undefined, cantidad: `${cantidad(l.cantidad)} ${productos.materiales.find((m) => m.id === l.material_id)?.unidad ?? ''}`.trim() }))
            : []),
          ...(con99
            ? hayEnvases
              ? tiposEnvase
                  .filter((t) => Number(envases[t.id]?.recibidos || 0) > 0 || Number(envases[t.id]?.entregados || 0) > 0)
                  .map((t) => ({ nombre: `Envase: ${t.nombre}`, detalle: `Llegaron llenos ${Number(envases[t.id]?.recibidos) || 0} · Se llevó vacíos ${Number(envases[t.id]?.entregados) || 0}`, cantidad: String(Number(envases[t.id]?.recibidos) || 0) }))
              : [{ nombre: 'Sin envases', cantidad: '—' }]
            : []),
        ]}
        total={{ etiqueta: 'Productos', valor: String(!('error' in lecturaLineas) ? lecturaLineas.lineas.length : 0) }}
      />
          <TituloSeccion texto="Más datos (opcional)" />
      <Campo etiqueta="Documento (opcional)">
        <Entrada value={documento} onChange={(e) => setDocumento(e.target.value)} placeholder="Remisión / vale" data-documento />
      </Campo>

      <Campo etiqueta="Comentarios / problemas (opcional)">
        <AreaTexto
          value={comentario}
          onChange={(e) => setComentario(e.target.value)}
          rows={2}
          placeholder="Ej. llegó un barril golpeado, faltó el ácido…"
          data-comentario-recepcion
        />
      </Campo>
        </>
      )}
    </MarcoRegistro>
  )
}
