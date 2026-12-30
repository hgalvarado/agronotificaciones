'use client'

/**
 * Motores y combustible (Campo, bloque 3 + rediseño sql/147). Funciona sin señal igual que Fertirriego e Inyección (misma cola,
 * misma custodia). Cuatro pestañas claras: «Hoy» (qué toca ahora, por urgencia), «Motores» (semáforos y acciones de cada motor),
 * «Historial» (por día, todos los campos de la hoja) y «Tanques» (diésel por tanque fijo; recibir y devolver a bodega, sql/155); con «Vista general» o «Auditar», una quinta («General») con todos los
 * motores, al día, y su ficha completa. Semáforos y señales se calculan en el teléfono (lib/motores/senales). El diésel entra a los
 * TANQUES, no a la bodega. El consumo, el rendimiento y los reportes largos son de AGL.
 */

import { ProveedorReenvio, useCorregirPedido } from '@/lib/fertirriego/reenvio'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alerta, Boton, ListaEsqueleto } from '@/components/ui/Primitivos'
import { Modal } from '@/components/ui/Modal'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { EncabezadoModulo } from '@/components/campo/EncabezadoModulo'
import { PestanasCarpeta } from '@/components/campo/kit'
import type { ModuloCampo } from '@/lib/campo/fichas'
import { FiltroEstaciones } from '@/components/campo/FiltroEstaciones'
import { useEstacionElegida } from '@/lib/campo/estacionElegida'
import { RegistroServiceWorker } from '@/components/fertirriego/RegistroServiceWorker'
import { conCustodiaLocal } from '@/lib/fertirriego/calculos'
import { AvisoRechazos } from '@/components/campo/AvisoRechazos'
import { EVENTO_GUARDADO_FALLIDO, type GuardadoFallido } from '@/lib/fertirriego/guardadoFondo'
import { useCampo } from '@/lib/fertirriego/useCampo'
import { EncabezadoEnvios } from '@/components/fertirriego/EncabezadoEnvios'
import type { Operacion } from '@/lib/fertirriego/tipos'
import { hoyIso } from '@/lib/fechas/zona'
import { AvisoDestinoPerdido, useAplicarDestino, useDestinoAlerta, useResaltarDestino } from '@/lib/alertas/useDestinoAlerta'
import type { DestinoLeido } from '@/lib/alertas/destinos'
import { motoresDeEstacion, motoresParaRecibir, motorSoloHistorial, reemplazosDeEstacion, tanquesDeEstacion, type MotorEstacion } from '@/lib/motores/estado'
import { libroConCola, saldoLibro } from '@/lib/motores/cuadre'
import { queTocaAhora } from '@/lib/motores/senales'
import { useMotores } from '@/lib/motores/useMotores'
import { avisoCuadreTanque, vistaMotor } from '@/lib/motores/vistaMotor'
import { permisoHistoricoDe, useCampoExtras } from '@/lib/campo/useCampoExtras'
import { AdministrarTanques } from './AdministrarTanques'
import { FormMantenimiento } from './FormMantenimiento'
import { FormMoverMotor } from './FormMoverMotor'
import { FormReemplazoMotor } from './FormReemplazoMotor'
import { FormRecibirDiesel } from './FormRecibirDiesel'
import { FormDevolverDiesel } from './FormDevolverDiesel'
import { AvisoModoPruebas } from '@/components/campo/AvisoModoPruebas'
import { FormRegistroMotor } from './FormRegistroMotor'
import { PestanaHistorial } from './PestanaHistorial'
import { AvisosAjuste } from './AvisosAjuste'
import { avisosAjusteVisibles } from '@/lib/motores/movimientos'
import { useDescartesAviso } from '@/lib/motores/useDescartesAviso'
import { PestanaHoy, type AccionHoy } from './PestanaHoy'
import { DetalleMotor, PestanaMotores, type AccionMotor } from './PestanaMotores'
import { DetalleTanque, PestanaTanques } from './PestanaTanques'
import { AlinearVisor } from './AlinearVisor'
import { enviarHojas } from '@/lib/motores/fotoHoja'
import { VistaGeneral } from './VistaGeneral'
import { FormCambiarTanque } from './FormCambiarTanque'
import { ProveedorModoAcceso } from '@/lib/campo/modoAcceso'
import { diaDeOperacion } from '@/lib/campo/refrescoViejo'
import { pestanaPermitida, pestanaValida, type AccesoCampo } from '@/lib/campo/pestanas'

const RUTAS_SW = ['/motores']

type Pestana = 'hoy' | 'motores' | 'historial' | 'tanques' | 'general'

type Ventana = {
  tipo: 'registro' | 'corregir' | 'corregir_recepcion' | 'recibir' | 'devolver' | 'mover' | 'retirar' | 'reemplazo' | 'reactivar' | 'mantenimiento' | 'falla' | 'detalle_motor' | 'detalle_tanque' | 'elegir_motor' | 'recibir_motor' | 'elegir_fuera' | 'mant_fuera' | 'falla_fuera' | 'administrar_tanques' | 'cambiar_tanque'
  equipoId: string
  tanqueId?: string
  /** Día del registro que pidió recibir combustible (la recepción viene con esa fecha). */
  fecha?: string
  /** Registro del día que se corrige (solo administrador). */
  registroId?: string
  recepcionId?: string
}

export function CampoMotores({ usuarioId, acceso, modulos }: { usuarioId: string; acceso?: AccesoCampo; modulos?: ModuloCampo[] }) {
  const campo = useCampo(usuarioId, 'motores')
  const mot = useMotores(usuarioId)
  // sql/140: permiso temporal de «Registro histórico» y «Eliminar por completo» (de Motores)
  const extras = useCampoExtras(usuarioId, 'motores')
  const { estado, cola } = campo
  const { estacionId, elegirEstacion: setEstacionId, zona, elegirZona } = useEstacionElegida(usuarioId)
  const [pestanaElegida, setPestana] = useState<Pestana>('hoy')
  const [preparado, setPreparado] = useState(false)
  const [ventana, setVentana] = useState<Ventana | null>(null)
  // «Corregir» un rechazado: mientras su formulario está abierto
  const [reenvio, setReenvio] = useState<Operacion | null>(null)
  if (reenvio && !ventana) setReenvio(null)
  const [alinearTanque, setAlinearTanque] = useState<string | null>(null)
  const [motorHistorial, setMotorHistorial] = useState<string | undefined>(undefined)
  const [aviso, setAviso] = useState<string | null>(null)
  const [fallo, setFallo] = useState<GuardadoFallido | null>(null)

  // Enlace profundo de una alerta (?pestana=&estacion=&tanque=&motor=&registro=&fecha=): manda sobre la preferencia
  const alerta = useDestinoAlerta()
  const dest = alerta.destino


  const estaciones = estado?.estaciones ?? []
  const estacionServidor = estaciones.find((e) => e.id === estacionId) ?? estaciones[0] ?? null
  const estacion = useMemo(
    () => (estacionServidor && estado ? conCustodiaLocal(estacionServidor, cola, estado.yo) : estacionServidor),
    [estacionServidor, estado, cola]
  )

  const pendientes = cola.filter((o) => o.estado_local === 'PENDIENTE').length

  // Al terminar de enviar lo pendiente se trae lo nuevo de Motores (una sola vez por transición)
  const antes = useRef(pendientes)
  const { actualizar } = mot
  // bucle-ok: «actualizar» es estable (useCallback sobre un cliente memorizado), solo corre al pasar de pendientes a 0 y la bajada pasa por el freno de useMotores
  // B1: de qué días eran los registros que se enviaron (si alguno es anterior a la ventana de 21 días, la bajada vuelve a pedir lo viejo)
  const fechasEnviadas = useRef<{ fechas: string[]; sinFecha: boolean }>({ fechas: [], sinFecha: false })
  useEffect(() => {
    for (const o of cola) {
      if (o.estado_local !== 'PENDIENTE') continue
      const d = diaDeOperacion(o.datos)
      if (d) {
        if (!fechasEnviadas.current.fechas.includes(d)) fechasEnviadas.current.fechas.push(d)
      } else if (o.tipo === 'anulacion') fechasEnviadas.current.sinFecha = true
    }
  }, [cola])
  const { registradoEn } = mot
  useEffect(() => {
    if (antes.current > 0 && pendientes === 0) {
      registradoEn(fechasEnviadas.current.fechas, fechasEnviadas.current.sinFecha)
      fechasEnviadas.current = { fechas: [], sinFecha: false }
      actualizar()
    }
    antes.current = pendientes
  }, [pendientes, actualizar, registradoEn])

  // sql/271: las fotos de hoja que quedaron sin señal salen al abrir, al volver la conexión y al volver a la pantalla
  const miId = usuarioId
  useEffect(() => {
    if (!miId) return
    const enviar = () => { if (document.visibilityState === 'visible') void enviarHojas(miId) }
    enviar()
    window.addEventListener('online', enviar)
    document.addEventListener('visibilitychange', enviar)
    return () => {
      window.removeEventListener('online', enviar)
      document.removeEventListener('visibilitychange', enviar)
    }
  }, [miId])

  // Guardado en segundo plano que falló: el borrador sigue ahí
  useEffect(() => {
    const fallido = (e: Event) => setFallo((e as CustomEvent<GuardadoFallido>).detail)
    window.addEventListener(EVENTO_GUARDADO_FALLIDO, fallido)
    return () => window.removeEventListener(EVENTO_GUARDADO_FALLIDO, fallido)
  }, [])

  const guardado = (m: string) => {
    setAviso(m)
    setTimeout(() => setAviso((a) => (a === m ? null : a)), 6000)
  }

  const me = mot.estado
  const p = me?.permisos
  const puedeRegistrar = p?.registrar ?? false
  const puedeConfigurar = p?.configurar ?? false
  const puedeGeneral = (p?.auditar ?? false) || (p?.ver_general ?? false)
  const puedeRecibirMotor = puedeConfigurar || (p?.motor_recibir ?? false)
  const puedeMover = puedeConfigurar || (p?.motor_mover ?? false)
  const puedeRetirar = puedeConfigurar || (p?.motor_retirar ?? false)
  const puedeCambiarTanque = puedeConfigurar || (p?.motor_cambiar_tanque ?? false)
  const puedeMantenimiento = puedeConfigurar || (p?.motor_mantenimiento ?? false)
  // sql/160: el reemplazo temporal saca un motor y mete otro (retirar + recibir o mover)
  const puedeReemplazar = puedeRetirar && (puedeRecibirMotor || puedeMover)
  const hoy = hoyIso()
  const motores = useMemo(() => (me && estacion ? motoresDeEstacion(me, estacion.id) : []), [me, estacion])

  const tanques = useMemo(() => (me && estacion ? tanquesDeEstacion(me, estacion.id) : []), [me, estacion])
  // Historial: los motores de hoy y también los que pasaron por la estación (un sustituto que ya se fue, uno en reparación)
  // sql/198: avisos de ajuste descartables (por persona, en el servidor; sin señal se encolan)
  const descartes = useDescartesAviso(estado?.yo.id)
  const codigoHist = useCallback(
    (id: string) => [...(me?.motores_hist ?? []), ...(me?.motores ?? [])].find((m) => m.equipo_id === id)?.codigo ?? 'Motor',
    [me]
  )
  const motoresHistorial = useMemo(() => {
    if (!me || !estacion) return motores
    const ids = new Set(motores.map((m) => m.equipo_id))
    // solo de la temporada activa (los registros ya bajan desde su inicio; los movimientos traen los últimos de cada motor)
    const desde = me.temporada?.desde ?? ''
    for (const a of me.asignaciones) {
      if (a.anulado_at || (desde && a.fecha_hora.slice(0, 10) < desde)) continue
      if (a.estacion_origen === estacion.id || a.estacion_destino === estacion.id) ids.add(a.equipo_id)
    }
    for (const r of me.registros) if (r.estacion_id === estacion.id) ids.add(r.equipo_id)
    // sql/198: también los que hoy están en otra estación o retirados (la base manda su código en `motores_hist`)
    for (const r of me.recepciones) if (r.estacion_id === estacion.id && r.motor_equipo_id) ids.add(r.motor_equipo_id)
    for (const d of me.devoluciones ?? []) if (d.estacion_id === estacion.id && d.motor_equipo_id) ids.add(d.motor_equipo_id)
    const conocidos = new Map<string, MotorEstacion>(me.motores.map((m) => [m.equipo_id, m]))
    for (const h of me.motores_hist ?? []) if (!conocidos.has(h.equipo_id)) conocidos.set(h.equipo_id, motorSoloHistorial(h))
    const extra = [...conocidos.values()].filter((m) => ids.has(m.equipo_id) && !motores.some((x) => x.equipo_id === m.equipo_id))
    return [...motores, ...extra.sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }))]
  }, [me, estacion, motores])
  const enReparacion = useMemo(() => (me && estacion ? reemplazosDeEstacion(me, estacion.id) : []), [me, estacion])
  // sql/194: UN libro (lo bajado + lo que está en cola con las reglas de la base) para saldos, ventanas y cuadre
  const libro = useMemo(() => (me ? libroConCola(me, cola) : null), [me, cola])
  const vistas = useMemo(() => (me ? motores.map((m) => vistaMotor(m, me, cola, hoy, libro)) : []), [me, motores, cola, hoy, libro])
  const saldoDe = (id: string): number => (libro ? saldoLibro(libro, id) : 0)
  const urgentes = useMemo(() => queTocaAhora(vistas.map((v) => ({ motor: v.motor, ayuda: v.ayuda }))).filter((i) => i.nivel === 'rojo').length, [vistas])
  const pendientesHoy = useMemo(() => queTocaAhora(vistas.map((v) => ({ motor: v.motor, ayuda: v.ayuda }))).length, [vistas])

  // Motores que se pueden recibir aquí (nunca se muestran como filas: solo en el buscador de «Asignar nuevo motor»)
  const elegibles = useMemo(
    () =>
      me && estacion
        ? motoresParaRecibir(me, estacion.id, (id) => estaciones.find((e) => e.id === id)?.nombre ?? null).filter((m) => puedeRecibirMotor || (puedeMover && m.enEstacion))
        : [],
    [me, estacion, estaciones, puedeRecibirMotor, puedeMover]
  )
  /** Los que no están en ninguna estación: también se les registra mantenimiento (se hace en el taller). */
  const fueraDeEstacion = useMemo(
    () => (me?.motores ?? []).filter((x) => !x.estacion_id).sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true })),
    [me]
  )
  const motorVentana: MotorEstacion | null = me && ventana ? (me.motores.find((m) => m.equipo_id === ventana.equipoId) ?? null) : null
  const vistaVentana = vistas.find((v) => v.motor.equipo_id === ventana?.equipoId) ?? null

  /** Qué tanque viene elegido al recibir diésel: el que se tocó, o el del motor que se tocó. */
  const tanqueInicial = (v: Ventana): string | undefined => v.tanqueId ?? me?.motores.find((m) => m.equipo_id === v.equipoId)?.tanque?.id

  function alAccionHoy(a: AccionHoy) {
    if (a.tipo === 'recibir') setVentana({ tipo: 'recibir', equipoId: a.equipoId })
    else setVentana({ tipo: a.tipo, equipoId: a.equipoId })
  }
  function alAccionMotor(a: AccionMotor, equipoId: string) {
    if (a === 'historial') {
      setMotorHistorial(equipoId)
      setPestana('historial')
      setVentana(null)
    } else setVentana({ tipo: a, equipoId })
  }

  /** «Corregir y reenviar» (Envíos): abre el formulario del motor de ese envío. */
  function corregirEnvio(o: Operacion) {
    const equipoId = typeof o.datos.equipo_id === 'string' ? o.datos.equipo_id : ''
    const est = typeof o.datos.estacion_id === 'string' ? o.datos.estacion_id : ''
    if (est && estaciones.some((e) => e.id === est)) setEstacionId(est)
    const tanqueId = typeof o.datos.tanque_id === 'string' ? o.datos.tanque_id : undefined
    const tipo: Ventana['tipo'] | null =
      o.tipo === 'motor_registro_diario' ? 'registro'
      : o.tipo === 'diesel_recibir' ? 'recibir'
      : o.tipo === 'diesel_devolver' ? 'devolver'
      : o.tipo === 'motor_asignar' || o.tipo === 'motor_retiro' ? 'mover'
      : o.tipo === 'motor_mantenimiento' ? (o.datos.tipo === 'CORRECTIVO' ? 'falla' : 'mantenimiento')
      : null
    if (tipo === 'recibir' || tipo === 'devolver') setVentana({ tipo, equipoId: '', tanqueId })
    else if (tipo && equipoId) {
      setReenvio(o)
      setVentana({ tipo, equipoId })
    }
  }
  useCorregirPedido(campo.cola, Boolean(estado && estacion), corregirEnvio)

  // Aplica cada enlace profundo (aunque la pantalla ya esté abierta): estación, pestaña y (en useResaltarDestino) el elemento.
  const alListo = useCallback(() => setPreparado(true), [])
  const ponerPestana = useCallback((p: string) => setPestana(p as Pestana), [])
  const pestanaPorDefectoMot = useCallback(
    (d: DestinoLeido) => (d.tanque ? 'tanques' : d.motor ? 'motores' : d.registro || d.fecha ? 'historial' : null),
    []
  )
  const pestanasValidasMot = useMemo(() => ['hoy', 'motores', 'historial', 'tanques', ...(puedeGeneral ? ['general'] : [])], [puedeGeneral])
  useAplicarDestino({ alerta, hayEstado: Boolean(estado), estaciones, pestanasValidas: pestanasValidasMot, pestanaPorDefecto: pestanaPorDefectoMot, setEstacionId, setPestana: ponerPestana, alListo, refrescar: actualizar })
  useResaltarDestino(alerta, { listo: preparado, ids: [dest.registro, dest.tanque, dest.motor, dest.fecha] })

  if (campo.cargando && !estado) return <ListaEsqueleto filas={4} />

  const pestanas = ([
    ['hoy', pendientesHoy > 0 ? `Hoy · ${pendientesHoy}` : 'Hoy'],
    ['motores', 'Motores'],
    ['historial', 'Historial'],
    ['tanques', 'Tanques'],
    ...(puedeGeneral ? ([['general', 'General']] as [Pestana, string][]) : []),
  ] as [Pestana, string][]).filter(([id]) => pestanaPermitida('motores', id, acceso)) // sql/169: pestañas con permiso
  const pestana = pestanaValida(pestanaElegida, pestanas.map(([id]) => id))
  // sql/169: en modo «zona» se registra con el permiso de Motores, sin custodia
  const modoRegistro = { porZona: acceso?.modo === 'zona', permitido: puedeRegistrar, permisos: { anular: p?.anular ?? false } }
  const COLUMNAS = ['grid-cols-1', 'grid-cols-1', 'grid-cols-2', 'grid-cols-3', 'grid-cols-4', 'grid-cols-5']

  return (
    <ProveedorReenvio value={reenvio ? { op: reenvio, listo: () => campo.descartar(reenvio.id) } : null}>
    <ProveedorModoAcceso valor={modoRegistro}>
    <div className="campo-legible flex flex-col gap-3 pb-24">
      <EncabezadoModulo modulos={modulos} actual="motores" titulo="Motores y combustible" icono="tractor" subtitulo={estacion ? `${estacion.nombre}${estacion.zona ? ` · ${estacion.zona}` : ''}` : null} />
      <RegistroServiceWorker rutas={RUTAS_SW} />

      <EncabezadoEnvios campo={campo} onActualizar={mot.actualizar} actualizando={mot.cargando} onCorregir={corregirEnvio} sinVolver={Boolean(modulos && modulos.length > 1)} />

      {campo.error && <Alerta>{campo.error}</Alerta>}
      {mot.error && <Alerta tono="ambar">{mot.error}</Alerta>}
      {aviso && (
        <div role="status" data-aviso className="rounded-xl bg-brand-700 px-3 py-2 text-sm font-semibold text-white">
          {aviso}
        </div>
      )}
      <AvisoRechazos cola={campo.cola} estado={estado} rechazos={campo.rechazos} onCerrar={campo.cerrarRechazo} avisos={campo.avisos} onCerrarAviso={campo.cerrarAviso} />
      {fallo && (
        <div role="alert" data-guardado-fallido className="rounded-xl bg-red-50 p-3 text-sm text-red-900 ring-1 ring-inset ring-red-600/20">
          <p className="font-medium">No se guardó «{fallo.formulario}» ({fallo.estacion}, {fallo.hora}).</p>
          <p className="mt-0.5 text-xs">Quedó como borrador. Ábrelo y guarda de nuevo. {fallo.error}</p>
          <button type="button" className="mt-2 min-h-11 text-xs font-semibold text-red-800 underline" onClick={() => setFallo(null)}>
            Cerrar
          </button>
        </div>
      )}

      {!estado || !me ? (
        <Alerta tono="ambar">Abre con señal una vez. Luego funciona sin señal.</Alerta>
      ) : estaciones.length === 0 || !estacion ? (
        <Alerta tono="ambar">Sin estaciones. Pide a tu jefe que te asigne.</Alerta>
      ) : (
        <>
          <FiltroEstaciones estaciones={estaciones} valor={estacion.id} onCambiar={setEstacionId} zona={zona} onZona={elegirZona} />
          <AvisoDestinoPerdido alerta={alerta} />
          <AvisoModoPruebas estacion={estacion} />
          <span hidden data-estacion={estacion.nombre} />

          <PestanasCarpeta
            etiqueta="Secciones de Motores"
            datos="motores"
            opciones={pestanas.map(([id, texto]) => ({ clave: id, nombre: texto, marca: urgentes > 0 && id === 'hoy' ? <span aria-label="urgente" className="ml-1.5 text-red-500">●</span> : undefined }))}
            activa={pestana}
            onElegir={(id) => {
              if (id !== 'historial') setMotorHistorial(undefined)
              setPestana(id as typeof pestana)
            }}
          >
          {!puedeRegistrar && <Alerta tono="ambar">Solo puedes ver. No puedes registrar.</Alerta>}

          {pestana === 'hoy' && (
            <AvisosAjuste avisos={avisosAjusteVisibles(me.avisos_ajuste, { estacionId: estacion.id }, descartes.descartados)} onDescartar={descartes.descartar} />
          )}
          {pestana === 'hoy' && <PestanaHoy vistas={vistas} estacionNombre={estacion.nombre} puedeRegistrar={puedeRegistrar} puedeMantenimiento={puedeMantenimiento} onAccion={alAccionHoy} />}
          {pestana === 'motores' && (
            <PestanaMotores
              vistas={vistas}
              puedeAsignar={puedeRecibirMotor || puedeMover}
              puedeRegistrar={puedeRegistrar}
              onAsignar={() => setVentana({ tipo: 'elegir_motor', equipoId: '' })}
              onMantenimientoFuera={puedeMantenimiento ? () => setVentana({ tipo: 'elegir_fuera', equipoId: '' }) : undefined}
              onAbrir={(id) => setVentana({ tipo: 'detalle_motor', equipoId: id })}
              onRegistrar={(id) => setVentana({ tipo: 'registro', equipoId: id })}
              onRecibir={(id) => setVentana({ tipo: 'recibir', equipoId: id })}
              enReparacion={enReparacion}
              puedeReactivar={puedeReemplazar}
              onReactivar={(id) => setVentana({ tipo: 'reactivar', equipoId: id })}
            />
          )}
          {pestana === 'historial' && (
            <PestanaHistorial
              key={motorHistorial ?? 'todos'}
              estado={me}
              cola={cola}
              estacion={estacion}
              yo={estado.yo}
              usuarioId={usuarioId}
              motores={motoresHistorial}
              motorInicial={motorHistorial}
              choferes={estado.choferes}
              vehiculos={estado.vehiculos}
              nombreEstacion={(id) => (id ? (estaciones.find((e) => e.id === id)?.nombre ?? null) : null)}
              puedeAnular={p?.anular ?? false}
              onCorregir={(r) => setVentana({ tipo: 'corregir', equipoId: r.equipo_id, registroId: r.id })}
              // Corregir recepciones: una sola operación atómica (sql/150; sin la 150 en la base NO publicar este botón)
              onCorregirRecepcion={(r) => setVentana({ tipo: 'corregir_recepcion', equipoId: '', recepcionId: r.id })}
              puedeEliminar={extras.eliminar_definitivo}
              registrar={campo.registrar}
              historial={{ cargar: mot.cargarHistorial, cargando: mot.cargandoHistorial, error: mot.errorHistorial }}
              onGuardado={guardado}
              onEliminado={(m) => {
                guardado(m)
                mot.registradoEn([], true) // se eliminó un registro: si era viejo, lo viejo que ya se tenía se vuelve a pedir
                mot.actualizar()
              }}
            />
          )}
          {pestana === 'tanques' && (
            <PestanaTanques
              tanques={tanques}
              saldoDe={saldoDe}
              avisoCuadreDe={(id) => (libro ? avisoCuadreTanque(libro, id) : null)}
              codigoMotor={(id) => (id ? (me.motores.find((m) => m.equipo_id === id)?.codigo ?? null) : null)}
              puedeRecibir={puedeRegistrar}
              puedeConfigurar={puedeConfigurar}
              onRecibir={() => setVentana({ tipo: 'recibir', equipoId: '' })}
              onDevolver={() => setVentana({ tipo: 'devolver', equipoId: '' })}
              onAbrir={(id) => setVentana({ tipo: 'detalle_tanque', equipoId: '', tanqueId: id })}
              onAdministrar={() => setVentana({ tipo: 'administrar_tanques', equipoId: '' })}
            />
          )}
          {pestana === 'general' && puedeGeneral && <VistaGeneral generadoPor={estado.yo.nombre} />}

          {vistaVentana && ventana?.tipo === 'detalle_motor' && (
            <DetalleMotor
              vista={vistaVentana}
              puedeRegistrar={puedeRegistrar}
              puedeMover={puedeMover}
              puedeRetirar={puedeRetirar}
              puedeReemplazar={puedeReemplazar}
              puedeMantenimiento={puedeMantenimiento}
              puedeReportarFalla={puedeRegistrar}
              onAccion={(a) => alAccionMotor(a, vistaVentana.motor.equipo_id)}
              onCerrar={() => setVentana(null)}
            />
          )}
          </PestanasCarpeta>

          {ventana?.tipo === 'detalle_tanque' && ventana.tanqueId && (() => {
            const t = tanques.find((x) => x.id === ventana.tanqueId)
            if (!t) return null
            return (
              <DetalleTanque
                tanque={t}
                saldo={saldoDe(t.id)}
                motor={t.motor_equipo_id ? (me.motores.find((m) => m.equipo_id === t.motor_equipo_id)?.codigo ?? null) : null}
                estado={me}
                puedeRecibir={puedeRegistrar}
                puedeCambiar={puedeCambiarTanque}
                puedeAlinear={puedeConfigurar}
                onAlinear={() => setAlinearTanque(t.id)}
                onCambiar={() => setVentana({ tipo: 'cambiar_tanque', equipoId: '', tanqueId: t.id })}
                onRecibir={() => setVentana({ tipo: 'recibir', equipoId: '', tanqueId: t.id })}
                onDevolver={() => setVentana({ tipo: 'devolver', equipoId: '', tanqueId: t.id })}
                onCerrar={() => setVentana(null)}
                avisos={avisosAjusteVisibles(me.avisos_ajuste, { tanqueId: t.id }, descartes.descartados)}
                onDescartarAviso={descartes.descartar}
                codigoDe={codigoHist}
              />
            )
          })()}
          {alinearTanque && (
            <AlinearVisor
              tanqueId={alinearTanque}
              onCerrar={() => setAlinearTanque(null)}
              onAlineado={(a) => {
                guardado(a === 0 ? 'Ya cuadraba: no hubo nada que alinear.' : 'Listo: el tanque quedó igual al visor.')
                mot.actualizar()
              }}
            />
          )}
          {motorVentana && ventana?.tipo === 'corregir' && me.registros.find((x) => x.id === ventana.registroId) && (
            <FormRegistroMotor
              usuarioId={usuarioId}
              motor={motorVentana}
              estado={me}
              pendientes={cola}
              estacion={estacion}
              yo={estado.yo}
              corregir={me.registros.find((x) => x.id === ventana.registroId)}
              motivoOpcional={me.permisos.es_admin === true}
              cargarHasta={mot.cargarHistorial}
              registrar={campo.registrar}
              onAbrirRecibir={(f) => setVentana({ tipo: 'recibir', equipoId: motorVentana.equipo_id, fecha: f })}
              onCerrar={() => setVentana(null)}
              onGuardado={guardado}
            />
          )}
          {motorVentana && ventana?.tipo === 'registro' && (
            <FormRegistroMotor
              usuarioId={usuarioId}
              motor={motorVentana}
              estado={me}
              pendientes={cola}
              estacion={estacion}
              yo={estado.yo}
              historico={permisoHistoricoDe(extras, estacion.id)}
              cargarHasta={mot.cargarHistorial}
              registrar={campo.registrar}
              onAbrirRecibir={(f) => setVentana({ tipo: 'recibir', equipoId: motorVentana.equipo_id, fecha: f })}
              onCerrar={() => setVentana(null)}
              onGuardado={guardado}
            />
          )}
          {ventana?.tipo === 'corregir_recepcion' && me.recepciones.find((x) => x.id === ventana.recepcionId) && (
            <FormRecibirDiesel
              tanques={tanques}
              saldoDe={saldoDe}
              libro={libro}
              corregir={me.recepciones.find((x) => x.id === ventana.recepcionId)}
              motivoOpcional={me.permisos.es_admin === true}
              motores={me}
              campo={estado}
              estacion={estacion}
              yo={estado.yo}
              registrar={campo.registrar}
              onCerrar={() => setVentana(null)}
              onGuardado={guardado}
            />
          )}
          {ventana?.tipo === 'recibir' && (
            <FormRecibirDiesel
              // desde un motor se sabe su tanque: no se ofrecen los demás (evita equivocarse)
              tanques={ventana.equipoId && tanques.some((t) => t.id === tanqueInicial(ventana)) ? tanques.filter((t) => t.id === tanqueInicial(ventana)) : tanques}
              tanqueInicial={tanqueInicial(ventana)}
              fechaInicial={ventana.fecha}
              saldoDe={saldoDe}
              libro={libro}
              motores={me}
              campo={estado}
              estacion={estacion}
              yo={estado.yo}
              registrar={campo.registrar}
              onCerrar={() => setVentana(null)}
              onGuardado={guardado}
            />
          )}
          {ventana?.tipo === 'devolver' && (
            <FormDevolverDiesel
              tanques={tanques}
              tanqueInicial={ventana.tanqueId}
              saldoDe={saldoDe}
              libro={libro}
              motores={me}
              campo={estado}
              estacion={estacion}
              yo={estado.yo}
              registrar={campo.registrar}
              onCerrar={() => setVentana(null)}
              onGuardado={guardado}
            />
          )}
          {ventana?.tipo === 'cambiar_tanque' && ventana.tanqueId && estacion && me.tanques?.find((x) => x.id === ventana.tanqueId) && (
            <FormCambiarTanque
              tanque={me.tanques.find((x) => x.id === ventana.tanqueId)!}
              estado={me}
              estacion={estacion}
              yo={estado.yo}
              registrar={campo.registrar}
              onCerrar={() => setVentana(null)}
              onGuardado={guardado}
            />
          )}
          {ventana?.tipo === 'administrar_tanques' && puedeConfigurar && (
            <AdministrarTanques estaciones={estaciones} onCambio={mot.actualizar} onCerrar={() => setVentana(null)} />
          )}
          {ventana?.tipo === 'elegir_motor' && (
            <Modal abierto titulo="Asignar motor" onCerrar={() => setVentana(null)}>
              <div className="flex flex-col gap-3" data-elegir-motor>
                <p className="text-sm text-slate-600">Busca el motor. Pasa a <strong>{estacion.nombre}</strong>.</p>
                {elegibles.length === 0 ? (
                  <Alerta tono="ambar">Sin motores disponibles.</Alerta>
                ) : (
                  <div data-selector-motor>
                    <SelectorBuscable
                      valor=""
                      opciones={elegibles.map((m) => ({
                        id: m.equipo_id,
                        titulo: m.codigo,
                        subtitulo: [m.nombre, m.modelo, m.enEstacion ? `en estación ${m.enEstacion}` : m.estado === 'TALLER' ? 'en el taller' : 'disponible'].filter(Boolean).join(' · '),
                      }))}
                      onCambiar={(id) => id && setVentana({ tipo: 'recibir_motor', equipoId: id })}
                      placeholder="Buscar motor…"
                      etiquetaBusqueda="Buscar motor"
                      permitirVacio={false}
                    />
                  </div>
                )}
                <Boton variante="secundario" className="min-h-11" onClick={() => setVentana(null)}>
                  Regresar
                </Boton>
              </div>
            </Modal>
          )}
          {ventana?.tipo === 'elegir_fuera' && (
            <Modal abierto titulo="Motor fuera de estación" onCerrar={() => setVentana(null)}>
              <div className="flex flex-col gap-3" data-elegir-fuera>
                <p className="text-sm text-slate-600">¿A cuál se le hizo el trabajo?</p>
                {fueraDeEstacion.length === 0 && <Alerta tono="ambar">Ahora no hay ningún motor fuera de una estación.</Alerta>}
                <SelectorBuscable
                  valor={ventana.equipoId}
                  opciones={fueraDeEstacion.map((x) => ({
                    id: x.equipo_id,
                    titulo: x.codigo,
                    subtitulo: [x.nombre, x.modelo, x.estado === 'TALLER' ? 'en el taller' : x.estado === 'RETIRADO' ? 'retirado' : 'sin estación'].filter(Boolean).join(' · '),
                  }))}
                  onCambiar={(id) => setVentana({ tipo: 'elegir_fuera', equipoId: id })}
                  placeholder="Buscar motor…"
                  etiquetaBusqueda="Buscar motor"
                  permitirVacio={false}
                />
                <Boton className="min-h-12" disabled={!ventana.equipoId} onClick={() => setVentana({ tipo: 'mant_fuera', equipoId: ventana.equipoId })} data-fuera-programado>
                  Mantenimiento programado
                </Boton>
                <Boton variante="secundario" className="min-h-12" disabled={!ventana.equipoId} onClick={() => setVentana({ tipo: 'falla_fuera', equipoId: ventana.equipoId })} data-fuera-falla>
                  Falla o arreglo
                </Boton>
              </div>
            </Modal>
          )}
          {(ventana?.tipo === 'mant_fuera' || ventana?.tipo === 'falla_fuera') && motorVentana && (
            <FormMantenimiento modo={ventana.tipo === 'falla_fuera' ? 'falla' : 'programado'} motor={motorVentana} estacion={estacion} yo={estado.yo} registrar={campo.registrar} onCerrar={() => setVentana(null)} onGuardado={guardado} />
          )}
          {ventana?.tipo === 'recibir_motor' && (() => {
            const el = elegibles.find((m) => m.equipo_id === ventana.equipoId)
            const mt = me.motores.find((m) => m.equipo_id === ventana.equipoId)
            const motorElegido: MotorEstacion | null =
              mt ??
              (el
                ? { equipo_id: el.equipo_id, codigo: el.codigo, nombre: el.nombre, modelo: el.modelo, estado: el.estado, estacion_id: null, tanque: null, horo_ultimo: null, visor_ultimo: null, fecha_ultimo: null, intervalo_horas: null, aviso_horas: null, horas_desde_mant: 0, horas_para_mant: null }
                : null)
            if (!motorElegido) return null
            return (
              <FormMoverMotor
                modo="recibir"
                onRegresar={() => setVentana({ tipo: 'elegir_motor', equipoId: '' })}
                motor={motorElegido}
                estado={me}
                estaciones={estaciones}
                puedeCrearTanque={puedeConfigurar}
                estacion={estacion}
                yo={estado.yo}
                registrar={campo.registrar}
                onCerrar={() => setVentana(null)}
                onGuardado={guardado}
              />
            )
          })()}
          {motorVentana && (ventana?.tipo === 'mover' || ventana?.tipo === 'retirar') && (
            <FormMoverMotor
              modo={ventana.tipo}
              motor={motorVentana}
              estado={me}
              estaciones={estaciones}
              puedeCrearTanque={puedeConfigurar}
              estacion={estacion}
              yo={estado.yo}
              registrar={campo.registrar}
              onCerrar={() => setVentana(null)}
              onGuardado={guardado}
            />
          )}
          {(ventana?.tipo === 'reemplazo' || ventana?.tipo === 'reactivar') && (() => {
            // Reactivar sale del reemplazo abierto (el motor en reparación no está en ninguna estación)
            const r = enReparacion.find((x) => x.motor_danado === ventana.equipoId) ?? null
            const codigo = motorVentana?.codigo ?? r?.danado_codigo ?? ''
            if (ventana.tipo === 'reemplazo' ? !motorVentana : !r) return null
            return (
            <FormReemplazoMotor
              modo={ventana.tipo === 'reemplazo' ? 'inicio' : 'fin'}
              equipoId={ventana.equipoId}
              codigo={codigo}
              horoUltimo={motorVentana?.horo_ultimo ?? null}
              reemplazo={r}
              estado={me}
              estaciones={estaciones}
              estacion={estacion}
              yo={estado.yo}
              registrar={campo.registrar}
              onCerrar={() => setVentana(null)}
              onGuardado={guardado}
            />
            )
          })()}
          {motorVentana && (ventana?.tipo === 'mantenimiento' || ventana?.tipo === 'falla') && (
            <FormMantenimiento modo={ventana.tipo === 'falla' ? 'falla' : 'programado'} motor={motorVentana} estacion={estacion} yo={estado.yo} registrar={campo.registrar} onCerrar={() => setVentana(null)} onGuardado={guardado} />
          )}
        </>
      )}
    </div>
    </ProveedorModoAcceso>
    </ProveedorReenvio>
  )
}
