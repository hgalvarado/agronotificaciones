'use client'

/**
 * Preparar / aplicar un turno: descuenta la bodega en el momento en que el producto sale al tanque (decisión del
 * usuario: un solo paso obligatorio; las horas de riego se completan aparte, en la bitácora).
 *
 * Piloto 1 (docs/fertirriego-piloto1.md, puntos 3 y 4):
 *   - Turno con botones. «Día de aplicación» (antes «Día del turno»).
 *   - Botones con los DDT del plan de ese turno (los cercanos al día de aplicación, sin aplicar primero) + «Extra».
 *     Con un DDT se cargan sus productos y cantidades (se corrigen y se pueden agregar más); con Extra, vacío.
 *   - Se muestra el «DDT real» (día de aplicación − siembra del turno) y la diferencia con el del plan.
 *   - Se manda `ddt_plan` + `fecha_plan`, o `extra: true` (la base sin la 99 los ignora).
 *
 * sql/116 · Registro histórico (prop `historico`): el MISMO formulario para lo que ya se aplicó antes de usar el sistema.
 * Día solo pasado, sin alerta ni casilla de inventario, y se manda como `aplicacion_historica` (la base no mueve
 * saldos, libro ni envases). Alerta fija arriba con la fecha límite del permiso.
 */

import { useEffect, useMemo, useState } from 'react'
import { Alerta, Boton, Campo, Entrada } from '@/components/ui/Primitivos'
import { Modal } from '@/components/ui/Modal'
import { avisoDeTurno, ordenarTurnos } from '@/lib/fertirriego/fichaTurno'
import { FichaTurno } from './FichaTurno'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { ayerIso, hoyIso } from '@/lib/fechas/zona'
import { cantidad, planDelDia } from '@/lib/fertirriego/calculos'
import { aplicacionesDelTurno, ddtReal, ddtsDelTurno, fechasPlanAplicadas, ordenarDdtsParaElegir, textoDdt } from '@/lib/fertirriego/ddt'
import { crearOperacion, nuevoId } from '@/lib/fertirriego/operaciones'
import { productosUsados } from '@/lib/fertirriego/productos'
import type { EstadoCampo, Estacion, Operacion, Persona, PermisoHistorico } from '@/lib/fertirriego/tipos'
import { claveBorrador, useAutoguardado, useBorrador } from '@/lib/fertirriego/borrador'
import { armarBitacora, horasCambiadas, horasDesde, type DatosHoras } from '@/lib/fertirriego/horas'
import { CamposHoras } from './CamposHoras'
import { EditorLineas, leerLineas, useCrearProducto, type LineaEditable } from './EditorLineas'
import { MarcoRegistro } from './MarcoRegistro'
import { Ticket, fechaLegible } from '@/components/campo/kit'
import { EtiquetaTurno } from './FichaTurno'
import { useCorreccion } from './Correccion'

/** Cuántos DDT se muestran antes de «Ver más». */
const DDT_VISIBLES = 6
const EXTRA = 'extra'
const DIA_CORTO = new Intl.DateTimeFormat('es-HN', { timeZone: 'UTC', day: 'numeric', month: 'short' })
const diaCorto = (iso: string) => DIA_CORTO.format(new Date(`${iso}T12:00:00Z`))

type DatosAplicacion = {
  turno: string
  fecha: string
  ejecutor2: string
  editadas: LineaEditable[] | null
  /** `plan:AAAA-MM-DD`, 'extra' o null (= automático: el DDT del plan de ese día) */
  eleccion?: string | null
  productosNuevos?: Operacion[]
  /** Horas de riego escritas en este mismo formulario (null/ausente = no ha escrito nada) y si la sección está abierta */
  horas?: DatosHoras | null
  horasAbierto?: boolean
}

export function FormAplicacion({
  estado,
  cola = [],
  estacion,
  yo,
  saldos,
  turnoInicial,
  fechaInicial,
  eleccionInicial,
  historico,
  inicial,
  registrar,
  onCerrar,
  onGuardado,
  cargarTurno,
}: {
  /** sql/170 · Corregir: el formulario lleno con la aplicación original (dentro de ProveedorCorreccion). */
  inicial?: DatosAplicacion
  estado: EstadoCampo
  /** Lo pendiente de enviar (para saber qué DDT ya se aplicaron sin señal). */
  cola?: Operacion[]
  estacion: Estacion
  yo: Persona
  saldos: Map<string, number>
  turnoInicial?: string
  fechaInicial?: string
  /** Piloto 2: abierto desde una tarjeta de «Por turno» = ese DDT (`plan:AAAA-MM-DD`) o «extra». */
  eleccionInicial?: string
  /** sql/116: con permiso vigente de «Registro histórico» en esta estación, el formulario es el histórico. */
  historico?: PermisoHistorico
  registrar: (...ops: Operacion[]) => Promise<void>
  onCerrar: () => void
  onGuardado: (m: string) => void
  /** 232: al elegir un turno se baja su plan y sus aplicaciones completos (el teléfono solo trae los últimos 14 días y hasta hoy+14 de todos). */
  cargarTurno?: (turnoId: string) => void
}) {
  const con99 = Array.isArray(estado.envases_tipos)
  // Ciclo en curso primero y el ciclo siempre a la vista: el mismo turno existe en Ciclo 1 y en Ciclo 2
  const turnos = useMemo(
    () => ordenarTurnos(estado.turnos.filter((t) => t.estacion_id === estacion.id), hoyIso()),
    [estado.turnos, estacion.id]
  )
  // Turno que NO es del ciclo en curso (o con siembra lejana): se pregunta antes de seguir
  const [porConfirmar, setPorConfirmar] = useState<{ id: string; aviso: string } | null>(null)
  // Un borrador por turno y día cuando se abre desde uno (Por turno); si no, uno general de la estación.
  // Al corregir (sql/170), uno propio de esa corrección
  const correccion = useCorreccion()
  const borrador = useBorrador<DatosAplicacion>(
    claveBorrador(
      historico ? 'aplicacion_historica' : 'aplicacion',
      yo.id,
      estacion.id,
      correccion ? `corregir@${correccion.documentoId}` : [turnoInicial, fechaInicial, eleccionInicial].filter(Boolean).join('@')
    )
  )
  const b = borrador.inicial ?? inicial
  const [turno, setTurno] = useState(b?.turno ?? turnoInicial ?? (turnos.length === 1 ? turnos[0].id : ''))
  const ultimoDia = historico ? ayerIso() : hoyIso()   // histórico: solo días pasados
  const [fecha, setFecha] = useState(b?.fecha ?? fechaInicial ?? ultimoDia)
  const [ejecutor2, setEjecutor2] = useState(b?.ejecutor2 ?? '')
  // null = todavía no escribió nada: se muestran las cantidades del DDT elegido
  const [editadas, setEditadas] = useState<LineaEditable[] | null>(b?.editadas ?? null)
  const [elegida, setElegida] = useState<string | null>(b?.eleccion ?? eleccionInicial ?? null)
  const [verTodos, setVerTodos] = useState(false)
  // La casilla vale SOLO para el faltante exacto que se marcó: si cambia un producto o una cantidad, hay que marcarla otra vez
  const [aceptada, setAceptada] = useState<string | null>(null)
  const productos = useCrearProducto(estado.materiales, b?.productosNuevos, con99 && estacion.permisos.recibir)
  // Horas de riego en el mismo formulario (también en el histórico). La base pide «Aplicar» en la estación para la
  // bitácora (la misma regla del botón Horas): sin ese permiso la sección no se ofrece
  // Al corregir no se ofrecen las horas (se corrigen aparte)
  const puedeHoras = estacion.permisos.aplicar && !correccion
  const [horasEditadas, setHorasEditadas] = useState<DatosHoras | null>(b?.horas ?? null)
  useAutoguardado(borrador, { turno, fecha, ejecutor2, editadas, eleccion: elegida, productosNuevos: productos.nuevos, horas: horasEditadas })

  const t = turnos.find((x) => x.id === turno)
  useEffect(() => {
    if (turno) cargarTurno?.(turno)
    // bucle-ok: una sola petición por turno elegido (cargarTurno no repite si ya está o si falló)
  }, [turno, cargarTurno])
  const elegirTurno = (id: string) => {
    setTurno(id)
    setElegida(null)
    setEditadas(null)
    setVerTodos(false)
  }
  const ddts = useMemo(() => ddtsDelTurno(estado.plan, turno), [estado.plan, turno])
  const aplicadas = useMemo(
    () => fechasPlanAplicadas(ddts, aplicacionesDelTurno(estado.aplicaciones, cola, turno, t?.fecha_siembra)),
    [ddts, estado.aplicaciones, cola, turno, t?.fecha_siembra]
  )
  // Sin elegir: el DDT del plan del día de aplicación; si el turno no tiene plan, Extra
  const eleccion = elegida ?? (ddts.some((d) => d.fecha === fecha) ? `plan:${fecha}` : turno && ddts.length === 0 ? EXTRA : '')
  const fechaPlan = eleccion.startsWith('plan:') ? eleccion.slice(5) : null
  const ddtElegido = fechaPlan ? (ddts.find((d) => d.fecha === fechaPlan) ?? null) : null

  const plan = useMemo(() => (fechaPlan ? planDelDia(estado.plan, turno, fechaPlan) : new Map<string, number>()), [estado.plan, turno, fechaPlan])

  // Al cambiar de turno o de DDT salen los productos del plan SIN cantidad: la persona escribe lo que de verdad echó (ve al lado
  // cuánto dice el plan y cuánto hay en bodega). Antes venía la cantidad del plan puesta y se aceptaba sin mirar la bodega.
  const propuestas = useMemo<LineaEditable[]>(
    () =>
      plan.size
        ? [...plan.keys()].map((material_id) => ({ clave: nuevoId(), material_id, cantidad: '' }))
        : [{ clave: nuevoId(), material_id: '', cantidad: '' }],
    [plan]
  )
  const lineas = editadas ?? propuestas

  // Histórico: no se mira el inventario (no lo mueve)
  // Al corregir tampoco: el saldo todavía incluye lo que descontó el original
  const faltante = historico || correccion ? [] : lineas.filter((l) => l.material_id && Number(l.cantidad.replace(',', '.')) > (saldos.get(l.material_id) ?? 0))
  const firmaFaltante = faltante.map((l) => `${l.material_id}:${l.cantidad.trim()}`).join('|')
  const aceptaNegativo = faltante.length > 0 && aceptada === firmaFaltante
  // sql/238: estación «sin negativos»: no hay casilla. Sin permiso se bloquea; con «Autorizar saldo» se elige la causa (queda registrada).
  const sinNeg = Boolean(estacion.sin_negativos) && !historico && !correccion
  const puedeAutorizar = Boolean(estacion.permisos.autorizar_saldo)
  const [causaNeg, setCausaNeg] = useState('')
  // Un producto sin movimientos en la estación no tiene saldo guardado: para las etiquetas y el campo en rojo cuenta como 0 (igual que en `faltante`)
  const saldosVista = new Map(saldos)
  for (const l of lineas) if (l.material_id && !saldosVista.has(l.material_id)) saldosVista.set(l.material_id, 0)
  const bloqueoNeg = sinNeg && faltante.length > 0 && !(puedeAutorizar && causaNeg)

  // Chips: los cercanos y sin aplicar primero; «Ver más» = todos por fecha
  const ordenados = ordenarDdtsParaElegir(ddts, aplicadas, fecha)
  const visibles = verTodos
    ? [...ordenados].sort((a, b) => a.fecha.localeCompare(b.fecha))
    : (() => {
        const primeros = ordenados.slice(0, DDT_VISIBLES)
        const sel = ordenados.find((d) => d.fecha === fechaPlan)
        return (sel && !primeros.includes(sel) ? [...primeros, sel] : primeros).sort((a, b) => a.fecha.localeCompare(b.fecha))
      })()

  // Lo ya registrado de horas ese turno y día (se muestra y se completa; lo que no se toca no se vuelve a mandar)
  const horasBase = useMemo(
    () => horasDesde(estado.bitacora_riego.find((x) => x.turno_ciclo_id === turno && x.fecha === fecha)),
    [estado.bitacora_riego, turno, fecha]
  )
  const horas = horasEditadas ?? horasBase

  const real = t ? ddtReal(t.fecha_siembra, fecha) : null
  const diferencia = real !== null && ddtElegido ? real - ddtElegido.ddt : null

  function elegir(v: string) {
    setElegida(v)
    setEditadas(null)
  }

  // Aviso compacto FIJO abajo (sobre «Guardar»): no tapa el formulario; solo pide marcar la casilla para guardar
  const nombreFalta = (l: LineaEditable) => productos.materiales.find((m) => m.id === l.material_id)?.descripcion ?? 'producto'
  const avisoSinInventario =
    faltante.length > 0 && sinNeg && !puedeAutorizar ? null : faltante.length > 0 && sinNeg ? (
      <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-950 ring-1 ring-inset ring-red-300" role="alert" data-alerta-sin-negativos>
        <p className="font-bold">
          {faltante.map((l) => `${nombreFalta(l)}: hay ${cantidad(saldos.get(l.material_id) ?? 0)}, pones ${l.cantidad}`).join(' · ')}
        </p>
        <p className="mt-0.5 leading-snug">Esta estación no acepta saldos negativos.{puedeAutorizar ? ' Elige la causa para autorizarlo:' : ' Corrige la cantidad o registra primero lo que falta.'}</p>
        {puedeAutorizar && (
          <div className="mt-1.5 flex flex-wrap gap-1.5" data-causas-negativo>
            {['Entrega sin registrar', 'Error en saldo inicial o conteo', 'Dosis mayor a la planificada', 'Otra causa'].map((c) => (
              <button
                key={c}
                type="button"
                aria-pressed={causaNeg === c}
                onClick={() => setCausaNeg(causaNeg === c ? '' : c)}
                className={`min-h-11 rounded-xl border-2 px-3 text-sm font-bold ${causaNeg === c ? 'border-red-700 bg-red-700 text-white' : 'border-red-300 bg-white text-red-900'}`}
              >
                {causaNeg === c ? '✓ ' : ''}{c}
              </button>
            ))}
          </div>
        )}
      </div>
    ) : faltante.length > 0 ? (

      <label
        className="flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-900 ring-1 ring-inset ring-red-300"
        role="alert"
        data-alerta-sin-inventario
      >
        <input
          type="checkbox"
          checked={aceptaNegativo}
          onChange={(e) => setAceptada(e.target.checked ? firmaFaltante : null)}
          className="h-6 w-6 shrink-0"
          data-acepta-negativo
        />
        <span
          className="min-w-0 flex-1 break-words leading-snug"
          title={faltante.map((l) => `${nombreFalta(l)}: hay ${cantidad(saldos.get(l.material_id) ?? 0)}, aplicas ${l.cantidad}`).join(' · ')}
        >
          <strong>Sin inventario</strong> en {faltante.length === 1 ? '1 producto' : `${faltante.length} productos`} (mira «En bodega» en cada fila).{' '}
          <span className="font-semibold">Marca para confirmar que sí se aplicó.</span>
        </span>
      </label>
    ) : null

  // ---- Asistente: un paso por pantalla (los mismos datos y la misma validación de siempre) ----
  const pasos = (puedeHoras ? ['ddt', 'productos', 'horas', 'revisa'] : ['ddt', 'productos', 'revisa']) as ('ddt' | 'productos' | 'horas' | 'revisa')[]
  const [pasoN, setPasoN] = useState(() => (correccion ? pasos.length : eleccionInicial || fechaInicial ? 2 : 1))
  const paso = pasos[Math.min(pasoN, pasos.length) - 1]
  const lecturaLineas = leerLineas(lineas)
  const horasValidas = !(puedeHoras && horasEditadas && horasCambiadas(horasEditadas, horasBase)) || !('error' in armarBitacora(horasEditadas, { estacion_id: estacion.id, turno_ciclo_id: turno, fecha, ejecutor_id: yo.id, ejecutor2_id: null }))
  const etiquetaDdt = ddtElegido ? `DDT ${textoDdt(ddtElegido.ddt)} · ${diaCorto(ddtElegido.fecha)}` : eleccion === EXTRA ? 'Extra (fuera del plan)' : '—'
  const seguir: Record<typeof paso, { ok: boolean; motivo: string }> = {
    ddt: { ok: Boolean(turno) && Boolean(eleccion) && Boolean(fecha) && fecha <= ultimoDia, motivo: !turno ? 'Elige el turno' : !eleccion ? 'Elige el DDT del plan o «Extra»' : 'Elige un día que no sea futuro' },
    productos: { ok: !('error' in lecturaLineas) && !bloqueoNeg, motivo: bloqueoNeg ? (puedeAutorizar ? 'Elige la causa abajo' : 'Esta estación no acepta negativos: corrige la cantidad en rojo') : 'Escribe la cantidad de al menos un producto' },
    horas: { ok: horasValidas, motivo: 'Revisa las horas de riego' },
    revisa: { ok: true, motivo: '' },
  }
  const PREGUNTA = { ddt: '¿Qué turno y qué DDT?', productos: 'Productos al tanque', horas: 'Horas de riego', revisa: 'Revisa y guarda' }
  const nombreProducto = (id: string) => productos.materiales.find((m) => m.id === id)?.descripcion ?? 'Producto'
  return (
    <MarcoRegistro
      titulo={historico ? 'Registro histórico · aplicación' : 'Preparar / aplicar turno'}
      permisoHistorico={Boolean(historico)}
      estacion={estacion}
      yo={yo}
      registrar={registrar}
      onCerrar={onCerrar}
      onGuardado={onGuardado}
      borrador={borrador}
      rapido
      avisoPie={avisoSinInventario}
      asistente={{
        actual: pasoN,
        total: pasos.length,
        pregunta: PREGUNTA[paso],
        guia: { id: 'aplicar', paso },
        nota: paso !== 'ddt' && t ? `${t.turno}${t.ciclo ? ` · ${t.ciclo}` : ''} · ${etiquetaDdt}` : undefined,
        puedeSeguir: seguir[paso].ok,
        motivo: seguir[paso].motivo,
        onAtras: () => setPasoN((n) => Math.max(1, n - 1)),
        onSiguiente: () => setPasoN((n) => Math.min(pasos.length, n + 1)),
      }}
      construir={({ ubicacion, enNombreDe, ejecutor }) => {
        if (!turno) return 'Elige el turno.'
        if (!fecha || fecha > ultimoDia) {
          return historico ? 'El registro histórico es solo de días pasados: elige un día anterior a hoy.' : 'El día de aplicación no puede ser futuro.'
        }
        if (!eleccion) return 'Elige el DDT del plan que estás aplicando, o «Extra» si no es del plan.'
        const r = leerLineas(lineas)
        if ('error' in r) return r.error
        if (bloqueoNeg) return puedeAutorizar ? 'Elige la causa para autorizar el saldo negativo.' : 'No alcanza el saldo en bodega y esta estación no acepta negativos.'
        if (faltante.length && !sinNeg && !aceptaNegativo) {
          return 'No hay inventario suficiente para algún producto. Marca la casilla roja de abajo (sobre el botón Guardar) para confirmar que de verdad se aplicó, o corrige la cantidad.'
        }
        const datos: Record<string, unknown> = {
          estacion_id: estacion.id,
          turno_ciclo_id: turno,
          fecha,
          ejecutor_id: ejecutor,
          ejecutor2_id: ejecutor2 || null,
          lineas: r.lineas,
        }
        if (faltante.length) datos.acepta_negativo = true
        if (sinNeg && faltante.length && causaNeg) datos.causa_negativo = causaNeg
        // Horas de riego del mismo turno y día, si se escribieron (se valida ANTES de guardar nada)
        let opHoras: Operacion | null = null
        if (puedeHoras && horasEditadas && horasCambiadas(horasEditadas, horasBase)) {
          const h = armarBitacora(horasEditadas, {
            estacion_id: estacion.id,
            turno_ciclo_id: turno,
            fecha,
            ejecutor_id: ejecutor,
            ejecutor2_id: ejecutor2 || null,
          })
          if ('error' in h) return h.error
          if ('datos' in h) opHoras = crearOperacion('bitacora', h.datos, { ubicacion, resumen: `Bitácora de riego · ${t?.turno ?? 'turno'} · ${fecha}` })
        }
        const tipoOp = historico ? 'aplicacion_historica' : 'aplicacion'
        if (ddtElegido) {
          datos.ddt_plan = ddtElegido.ddt
          datos.fecha_plan = ddtElegido.fecha
        } else datos.extra = true
        const etiqueta = ddtElegido ? `DDT ${ddtElegido.ddt}` : 'extra'
        return [
          ...productosUsados(productos.nuevos, r.lineas.map((l) => l.material_id)).map((o) => ({ ...o, ubicacion })),
          crearOperacion(tipoOp, datos, {
            ubicacion,
            enNombreDe,
            resumen: `${historico ? 'Aplicación histórica' : 'Aplicación'} · ${t?.turno ?? 'turno'} · ${etiqueta} · ${r.lineas.length} producto(s)`,
          }),
          ...(opHoras ? [opHoras] : []),
        ]
      }}
    >
      {paso === 'ddt' && (
        <>
      {historico && !correccion && (
        // Nota discreta y en línea (no flota ni tapa el formulario): una línea pequeña al inicio
        <p className="text-xs leading-snug text-slate-500" role="note" data-alerta-historico>
          Registro inicial del proceso: lo aplicado antes de usar el sistema; no mueve el inventario.{' '}
          <span data-dias-historico={historico.dias_restantes}>
            Permiso hasta el {fechaLegible(historico.hasta)}
            {historico.dias_restantes <= 0 ? ' (vence hoy)' : ` · te quedan ${historico.dias_restantes} día(s)`}.
          </span>
        </p>
      )}
      {turnos.length === 0 ? (
        <Alerta tono="ambar">Esta estación no tiene turnos activos publicados desde AGL.</Alerta>
      ) : (
        <Campo etiqueta="Turno" requerido como="div">
          <div className="flex flex-wrap gap-2" data-selector-turno>
            {turnos.map((x) => (
              <FichaTurno
                key={x.id}
                turno={x}
                marcado={turno === x.id}
                onClick={() => {
                  const aviso = turno === x.id ? null : avisoDeTurno(x, turnos, hoyIso())
                  if (aviso) {
                    setPorConfirmar({ id: x.id, aviso })
                    return
                  }
                  elegirTurno(x.id)
                }}
              />
            ))}
          </div>
        </Campo>
      )}

        </>
      )}

      <Modal
        abierto={Boolean(porConfirmar)}
        onCerrar={() => setPorConfirmar(null)}
        titulo="¿Es este turno?"
        pie={
          <>
            <Boton variante="secundario" type="button" data-confirmar-turno="no" onClick={() => setPorConfirmar(null)}>
              No, cambiar
            </Boton>
            <Boton
              type="button"
              data-confirmar-turno="si"
              onClick={() => {
                if (porConfirmar) elegirTurno(porConfirmar.id)
                setPorConfirmar(null)
              }}
            >
              Sí, es este
            </Boton>
          </>
        }
      >
        <p className="text-base font-medium text-slate-800">{porConfirmar?.aviso}</p>
      </Modal>


      {paso === 'ddt' && (
        <>
      {turno && (
        <Campo etiqueta="¿Qué DDT del plan aplicas?" requerido como="div">
          <div className="flex flex-wrap gap-2" data-ddts>
            {visibles.map((d) => {
              const marcado = fechaPlan === d.fecha
              return (
                <button
                  key={d.fecha}
                  type="button"
                  aria-pressed={marcado}
                  data-ddt-chip={d.ddt}
                  data-fecha-plan={d.fecha}
                  data-aplicado={d.aplicado ? '' : undefined}
                  onClick={() => elegir(`plan:${d.fecha}`)}
                  className={`flex min-h-11 flex-col items-center justify-center rounded-xl px-3 py-1.5 text-sm font-bold ring-1 ring-inset transition-colors ${
                    marcado
                      ? 'bg-brand-700 text-white ring-brand-700'
                      : d.aplicado
                        ? 'bg-slate-50 text-slate-400 ring-slate-200'
                        : 'bg-white text-slate-800 ring-slate-300'
                  }`}
                >
                  <span>DDT {textoDdt(d.ddt)}</span>
                  <span className={`text-xs font-semibold ${marcado ? 'text-white/80' : 'text-slate-400'}`}>
                    {diaCorto(d.fecha)}
                    {d.aplicado ? ' · aplicado' : ''}
                  </span>
                </button>
              )
            })}
            <button
              type="button"
              aria-pressed={eleccion === EXTRA}
              data-ddt-chip={EXTRA}
              onClick={() => elegir(EXTRA)}
              className={`min-h-11 rounded-xl px-4 py-1.5 text-sm font-bold ring-1 ring-inset transition-colors ${
                eleccion === EXTRA ? 'bg-amber-600 text-white ring-amber-600' : 'bg-white text-amber-800 ring-amber-300'
              }`}
            >
              Extra
            </button>
            {ordenados.length > DDT_VISIBLES && (
              // Botón (no texto): alto, con icono de reloj; muestra también los DDT pasados
              <button
                type="button"
                aria-pressed={verTodos}
                aria-label={verTodos ? 'Ver menos DDT' : `Ver los DDT pasados y todos (${ordenados.length})`}
                onClick={() => setVerTodos((v) => !v)}
                className={`flex min-h-14 items-center gap-2 rounded-xl px-3.5 text-base font-bold ring-2 ring-inset ${verTodos ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-brand-800 ring-brand-600/50 hover:bg-brand-50'}`}
                data-ver-mas-ddt
              >
                <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 12a9 9 0 1 0 3-6.7" />
                  <path d="M3 4v5h5" />
                  <path d="M12 7v5l3 2" />
                </svg>
                {verTodos ? 'Menos' : 'Anteriores'}
              </button>
            )}
          </div>
          {ddts.length === 0 && <p className="mt-1.5 text-xs text-amber-700">Este turno no tiene plan publicado: lo que apliques va como «Extra».</p>}
        </Campo>
      )}

      <Campo etiqueta="Día de aplicación" requerido como="div">
        <div className="flex flex-wrap items-center gap-2">
          <Entrada
            type="date"
            value={fecha}
            max={ultimoDia}
            onChange={(e) => {
              setFecha(e.target.value)
              if (elegida === null) setEditadas(null)
            }}
            className="w-44"
            data-fecha
          />
          {(historico ? [['Ayer', ayerIso()]] : [['Hoy', hoyIso()], ['Ayer', ayerIso()]]).map(([txt, v]) => (
            <button
              key={txt}
              type="button"
              onClick={() => {
                setFecha(v)
                if (elegida === null) setEditadas(null)
              }}
              className={`min-h-11 rounded-full px-4 text-xs font-semibold ring-1 ring-inset ${fecha === v ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-200'}`}
            >
              {txt}
            </button>
          ))}
        </div>
        {real !== null && (
          <p className="mt-1.5 text-xs text-slate-600" data-ddt-real={real}>
            {diferencia === null ? (
              <>Hoy es el DDT <strong>{textoDdt(real)}</strong></>
            ) : diferencia === 0 ? (
              <span className="font-semibold text-brand-700">✔ A tiempo: día {textoDdt(real)}, igual al plan</span>
            ) : (
              <span className="font-semibold text-amber-800">
                Ese día es el DDT {textoDdt(real)}; el plan decía DDT {textoDdt(ddtElegido?.ddt)} ({Math.abs(diferencia)} {Math.abs(diferencia) === 1 ? 'día' : 'días'} {diferencia > 0 ? 'después' : 'antes'})
              </span>
            )}
          </p>
        )}
      </Campo>

        </>
      )}

      {paso === 'productos' && (
        <>
      <Campo etiqueta="Productos al tanque" requerido como="div">
        {plan.size > 0 && <p className="mb-2 text-sm text-slate-700">Escribe cuánto echaste de cada producto. Abajo de cada uno ves cuánto dice el plan y cuánto hay en bodega. Lo que no echaste, déjalo vacío.</p>}
        {eleccion === EXTRA && <p className="mb-2 text-xs text-amber-700">Aplicación extra (fuera del plan): agrega los productos que se aplicaron.</p>}
        <EditorLineas
          materiales={productos.materiales}
          lineas={lineas}
          onCambiar={setEditadas}
          saldos={historico ? undefined : saldosVista}
          plan={fechaPlan ? plan : undefined}
          etiquetaCantidad="Aplicado"
          etiquetasGrandes
          marcarExceso={sinNeg}
          estilo="asistente"
          crearProducto={productos.crearProducto}
        />
      </Campo>

        </>
      )}

      {paso === 'horas' && puedeHoras && (
        <>
          <p className="text-base text-slate-700">Se guardan junto con la aplicación (no mueven la bodega). Si no las tienes ahora, sigue.</p>
          <CamposHoras valor={horas} onCambiar={setHorasEditadas} />
        </>
      )}

      {paso === 'revisa' && (
        <>
          <Ticket
            titulo="Recibo de aplicación"
            subtitulo={estacion.nombre}
            filas={[
              { etiqueta: 'Turno', valor: t ? `${t.turno}${t.ciclo ? ` · ${t.ciclo}` : ''}` : '—' },
              { etiqueta: 'Plan', valor: etiquetaDdt },
              { etiqueta: 'Día', valor: fechaLegible(fecha) },
              ...(puedeHoras && horasEditadas && (horas.ppmCabezal || horas.ppmCampo) ? [{ etiqueta: 'Cloro', valor: `cabezal ${horas.ppmCabezal || '—'} · campo ${horas.ppmCampo || '—'} ppm` }] : []),
              ...(puedeHoras
                ? [{ etiqueta: 'Horas de riego', valor: horasEditadas && horasCambiadas(horasEditadas, horasBase) ? `${horas.hr || 0} h riego · ${horas.hf || 0} h fert.${horas.pct ? ` · ${horas.pct}%` : ''}` : horasBase.hr || horasBase.hf ? 'ya registradas' : 'sin registrar' }]
                : []),
            ]}
            encabezadoLineas="Producto · cantidad al tanque"
            lineas={!('error' in lecturaLineas) ? lecturaLineas.lineas.map((l) => ({ nombre: nombreProducto(l.material_id), cantidad: `${cantidad(l.cantidad)} ${productos.materiales.find((m) => m.id === l.material_id)?.unidad ?? ''}`.trim() })) : []}
            total={{ etiqueta: 'Productos', valor: String(!('error' in lecturaLineas) ? lecturaLineas.lineas.length : 0) }}
            nota={historico && !correccion ? <strong>Registro histórico: NO mueve el inventario.</strong> : undefined}
          />
      {estacion.personas.length > 1 && (
        <Campo etiqueta="Otro estacionero que participó (opcional)">
          <SelectorBuscable
            valor={ejecutor2}
            opciones={estacion.personas.map((p) => ({ id: p.id, titulo: p.nombre }))}
            onCambiar={setEjecutor2}
            placeholder="Nadie más"
            etiquetaBusqueda="Buscar persona"
            permitirVacio
            textoVacio="Nadie más"
          />
        </Campo>
      )}
        </>
      )}
    </MarcoRegistro>
  )
}
