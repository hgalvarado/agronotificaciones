'use client'

/**
 * Control de labores: una línea por lote trabajado, que es la unidad que
 * se notifica a SAP.
 *
 * Se escribe SOBRE la tabla. Y cada línea se edita SOLA: la tarea, la
 * labor y el implemento viven en `registros`, que puede tener varios
 * lotes colgando, así que cambiarlos aquí se los cambiaría a todos. La
 * base separa la línea cuando hace falta (`fn_editar_linea_labor`); desde
 * aquí sólo se pide el cambio.
 *
 * La fecha NO se edita: la manda el ticket, y un disparador la vuelve a
 * poner. Se corrige en el ticket de origen.
 */

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { leerTodo } from '@/lib/supabase/paginar'
import { armarReglas, canExecuteAction, type ReglasPlanas } from '@/lib/permisos/clientABAC'
import { Alerta, Boton, Campo, Insignia, Selector, Tarjeta } from '@/components/ui/Primitivos'
import { DataGrid } from '@/components/ui/DataGrid'
import { BotonFila } from '@/components/ui/BotonFila'
import { GestorVistas, aplicarVista } from '@/components/ui/GestorVistas'
import { Modal } from '@/components/ui/Modal'
import { PanelFiltros } from '@/components/ui/PanelFiltros'
import { SelectorMultiple } from '@/components/ui/SelectorMultiple'
import { EditarLaborModal, type CatalogosEdicion, type FilaEditable } from './EditarLaborModal'
import type { ColumnaGrid } from '@/lib/grid/tipos'
import type { ColumnaVista } from '@/lib/grid/vistas'
import {
  editarHorasDeLinea,
  editarLinea,
  eliminarLineas,
  type CampoLinea,
} from '@/lib/registro/repositorioLinea'
import { mesEnCurso } from '@/lib/fechas'
import { useMemoria } from '@/lib/memoria/useMemoria'
import { useConsultaViva } from '@/lib/datos/useConsultaViva'
import { mensajeDeError } from '@/lib/errores'
import { filasLaboresSap } from '@/lib/sap/exportacion'
import { BotonExportarSap } from '@/components/ui/BotonExportarSap'
import { PROCESOS, procesoInfo } from '@/lib/estados'
import { ProcesoEnLote } from '@/components/ticket/ProcesoEnLote'
import type { ProcesoTicket, TurnoTipo } from '@/lib/types'

type FilaLabor = {
  detalle_id: string
  /** Documentos de SAP de la línea (sql/217): null = sin notificar. */
  sap_documento?: string | null
  registro_id: string
  ticket_id: string
  horometro_id: string
  fecha: string
  lote_temporada_id: string
  ut: string
  lote_nombre: string | null
  tarea_id: string
  tarea_codigo: string
  tarea_nombre: string
  ciclo: number
  avance_mz: number | null
  labor_id: string
  labor_nombre: string
  categoria_labor: string | null
  equipo_codigo: string
  turno: TurnoTipo
  horas_maquina: number
  horas_notificadas: number | null
  horas_costeadas: number | null
  /**
   * Las horas que le tocaron a ESTE lote, ya prorrateadas. Llega con la
   * migración 35; antes la pantalla enseñaba `horas_costeadas`, que es
   * de la labor entera y salía repetida en cada lote.
   */
  horas_linea?: number | null
  horas_hombre: number | null
  operador_codigo: string | null
  operador_nombre: string | null
  implemento_id: string | null
  implemento_codigo: string | null
  implemento_nombre: string | null
  puesto_implemento: string | null
  operacion_implemento: number | null
  puesto_equipo: string | null
  operacion_equipo: number | null
  descripcion_equipo: string | null
  ticket_codigo: string
  ticket_proceso: ProcesoTicket
  ticket_estado: 'ABIERTO' | 'CERRADO'
  departamento: string | null
  usuario_id: string | null
  usuario_nombre: string | null
  lotes_del_registro: number
  /** La zona del lote (migración 68). Es lo que deja filtrar por zona. */
  zona_id?: string | null
  zona_nombre?: string | null
  temporada_id?: string | null
  temporada_nombre?: string | null
  lote_id?: string | null
  implemento_fisico_id?: string | null
  codigo_implemento?: string | null
  etapa?: number | null
  con_moto?: boolean | null
  proveedor_plastico_id?: string | null
  proveedor_plastico?: string | null
  proveedor_manguera_id?: string | null
  proveedor_manguera?: string | null
  detalle_comentarios?: string | null
  /** Llega con la migración 39: si esta labor lleva etapa o no. */
  requiere_etapa?: boolean | null
  /** Llega con la migración 42: las horas las puso una persona a mano. */
  horas_manual?: boolean | null
  detalle_fecha?: string | null
  equipo_id?: string | null
  operador_id?: string | null
  horometro_inicial?: number | null
  horometro_final?: number | null
  registros_del_horometro?: number | null
  comentarios?: string | null
}

type Fila = FilaLabor & { id: string }

/**
 * Solo las columnas que usan la tabla, los filtros, la edición y la exportación SAP (reglas de velocidad: nunca
 * `select('*')`). Fuera: created_at, implemento_nombre, puesto_implemento, descripcion_equipo, departamento, lote_id,
 * zona_id (nadie las lee). Al agregar una columna a la tabla, agregarla aquí.
 */
const COLUMNAS_LABORES =
  'detalle_id,registro_id,ticket_id,horometro_id,fecha,lote_temporada_id,ut,lote_nombre,tarea_id,tarea_codigo,tarea_nombre,ciclo,avance_mz,labor_id,labor_nombre,categoria_labor,equipo_codigo,turno,horas_maquina,horas_hombre,horas_notificadas,horas_costeadas,operador_codigo,operador_nombre,implemento_id,implemento_codigo,operacion_implemento,puesto_equipo,operacion_equipo,ticket_codigo,ticket_estado,ticket_proceso,comentarios,usuario_id,usuario_nombre,lotes_del_registro,temporada_id,temporada_nombre,implemento_fisico_id,codigo_implemento,etapa,con_moto,proveedor_plastico_id,proveedor_plastico,proveedor_manguera_id,proveedor_manguera,detalle_comentarios,detalle_fecha,equipo_id,operador_id,horometro_inicial,horometro_final,registros_del_horometro,horas_linea,requiere_etapa,horas_manual,zona_nombre'

export type TemporadaOpcion = { id: string; nombre: string; activa: boolean }

const VACIOS = {
  zonas: [] as string[],
  labores: [] as string[],
  lotes: [] as string[],
  ciclos: [] as string[],
  equipos: [] as string[],
  turnos: [] as string[],
  procesos: [] as string[],
  usuarios: [] as string[],
}

/**
 * ¿Esta línea está ya liquidada en SAP?
 *
 * El proceso 3 —Notificado— cierra la línea: corregirla aquí dejaría la
 * base diciendo una cosa y SAP otra. Se corrige devolviendo el ticket a
 * un proceso anterior, que es una decisión de Torre de Control y no un
 * cambio de celda. El Administrador sí puede, porque alguien tiene que
 * poder arreglar una notificación mal hecha.
 */
function liquidada(f: { ticket_proceso: ProcesoTicket }): boolean {
  return f.ticket_proceso === 'NOTIFICADO'
}

/**
 * Las horas de la línea, con respaldo.
 *
 * `horas_linea` llega con la migración 35. Mientras no esté corrida se
 * usa lo de antes, que es menos exacto pero no deja la columna en blanco
 * en mitad de una jornada de captura.
 */
function horasDeLinea(f: FilaLabor): number {
  if (f.horas_linea !== null && f.horas_linea !== undefined) return Number(f.horas_linea)
  return Number(f.horas_costeadas ?? f.horas_maquina)
}

/** La operación SAP como en su Excel: cuatro dígitos con ceros. */
const oper = (n: number | null | undefined) =>
  n === null || n === undefined ? '' : String(n).padStart(4, '0')

const n2 = (v: number | null | undefined) =>
  v === null || v === undefined ? '' : String(Math.round(Number(v) * 100) / 100)

const distintos = (valores: (string | null | undefined)[]) =>
  [...new Set(valores.filter((v): v is string => Boolean(v)))]
    .sort((a, b) => a.localeCompare(b, 'es', { numeric: true }))
    .map((v) => ({ valor: v, etiqueta: v }))

export function ControlLabores({
  temporadas = [],
  catalogosEdicion,
  reglas: reglasPlanas,
  usuarioId,
  puedeEstandar,
}: {
  temporadas?: TemporadaOpcion[]
  catalogosEdicion: CatalogosEdicion
  /**
   * Las reglas del usuario con sus tres ejes.
   *
   * Antes llegaban dos booleanos —`puedeEditar`, `puedeEliminar`— para
   * la pantalla entera, y con ABAC eso ya no alcanza: el mismo usuario
   * puede editar la línea que capturó él y no la de al lado, o poder
   * editar sólo mientras el ticket está en «0. Registrado». La decisión
   * es POR FILA, así que lo que hace falta aquí es la regla, no su
   * resultado.
   */
  reglas: ReglasPlanas
  /** Quién está mirando. Lo necesita el alcance «propietario». */
  usuarioId: string | null
  /** Si puede fijar la vista estándar de la empresa. Sale de la matriz. */
  puedeEstandar: boolean
}) {
  const supabase = createClient()

  const reglas = useMemo(() => armarReglas(reglasPlanas), [reglasPlanas])

  // A nivel de PANTALLA: ¿podría llegar a hacerlo? Es lo que decide si
  // se dibuja la barra de herramientas. Sin fila, los ejes de alcance y
  // condición no recortan.
  const puedeEditar = canExecuteAction(reglas, 'labores', 'editar')
  const puedeEliminar = canExecuteAction(reglas, 'labores', 'eliminar')

  // Y a nivel de FILA, que es lo que decide cada botón.
  const puedeEditarFila = useCallback(
    (f: { usuario_id?: string | null; ticket_proceso: ProcesoTicket; ticket_estado?: string | null }) =>
      canExecuteAction(
        reglas, 'labores', 'editar',
        { duenoId: f.usuario_id, proceso: f.ticket_proceso, estado: f.ticket_estado },
        { usuarioId }
      ),
    [reglas, usuarioId]
  )
  const puedeEliminarFila = useCallback(
    (f: { usuario_id?: string | null; ticket_proceso: ProcesoTicket; ticket_estado?: string | null }) =>
      canExecuteAction(
        reglas, 'labores', 'eliminar',
        { duenoId: f.usuario_id, proceso: f.ticket_proceso, estado: f.ticket_estado },
        { usuarioId }
      ),
    [reglas, usuarioId]
  )

  const [editando, setEditando] = useState<FilaLabor | null>(null)
  const [enTemporada, setEnTemporada] = useState<string[] | null>(null)
  const [errorAccion, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [vista, setVista] = useState<ColumnaVista[] | null>(null)

  const inicial = useMemo(() => mesEnCurso(), [])
  // Rango, temporadas y filtros se RECUERDAN por usuario (lib/memoria): al volver siguen como se dejaron
  const [rango, setRango] = useMemoria('labores:rango', inicial)
  const [consulta, setConsulta, memoriaLista] = useMemoria('labores:consulta', inicial)
  const [externos, setExternos] = useMemoria('labores:filtros', VACIOS)
  // La temporada NO espera al botón «Consultar». El rango de fechas sí,
  // porque ampliarlo son miles de filas y se cambia de dos en dos
  // campos; elegir una temporada es un clic y tiene que contestar solo.
  // Antes se guardaba junto al rango y por eso no disparaba nada.
  const [temporadas_, setTemporadas] = useMemoria<string[]>('labores:temporadas', [])

  // El rango de fechas manda TODO lo que hay en él.
  //
  // Antes terminaba en `.limit(5000)` y de enero a septiembre se pasa de
  // cinco mil líneas: la pantalla enseñaba las primeras y no lo decía.
  // Ahora se pide por tramos hasta agotarlo (`leerTodo`), porque quitar
  // el límite a secas no sirve: Supabase corta igual en mil por respuesta.
  //
  // El orden lleva `detalle_id` de desempate: con dos líneas del mismo
  // día, un orden inestable haría que un tramo repita una y se salte otra.
  const leer = useCallback(async () => {
    // Lo que AGL ya notificó en SAP (sql/217). Si la tabla aún no existe, la pantalla funciona igual sin la columna llena.
    const notificadas = leerTodo<{ detalle_id: string; documento: string }>((desde, hasta) =>
      supabase
        .from('maq_notificaciones_sap')
        .select('detalle_id,documento')
        .is('anulada_en', null)
        .gte('fecha', consulta.desde)
        .lte('fecha', consulta.hasta)
        .order('llave')
        .order('documento')
        .range(desde, hasta)
    )
    const lineas = await leerTodo<FilaLabor>((desde, hasta) => {
      let q = supabase
        .from('v_labores_control')
        .select(COLUMNAS_LABORES)
        .gte('fecha', consulta.desde)
        .lte('fecha', consulta.hasta)
        .order('fecha', { ascending: true })
        .order('detalle_id', { ascending: true })
        .range(desde, hasta)
      if (temporadas_.length > 0) q = q.in('temporada_id', temporadas_)
      return q
    })
    const documentos = new Map<string, string[]>()
    for (const n of (await notificadas).datos) {
      documentos.set(n.detalle_id, [...(documentos.get(n.detalle_id) ?? []), n.documento])
    }
    return {
      ...lineas,
      datos: lineas.datos.map((f) => ({ ...f, sap_documento: documentos.get(f.detalle_id)?.join(', ') ?? null })),
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [consulta.desde, consulta.hasta, temporadas_])

  // Consulta viva (lib/datos/useConsultaViva): al volver se ve al instante lo último traído y se actualiza sola
  // —al regresar a la ventana o cuando cambian labores, horómetros o tickets—. Espera a `memoriaLista` para pedir
  // directamente el rango y las temporadas recordadas.
  const {
    filas,
    cargando,
    error: errorConsulta,
    recargar,
    parchar,
    silenciarAvisos,
  } = useConsultaViva<FilaLabor>({
    clave: `labores:${consulta.desde}:${consulta.hasta}:${temporadas_.join('|')}`,
    leer,
    tablas: ['registro_detalle', 'registros', 'horometros', 'tickets'],
    habilitado: memoriaLista,
  })
  const error = errorAccion ?? errorConsulta
  // El DataGrid identifica la fila por `id`; aquí la línea es el detalle:
  // una labor con tres lotes son tres líneas, y cada una se edita y se
  // elimina por separado.
  const cargadas = useMemo<Fila[]>(
    () => (filas ?? []).map((f) => ({ ...f, id: f.detalle_id })),
    [filas]
  )

  /* ------------------ Filtros globales de la pantalla ------------------ */

  const opciones = useMemo(
    () => ({
      // La zona va PRIMERA: es el recorte más grueso y el que cada jefe
      // de zona aplica antes que ninguno.
      zonas: distintos(cargadas.map((f) => f.zona_nombre ?? '')),
      labores: distintos(cargadas.map((f) => f.labor_nombre)),
      lotes: distintos(cargadas.map((f) => f.ut)),
      ciclos: distintos(cargadas.map((f) => String(f.ciclo))),
      equipos: distintos(cargadas.map((f) => f.equipo_codigo)),
      turnos: [
        { valor: 'DIURNO', etiqueta: 'Diurno' },
        { valor: 'NOCTURNO', etiqueta: 'Nocturno' },
      ],
      // El proceso sale del catálogo y no de las filas: se filtra por
      // «Notificado» también cuando no hay ninguna todavía, que es
      // justo cuando se quiere comprobar que no quedó nada sin notificar.
      procesos: PROCESOS.map((p) => ({
        valor: p.valor,
        etiqueta: `${p.numero}. ${p.etiqueta}`,
      })),
      usuarios: distintos(cargadas.map((f) => f.usuario_nombre)),
    }),
    [cargadas]
  )

  const lista = useMemo(() => {
    const zo = new Set(externos.zonas)
    const la = new Set(externos.labores)
    const lo = new Set(externos.lotes)
    const ci = new Set(externos.ciclos)
    const eq = new Set(externos.equipos)
    const tu = new Set(externos.turnos)
    const pr = new Set(externos.procesos)
    const us = new Set(externos.usuarios)
    return cargadas.filter((f) => {
      if (zo.size && !zo.has(f.zona_nombre ?? '')) return false
      if (la.size && !la.has(f.labor_nombre)) return false
      if (lo.size && !lo.has(f.ut)) return false
      if (ci.size && !ci.has(String(f.ciclo))) return false
      if (eq.size && !eq.has(f.equipo_codigo)) return false
      if (tu.size && !tu.has(f.turno)) return false
      if (pr.size && !pr.has(f.ticket_proceso)) return false
      if (us.size && !us.has(f.usuario_nombre ?? '')) return false
      return true
    })
  }, [cargadas, externos])

  const activos =
    Object.values(externos).filter((v) => v.length > 0).length + (temporadas_.length > 0 ? 1 : 0)

  const resumen = useMemo(
    () => ({
      total: lista.length,
      mz: Math.round(lista.reduce((a, f) => a + Number(f.avance_mz ?? 0), 0) * 100) / 100,
      lotes: new Set(lista.map((f) => f.ut)).size,
      sinPuesto: lista.filter((f) => !f.puesto_equipo).length,
    }),
    [lista]
  )

  const hayTemporada = cargadas.some((f) => f.temporada_nombre !== undefined)

  /* ------------------------------ Columnas ----------------------------- */

  const columnas = useMemo<ColumnaGrid<Fila>[]>(() => {
    const cols: ColumnaGrid<Fila>[] = [
      // La fecha es de sólo lectura: la manda el ticket.
      { campo: 'fecha', label: 'Fecha', tipo: 'fecha', valor: (f) => f.fecha },
      // La zona entra en la 68. Está en la vista desde la 57 y no se
      // enseñaba: sin ella, exportar «lo de mi zona» obligaba a filtrar
      // el Excel a mano por una lista de lotes aprendida de memoria.
      {
        campo: 'zona_nombre',
        label: 'Zona',
        tipo: 'texto',
        valor: (f) => f.zona_nombre ?? '',
      },
      // El NOMBRE del lote primero (es lo que la gente reconoce); la UT va a su lado, en negrita.
      {
        campo: 'lote_nombre',
        label: 'Lote',
        tipo: 'seleccion',
        valor: (f) => f.lote_nombre,
        render: (f) => (
          <span className="block break-words font-semibold text-slate-900">{f.lote_nombre ?? f.ut}</span>
        ),
      },
      {
        campo: 'ut',
        label: 'UT',
        tipo: 'seleccion',
        // La ubicación técnica es la clave con la que se habla en campo:
        // cortada a «1001…» no sirve para nada.
        ancho: '11rem',
        valor: (f) => f.ut,
        editable: (f: Fila) => puedeEditarFila(f),
        editor: 'seleccion',
        valorEdicion: (f) => f.lote_temporada_id,
        opciones: catalogosEdicion.lotes.map((l) => ({
          value: l.lote_temporada_id,
          label: l.nomenclatura,
        })),
        render: (f) => <span className="break-words text-xs font-bold text-slate-700">{f.ut}</span>,
      },
      {
        campo: 'tarea_codigo',
        label: 'Tarea',
        tipo: 'seleccion',
        ancho: '12rem',
        valor: (f) => f.tarea_codigo,
        etiqueta: (f) => `${f.tarea_codigo} · ${f.tarea_nombre}`,
        editable: (f: Fila) => puedeEditarFila(f),
        editor: 'seleccion',
        valorEdicion: (f) => f.tarea_id,
        opciones: catalogosEdicion.tareasSap.map((t) => ({
          value: t.id,
          label: `${t.codigo} · ${t.nombre}`,
        })),
        render: (f) => (
          <span title={f.tarea_nombre} className="font-medium text-slate-700">
            {f.tarea_codigo}
          </span>
        ),
      },
      {
        campo: 'labor_nombre',
        label: 'Labor',
        tipo: 'seleccion',
        ancho: '12rem',
        valor: (f) => f.labor_nombre,
        editable: (f: Fila) => puedeEditarFila(f),
        editor: 'seleccion',
        valorEdicion: (f) => f.labor_id,
        opciones: catalogosEdicion.labores.map((l) => ({ value: l.id, label: l.nombre })),
      },
      {
        campo: 'categoria_labor',
        label: 'Categoría',
        tipo: 'seleccion',
        valor: (f) => f.categoria_labor,
      },
      { campo: 'ciclo', label: 'Ciclo', tipo: 'seleccion', numero: true, valor: (f) => f.ciclo },
      {
        campo: 'avance_mz',
        label: 'Mz',
        tipo: 'numero',
        numero: true,
        valor: (f) => (f.avance_mz === null ? null : Number(f.avance_mz)),
        etiqueta: (f) => n2(f.avance_mz),
        editable: (f: Fila) => puedeEditarFila(f),
        editor: 'numero',
      },
      { campo: 'equipo_codigo', label: 'Equipo', tipo: 'seleccion', valor: (f) => f.equipo_codigo },
      // Las del HORÓMETRO completo: iguales en todos los lotes de la
      // misma pasada, porque son de la pasada.
      {
        campo: 'horas_maquina',
        label: 'H. máquina',
        tipo: 'numero',
        numero: true,
        valor: (f) => Number(f.horas_maquina),
        etiqueta: (f) => n2(f.horas_maquina),
      },
      // Las de ESTE lote. Es la parte prorrateada —6 h sobre 3 y 2 mz son
      // 3.6 y 2.4— y es lo que se notifica a SAP. Si la migración 35 no
      // está corrida no viene, y entonces se cae a la cifra de la labor
      // en vez de dejar la columna vacía.
      {
        campo: 'horas_linea',
        label: 'H. notificadas',
        tipo: 'numero',
        numero: true,
        valor: (f) => horasDeLinea(f),
        etiqueta: (f) => n2(horasDeLinea(f)),
        // Se corrige a mano, y lo corregido NO se vuelve a pisar: la
        // base lo marca y reparte el resto entre los demás lotes. Es el
        // caso del operador que sabe que ese lote le llevó cuatro horas
        // aunque el área diga otra cosa. Vaciar la celda lo devuelve al
        // reparto automático.
        editable: (f: Fila) => puedeEditarFila(f),
        editor: 'numero',
        valorEdicion: (f) => n2(horasDeLinea(f)),
        // La marca va como `sufijo` y no dentro de `render`: una celda
        // editable enseña su campo de escribir, no su `render`, así que
        // ahí la marca no se vería nunca.
        sufijo: (f) =>
          f.horas_manual ? (
            <span
              title="Puesta a mano: el reparto automático no la toca"
              className="rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-700"
            >
              mano
            </span>
          ) : null,
        render: (f) => (
          <span className="inline-flex items-center gap-1">
            <span className="font-bold text-brand-700">{n2(horasDeLinea(f))}</span>
            {f.horas_manual && (
              <span
                title="Puesta a mano: el reparto automático no la toca"
                className="rounded bg-amber-100 px-1 text-[10px] font-bold text-amber-700"
              >
                mano
              </span>
            )}
          </span>
        ),
      },
      {
        campo: 'puesto_equipo',
        label: 'Puesto',
        tipo: 'seleccion',
        valor: (f) => f.puesto_equipo,
        render: (f) =>
          f.puesto_equipo ? (
            <span className="text-xs">{f.puesto_equipo}</span>
          ) : (
            <span className="text-xs font-semibold text-red-600">Sin puesto</span>
          ),
      },
      {
        campo: 'operacion_equipo',
        label: 'Oper.',
        tipo: 'seleccion',
        valor: (f) => f.operacion_equipo,
        etiqueta: (f) => oper(f.operacion_equipo),
      },
      // Se edita el CÓDIGO FÍSICO —el fierro que salió—; el implemento
      // SAP va detrás y por eso no se puede tocar: lo deduce la base del
      // código, igual que en la captura y en la importación.
      {
        campo: 'codigo_implemento',
        label: 'Código impl.',
        tipo: 'seleccion',
        valor: (f) => f.codigo_implemento ?? null,
        editable: (f: Fila) => puedeEditarFila(f),
        editor: 'seleccion',
        valorEdicion: (f) => f.implemento_fisico_id ?? '',
        opciones: catalogosEdicion.implementosFisicos.map((i) => ({
          value: i.id,
          label: `${i.codigo} · ${i.descripcion}`,
        })),
      },
      {
        campo: 'implemento_codigo',
        label: 'Implemento',
        tipo: 'seleccion',
        valor: (f) => f.implemento_codigo,
      },
      {
        campo: 'operacion_implemento',
        label: 'Oper. impl.',
        tipo: 'seleccion',
        valor: (f) => f.operacion_implemento,
        etiqueta: (f) => oper(f.operacion_implemento),
      },
      {
        campo: 'operador_nombre',
        label: 'Operador',
        tipo: 'seleccion',
        valor: (f) => f.operador_nombre,
        etiqueta: (f) => [f.operador_codigo, f.operador_nombre].filter(Boolean).join(' '),
        render: (f) => (
          <span className="block max-w-[220px] break-words">
            {[f.operador_codigo, f.operador_nombre].filter(Boolean).join(' ') || '—'}
          </span>
        ),
      },
      {
        campo: 'turno',
        label: 'Turno',
        tipo: 'seleccion',
        valor: (f) => f.turno,
        etiqueta: (f) => (f.turno === 'DIURNO' ? 'Diurno' : 'Nocturno'),
      },
      {
        campo: 'ticket_codigo',
        label: 'Ticket',
        tipo: 'texto',
        valor: (f) => f.ticket_codigo,
        render: (f) => (
          <Link
            href={`/tickets/${f.ticket_id}`}
            className="text-xs font-medium text-brand-700 hover:underline"
          >
            {f.ticket_codigo}
          </Link>
        ),
      },
      {
        campo: 'ticket_proceso',
        label: 'Proceso',
        tipo: 'seleccion',
        valor: (f) => f.ticket_proceso,
        etiqueta: (f) =>
          `${procesoInfo(f.ticket_proceso).numero} · ${procesoInfo(f.ticket_proceso).etiqueta}`,
        render: (f) => (
          <Insignia tono={procesoInfo(f.ticket_proceso).tono}>
            {procesoInfo(f.ticket_proceso).numero} · {procesoInfo(f.ticket_proceso).etiqueta}
          </Insignia>
        ),
      },
      {
        campo: 'sap_documento',
        label: 'SAP',
        tipo: 'seleccion',
        valor: (f) => (f.sap_documento ? 'Notificada' : 'Sin notificar'),
        etiqueta: (f) => (f.sap_documento ? 'Notificada' : 'Sin notificar'),
        render: (f) =>
          f.sap_documento ? (
            <span title={`Documento SAP ${f.sap_documento}`}>
              <Insignia tono="verde">Notificada</Insignia>
            </span>
          ) : (
            <span className="text-xs text-slate-400">—</span>
          ),
      },
      // --------------------------------------------------------------
      // Columnas de la línea. Existían en la base desde la 12 y en la
      // vista desde la 22, pero no se podían ver ni corregir desde aquí:
      // había que abrir el modal de cada fila para mirar una etapa.
      // --------------------------------------------------------------
      {
        campo: 'etapa',
        label: 'Etapa',
        tipo: 'seleccion',
        valor: (f) => (f.etapa === null || f.etapa === undefined ? null : String(f.etapa)),
        etiqueta: (f) => (f.etapa ? `Etapa ${f.etapa}` : ''),
        // Sólo donde la etapa significa algo. La bandera la pone el
        // catálogo de labores (seguimiento de emplasticado), así que se
        // configura sin tocar código.
        editable: (f) => f.requiere_etapa === true && !liquidada(f),
        editor: 'seleccion',
        valorEdicion: (f) => (f.etapa ? String(f.etapa) : ''),
        opciones: [
          { value: '', label: 'Sin etapa' },
          { value: '1', label: 'Etapa 1' },
          { value: '2', label: 'Etapa 2' },
          { value: '3', label: 'Etapa 3' },
        ],
        render: (f) =>
          f.etapa ? (
            <Insignia tono="azul">Etapa {f.etapa}</Insignia>
          ) : (
            // La raya distingue «no lleva etapa» de «lleva y está vacía»:
            // lo segundo es algo que alguien tiene que ir a llenar.
            <span className="text-xs text-slate-300">
              {f.requiere_etapa === true ? 'Sin etapa' : '—'}
            </span>
          ),
      },
      {
        campo: 'proveedor_plastico',
        label: 'Prov. plástico',
        tipo: 'seleccion',
        valor: (f) => f.proveedor_plastico ?? null,
        editable: (f: Fila) => puedeEditarFila(f),
        editor: 'seleccion',
        valorEdicion: (f) => f.proveedor_plastico_id ?? '',
        opciones: [
          { value: '', label: 'Sin proveedor' },
          ...catalogosEdicion.proveedores
            .filter((p) => p.tipo === 'PLASTICO' || p.tipo === 'OTRO')
            .map((p) => ({ value: p.id, label: p.nombre })),
        ],
        render: (f) => (
          <span className="block max-w-[160px] truncate text-xs">
            {f.proveedor_plastico ?? '—'}
          </span>
        ),
      },
      {
        campo: 'proveedor_manguera',
        label: 'Prov. manguera',
        tipo: 'seleccion',
        valor: (f) => f.proveedor_manguera ?? null,
        editable: (f: Fila) => puedeEditarFila(f),
        editor: 'seleccion',
        valorEdicion: (f) => f.proveedor_manguera_id ?? '',
        opciones: [
          { value: '', label: 'Sin proveedor' },
          ...catalogosEdicion.proveedores
            .filter((p) => p.tipo === 'MANGUERA' || p.tipo === 'OTRO')
            .map((p) => ({ value: p.id, label: p.nombre })),
        ],
        render: (f) => (
          <span className="block max-w-[160px] truncate text-xs">
            {f.proveedor_manguera ?? '—'}
          </span>
        ),
      },
      {
        campo: 'detalle_comentarios',
        label: 'Comentarios',
        tipo: 'texto',
        valor: (f) => f.detalle_comentarios ?? null,
        editable: (f: Fila) => puedeEditarFila(f),
        editor: 'texto',
        render: (f) => (
          <span
            className="block max-w-[220px] truncate text-xs text-slate-500"
            title={f.detalle_comentarios ?? undefined}
          >
            {f.detalle_comentarios ?? '—'}
          </span>
        ),
      },
      {
        campo: 'usuario_nombre',
        label: 'Capturó',
        tipo: 'seleccion',
        valor: (f) => f.usuario_nombre,
        render: (f) => (
          <span className="block max-w-[180px] break-words text-xs text-slate-600">
            {f.usuario_nombre ?? '—'}
          </span>
        ),
      },
    ]

    // La columna de temporada sólo existe con la migración 17 corrida.
    if (hayTemporada) {
      cols.splice(1, 0, {
        campo: 'temporada_nombre',
        label: 'Temporada',
        tipo: 'seleccion',
        valor: (f) => f.temporada_nombre ?? null,
      })
    }
    return cols
  }, [hayTemporada, catalogosEdicion, puedeEditarFila])

  const visibles = useMemo(() => aplicarVista(columnas, vista), [columnas, vista])

  /* ------------------------------ Escritura ---------------------------- */

  const CAMPOS: Record<string, CampoLinea> = {
    tarea_codigo: 'tarea_id',
    labor_nombre: 'labor_id',
    codigo_implemento: 'implemento_fisico_id',
    avance_mz: 'avance_mz',
    ut: 'lote_temporada_id',
    // Éstos viven en la línea, así que nunca la separan del registro.
    etapa: 'etapa',
    proveedor_plastico: 'proveedor_plastico_id',
    proveedor_manguera: 'proveedor_manguera_id',
    detalle_comentarios: 'comentarios',
  }

  /**
   * Lo que se ve de inmediato al guardar, con lo que ya se sabe en el navegador (los catálogos).
   * Lo derivado por la base (horas prorrateadas, categoría, «lleva etapa») llega después, por
   * `refrescarHorometros`, sin que nadie espere.
   */
  function parcheLocal(cual: CampoLinea, valor: unknown): Partial<FilaLabor> {
    const vacio = valor === null || valor === ''
    const id = vacio ? null : String(valor)
    switch (cual) {
      case 'etapa':
        return { etapa: vacio ? null : Number(valor) }
      case 'comentarios':
        return { detalle_comentarios: vacio ? null : String(valor) }
      case 'avance_mz':
        return { avance_mz: vacio ? null : Number(valor) }
      case 'proveedor_plastico_id':
        return {
          proveedor_plastico_id: id,
          proveedor_plastico: catalogosEdicion.proveedores.find((p) => p.id === id)?.nombre ?? null,
        }
      case 'proveedor_manguera_id':
        return {
          proveedor_manguera_id: id,
          proveedor_manguera: catalogosEdicion.proveedores.find((p) => p.id === id)?.nombre ?? null,
        }
      case 'labor_id': {
        const l = catalogosEdicion.labores.find((x) => x.id === id)
        return l ? { labor_id: l.id, labor_nombre: l.nombre } : {}
      }
      case 'tarea_id': {
        const t = catalogosEdicion.tareasSap.find((x) => x.id === id)
        return t ? { tarea_id: t.id, tarea_codigo: t.codigo, tarea_nombre: t.nombre } : {}
      }
      case 'implemento_fisico_id': {
        const i = catalogosEdicion.implementosFisicos.find((x) => x.id === id)
        return { implemento_fisico_id: id, codigo_implemento: i?.codigo ?? null }
      }
      case 'lote_temporada_id': {
        const l = catalogosEdicion.lotes.find((x) => x.lote_temporada_id === id)
        return l ? { lote_temporada_id: l.lote_temporada_id, ut: l.nomenclatura } : {}
      }
      default:
        return {}
    }
  }

  const secuenciaHorometro = useRef(new Map<string, number>())
  const firmaVista = useRef('')
  const firmaActual = `${consulta.desde}|${consulta.hasta}|${temporadas_.join(',')}`
  useEffect(() => {
    firmaVista.current = firmaActual
  }, [firmaActual])

  /**
   * Trae de nuevo SOLO las líneas de los horómetros tocados (lo que cambia al guardar: horas
   * prorrateadas, separación del registro…), en segundo plano. Antes se volvía a leer el rango
   * entero —miles de filas, tramo por tramo— y la pantalla se quedaba en «Consultando…».
   */
  function refrescarHorometros(horometroIds: (string | undefined | null)[]) {
    const ids = [...new Set(horometroIds.filter((h): h is string => Boolean(h)))]
    if (ids.length === 0) return
    // Cada horómetro lleva su número de pedido: si dos lecturas del mismo llegan en desorden,
    // la vieja se descarta. Y si mientras tanto cambió el rango o la temporada, también.
    const mios = new Map<string, number>()
    for (const h of ids) {
      const n = (secuenciaHorometro.current.get(h) ?? 0) + 1
      secuenciaHorometro.current.set(h, n)
      mios.set(h, n)
    }
    const firmaPedida = firmaVista.current
    void (async () => {
      const pedir = () => {
        let q = supabase.from('v_labores_control').select(COLUMNAS_LABORES).in('horometro_id', ids)
        // Lo mismo que la lectura completa: respeta el filtro de temporada
        if (temporadas_.length > 0) q = q.in('temporada_id', temporadas_)
        return q
      }
      let { data, error: e } = await pedir()
      if (e || !data) {
        // Base ocupada o corte breve: un reintento a los 1.5 s; si vuelve a fallar, la lectura
        // silenciosa del rango (aviso de la base o al volver a la ventana) lo concilia
        await new Promise((r) => window.setTimeout(r, 1500))
        ;({ data, error: e } = await pedir())
        if (e || !data) {
          silenciarAvisos(0)
          void recargar(true)
          return
        }
      }
      if (firmaPedida !== firmaVista.current) return
      const vigentes = new Set(ids.filter((h) => secuenciaHorometro.current.get(h) === mios.get(h)))
      if (vigentes.size === 0) return
      const nuevas = new Map(
        (data as FilaLabor[]).filter((f) => vigentes.has(f.horometro_id)).map((f) => [f.detalle_id, f])
      )
      parchar((previas) => {
        const ya = new Set<string>()
        const resultado: FilaLabor[] = []
        for (const p of previas) {
          const n = nuevas.get(p.detalle_id)
          if (n) {
            ya.add(p.detalle_id)
            resultado.push(n)
          } else if (!vigentes.has(p.horometro_id)) {
            resultado.push(p)
          }
          // Las de un horómetro releído que ya no vienen (borradas por otro, o fuera de tu zona/temporada) se quitan
        }
        // Lo que no estaba (línea que nació al separar): se agrega
        for (const [k, n] of nuevas) if (!ya.has(k)) resultado.push(n)
        return resultado
      })
    })()
  }

  /** Aplica un cambio guardado: se ve al instante y se concilia detrás. */
  function aplicarGuardado(
    detalleIds: string[],
    horometroIds: (string | undefined | null)[],
    parche: Partial<FilaLabor>
  ) {
    const ids = new Set(detalleIds)
    parchar((previas) => previas.map((f) => (ids.has(f.detalle_id) ? { ...f, ...parche } : f)))
    // El eco que la base manda por este mismo cambio no debe disparar otra lectura completa
    silenciarAvisos(4000)
    refrescarHorometros(horometroIds)
  }

  // Los guardados salen UNO A LA VEZ, en el orden en que se hicieron: varias ediciones seguidas
  // (en el mismo horómetro) mandadas juntas se hacían fila en la base y una se cancelaba por tiempo
  const colaGuardado = useRef<Promise<unknown>>(Promise.resolve())
  function editarCelda(fila: Fila, campo: string, valor: unknown): Promise<void> {
    const mia = colaGuardado.current.then(() => guardarCelda(fila, campo, valor))
    colaGuardado.current = mia.catch(() => undefined)
    return mia
  }

  async function guardarCelda(fila: Fila, campo: string, valor: unknown) {
    // Las horas notificadas no son un campo más de la línea: marcarlas a
    // mano obliga a repartir de nuevo el resto del horómetro, y eso lo
    // hace su propia función en una sola transacción.
    if (campo === 'horas_linea') {
      setError(null)
      const horas = valor === null || valor === '' ? null : Number(valor)
      const { error: e } = await editarHorasDeLinea(fila.detalle_id, horas)
      if (e) {
        const m = mensajeDeError(
          e,
          'No se pudieron guardar las horas. Si dice que no existe «fn_horas_de_linea», falta correr la migración 42.'
        )
        setError(m)
        // Se lanza para que la celda vuelva a su valor y el pegado cuente la rechazada
        throw new Error(m)
      }
      setAviso(
        horas === null
          ? 'Esa línea volvió al reparto automático.'
          : 'Horas puestas a mano: el reparto ya no las toca y el resto se repartió entre los demás lotes.'
      )
      aplicarGuardado([fila.detalle_id], [fila.horometro_id], {
        ...(horas !== null ? { horas_linea: horas } : {}),
        horas_manual: horas !== null,
      })
      return
    }

    const cual = CAMPOS[campo]
    if (!cual) return

    setError(null)
    const { error: e } = await editarLinea(fila.detalle_id, cual, valor)
    if (e) {
      const m = mensajeDeError(
        e,
        'No se pudo guardar el cambio. Si dice que no existe «fn_editar_linea_labor», falta correr la migración 31.'
      )
      setError(m)
      throw new Error(m)
    }
    if (Number(fila.lotes_del_registro ?? 1) > 1 && cual !== 'avance_mz' && cual !== 'lote_temporada_id') {
      setAviso(
        `Esa línea se separó del ticket ${fila.ticket_codigo}: los demás lotes se quedaron como estaban.`
      )
    }
    aplicarGuardado([fila.detalle_id], [fila.horometro_id], parcheLocal(cual, valor))
  }

  async function eliminar(aBorrar: Fila[], limpiar: () => void) {
    if (aBorrar.length === 0) return

    const porRegistro = new Map<string, number>()
    for (const f of aBorrar) {
      porRegistro.set(f.registro_id, (porRegistro.get(f.registro_id) ?? 0) + 1)
    }
    const completos = new Set(
      aBorrar
        .filter((f) => (porRegistro.get(f.registro_id) ?? 0) >= Number(f.lotes_del_registro ?? 1))
        .map((f) => f.registro_id)
    )

    const n = aBorrar.length
    if (
      !confirm(
        `Se van a eliminar ${n} ${n === 1 ? 'línea' : 'líneas'} de labor.` +
          (completos.size > 0
            ? ` ${completos.size} ${
                completos.size === 1
                  ? 'labor se elimina completa'
                  : 'labores se eliminan completas'
              } porque se queda sin lotes.`
            : '') +
          ' Esto no se puede deshacer. ¿Continuar?'
      )
    ) {
      return
    }

    setOcupado(true)
    setAviso(null)
    const { error: e } = await eliminarLineas(
      aBorrar.filter((f) => !completos.has(f.registro_id)).map((f) => f.detalle_id),
      [...completos]
    )
    setOcupado(false)
    if (e) return setError(mensajeDeError(e, 'No se pudieron eliminar las líneas.'))
    limpiar()
    setAviso(`${n} ${n === 1 ? 'línea eliminada' : 'líneas eliminadas'}.`)
    // Desaparecen al instante; la base reparte las horas de lo que quedó y eso llega por detrás
    const fuera = new Set(aBorrar.map((f) => f.detalle_id))
    parchar((previas) => previas.filter((f) => !fuera.has(f.detalle_id)))
    silenciarAvisos(4000)
    refrescarHorometros(aBorrar.map((f) => f.horometro_id))
  }

  async function editarEnMasa(ids: string[], limpiar: () => void, campo: CampoLinea, valor: unknown) {
    setOcupado(true)
    setError(null)
    // Una llamada por línea, a propósito: cada una decide sola si hay que
    // separarla del registro padre, y eso no se puede hacer en bloque.
    for (const id of ids) {
      const { error: e } = await editarLinea(id, campo, valor)
      if (e) {
        setOcupado(false)
        return setError(mensajeDeError(e, 'No se pudieron guardar todos los cambios.'))
      }
    }
    setOcupado(false)
    limpiar()
    setAviso(`${ids.length} ${ids.length === 1 ? 'línea actualizada' : 'líneas actualizadas'}.`)
    const tocadas = new Set(ids)
    aplicarGuardado(
      ids,
      cargadas.filter((f) => tocadas.has(f.detalle_id)).map((f) => f.horometro_id),
      parcheLocal(campo, valor)
    )
  }

  async function reasignarTemporada(detalleIds: string[], temporadaId: string) {
    const { data, error: e } = await supabase.rpc('fn_reasignar_temporada_detalle', {
      p_detalle_ids: detalleIds,
      p_temporada_id: temporadaId,
    })
    if (e) {
      throw new Error(
        mensajeDeError(
          e,
          'No se pudo cambiar la temporada. Si dice que la función no existe, falta correr la migración 17 en el SQL Editor de Supabase.'
        )
      )
    }
    const fila = (data as { movidos: number; sin_cambio: number; faltantes: string[] }[] | null)?.[0]
    silenciarAvisos(4000)
    void recargar(true)
    return fila ?? { movidos: 0, sin_cambio: 0, faltantes: [] }
  }

  const puedeCambiarTemporada = puedeEditar && temporadas.length > 1 && hayTemporada

  /* -------------------------------- Vista ------------------------------ */

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tarjeta className="px-3.5 py-3">
          <p className="text-xl font-bold tracking-tight text-slate-900">{resumen.total}</p>
          <p className="text-[11px] font-medium text-slate-400">Líneas</p>
        </Tarjeta>
        <Tarjeta className="px-3.5 py-3">
          <p className="text-xl font-bold tracking-tight text-brand-700">{resumen.mz}</p>
          <p className="text-[11px] font-medium text-slate-400">Manzanas</p>
        </Tarjeta>
        <Tarjeta className="px-3.5 py-3">
          <p className="text-xl font-bold tracking-tight text-slate-900">{resumen.lotes}</p>
          <p className="text-[11px] font-medium text-slate-400">Lotes</p>
        </Tarjeta>
        <Tarjeta className="px-3.5 py-3">
          <p
            className={`text-xl font-bold tracking-tight ${
              resumen.sinPuesto > 0 ? 'text-red-600' : 'text-slate-900'
            }`}
          >
            {resumen.sinPuesto}
          </p>
          <p className="text-[11px] font-medium text-slate-400">Sin puesto SAP</p>
        </Tarjeta>
      </div>

      {error && <Alerta>{error}</Alerta>}
      {aviso && <Alerta tono="azul">{aviso}</Alerta>}

      <DataGrid<Fila>
          memoria="labores"
          filas={lista}
          cargando={cargando}
          columnas={visibles}
          titulo="Labores"
          nombreArchivo={`labores-${consulta.desde}-a-${consulta.hasta}`}
          ordenInicial={{ campo: 'fecha', direccion: 'asc' }}
          minAncho="2000px"
          puedeEditarCelda={puedeEditar}
          onEditarCelda={editarCelda}
          vacio={{
            titulo: 'Sin labores',
            descripcion: 'Ajusta el rango de fechas y vuelve a consultar.',
          }}
          resaltar={(f) => (f.puesto_equipo ? null : 'bg-red-50/60')}
          exportacionesExtra={(visibles) => (
            <BotonExportarSap
              nombreArchivo={`labores-sap-${consulta.desde}-a-${consulta.hasta}`}
              hoja="Labores"
              filas={() => filasLaboresSap(visibles)}
              deshabilitado={visibles.length === 0}
            />
          )}
          acciones={
            <GestorVistas
              pantalla="labores"
              columnas={columnas}
              vista={vista}
              onVista={setVista}
              puedeEstandar={puedeEstandar}
            />
          }
          filtrosExternos={
            <PanelFiltros
              desde={rango.desde}
              hasta={rango.hasta}
              onDesde={(v) => setRango({ ...rango, desde: v })}
              onHasta={(v) => setRango({ ...rango, hasta: v })}
              onConsultar={() => setConsulta({ ...rango })}
              activos={activos}
              onLimpiar={() => {
                setExternos(VACIOS)
                setTemporadas([])
              }}
              ayuda="Al entrar se carga el mes en curso. La temporada, el proceso y los demás filtran al instante; el rango de fechas espera el botón. El rango trae TODAS sus líneas, sin tope: la tabla las va dibujando al bajar y el Excel las exporta todas."
            >
              <SelectorMultiple
                etiqueta="Zona"
                opciones={opciones.zonas}
                valores={externos.zonas}
                onCambiar={(v) => setExternos({ ...externos, zonas: v })}
              />
              <SelectorMultiple
                etiqueta="Labor"
                opciones={opciones.labores}
                valores={externos.labores}
                onCambiar={(v) => setExternos({ ...externos, labores: v })}
              />
              <SelectorMultiple
                etiqueta="Lote"
                opciones={opciones.lotes}
                valores={externos.lotes}
                onCambiar={(v) => setExternos({ ...externos, lotes: v })}
              />
              <SelectorMultiple
                etiqueta="Ciclo"
                opciones={opciones.ciclos}
                valores={externos.ciclos}
                onCambiar={(v) => setExternos({ ...externos, ciclos: v })}
              />
              <SelectorMultiple
                etiqueta="Equipo"
                opciones={opciones.equipos}
                valores={externos.equipos}
                onCambiar={(v) => setExternos({ ...externos, equipos: v })}
              />
              <SelectorMultiple
                etiqueta="Turno"
                opciones={opciones.turnos}
                valores={externos.turnos}
                onCambiar={(v) => setExternos({ ...externos, turnos: v })}
              />
              <SelectorMultiple
                etiqueta="Proceso"
                opciones={opciones.procesos}
                valores={externos.procesos}
                onCambiar={(v) => setExternos({ ...externos, procesos: v })}
              />
              <SelectorMultiple
                etiqueta="Capturó"
                opciones={opciones.usuarios}
                valores={externos.usuarios}
                onCambiar={(v) => setExternos({ ...externos, usuarios: v })}
              />
              {temporadas.length > 0 && (
                <SelectorMultiple
                  etiqueta="Temporada"
                  opciones={temporadas.map((t) => ({
                    valor: t.id,
                    etiqueta: `${t.nombre}${t.activa ? ' (activa)' : ''}`,
                  }))}
                  valores={temporadas_}
                  onCambiar={setTemporadas}
                />
              )}
            </PanelFiltros>
          }
          accionesSeleccion={(marcadas, limpiar) => {
            // Lo que esta persona no puede tocar se cae de la selección
            // ANTES de cualquier acción en masa: si no, la base
            // rechazaría esas líneas a mitad del bucle y el resultado
            // quedaría a medias, con unas cambiadas y otras no.
            const ids = marcadas.filter((id) =>
              lista.some((f) => f.id === id && puedeEditarFila(f))
            )
            const idsBorrables = marcadas.filter((id) =>
              lista.some((f) => f.id === id && puedeEliminarFila(f))
            )
            const fuera = marcadas.length - ids.length
            return (
            <>
              {fuera > 0 && (
                <span className="text-xs font-semibold text-slate-400">
                  {fuera} fuera de tu permiso: no se {fuera === 1 ? 'toca' : 'tocan'}
                </span>
              )}
              {/* Revisión por lotes: el proceso de los tickets de lo marcado, de una vez */}
              <ProcesoEnLote
                filas={lista.filter((f) => marcadas.includes(f.id))}
                reglas={reglas}
                onError={(m) => setError(m)}
                onListo={(m) => {
                  limpiar()
                  setAviso(m)
                  void recargar(true)
                }}
              />
              {puedeEditar && ids.length > 0 && (
                <>
                  <select
                    aria-label="Tarea en masa"
                    defaultValue=""
                    onChange={(e) => {
                      if (!e.target.value) return
                      editarEnMasa(ids, limpiar, 'tarea_id', e.target.value)
                      e.target.value = ''
                    }}
                    className="h-9 max-w-[200px] rounded-lg border border-brand-300 bg-white px-2 text-sm font-medium text-brand-800 focus:outline-none"
                  >
                    <option value="">Cambiar tarea…</option>
                    {catalogosEdicion.tareasSap.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.codigo} · {t.nombre}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="Labor en masa"
                    defaultValue=""
                    onChange={(e) => {
                      if (!e.target.value) return
                      editarEnMasa(ids, limpiar, 'labor_id', e.target.value)
                      e.target.value = ''
                    }}
                    className="h-9 max-w-[200px] rounded-lg border border-brand-300 bg-white px-2 text-sm font-medium text-brand-800 focus:outline-none"
                  >
                    <option value="">Cambiar labor…</option>
                    {catalogosEdicion.labores.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.nombre}
                      </option>
                    ))}
                  </select>
                </>
              )}
              {puedeCambiarTemporada && ids.length > 0 && (
                <Boton variante="secundario" tamano="sm" onClick={() => setEnTemporada(ids)}>
                  Cambiar temporada
                </Boton>
              )}
              {puedeEliminar && idsBorrables.length > 0 && (
                <Boton
                  variante="peligro"
                  tamano="sm"
                  disabled={ocupado}
                  onClick={() =>
                    eliminar(
                      lista.filter((f) => idsBorrables.includes(f.id)),
                      limpiar
                    )
                  }
                >
                  Eliminar {idsBorrables.length}
                </Boton>
              )}
            </>
            )
          }}
          accionFila={
            puedeEditar
              ? (f) =>
                  puedeEditarFila(f) ? (
                    <BotonFila onClick={() => setEditando(f)}>Editar todo</BotonFila>
                  ) : liquidada(f) ? (
                    <span
                      title="Ya notificado a SAP: se corrige devolviendo el ticket a un proceso anterior"
                      className="text-xs font-semibold text-slate-300"
                    >
                      Notificado
                    </span>
                  ) : (
                    // No desaparece a secas: un hueco sin explicación se
                    // reporta como «se perdió el botón de editar».
                    <span
                      title="Tu permiso de editar no alcanza a esta línea: revisa el alcance y la condición en Permisos"
                      className="text-xs font-semibold text-slate-300"
                    >
                      —
                    </span>
                  )
              : undefined
          }
      />

      <EditarLaborModal
        fila={editando as FilaEditable | null}
        catalogos={catalogosEdicion}
        onCerrar={() => setEditando(null)}
        onGuardado={() => {
          // Sin esperar la lectura completa: el modal se cierra y la tabla se pone al día por detrás
          setAviso('Labor actualizada.')
          silenciarAvisos(4000)
          if (editando) refrescarHorometros([editando.horometro_id])
          void recargar(true)
        }}
      />

      <ModalTemporada
        ids={enTemporada}
        temporadas={temporadas}
        onCerrar={() => setEnTemporada(null)}
        onAplicar={async (temporadaId) => {
          // El modal queda abierto para mostrar el resumen («N líneas movidas…»); se cierra con su botón
          return reasignarTemporada(enTemporada ?? [], temporadaId)
        }}
      />

      <div className="flex flex-col gap-1 px-1 text-xs text-slate-400">
        <p>
          Las filas en rojo no se pueden notificar todavía: al equipo le falta familia con puesto de
          trabajo, o al implemento le falta su puesto. Se corrigen en Catálogos.
        </p>
        <p>
          Cada fila es un LOTE de la labor y se edita sola: cambiarle la tarea a un lote NO se la
          cambia a los demás lotes del mismo ticket. La fecha se corrige en el ticket.
        </p>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Cambio de temporada en masa                                         */
/* ------------------------------------------------------------------ */

function ModalTemporada({
  ids,
  temporadas,
  onCerrar,
  onAplicar,
}: {
  ids: string[] | null
  temporadas: TemporadaOpcion[]
  onCerrar: () => void
  onAplicar: (
    temporadaId: string
  ) => Promise<{ movidos: number; sin_cambio: number; faltantes: string[] }>
}) {
  const [temporadaId, setTemporadaId] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resultado, setResultado] = useState<string | null>(null)

  async function aplicar() {
    if (!temporadaId) return setError('Elige la temporada de destino.')
    setError(null)
    setGuardando(true)
    try {
      const r = await onAplicar(temporadaId)
      setResultado(
        `${r.movidos} ${r.movidos === 1 ? 'línea movida' : 'líneas movidas'}` +
          (r.sin_cambio > 0 ? `, ${r.sin_cambio} ya estaban ahí` : '') +
          (r.faltantes.length > 0
            ? `. Estos lotes no están en la temporada de destino: ${r.faltantes.join(', ')}.`
            : '.')
      )
    } catch (e) {
      setError(mensajeDeError(e, 'No se pudo cambiar la temporada.'))
    } finally {
      setGuardando(false)
    }
  }

  function cerrar() {
    setTemporadaId('')
    setResultado(null)
    setError(null)
    onCerrar()
  }

  return (
    <Modal
      abierto={ids !== null}
      onCerrar={cerrar}
      titulo="Cambiar temporada"
      pie={
        <div className="flex gap-2">
          <Boton variante="secundario" className="flex-1" onClick={cerrar} disabled={guardando}>
            Cancelar
          </Boton>
          <Boton className="flex-1" onClick={aplicar} disabled={guardando || !temporadaId}>
            {guardando ? 'Guardando…' : 'Guardar'}
          </Boton>
        </div>
      }
    >
      <div className="flex flex-col gap-4">
        {error && <Alerta>{error}</Alerta>}
        {resultado && <Alerta tono="azul">{resultado}</Alerta>}

        <p className="text-sm text-slate-500">
          Se van a mover {ids?.length ?? 0} {(ids?.length ?? 0) === 1 ? 'línea' : 'líneas'}. El lote
          tiene que estar asignado a la temporada de destino; si no lo está, cópialo desde Lotes de
          la temporada.
        </p>

        <Campo etiqueta="Temporada de destino" requerido>
          <Selector value={temporadaId} onChange={(e) => setTemporadaId(e.target.value)} autoFocus>
            <option value="">Selecciona…</option>
            {temporadas.map((t) => (
              <option key={t.id} value={t.id}>
                {t.nombre}
                {t.activa ? ' (activa)' : ''}
              </option>
            ))}
          </Selector>
        </Campo>
      </div>
    </Modal>
  )
}
