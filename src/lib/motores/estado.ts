/**
 * Lo que el teléfono sabe de Motores y combustible (respuesta de fn_mot_estado_campo, sql/130 y 147) y las cuentas puras
 * sobre eso. Ni React, ni IndexedDB, ni red. Motor = fila de `equipos` (catálogo existente), estación = `estaciones_riego`,
 * diésel = `materiales`: aquí solo viajan sus ids.
 *
 * sql/147: los tanques son FIJOS (catálogo de Torre de Control, asignados a una estación); el diésel se recibe al tanque y no
 * pasa por la bodega. La base quita las claves vacías: `normalizarEstado` las vuelve null.
 */

import type { Operacion } from '@/lib/fertirriego/tipos'

export type EstadoMotor = 'SIN_ASIGNAR' | 'EN_ESTACION' | 'TALLER' | 'RETIRADO'

export type TanqueMotor = { id: string; nombre: string; capacidad_gal: number | null; saldo_gal: number }

export type MotorEstacion = {
  equipo_id: string
  codigo: string
  nombre: string
  modelo: string | null
  estado: EstadoMotor
  estacion_id: string | null
  tanque: TanqueMotor | null
  horo_ultimo: number | null
  visor_ultimo: number | null
  fecha_ultimo: string | null
  intervalo_horas: number | null
  aviso_horas: number | null
  horas_desde_mant: number
  /** sql/147: parte de `horas_desde_mant` que es ESTIMADA (horómetro sin avance con consumo); solo cuenta para el mantenimiento. */
  horas_est_desde_mant?: number | null
  horas_para_mant: number | null
}

export type MotorOtraEstacion = {
  equipo_id: string
  codigo: string
  nombre: string
  modelo: string | null
  estado: EstadoMotor
  estacion_id: string
  estacion_nombre: string
}

export type TanqueEstacion = { id: string; nombre: string; estacion_id: string | null; capacidad_gal: number | null; saldo_gal: number }

export type RegistroMotor = {
  id: string
  equipo_id: string
  estacion_id: string
  tanque_id: string
  fecha: string
  horo_ini: number
  horo_fin: number
  horas: number
  visor_ini: number
  visor_fin: number
  recibido_gal: number
  gastado_gal: number
  rendimiento_gal_h: number | null
  rpm: number | null
  horo_cambiado: boolean
  visor_cambiado: boolean
  comentario: string | null
  /** sql/147: lo demás de la hoja FTR_F-MA-103. */
  caudal_ini: number | null
  caudal_fin: number | null
  operador: string | null
  /** visor inicial − saldo del libro (gal); null si no se comparó. */
  dif_visor_gal: number | null
  horas_estimadas: number | null
  rend_ref_gal_h: number | null
  registrado_por: string | null
  fecha_hora: string
  /** sql/189: cuándo llegó a la base. */
  recibido_en?: string | null
  /** sql/194: orden frente al visor que guardó la base (ms; se compara con `ordenDe` de cuadre.ts). */
  orden_visor?: string | null
  anulado_at: string | null
  motivo_anulacion: string | null
  observaciones: string[] | null
}

export type RecepcionMotor = {
  id: string
  /** sql/147: el tanque donde entró el diésel (las de la 144 vienen sin tanque: nivel estación). */
  tanque_id: string | null
  estacion_id: string
  galones: number
  chofer_id: string | null
  vehiculo_id: string | null
  fecha_hora: string
  comentario: string | null
  registrado_por: string | null
  /** sql/189: cuándo llegó a la base. */
  recibido_en?: string | null
  /** sql/194: orden frente al visor que guardó la base ('-infinity' = atrasada: ya estaba en el visor de su día). */
  orden_visor?: string | null
  /** sql/189: corregida con motivo por alguien que no es el administrador (insignia «Corregido»). */
  corregida?: boolean
  /** sql/198: motor instalado en el tanque cuando se recibió (null = no había motor: solo del tanque). */
  motor_equipo_id?: string | null
  anulado_at: string | null
  motivo_anulacion: string | null
}

/** sql/155: diésel devuelto de un tanque a Suministros, Bodega o Taller (mismo detalle que la devolución de Fertirriego). */
export type DevolucionMotor = {
  id: string
  tanque_id: string
  estacion_id: string
  galones: number
  fecha_hora: string
  destino: 'SUMINISTROS' | 'BODEGA' | 'TALLER'
  motivo: string
  chofer_id: string | null
  vehiculo_id: string | null
  /** Nombre, placa y tipo tal como quedaron guardados (no cambian si se edita el catálogo). */
  chofer: string | null
  vehiculo: string | null
  vehiculo_tipo: string | null
  saldo_antes: number | null
  saldo_despues: number | null
  registrado_por: string | null
  registrado_por_nombre: string | null
  anulado_at: string | null
  anulado_por_nombre: string | null
  motivo_anulacion: string | null
  lat: number | null
  lon: number | null
  /** sql/198: motor instalado en el tanque cuando se devolvió (null = solo del tanque). */
  motor_equipo_id?: string | null
}

/**
 * sql/191: ajuste del tanque contra el visor (asiento AJUSTE_VISOR vigente). `quien` ausente = lo hizo el sistema solo.
 * `cantidad` con signo: negativo = el tanque bajó para igualar al visor.
 */
export type AjusteTanque = {
  id: number
  tanque_id: string
  estacion_id: string
  cantidad: number
  fecha_hora: string
  origen: 'MANUAL' | 'AUTO' | 'REGISTRO' | 'CAMBIO_TANQUE' | 'OTRO'
  quien: string | null
  registrado_por: string | null
  /** 193: persona cuya operación hizo que el sistema ajustara (solo ajustes automáticos) */
  por?: string | null
  /** 193: tipo de esa operación (diesel_recibir, motor_registro_diario, …) */
  por_tipo?: string | null
}

/** sql/198: aviso descartable de un ajuste del tanque contra el visor (no es alerta ni push). */
export type AvisoAjuste = {
  /** 'aj|<operación>|<tanque>' */
  clave: string
  tanque_id: string
  estacion_id: string
  tanque: string
  cantidad: number
  fecha_hora: string
}

export type MantenimientoMotor = {
  id: string
  equipo_id: string
  estacion_id: string | null
  fecha_hora: string
  horometro: number | null
  tipo: 'PREVENTIVO' | 'CORRECTIVO'
  nota: string | null
  horas_antes: number | null
}

/** sql/204: un mantenimiento del historial del motor (también los anulados). */
export type MantenimientoHist = MantenimientoMotor & {
  registrado_por: string | null
  anulado_at: string | null
  motivo_anulacion: string | null
}

export type AsignacionMotor = {
  id: string
  equipo_id: string
  tipo: 'INSTALADO' | 'TRASLADADO' | 'RETIRADO' | 'AL_TALLER' | 'DE_VUELTA' | 'CAMBIO_TANQUE'
  estacion_origen: string | null
  estacion_destino: string | null
  tanque_id: string | null
  fecha_hora: string
  motivo: string
  motivo_codigo: string | null
  destino_saldo: string | null
  destino_devolucion: string | null
  saldo_gal: number | null
  anulado_at: string | null
  /** Quién lo hizo (sql/245): id y nombre. */
  registrado_por?: string | null
  registrado_por_nombre?: string | null
}

export type NivelSemaforo = 'verde' | 'amarillo' | 'rojo' | 'gris'

/** sql/147: una línea de «qué toca ahora» (ya ordenada por urgencia en la base). */
export type AyudaAhora = { nivel: NivelSemaforo; codigo: 'MANTENIMIENTO' | 'TANQUE' | 'SIN_TANQUE' | 'CUADRE'; texto: string }
export type AyudaMotor = { equipo_id: string; nivel: NivelSemaforo; ahora: AyudaAhora[] }

/** sql/147: señal de un día de registro (la base y el teléfono usan las mismas reglas). */
export type SenalRegistro = { registro_id: string; fecha: string; nivel: 'rojo' | 'amarillo' | 'info'; codigo: string; texto: string; equipo_id?: string }

/** sql/147: tanque fijo (catálogo de Torre de Control); se asigna a una estación. */
export type TanqueFijo = {
  id: string
  nombre: string
  zona_id: string | null
  estacion_id: string | null
  capacidad_gal: number | null
  motor_equipo_id: string | null
  saldo_gal: number
  /** sql/194: cuadre del tanque calculado por la base (sistema − visor). */
  cuadre?: { esperado: number; diferencia: number; visor_fecha: string | null } | null
}

/** sql/147: tramo de custodia del motor (dónde estuvo y con qué horómetro). */
export type TramoMotor = {
  id: string
  equipo_id: string
  ubicacion: 'ESTACION' | 'TALLER' | 'RETIRADO'
  estacion_id: string | null
  tanque_id: string | null
  desde: string
  hasta: string | null
  horo_entrada: number | null
  horo_salida: number | null
}

export type EstadoMotores = {
  servidor_en: string
  permisos: {
    ver: boolean
    registrar: boolean
    anular: boolean
    /** sql/178: el administrador corrige sin motivo y sin huella. */
    es_admin?: boolean
    configurar: boolean
    /** sql/138: un permiso por trabajo (configurar los incluye a todos). */
    motor_recibir?: boolean
    motor_mover?: boolean
    motor_retirar?: boolean
    motor_mantenimiento?: boolean
    /** sql/179: pasar el tanque de un motor a otro de la misma estación. */
    motor_cambiar_tanque?: boolean
    /** sql/181: registra y corrige sin que salte la alerta de cuadre ni la ventana de suma (el administrador siempre). */
    motor_sin_alerta_cuadre?: boolean
    /** sql/147: ve todos los motores con su ficha completa (nadie por defecto; el administrador sí). */
    auditar?: boolean
    /** sql/149: vista General de solo lectura (todos los motores, tiempo real). */
    ver_general?: boolean
  }
  /** sql/231: hasta qué fecha trae historial el núcleo que se baja siempre (los últimos 21 días). */
  desde?: string
  /** 231 (solo teléfono): hasta qué fecha llega lo guardado (núcleo + tramos anteriores ya pedidos). */
  cubierto_desde?: string
  /** 231 (solo teléfono): ¿hay historial todavía más viejo por pedir? */
  hay_mas?: boolean
  /** 231 (solo teléfono): cuándo se pidieron los tramos anteriores (pasadas 12 h se sueltan y se piden de nuevo si hacen falta). */
  historial_en?: string
  /** sql/149: temporada activa (el historial baja desde su inicio). */
  temporada?: { id: string; nombre: string; desde: string; hasta: string } | null
  material_diesel_id: string | null
  motores: MotorEstacion[]
  /** Motores instalados en estaciones que la persona no ve: solo para elegirlos al recibir o mover (sql/138). */
  otras_estaciones?: MotorOtraEstacion[]
  tanques_sin_motor: TanqueEstacion[]
  registros: RegistroMotor[]
  recepciones: RecepcionMotor[]
  mantenimientos: MantenimientoMotor[]
  /** sql/204 (opcional: sin la 204 o con datos viejos no viene): todos los mantenimientos, para el historial de cada motor. */
  mantenimientos_hist?: MantenimientoHist[]
  asignaciones: AsignacionMotor[]
  /** sql/155 (opcional: sin la 155 o con datos viejos no viene). */
  devoluciones?: DevolucionMotor[]
  /** sql/191 (opcional: sin la 191 no viene). Ya no se muestran en el historial (sql/198: solo como avisos vigentes). */
  ajustes?: AjusteTanque[]
  /** sql/198: ajustes del tanque VIGENTES (neto ≠ 0, sin compensar) que la persona no ha descartado. */
  avisos_ajuste?: AvisoAjuste[]
  /** sql/198: motores que pasaron por las estaciones (aunque hoy estén en otra o retirados): solo para el historial. */
  motores_hist?: { equipo_id: string; codigo: string; nombre: string }[]
  /** sql/147 (todo opcional: un teléfono con datos viejos no los trae). */
  ayuda?: AyudaMotor[]
  senales?: SenalRegistro[]
  tanques?: TanqueFijo[]
  tramos?: TramoMotor[]
  /** {id de persona → nombre} de quienes registraron. */
  personas?: Record<string, string>
  /** sql/160 (opcional: sin la 160 no viene). */
  reemplazos?: ReemplazoMotor[]
}

/** sql/160: reemplazo temporal abierto (el dañado está «En reparación» y otro motor trabaja en su tanque). */
export type ReemplazoMotor = {
  id: string
  estacion_id: string
  tanque_id: string
  motor_danado: string
  motor_sustituto: string
  danado_codigo: string | null
  danado_nombre: string | null
  sustituto_codigo: string | null
  /** Estación de donde vino el sustituto (null = era de repuesto). */
  origen_estacion_id: string | null
  origen_estacion: string | null
  desde: string
  motivo: string | null
}

/** Lo mínimo que se necesita de una operación pendiente (sirve también para las pruebas sin React). */
export type OperacionPendienteMotor = Pick<Operacion, 'id' | 'tipo' | 'estado_local' | 'datos'> & { creado_en?: string }

const num = (v: unknown): number => {
  const n = Number(String(v ?? '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}

/** Día (AAAA-MM-DD) en Honduras (UTC-6) de un instante ISO. */
export function diaLocal(iso: string): string {
  const t = Date.parse(iso)
  return Number.isFinite(t) ? new Date(t - 6 * 3600_000).toISOString().slice(0, 10) : iso.slice(0, 10)
}

/** El tanque de una recepción pendiente: el que trae, o el único de la estación (sql/147: un envío viejo solo trae la estación). */
function tanqueDeRecepcion(estado: EstadoMotores, d: Record<string, unknown>): string | null {
  if (d.tanque_id) return String(d.tanque_id)
  const l = (estado.tanques ?? []).filter((t) => t.estacion_id === d.estacion_id)
  return l.length === 1 ? l[0].id : null
}

/** Galones recibidos en un tanque en un día (Honduras): lo ya bajado más lo pendiente de enviar. */
export function recibidoEnDia(tanqueId: string, fecha: string, estado: EstadoMotores, pendientes: OperacionPendienteMotor[]): number {
  const bajado = estado.recepciones.filter((r) => r.tanque_id === tanqueId && !r.anulado_at && diaLocal(r.fecha_hora) === fecha).reduce((t, r) => t + r.galones, 0)
  const cola = pendientes
    .filter((o) => o.estado_local === 'PENDIENTE' && o.tipo === 'diesel_recibir' && tanqueDeRecepcion(estado, o.datos) === tanqueId && diaLocal(String(o.datos.fecha_hora ?? '')) === fecha)
    .reduce((t, o) => t + num(o.datos.galones), 0)
  return bajado + cola
}

// sql/194: el saldo con lo pendiente (`saldoTanqueLocal`) y la regla del visor viven SOLO en lib/motores/cuadre.ts (libroConCola).

export function motoresDeEstacion(estado: EstadoMotores, estacionId: string): MotorEstacion[] {
  return estado.motores.filter((m) => m.estado === 'EN_ESTACION' && m.estacion_id === estacionId).sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }))
}

/** sql/179: motores de la estación que pueden recibir el tanque (todos menos el que ya lo usa). */
export function motoresParaCambioTanque(estado: EstadoMotores, estacionId: string, motorActualId: string | null): MotorEstacion[] {
  return motoresDeEstacion(estado, estacionId).filter((m) => m.equipo_id !== motorActualId)
}

/** Motores fuera de una estación (taller, retirados, sin asignar): solo los ve quien tiene «configurar». */
export function motoresSinEstacion(estado: EstadoMotores): MotorEstacion[] {
  return estado.motores.filter((m) => m.estado !== 'EN_ESTACION').sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }))
}

/**
 * Motores que se pueden recibir en una estación: los que no están en ella (sin asignar, taller, retirados, o instalados
 * en otra estación). Los de otra estación llevan `enEstacion` para marcarlos «en estación X» y moverlos desde ahí.
 */
export type MotorElegible = { equipo_id: string; codigo: string; nombre: string; modelo: string | null; estado: EstadoMotor; enEstacion: string | null }

export function motoresParaRecibir(estado: EstadoMotores, estacionId: string, nombreEstacion: (id: string) => string | null): MotorElegible[] {
  const vistos = new Set<string>()
  const lista: MotorElegible[] = []
  for (const m of estado.motores) {
    if (m.estado === 'EN_ESTACION' && m.estacion_id === estacionId) continue
    vistos.add(m.equipo_id)
    lista.push({
      equipo_id: m.equipo_id,
      codigo: m.codigo,
      nombre: m.nombre,
      modelo: m.modelo,
      estado: m.estado,
      enEstacion: m.estado === 'EN_ESTACION' && m.estacion_id ? (nombreEstacion(m.estacion_id) ?? 'otra estación') : null,
    })
  }
  for (const o of estado.otras_estaciones ?? []) {
    if (vistos.has(o.equipo_id) || o.estacion_id === estacionId) continue
    lista.push({ equipo_id: o.equipo_id, codigo: o.codigo, nombre: o.nombre, modelo: o.modelo, estado: o.estado, enEstacion: o.estacion_nombre })
  }
  return lista.sort((a, b) => a.codigo.localeCompare(b.codigo, 'es', { numeric: true }))
}

// ---------------------------------------------------------------- sql/147: normalizar lo que baja y tanques por estación

const conNulos = <T extends object>(o: T, claves: string[]): T => {
  const r = { ...o } as Record<string, unknown>
  for (const k of claves) if (r[k] === undefined) r[k] = null
  return r as T
}

/**
 * La base quita las claves vacías (`jsonb_strip_nulls`): aquí una clave ausente pasa a ser null y las listas nuevas a [].
 * Sirve igual con lo guardado por una versión anterior de la app.
 */
export function normalizarEstado(e: EstadoMotores): EstadoMotores {
  return {
    ...e,
    motores: (e.motores ?? []).map((m) =>
      conNulos(m, ['modelo', 'estacion_id', 'tanque', 'horo_ultimo', 'visor_ultimo', 'fecha_ultimo', 'intervalo_horas', 'aviso_horas', 'horas_para_mant', 'horas_est_desde_mant'])
    ),
    otras_estaciones: e.otras_estaciones ?? [],
    tanques_sin_motor: e.tanques_sin_motor ?? [],
    registros: (e.registros ?? []).map((r) =>
      conNulos(r, ['comentario', 'rpm', 'rendimiento_gal_h', 'caudal_ini', 'caudal_fin', 'operador', 'dif_visor_gal', 'horas_estimadas', 'rend_ref_gal_h', 'registrado_por', 'anulado_at', 'motivo_anulacion', 'observaciones'])
    ),
    recepciones: (e.recepciones ?? []).map((r) => conNulos(r, ['tanque_id', 'chofer_id', 'vehiculo_id', 'comentario', 'registrado_por', 'anulado_at', 'motivo_anulacion', 'motor_equipo_id'])),
    mantenimientos: e.mantenimientos ?? [],
    mantenimientos_hist: (e.mantenimientos_hist ?? []).map((m) => conNulos(m, ['estacion_id', 'horometro', 'nota', 'horas_antes', 'registrado_por', 'anulado_at', 'motivo_anulacion'])),
    asignaciones: (e.asignaciones ?? []).map((a) =>
      conNulos(a, ['estacion_origen', 'estacion_destino', 'tanque_id', 'motivo_codigo', 'destino_saldo', 'destino_devolucion', 'saldo_gal', 'anulado_at'])
    ),
    devoluciones: (e.devoluciones ?? []).map((x) =>
      conNulos(x, ['chofer_id', 'vehiculo_id', 'chofer', 'vehiculo', 'vehiculo_tipo', 'saldo_antes', 'saldo_despues', 'registrado_por', 'registrado_por_nombre', 'anulado_at', 'anulado_por_nombre', 'motivo_anulacion', 'lat', 'lon', 'motor_equipo_id'])
    ),
    ajustes: (e.ajustes ?? []).map((x) => conNulos(x, ['quien', 'registrado_por'])),
    avisos_ajuste: e.avisos_ajuste ?? [],
    motores_hist: e.motores_hist ?? [],
    ayuda: e.ayuda ?? [],
    senales: e.senales ?? [],
    tanques: (e.tanques ?? []).map((t) => conNulos(t, ['zona_id', 'estacion_id', 'capacidad_gal', 'motor_equipo_id'])),
    tramos: (e.tramos ?? []).map((t) => conNulos(t, ['estacion_id', 'tanque_id', 'hasta', 'horo_entrada', 'horo_salida'])),
    personas: e.personas ?? {},
    reemplazos: (e.reemplazos ?? []).map((r) => conNulos(r, ['danado_codigo', 'danado_nombre', 'sustituto_codigo', 'origen_estacion_id', 'origen_estacion', 'motivo'])),
  }
}

/** sql/198: un motor que ya no está en las estaciones de la persona, solo para nombrar y filtrar su historial. */
export function motorSoloHistorial(h: { equipo_id: string; codigo: string; nombre: string }): MotorEstacion {
  return {
    equipo_id: h.equipo_id, codigo: h.codigo, nombre: h.nombre, modelo: null, estado: 'RETIRADO', estacion_id: null, tanque: null,
    horo_ultimo: null, visor_ultimo: null, fecha_ultimo: null, intervalo_horas: null, aviso_horas: null, horas_desde_mant: 0, horas_para_mant: null,
  }
}

/** sql/160: reemplazos temporales abiertos de una estación. */
export function reemplazosDeEstacion(estado: EstadoMotores, estacionId: string): ReemplazoMotor[] {
  return (estado.reemplazos ?? []).filter((r) => r.estacion_id === estacionId)
}

/** sql/160: motores que pueden reemplazar a otro en esta estación (de repuesto o de otra estación; nunca uno en reparación). */
export function candidatosReemplazo(estado: EstadoMotores, estacionId: string, nombreEstacion: (id: string) => string | null): MotorElegible[] {
  return motoresParaRecibir(estado, estacionId, nombreEstacion).filter((m) => m.estado !== 'TALLER')
}

/** Los tanques de una estación (catálogo fijo; con datos viejos, los de los motores y los sueltos). */
export function tanquesDeEstacion(estado: EstadoMotores, estacionId: string): TanqueFijo[] {
  const catalogo = estado.tanques ?? []
  if (catalogo.length > 0) return catalogo.filter((t) => t.estacion_id === estacionId)
  const vistos = new Set<string>()
  const lista: TanqueFijo[] = []
  for (const m of estado.motores) {
    if (m.estacion_id === estacionId && m.tanque && !vistos.has(m.tanque.id)) {
      vistos.add(m.tanque.id)
      lista.push({ id: m.tanque.id, nombre: m.tanque.nombre, zona_id: null, estacion_id: estacionId, capacidad_gal: m.tanque.capacidad_gal, motor_equipo_id: m.equipo_id, saldo_gal: m.tanque.saldo_gal })
    }
  }
  for (const t of estado.tanques_sin_motor) {
    if (t.estacion_id === estacionId && !vistos.has(t.id)) {
      lista.push({ id: t.id, nombre: t.nombre, zona_id: null, estacion_id: estacionId, capacidad_gal: t.capacidad_gal, motor_equipo_id: null, saldo_gal: t.saldo_gal })
    }
  }
  return lista.sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { numeric: true }))
}

/** Tanques de la estación libres (sin motor, o ya conectados a ESTE motor): los que se pueden elegir al recibir o mover un motor. */
export function tanquesLibres(estado: EstadoMotores, estacionId: string, equipoId: string): TanqueFijo[] {
  return tanquesDeEstacion(estado, estacionId).filter((t) => !t.motor_equipo_id || t.motor_equipo_id === equipoId)
}

/** Qué decir de un ajuste del tanque, en palabras simples (sin «visor/saldo» sueltos). */
export function textoAjuste(a: Pick<AjusteTanque, 'origen' | 'cantidad'>): string {
  switch (a.origen) {
    case 'MANUAL':
      return 'Se alineó el tanque con el visor.'
    case 'AUTO':
      return 'El tanque se igualó al visor.'
    case 'REGISTRO':
      return 'Ajuste por el visor del registro del día.'
    case 'CAMBIO_TANQUE':
      return 'Ajuste al cambiar el tanque de motor.'
    default:
      return 'Ajuste del tanque.'
  }
}

const NOMBRE_OPERACION: Record<string, string> = {
  diesel_recibir: 'recepción', motor_registro_diario: 'registro', diesel_devolver: 'devolución', anulacion: 'anulación',
  motor_asignar: 'cambio de tanque', motor_mantenimiento: 'mantenimiento', motor_retiro: 'retiro',
}

/** Quién hizo el ajuste: la persona; «Sistema (por recepción de X)» si lo originó la operación de alguien; «Sistema» solo si no hay autor. */
export function quienAjuste(a: Pick<AjusteTanque, 'quien'> & Partial<Pick<AjusteTanque, 'por' | 'por_tipo'>>): string {
  const q = a.quien?.trim()
  if (q) return q
  const por = a.por?.trim()
  if (por) return `Sistema (por ${NOMBRE_OPERACION[a.por_tipo ?? ''] ?? 'registro'} de ${por})`
  return 'Sistema'
}

/** Nombre de quien registró (los nombres bajan una sola vez en `personas`). */
export function nombreQuien(estado: EstadoMotores, id: string | null | undefined): string | null {
  return id ? (estado.personas?.[id] ?? null) : null
}
