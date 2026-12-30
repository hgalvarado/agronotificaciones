'use client'

/**
 * Fertirriego · la app de campo (Etapa B). Funciona sin señal: muestra lo último que se bajó, guarda cada
 * registro en el teléfono y lo envía solo cuando vuelve la conexión.
 *
 * Pestañas: Bodega (TODO lo que hay en la estación, con filtros, y las acciones) · Por turno (plan contra aplicado, horas) · Bitácora (kardex) ·
 * Relevos (cambio de jornada con código) · Traslados (entre estaciones) · Envíos (pendientes, rechazados, observaciones).
 */

import { ProveedorReenvio, useCorregirPedido } from '@/lib/fertirriego/reenvio'
import { RevisionSaldos } from './RevisionSaldos'
import { TableroSemanal } from './TableroSemanal'
import { AvisoConteoPedido } from './ConteoSorpresa'
import { AvisoRechazos } from '@/components/campo/AvisoRechazos'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AvisoDestinoPerdido, useAplicarDestino, useDestinoAlerta, useResaltarDestino } from '@/lib/alertas/useDestinoAlerta'
import { Alerta, Boton, ListaEsqueleto } from '@/components/ui/Primitivos'
import { EncabezadoModulo } from '@/components/campo/EncabezadoModulo'
import { PestanasCarpeta, Segmentos } from '@/components/campo/kit'
import type { ModuloCampo } from '@/lib/campo/fichas'
import { FiltroEstaciones } from '@/components/campo/FiltroEstaciones'
import { useEstacionElegida } from '@/lib/campo/estacionElegida'
import { formatearFechaHoraCorta } from '@/lib/estados'
import { hoyIso } from '@/lib/fechas/zona'
import { CLAVE_BODEGA_GENERAL, armarBodega, type BodegaGeneral } from '@/lib/fertirriego/bodegaGeneral'
import { conCustodiaLocal, saldosLocales } from '@/lib/fertirriego/calculos'
import { envasesPendientes, saldosEnvasesLocales } from '@/lib/fertirriego/envases'
import {
  compartirFallo,
  EVENTO_GUARDADO_FALLIDO,
  EVENTO_GUARDADO_INICIADO,
  type GuardadoFallido,
  type GuardadoIniciado,
} from '@/lib/fertirriego/guardadoFondo'
import { productosPendientes } from '@/lib/fertirriego/productos'
import { crearOperacion } from '@/lib/fertirriego/operaciones'
import { obtenerUbicacion } from '@/lib/fertirriego/ubicacion'
import type { Chofer, EstadoCampo, Estacion, Operacion, PermisoHistorico, Relevo, Traslado, Vehiculo } from '@/lib/fertirriego/tipos'
import { useCampo } from '@/lib/fertirriego/useCampo'
import { useInyeccionGuardada } from '@/lib/inyeccion/useInyeccionGuardada'
import { AsignarCustodia } from './AsignarCustodia'
import { FormPrestamoTanque } from './FormPrestamoTanque'
import { FormCapacidadEstacion } from './FormCapacidadEstacion'
import { VistaGeneralCapacidad } from './VistaGeneralCapacidad'
import { capacidadesDeEstacion } from '@/lib/fertirriego/capacidad'
import { AyudaFertirriego } from './AyudaFertirriego'
import { DetalleDocumento } from './DetalleDocumento'
import { EncabezadoEnvios } from './EncabezadoEnvios'
import { FormAnularDiferencia } from './FormAnularDiferencia'
import { FormAplicacion } from './FormAplicacion'
import { FormBitacora } from './FormBitacora'
import { FormConteo } from './FormConteo'
import { FormDevolucionBodega } from './FormDevolucionBodega'
import { FormEntregarRelevo } from './FormEntregarRelevo'
import { FormEnvases } from './FormEnvases'
import { FormRecibirRelevo } from './FormRecibirRelevo'
import { FormTraslado } from './FormTraslado'
import { puedeRegistrar } from './MarcoRegistro'
import { PantallaCodigo } from './PantallaCodigo'
import { RechazarRelevo } from './RechazarRelevo'
import { ResolverTraslado, type AccionTraslado } from './ResolverTraslado'
import { FormRecepcion } from './FormRecepcion'
import { PanelEstacion } from './PanelEstacion'
import { BarraCustodia } from './BarraCustodia'
import { FormEquipo } from './FormEquipo'
import { enlaceWhatsapp } from '@/lib/whatsapp'
import { olvidarCodigoEntrega } from './PantallaCodigo'
import { RegistroServiceWorker } from './RegistroServiceWorker'
import { VistaBitacora } from './VistaBitacora'
import { VistaEnvios } from './VistaEnvios'
import { CorregirRegistro } from './CorregirRegistro'
import { correccionDeHoras } from '@/lib/fertirriego/corregir'
import { VistaRelevos } from './VistaRelevos'
import { VistaTraslados } from './VistaTraslados'
import { VistaTurnos } from './VistaTurnos'
import { AguaRegada } from './AguaRegada'
import { FormRiego } from './FormRiego'
import { AvisoModoPruebas } from '@/components/campo/AvisoModoPruebas'
import { ProveedorModoAcceso } from '@/lib/campo/modoAcceso'
import { pestanaPermitida, pestanaValida, type AccesoCampo } from '@/lib/campo/pestanas'

type Pestana = 'estacion' | 'general' | 'turnos' | 'bitacora' | 'relevos' | 'traslados' | 'revisar' | 'tablero'
type Ventana =
  | { tipo: 'recibir' }
  | { tipo: 'regar' }
  | { tipo: 'envases' }
  | { tipo: 'aplicar'; turno?: string; fecha?: string; eleccion?: string }
  | { tipo: 'historico' }
  | { tipo: 'contar' }
  | { tipo: 'devolver_bodega' }
  | { tipo: 'horas'; turno: string; fecha: string }
  | { tipo: 'documento'; documentoTipo: string; documentoId: string }
  | { tipo: 'corregir'; documentoTipo: string; documentoId: string }
  | { tipo: 'custodia' }
  | { tipo: 'equipo' }
  | { tipo: 'prestamo'; estacionId: string }
  | { tipo: 'capacidad'; estacionId: string }
  | { tipo: 'entregar' }
  | { tipo: 'recibir_relevo'; pendiente: Relevo | null }
  | { tipo: 'codigo' }
  | { tipo: 'rechazar_relevo'; relevo: Relevo }
  | { tipo: 'traslado' }
  | { tipo: 'anular_diferencia'; relevo: Relevo; materialId: string }
  | { tipo: 'resolver_traslado'; traslado: Traslado; accion: AccionTraslado }
  | null

/** Enlace profundo de una alerta: sin pestana, un registro o un día llevan a la Bitácora. */
const pestanaPorDefectoFert = (d: { registro?: string; fecha?: string }) => (d.registro || d.fecha ? 'bitacora' : null)

/** La estación en una línea («Estación: X · Cambiar»); los botones de zona y estación solo salen al pedirlos. */
function EstacionCompacta({ nombre, children }: { nombre: string; children: React.ReactNode }) {
  const [abierto, setAbierto] = useState(false)
  return (
    <div className="flex flex-col gap-2" data-estacion-compacta>
      <button
        type="button"
        aria-expanded={abierto}
        onClick={() => setAbierto((v) => !v)}
        className="flex min-h-12 items-center justify-between gap-2 rounded-xl bg-white px-3.5 text-left ring-2 ring-inset ring-slate-300"
        data-cambiar-estacion
      >
        <span className="min-w-0">
          <span className="block text-xs font-bold uppercase tracking-wide text-slate-600">Estación</span>
          <span className="block truncate text-base font-bold text-slate-900">{nombre}</span>
        </span>
        <span className="shrink-0 text-sm font-bold text-brand-800">{abierto ? 'Cerrar ▴' : 'Cambiar ▾'}</span>
      </button>
      {abierto && children}
    </div>
  )
}

const PESTANAS: { clave: Pestana; nombre: string }[] = [
  { clave: 'estacion', nombre: 'Bodega' },
  { clave: 'turnos', nombre: 'Por turno' },
  { clave: 'bitacora', nombre: 'Bitácora' },
  { clave: 'relevos', nombre: 'Relevos' },
  { clave: 'traslados', nombre: 'Traslados' },
  // La clave sigue siendo 'general' (permisos, alertas y enlaces); solo cambió el nombre y el lugar
  { clave: 'general', nombre: 'Capacidades' },
]

export function CampoFertirriego({ usuarioId, manual, acceso, modulos }: { usuarioId: string; manual?: string | null; acceso?: AccesoCampo; modulos?: ModuloCampo[] }) {
  // sql/169: pestañas con permiso y modo de acceso del módulo
  const visibles = useMemo(() => PESTANAS.filter((p) => pestanaPermitida('fertirriego', p.clave, acceso)), [acceso])
  const clavesVisibles = useMemo(() => visibles.map((p) => p.clave), [visibles])
  const modoRegistro = useMemo(() => ({ porZona: acceso?.modo === 'zona' }), [acceso?.modo])
  const campo = useCampo(usuarioId)
  // Lo último de Inyección que ya bajó este teléfono (solo lectura, sin red): detalle de los movimientos de Inyección en la bitácora
  const inyGuardada = useInyeccionGuardada(usuarioId)
  const estadoServidor = campo.estado
  const cola = campo.cola
  // Lo creado en el teléfono que aún no llega (productos y envases de campo) se ve en todas las listas al instante
  const estado = useMemo(() => {
    if (!estadoServidor) return null
    const productos = productosPendientes(cola).filter((p) => !estadoServidor.materiales.some((m) => m.id === p.id))
    const envases = envasesPendientes(cola).filter((e) => !(estadoServidor.envases_tipos ?? []).some((x) => x.id === e.id))
    if (!productos.length && !envases.length) return estadoServidor
    return {
      ...estadoServidor,
      materiales: [...estadoServidor.materiales, ...productos],
      envases_tipos: estadoServidor.envases_tipos ? [...estadoServidor.envases_tipos, ...envases] : estadoServidor.envases_tipos,
    }
  }, [estadoServidor, cola])
  const { estacionId, elegirEstacion: setEstacionId, zona, elegirZona } = useEstacionElegida(usuarioId)
  const [pestanaElegida, setPestana] = useState<Pestana>('estacion')
  // 'revisar' (sql/238) no sale de la tabla de pestañas: depende del permiso «Revisar saldos» de la estación elegida
  // 'tablero' (sql/246) lo ve todo el que entra a Fertirriego: cada quien ve lo suyo (la base decide qué filas)
  const pestana = pestanaElegida === 'revisar' || pestanaElegida === 'tablero' ? (pestanaElegida as Pestana) : pestanaValida(pestanaElegida, clavesVisibles)
  const [ventana, setVentana] = useState<Ventana>(null)
  const [enTurno, setEnTurno] = useState<'hojas' | 'agua'>('hojas')
  // «Corregir» un rechazado: mientras su formulario está abierto
  const [reenvio, setReenvio] = useState<Operacion | null>(null)
  if (reenvio && !ventana) setReenvio(null)
  const [aviso, setAviso] = useState<string | null>(null)
  // 115: tras anular la diferencia de un relevo se ofrece registrar la aplicación olvidada
  const [olvidada, setOlvidada] = useState(false)
  const [productosBitacora, setProductosBitacora] = useState<string[]>([])

  // Guardado en segundo plano (MarcoRegistro rápido): qué ventana se estaba guardando, y los que fallaron
  const ultimaVentana = useRef<Ventana>(null)
  const estacionIdRef = useRef('')
  useEffect(() => {
    if (ventana) ultimaVentana.current = ventana
  }, [ventana])
  const enCurso = useRef(new Map<string, { ventana: Ventana; estacionId: string }>())
  const [fallos, setFallos] = useState<(GuardadoFallido & { ventana: Ventana; estacionId: string })[]>([])
  useEffect(() => {
    const iniciado = (e: Event) => {
      const { id } = (e as CustomEvent<GuardadoIniciado>).detail
      enCurso.current.set(id, { ventana: ultimaVentana.current, estacionId: estacionIdRef.current })
      // Se limpia solo: el guardado termina en segundos
      setTimeout(() => enCurso.current.delete(id), 120_000)
    }
    const fallido = (e: Event) => {
      const d = (e as CustomEvent<GuardadoFallido>).detail
      const origen = enCurso.current.get(d.id)
      setFallos((f) => [...f, { ...d, ventana: origen?.ventana ?? null, estacionId: origen?.estacionId ?? '' }])
    }
    window.addEventListener(EVENTO_GUARDADO_INICIADO, iniciado)
    window.addEventListener(EVENTO_GUARDADO_FALLIDO, fallido)
    return () => {
      window.removeEventListener(EVENTO_GUARDADO_INICIADO, iniciado)
      window.removeEventListener(EVENTO_GUARDADO_FALLIDO, fallido)
    }
  }, [])

  // Enlace profundo de una alerta (?pestana=&estacion=&registro=&fecha=): manda sobre la preferencia
  const alerta = useDestinoAlerta()
  const [preparado, setPreparado] = useState(false)
  const alListo = useCallback(() => setPreparado(true), [])
  const ponerPestana = useCallback((p: string) => setPestana(p as Pestana), [])
  const destinoEstacion = alerta.destino.estacion

  const estaciones = estado?.estaciones ?? []
  const { sincronizarAhora } = campo
  const refrescarDestino = useCallback(() => void sincronizarAhora(), [sincronizarAhora])
  useAplicarDestino({ alerta, hayEstado: Boolean(estado), estaciones, pestanasValidas: clavesVisibles, pestanaPorDefecto: pestanaPorDefectoFert, setEstacionId, setPestana: ponerPestana, alListo, refrescar: refrescarDestino })
  useResaltarDestino(alerta, { listo: preparado, ids: [alerta.destino.registro, alerta.destino.fecha] })
  const estacionServidor = estaciones.find((e) => e.id === estacionId) ?? estaciones[0] ?? null
  // La custodia como la ve ESTE teléfono (incluye los relevos que aún no se envían)
  const estacion = useMemo(
    () => (estacionServidor && estado ? conCustodiaLocal(estacionServidor, cola, estado.yo) : estacionServidor),
    [estacionServidor, estado, cola]
  )
  // sql/116: permiso vigente de «Registro histórico» en esta estación. Se vuelve a calcular con la fecha de HOY en el
  // teléfono: si venció (aunque no haya señal), el botón desaparece; la base de todos modos lo rechazaría.
  const permisoHistorico = useMemo<PermisoHistorico | null>(() => {
    const hoy = hoyIso()
    const p = (estado?.historico_permisos ?? []).find((x) => x.estacion_id === estacion?.id && x.hasta >= hoy)
    if (!p) return null
    return { ...p, dias_restantes: Math.round((Date.parse(`${p.hasta}T12:00:00Z`) - Date.parse(`${hoy}T12:00:00Z`)) / 86400000) }
  }, [estado?.historico_permisos, estacion?.id])
  const miLlave = campo.llaves.find((l) => l.perfil_id === estado?.yo.id) ?? null
  // Una entrega de OTRA persona que ya está en la base (para recibirla)
  const entregaPendiente = (estado?.relevos ?? []).find((r) => r.estacion_id === estacion?.id && r.estado === 'EN_ENTREGA' && r.entrega_id !== estado?.yo.id) ?? null
  // Mi entrega ya registrada en la base (para cancelarla)
  const miEntrega = (estado?.relevos ?? []).find((r) => r.estacion_id === estacion?.id && r.estado === 'EN_ENTREGA' && r.entrega_id === estado?.yo.id) ?? null

  /** Cancelar mi entrega: si no se ha enviado, se quita del teléfono; si ya llegó, se avisa a la base. */
  async function cancelarEntrega() {
    if (estado && estacion) olvidarCodigoEntrega(estado.yo.id, estacion.nombre)
    const local = cola.find((o) => o.estado_local === 'PENDIENTE' && o.tipo === 'relevo_entregar' && o.datos.estacion_id === estacion?.id)
    if (local) await campo.descartar(local.id)
    else if (miEntrega) {
      const u = await obtenerUbicacion(4000)
      await campo.registrar(crearOperacion('relevo_cancelar', { estacion_id: estacion?.id, relevo_id: miEntrega.id }, { ubicacion: u.tipo === 'ok' ? u.ubicacion : null, resumen: 'Cancelar entrega de estación' }))
    }
    setVentana(null)
    guardado('Entrega cancelada: la estación sigue a tu cargo.')
  }

  useEffect(() => {
    estacionIdRef.current = estacion?.id ?? ''
  }, [estacion])

  const saldosPorEstacion = useMemo(
    () => new Map((estado?.estaciones ?? []).map((e) => [e.id, saldosLocales(estado as EstadoCampo, cola, e.id)] as const)),
    [estado, cola]
  )
  const saldos = useMemo(() => (estado && estacion ? saldosLocales(estado, cola, estacion.id) : new Map<string, number>()), [estado, cola, estacion])
  const saldosEnvases = useMemo(
    () => (estado && estacion ? saldosEnvasesLocales(estado, cola, estacion.id) : new Map<string, number>()),
    [estado, cola, estacion]
  )

  // Bodega general (139): lo último que bajó la sincronización; se relee solo cuando termina una sincronización
  const [bodegaServidor, setBodegaServidor] = useState<BodegaGeneral | null>(null)
  const { preferencia: leerPreferencia, sincronizadoEn } = campo
  useEffect(() => {
    let vivo = true
    void leerPreferencia<BodegaGeneral>(CLAVE_BODEGA_GENERAL).then((b) => vivo && setBodegaServidor(b))
    return () => {
      vivo = false
    }
  }, [leerPreferencia, sincronizadoEn])
  const filasBodega = useMemo(
    () =>
      estado && estacion
        ? armarBodega({
            estacionId: estacion.id,
            saldos,
            saldosEnvases,
            material: (id) => estado.materiales.find((m) => m.id === id),
            nombreEnvase: (id) => estado.envases_tipos?.find((e) => e.id === id)?.nombre ?? '',
            servidor: bodegaServidor,
          })
        : [],
    [estado, estacion, saldos, saldosEnvases, bodegaServidor]
  )

  /** «Reintentar»: vuelve a abrir ese formulario (con su borrador) en su estación. */
  function reintentar(f: (typeof fallos)[number]) {
    setFallos((x) => x.filter((y) => y.id !== f.id))
    if (f.estacionId && f.estacionId !== estacion?.id && estaciones.some((e) => e.id === f.estacionId)) setEstacionId(f.estacionId)
    if (f.ventana) setVentana(f.ventana)
    else guardado(`Abre otra vez «${f.formulario}»: tu borrador sigue ahí.`)
  }
  const choferesPendientes: Chofer[] = cola
    .filter((o) => o.tipo === 'chofer' && o.estado_local === 'PENDIENTE')
    .map((o) => ({ id: o.id, nombre: String(o.datos.nombre), validado: false, pendiente: true }))
  const vehiculosPendientes: Vehiculo[] = cola
    .filter((o) => o.tipo === 'vehiculo' && o.estado_local === 'PENDIENTE')
    .map((o) => ({ id: o.id, placa: String(o.datos.placa), tipo: (o.datos.tipo as string) ?? null, marca: null, color: null, validado: false, pendiente: true }))

  const enLinea = campo.conexion === 'en_linea'
  const porAutorizarSinEstacion = (estado?.traslados ?? []).filter((t) => t.estado === 'POR_AUTORIZAR' && t.autorizador_id === estado?.yo.id && !cola.some((o) => o.datos.traslado_id === t.id))
  const leerBloqueo = useCallback(() => campo.preferencia<{ intentos: number; hasta: number }>('bloqueo_relevo'), [campo])
  const guardarBloqueo = useCallback((b: { intentos: number; hasta: number }) => campo.guardarPreferencia('bloqueo_relevo', b), [campo])

  /**
   * La estación sobre la que se decide un traslado: el origen al autorizar o cancelar, el destino al recibir o
   * rechazar. Si no está entre las suyas (un jefe que solo autoriza), se arma con lo mínimo: la base revisa todo.
   */
  function estacionParaTraslado(t: Traslado, a: AccionTraslado): Estacion {
    const id = a === 'aceptar' || a === 'rechazar' ? t.destino_id : t.origen_id
    const propia = estaciones.find((e) => e.id === id)
    if (propia) return estado ? conCustodiaLocal(propia, cola, estado.yo) : propia
    return {
      id, nombre: a === 'aceptar' || a === 'rechazar' ? t.destino : t.origen, zona_id: null, zona: null,
      custodio_id: null, custodio: null, custodia_estado: null, custodia_desde: null, personas: [],
      permisos: { recibir: false, aplicar: false, contar: false, relevo: false, trasladar: true, autorizar_traslado: true, anular: false, en_nombre_de: false, administrar: false, gestionar_choferes: false },
    }
  }
  const guardado = (m: string) => {
    setAviso(m)
    setTimeout(() => setAviso((a) => (a === m ? null : a)), 6000)
  }

  /** Botón «WhatsApp» de la barra de custodia: pide el contacto del encargado (solo con permiso) y abre su conversación. */
  async function contactarCustodio() {
    if (!estacion) return
    const { data, error } = await campo.supabase.rpc('fn_fert_contacto_custodio', { p_estacion: estacion.id })
    if (error) return guardado(error.message || 'No se pudo abrir WhatsApp.')
    const c = (data ?? {}) as { nombre?: string | null; whatsapp?: string | null; estacion?: string | null }
    if (!c.nombre) return guardado('Esta estación no tiene a nadie a cargo.')
    if (!c.whatsapp) return guardado(`${c.nombre} no tiene WhatsApp registrado. Pídele al administrador que lo agregue en Usuarios.`)
    window.location.assign(enlaceWhatsapp(c.whatsapp, `Hola ${c.nombre.split(' ')[0]}, te escribo por la estación ${c.estacion ?? estacion.nombre}.`))
  }

  /** «Salir del equipo» (el apoyo termina su cobertura): necesita señal. */
  async function salirDelEquipo() {
    if (!estacion) return
    const { error } = await campo.supabase.rpc('fn_fert_apoyo_quitar', { p_estacion: estacion.id, p_perfil: estado?.yo.id })
    if (error) return guardado(error.message || 'No se pudo salir del equipo.')
    guardado('Saliste del equipo de la estación.')
    void campo.sincronizarAhora()
  }

  /** «Corregir y reenviar» (Envíos): abre el formulario de ese tipo, en su estación, para registrarlo bien. */
  function corregirEnvio(o: Operacion) {
    const est = typeof o.datos.estacion_id === 'string' ? o.datos.estacion_id : ''
    if (est && est !== estacion?.id && estaciones.some((e) => e.id === est)) setEstacionId(est)
    const v: Ventana =
      o.tipo === 'recepcion' ? { tipo: 'recibir' }
      : o.tipo === 'aplicacion' ? { tipo: 'aplicar' }
      : o.tipo === 'aplicacion_historica' && permisoHistorico ? { tipo: 'historico' }
      : o.tipo === 'conteo' ? { tipo: 'contar' }
      : o.tipo === 'devolucion_bodega' ? { tipo: 'devolver_bodega' }
      : null
    if (!v) return
    setReenvio(o)
    setVentana(v)
  }
  useCorregirPedido(campo.cola, Boolean(estado && estacion), corregirEnvio)

  if (campo.cargando && !estado) return <ListaEsqueleto filas={4} />

  return (
    <ProveedorReenvio value={reenvio ? { op: reenvio, listo: () => campo.descartar(reenvio.id) } : null}>
    <ProveedorModoAcceso valor={modoRegistro}>
    <div className="campo-legible flex flex-col gap-3">
      <RegistroServiceWorker />
      <EncabezadoModulo compacto modulos={modulos} actual="fertirriego" titulo="Fertirriego" icono="gota" subtitulo={estacion ? `${estacion.nombre}${estacion.zona ? ` · ${estacion.zona}` : ''}` : null} />

      {/* ---- Regresar + estado de conexión (como WhatsApp) + panel Envíos ---- */}
      <EncabezadoEnvios campo={campo} onCorregir={corregirEnvio} sinVolver={Boolean(modulos && modulos.length > 1)} extra={manual ? <AyudaFertirriego manual={manual} /> : undefined} />
      {!(modulos && modulos.length > 1) && manual && <AyudaFertirriego manual={manual} />}
      {campo.error && <Alerta>{campo.error}</Alerta>}
      {aviso && (
        <div role="status" data-aviso className="rounded-xl bg-brand-700 px-3 py-2 text-sm font-semibold text-white">
          {aviso}
        </div>
      )}
      {olvidada && !ventana && (
        <div role="status" data-aviso-aplicacion-olvidada className="flex flex-col gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-inset ring-amber-300">
          <p className="font-semibold">La diferencia quedó anulada y el producto volvió al inventario. Ahora registra la aplicación que se olvidó.</p>
          <div className="flex gap-2">
            <Boton
              className="flex-1"
              onClick={() => {
                setOlvidada(false)
                setVentana({ tipo: 'aplicar' })
              }}
              data-registrar-aplicacion-olvidada
            >
              Registrar la aplicación olvidada
            </Boton>
            <Boton variante="secundario" onClick={() => setOlvidada(false)} data-cerrar-aviso-olvidada>
              Ahora no
            </Boton>
          </div>
        </div>
      )}
      <AvisoRechazos cola={campo.cola} estado={estado} rechazos={campo.rechazos} onCerrar={campo.cerrarRechazo} avisos={campo.avisos} onCerrarAviso={campo.cerrarAviso} />
      {fallos.map((f) => (
        <div key={f.id} role="alert" data-guardado-fallido className="rounded-xl bg-red-50 p-3 text-sm text-red-900 ring-1 ring-inset ring-red-300">
          <p className="font-bold">No se pudo guardar «{f.formulario}» ({f.estacion}, {f.hora}).</p>
          <p className="mt-0.5 text-xs">Lo que escribiste quedó como borrador. Error: {f.error}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <Boton tamano="md" onClick={() => reintentar(f)} data-reintentar-guardado>
              Reintentar
            </Boton>
            <Boton tamano="md" variante="secundario" onClick={() => void compartirFallo(f)} data-avisar-fallo>
              Avisar
            </Boton>
            <button type="button" className="ml-auto text-xs font-semibold text-red-800 underline" onClick={() => setFallos((x) => x.filter((y) => y.id !== f.id))}>
              Cerrar
            </button>
          </div>
        </div>
      ))}

      {!estado ? (
        <Alerta tono="ambar">
          Abre esta pantalla una vez con señal para descargar tus estaciones. Después funciona sin señal.
        </Alerta>
      ) : estaciones.length === 0 ? (
        <>
          {porAutorizarSinEstacion.length === 0 && (
            <Alerta tono="ambar">No tienes estaciones asignadas. Pide a tu jefe que te asigne en Usuarios → Estaciones de riego.</Alerta>
          )}
          {/* Quien solo autoriza traslados (sin estaciones propias) ve aquí lo que le toca */}
          {porAutorizarSinEstacion.map((t) => (
            <div key={t.id} className="rounded-xl bg-white p-3 ring-1 ring-inset ring-amber-300" data-traslado="POR_AUTORIZAR">
              <p className="text-sm font-bold text-slate-800">Traslado por autorizar: {t.origen} → {t.destino}</p>
              <p className="text-xs text-slate-600">{t.motivo} · pidió {t.creador}</p>
              <div className="mt-2 flex gap-3">
                <button type="button" className="text-xs font-bold text-brand-700 underline" data-accion-traslado="autorizar" onClick={() => setVentana({ tipo: 'resolver_traslado', traslado: t, accion: 'autorizar' })}>Autorizar</button>
                <button type="button" className="text-xs font-bold text-red-700 underline" data-accion-traslado="no_autorizar" onClick={() => setVentana({ tipo: 'resolver_traslado', traslado: t, accion: 'no_autorizar' })}>No autorizar</button>
              </div>
            </div>
          ))}
          {ventana?.tipo === 'resolver_traslado' && (
            <ResolverTraslado estado={estado} estacion={estacionParaTraslado(ventana.traslado, ventana.accion)} yo={estado.yo} traslado={ventana.traslado} accion={ventana.accion} registrar={campo.registrar} onCerrar={() => setVentana(null)} onGuardado={guardado} />
          )}
        </>
      ) : (
        estacion && (
          <>
            {pestana !== 'general' && estaciones.length > 1 && estaciones.length <= 3 && (
              <div className="flex flex-wrap gap-2" role="group" aria-label="Estación" data-estaciones-pocas>
                {estaciones.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    aria-pressed={e.id === estacion.id}
                    data-estacion-boton={e.nombre}
                    onClick={() => {
                      setEstacionId(e.id)
                      setProductosBitacora([])
                    }}
                    className={`min-h-12 flex-1 basis-32 rounded-xl px-3 text-base font-bold ring-2 ring-inset ${e.id === estacion.id ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-800 ring-slate-300'}`}
                  >
                    {e.id === estacion.id ? '✓ ' : ''}{e.nombre}
                  </button>
                ))}
              </div>
            )}
            {pestana !== 'general' && estaciones.length > 3 && <EstacionCompacta nombre={estacion.nombre} ><FiltroEstaciones
              estaciones={estaciones}
              valor={estacion.id}
              onCambiar={(id) => {
                setEstacionId(id)
                setProductosBitacora([])
              }}
              zona={zona}
              onZona={elegirZona}
            /></EstacionCompacta>}
            {pestana !== 'general' && (
              <BarraCustodia
                estacion={estacion}
                yo={estado.yo}
                regla={puedeRegistrar(estacion, estado.yo, modoRegistro)}
                enLinea={enLinea}
                tieneEntregaPendiente={Boolean(entregaPendiente)}
                onContactar={() => void contactarCustodio()}
                onAccion={(a) => {
                  if (a === 'salir_equipo') return void salirDelEquipo()
                  setVentana(
                    a === 'entregar'
                      ? { tipo: 'entregar' }
                      : a === 'recibir_relevo'
                        ? { tipo: 'recibir_relevo', pendiente: entregaPendiente }
                        : a === 'codigo'
                          ? { tipo: 'codigo' }
                          : a === 'equipo'
                            ? { tipo: 'equipo' }
                            : { tipo: 'custodia' }
                  )
                }}
              />
            )}
            {estacion && pestana !== 'general' && <AvisoConteoPedido estacion={estacion} />}
            <PestanasCarpeta
              etiqueta="Secciones de Fertirriego"
              datos="fertirriego"
              opciones={[...visibles.map((p) => ({ clave: p.clave, nombre: p.nombre })), ...(estacion?.permisos?.revisar_saldos ? [{ clave: 'revisar', nombre: 'Revisar' }] : []), { clave: 'tablero', nombre: 'Tablero' }]}
              activa={pestana}
              onElegir={(c) => setPestana(c as Pestana)}
            >
            <AvisoModoPruebas estacion={estacion} />
            <span hidden data-estacion={estacion.nombre} />

            <AvisoDestinoPerdido alerta={alerta} />
            {visibles.length === 0 && <Alerta tono="ambar">Tu rol no tiene pestañas en Fertirriego. Pídelo a tu supervisor.</Alerta>}

            {pestana === 'tablero' && <TableroSemanal />}
            {pestana === 'revisar' && estacion && (estacion.permisos.revisar_saldos ? <RevisionSaldos estacion={estacion} /> : <Alerta tono="ambar">Tu rol no puede revisar saldos en esta estación.</Alerta>)}

            {pestana === 'general' && (
              <VistaGeneralCapacidad
                estado={estado}
                saldosPorEstacion={saldosPorEstacion}
                enLinea={enLinea}
                onPrestar={(e) => setVentana({ tipo: 'prestamo', estacionId: e.id })}
                onCambiarCapacidad={(e) => setVentana({ tipo: 'capacidad', estacionId: e.id })}
              />
            )}

            {pestana === 'estacion' && (
              <PanelEstacion
                estado={estado}
                estacion={estacion}
                yo={estado.yo}
                saldos={saldos}
                filasBodega={filasBodega}
                enLinea={enLinea}
                tieneEntregaPendiente={Boolean(entregaPendiente)}
                permisoHistorico={permisoHistorico}
                onAccion={(a) =>
                  setVentana(
                    a === 'regar'
                      ? { tipo: 'regar' }
                      : a === 'recibir'
                      ? { tipo: 'recibir' }
                      : a === 'envases'
                        ? { tipo: 'envases' }
                      : a === 'aplicar'
                        ? { tipo: 'aplicar' }
                        : a === 'historico'
                        ? { tipo: 'historico' }
                        : a === 'contar'
                          ? { tipo: 'contar' }
                          : a === 'devolver_bodega'
                          ? { tipo: 'devolver_bodega' }
                          : a === 'trasladar'
                          ? { tipo: 'traslado' }
                          : a === 'entregar'
                            ? { tipo: 'entregar' }
                            : a === 'recibir_relevo'
                              ? { tipo: 'recibir_relevo', pendiente: entregaPendiente }
                              : a === 'codigo'
                                ? { tipo: 'codigo' }
                                : { tipo: 'custodia' }
                  )
                }
                onVerProducto={(m) => {
                  setProductosBitacora([m])
                  setPestana('bitacora')
                }}
              />
            )}
            {pestana === 'turnos' && (
              <div className="mb-3">
                <Segmentos etiqueta="Qué ver" data="turno-agua" valor={enTurno} onCambiar={setEnTurno} opciones={[['hojas', 'Hojas DDT'], ['agua', 'Agua regada']]} />
              </div>
            )}
            {pestana === 'turnos' && enTurno === 'agua' && <AguaRegada estado={estado} cola={cola} usuarioId={usuarioId} />}
            {pestana === 'turnos' && enTurno === 'hojas' && (
              <VistaTurnos
                estado={estado}
                cola={cola}
                estacion={estacion}
                yo={estado.yo}
                onAplicar={(turno, fecha, eleccion) => setVentana({ tipo: 'aplicar', turno, fecha, eleccion })}
                onHoras={(turno, fecha) => setVentana({ tipo: 'horas', turno, fecha })}
                cargarTurno={campo.cargarTurno}
                turnosCargando={campo.turnosCargando}
                erroresTurno={campo.erroresTurno}
              />
            )}
            {pestana === 'bitacora' && (
              <VistaBitacora
                destinos={[alerta.destino.registro, alerta.destino.fecha]}
                estado={estado}
                cola={cola}
                estacionId={estacion.id}
                productos={productosBitacora}
                inyeccion={inyGuardada}
                onProductos={setProductosBitacora}
                onAbrir={(documentoTipo, documentoId) => setVentana({ tipo: 'documento', documentoTipo, documentoId })}
                historial={{ cargar: campo.cargarHistorial, cargando: campo.cargandoHistorial, error: campo.errorHistorial }}
              />
            )}
            {pestana === 'relevos' && (
              <VistaRelevos
                estado={estado}
                cola={cola}
                estacion={estacion}
                yo={estado.yo}
                onRecibir={(r) => setVentana({ tipo: 'recibir_relevo', pendiente: r })}
                onRechazar={(r) => setVentana({ tipo: 'rechazar_relevo', relevo: r })}
                onMostrarCodigo={() => setVentana({ tipo: 'codigo' })}
                onAnularDiferencia={(r, materialId) => setVentana({ tipo: 'anular_diferencia', relevo: r, materialId })}
              />
            )}
            {pestana === 'traslados' && (
              <VistaTraslados
                estado={estado}
                cola={cola}
                estacion={estacion}
                yo={estado.yo}
                puedeRegistrar={puedeRegistrar(estacion, estado.yo, modoRegistro).si}
                onNuevo={() => setVentana({ tipo: 'traslado' })}
                onAccion={(traslado, accion) => setVentana({ tipo: 'resolver_traslado', traslado, accion })}
              />
            )}

            </PestanasCarpeta>

            {/* ---- Ventanas ---- */}
            {ventana?.tipo === 'regar' && (
              <FormRiego estado={estado} estacion={estacion} usuarioId={usuarioId} cola={cola} registrar={campo.registrar} onCerrar={() => setVentana(null)} onGuardado={guardado} />
            )}
            {ventana?.tipo === 'recibir' && (
              <FormRecepcion
                estado={estado}
                estacion={estacion}
                yo={estado.yo}
                saldos={saldos}
                saldosEnvases={saldosEnvases}
                choferesPendientes={choferesPendientes}
                vehiculosPendientes={vehiculosPendientes}
                registrar={campo.registrar}
                onCerrar={() => setVentana(null)}
                onGuardado={guardado}
              />
            )}
            {ventana?.tipo === 'envases' && (
              <FormEnvases
                estado={estado}
                estacion={estacion}
                yo={estado.yo}
                saldosEnvases={saldosEnvases}
                choferesPendientes={choferesPendientes}
                vehiculosPendientes={vehiculosPendientes}
                registrar={campo.registrar}
                onCerrar={() => setVentana(null)}
                onGuardado={guardado}
              />
            )}
            {ventana?.tipo === 'aplicar' && (
              <FormAplicacion
                estado={estado}
                estacion={estacion}
                yo={estado.yo}
                saldos={saldos}
                cola={cola}
                turnoInicial={ventana.turno}
                fechaInicial={ventana.fecha}
                eleccionInicial={ventana.eleccion}
                registrar={campo.registrar}
                onCerrar={() => setVentana(null)}
                onGuardado={guardado}
                cargarTurno={campo.cargarTurno}
              />
            )}
            {ventana?.tipo === 'historico' && permisoHistorico && (
              <FormAplicacion
                estado={estado}
                estacion={estacion}
                yo={estado.yo}
                saldos={saldos}
                cola={cola}
                historico={permisoHistorico}
                registrar={campo.registrar}
                onCerrar={() => setVentana(null)}
                onGuardado={guardado}
                cargarTurno={campo.cargarTurno}
              />
            )}
            {ventana?.tipo === 'contar' && (
              <FormConteo estado={estado} estacion={estacion} yo={estado.yo} saldos={saldos} saldosEnvases={saldosEnvases} registrar={campo.registrar} onCerrar={() => setVentana(null)} onGuardado={guardado} />
            )}
            {ventana?.tipo === 'devolver_bodega' && (
              <FormDevolucionBodega estado={estado} estacion={estacion} yo={estado.yo} saldos={saldos} choferesPendientes={choferesPendientes} vehiculosPendientes={vehiculosPendientes} registrar={campo.registrar} onCerrar={() => setVentana(null)} onGuardado={guardado} />
            )}
            {ventana?.tipo === 'horas' && (
              <FormBitacora
                estacion={estacion}
                yo={estado.yo}
                turno={estado.turnos.find((t) => t.id === ventana.turno)!}
                fecha={ventana.fecha}
                actual={estado.bitacora_riego.find((b) => b.turno_ciclo_id === ventana.turno && b.fecha === ventana.fecha) ?? null}
                turnos={estado.turnos.filter((t) => t.estacion_id === estacion.id)}
                corregir={campo.corregir}
                correccionVisible={correccionDeHoras(estado, ventana.turno, ventana.fecha)}
                registrar={campo.registrar}
                onCerrar={() => setVentana(null)}
                onGuardado={guardado}
              />
            )}
            {ventana?.tipo === 'documento' && (
              <DetalleDocumento
                cola={cola}
                estado={estado}
                estacion={estacion}
                yo={estado.yo}
                documentoTipo={ventana.documentoTipo}
                documentoId={ventana.documentoId}
                registrar={campo.registrar}
                onCerrar={() => setVentana(null)}
                onGuardado={guardado}
                onEliminado={(m, documentoId) => {
                  setVentana(null)
                  campo.quitarDocumento(documentoId)   // desaparece al instante; la sincronización trae después la verdad
                  campo.marcarCambioViejo()   // si era un registro viejo, lo viejo que ya se tenía se vuelve a pedir
                  guardado(m)
                  void campo.sincronizarAhora()
                }}
                onCorregir={() => setVentana({ tipo: 'corregir', documentoTipo: ventana.documentoTipo, documentoId: ventana.documentoId })}
              />
            )}
            {ventana?.tipo === 'corregir' && (
              <CorregirRegistro
                estado={estado}
                estacion={estacion}
                yo={estado.yo}
                cola={cola}
                saldos={saldos}
                saldosEnvases={saldosEnvases}
                choferesPendientes={choferesPendientes}
                vehiculosPendientes={vehiculosPendientes}
                documentoTipo={ventana.documentoTipo}
                documentoId={ventana.documentoId}
                corregir={campo.corregir}
                registrar={campo.registrar}
                onCerrar={() => setVentana(null)}
                onGuardado={guardado}
                cargarTurno={campo.cargarTurno}
              />
            )}
            {ventana?.tipo === 'anular_diferencia' && (
              <FormAnularDiferencia
                estado={estado}
                estacion={estacion}
                yo={estado.yo}
                relevo={ventana.relevo}
                materialId={ventana.materialId}
                registrar={campo.registrar}
                onCerrar={() => setVentana(null)}
                onGuardado={(m) => {
                  guardado(m)
                  setOlvidada(true)
                }}
              />
            )}
            {ventana?.tipo === 'entregar' && (
              <FormEntregarRelevo
                estado={estado}
                estacion={estacion}
                yo={estado.yo}
                registrar={campo.registrar}
                onCerrar={() => setVentana(null)}
                onGuardado={(m) => {
                  guardado(m)
                  setTimeout(() => setVentana({ tipo: 'codigo' }), 50)
                }}
              />
            )}
            {ventana?.tipo === 'codigo' && (
              <PantallaCodigo
                llave={miLlave}
                estacion={estacion.nombre}
                onCerrar={() => setVentana(null)}
                onCancelarEntrega={estacion.custodia_estado === 'EN_ENTREGA' && estacion.custodio_id === estado.yo.id ? () => void cancelarEntrega() : undefined}
              />
            )}
            {ventana?.tipo === 'recibir_relevo' && (
              <FormRecibirRelevo
                estado={estado}
                estacion={estacion}
                yo={estado.yo}
                llaves={campo.llaves}
                saldos={saldos}
                enLinea={enLinea}
                pendiente={ventana.pendiente}
                leerBloqueo={leerBloqueo}
                guardarBloqueo={guardarBloqueo}
                registrar={campo.registrar}
                onCerrar={() => setVentana(null)}
                onGuardado={guardado}
              />
            )}
            {ventana?.tipo === 'rechazar_relevo' && (
              <RechazarRelevo estacion={estacion} yo={estado.yo} relevo={ventana.relevo} registrar={campo.registrar} onCerrar={() => setVentana(null)} onGuardado={guardado} />
            )}
            {ventana?.tipo === 'traslado' && (
              <FormTraslado estado={estado} estacion={estacion} yo={estado.yo} saldos={saldos} registrar={campo.registrar} onCerrar={() => setVentana(null)} onGuardado={guardado} />
            )}
            {ventana?.tipo === 'resolver_traslado' && (
              <ResolverTraslado
                estado={estado}
                estacion={estacionParaTraslado(ventana.traslado, ventana.accion)}
                yo={estado.yo}
                traslado={ventana.traslado}
                accion={ventana.accion}
                registrar={campo.registrar}
                onCerrar={() => setVentana(null)}
                onGuardado={guardado}
              />
            )}
            {ventana?.tipo === 'capacidad' && (() => {
              const destino = estaciones.find((x) => x.id === ventana.estacionId)
              return destino ? (
                <FormCapacidadEstacion
                  supabase={campo.supabase}
                  estacion={destino}
                  caps={capacidadesDeEstacion(estado.capacidades, destino.id)}
                  materiales={estado.materiales}
                  onCerrar={() => setVentana(null)}
                  onHecho={(m) => {
                    guardado(m)
                    void campo.sincronizarAhora()
                  }}
                />
              ) : null
            })()}
            {ventana?.tipo === 'prestamo' && (() => {
              const destino = estaciones.find((x) => x.id === ventana.estacionId)
              return destino ? (
                <FormPrestamoTanque
                  supabase={campo.supabase}
                  estacion={destino}
                  caps={capacidadesDeEstacion(estado.capacidades, destino.id)}
                  materiales={estado.materiales}
                  onCerrar={() => setVentana(null)}
                  onHecho={(m) => {
                    guardado(m)
                    void campo.sincronizarAhora()
                  }}
                />
              ) : null
            })()}
            {ventana?.tipo === 'equipo' && (
              <FormEquipo
                supabase={campo.supabase}
                estacion={estacion}
                onCerrar={() => {
                  setVentana(null)
                  void campo.sincronizarAhora()
                }}
                onHecho={guardado}
              />
            )}
            {ventana?.tipo === 'custodia' && (
              <AsignarCustodia
                supabase={campo.supabase}
                estacion={estacion}
                onCerrar={() => setVentana(null)}
                onHecho={(m) => {
                  guardado(m)
                  void campo.sincronizarAhora()
                }}
              />
            )}
          </>
        )
      )}

    </div>
    </ProveedorModoAcceso>
    </ProveedorReenvio>
  )
}
