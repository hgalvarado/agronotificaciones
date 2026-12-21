'use client'

/**
 * Aplicar por lote (Inyección / Drench / Aseguramiento de calidad), POR ZONA (sql/166): zona (en la pantalla) → lote de esa
 * zona → CICLO → TIPO de plan → fecha y área; la temporada es siempre la activa (no se elige). Cada producto dice si salió de
 * una bodega y DE QUÉ ESTACIÓN de la zona (descuenta de esa) o si llegó directo (no descuenta).
 * Se registra un lote completo (o una parte: área editable) con sus productos. El producto se elige del catálogo. Cada producto dice si salió de la bodega de la estación (por defecto sí: descuenta; sin saldo, confirmar con la casilla roja) o llegó directo al lote (no descuenta, sql/163). Sin señal:
 * se guarda en el teléfono y se envía solo (operación `aplicacion_lote`, sql/129).
 *
 * Sin plan también se puede registrar: queda «Sin plan» y la base lo anota (SIN_PLAN).
 *
 * Pantalla en 3 bloques (1 Lote y plan · 2 Cuándo y cuánto · 3 Productos): UNA fila por producto con su cantidad y, si se sabe, SU objetivo
 * (opcional, sql/176; se elige por producto). Por defecto cada producto «llegó directo» (no descuenta de una estación) → Guardar fijo abajo. Las observaciones solo si se piden. El lote es solo de las
 * zonas de la persona (la base entrega solo esos y vuelve a validar).
 */

import { useMemo, useState } from 'react'
import { Alerta, AreaTexto, Campo, Entrada } from '@/components/ui/Primitivos'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { aEntradaLocal, ahoraIso, deEntradaLocal, ayerIso, hoyIso } from '@/lib/fechas/zona'
import { claveBorrador, useAutoguardado, useBorrador } from '@/lib/fertirriego/borrador'
import { cantidad } from '@/lib/fertirriego/calculos'
import { crearOperacion, nuevoId } from '@/lib/fertirriego/operaciones'
import type { Estacion, Material, Operacion, Persona, PermisoHistorico } from '@/lib/fertirriego/tipos'
import { ERR_SIN_ESTACION, areaDelLote, areaPropuesta, armarAplicacionLote, dosisPorMz, lineasDelPlan } from '@/lib/inyeccion/aplicarLote'
import { textoDato, type EstadoInyeccion } from '@/lib/inyeccion/estado'
import { loteCanonico, normLote, opcionesDeLotes, temporadaDeLote } from '@/lib/inyeccion/lotes'
import { etiquetaCategoria } from '@/lib/inyeccion/filtrosPlan'
import { SIN_ZONA, ciclosParaLote, estacionPorDefecto, planDeZona, type EstacionInyeccion, type ZonaInyeccion } from '@/lib/inyeccion/zona'
import { normalizarObjetivo, objetivosParaEnviar, type ObjetivoCatalogo } from '@/lib/inyeccion/objetivos'
import { EditorLineas, leerLineas, type LineaEditable } from '@/components/fertirriego/EditorLineas'
import { MarcoRegistro } from '@/components/fertirriego/MarcoRegistro'
import { FichaProducto } from './FichaProducto'
import { ProveedorCorreccion, type ContextoCorreccion } from '@/components/fertirriego/Correccion'
import type { AplicacionInyeccion } from '@/lib/inyeccion/estado'
import { SelectorObjetivos } from './SelectorObjetivos'

type Datos = {
  lote: string
  categoria: string
  fechaHora: string
  area: string | null
  /** Borradores anteriores a la 141: un solo objetivo para todo el registro (ids, o textos como PLAGA: se mapean por nombre). */
  objetivos?: string[]
  /** 141: ids de los objetivos de CADA producto (material_id → ids). */
  objetivosPorProducto?: Record<string, string[]>
  comentario: string
  editadas: LineaEditable[] | null
  /** Objetivos creados en este teléfono (sin señal) que aún no bajan con el catálogo. */
  objetivosNuevos?: ObjetivoCatalogo[]
  /** Productos que SÍ salieron de la bodega de una estación (descuentan). Por defecto ninguno: lo normal es que lleguen directo. */
  deEstacion?: string[]
  /** sql/166: ciclo elegido. */
  ciclo?: string
  /** sql/166: estación de la que salió cada producto (material_id → estación). */
  estacionDe?: Record<string, string>
}

const num = (t: string) => Number(t.replace(',', '.'))

/** «Corregir»: lo que ya tiene el registro, con la forma de un borrador para llenar el formulario. */
function datosDeAplicacion(a: AplicacionInyeccion): Datos {
  return {
    lote: a.lote,
    categoria: a.categoria_clave ?? '',
    fechaHora: aEntradaLocal(a.fecha_hora),
    area: String(a.area_mz),
    objetivosPorProducto: Object.fromEntries(a.lineas.map((l) => [l.material_id, l.objetivo_ids ?? []])),
    comentario: a.comentario ?? '',
    editadas: a.lineas.map((l, i) => ({ clave: `c${i}`, material_id: l.material_id, cantidad: String(l.cantidad) })),
    deEstacion: a.lineas.filter((l) => l.de_bodega !== false).map((l) => l.material_id),
    ciclo: a.ciclo ?? '',
    estacionDe: Object.fromEntries(a.lineas.filter((l) => l.estacion_id ?? a.estacion_id).map((l) => [l.material_id, (l.estacion_id ?? a.estacion_id) as string])),
  }
}

/** Bloque numerado del formulario: agrupa lo que va junto para que se lea de arriba abajo sin perderse. */
function SeccionForm({ numero, titulo, detalle, dato, children }: { numero: number; titulo: string; detalle?: string; dato: string; children: React.ReactNode }) {
  return (
    <section className="flex flex-col gap-3 rounded-2xl bg-white p-3 ring-1 ring-inset ring-slate-200" data-seccion={dato}>
      <header className="flex items-center gap-2">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-700 text-xs font-semibold text-white" aria-hidden>{numero}</span>
        <h3 className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">{titulo}</h3>
        {detalle && <span className="shrink-0 text-xs text-slate-500">{detalle}</span>}
      </header>
      {children}
    </section>
  )
}

export function FormAplicacionLote({
  inyeccion,
  zona,
  marco,
  estacionesZona,
  estacionPreferida,
  yo,
  saldoDe,
  loteInicial,
  categoriaInicial,
  historico,
  materialesCampo,
  registrar,
  corregir,
  onCerrar,
  onGuardado,
}: {
  inyeccion: EstadoInyeccion
  /** sql/166: la zona elegida en la pantalla (lo principal del registro). */
  zona: ZonaInyeccion
  /** Marco del formulario: la zona como «estación» del encabezado (la persona registra a su nombre). */
  marco: Estacion
  /** Estaciones (bodegas) de la zona para «¿De qué estación salió?». */
  estacionesZona: EstacionInyeccion[]
  /** La estación que la persona usa en Campo (se propone si es de la zona). */
  estacionPreferida?: string | null
  yo: Persona
  /** Saldo por producto de una estación (con lo pendiente de enviar si el teléfono la conoce). */
  saldoDe: (estacionId: string) => Map<string, number>
  loteInicial?: string
  categoriaInicial?: string
  /** sql/140: permiso temporal «Registro histórico» de alguna estación de la zona (si lo tiene, se ofrece la casilla). */
  historico?: PermisoHistorico | null
  /** Los demás productos que AGL publicó a las estaciones (catálogo `materiales` de Fertirriego): también se pueden aplicar sin plan. */
  materialesCampo?: Material[]
  registrar: (...ops: Operacion[]) => Promise<void>
  /** sql/177 · «Corregir»: el registro a corregir y cómo mandarlo (en línea). Sin esto es un registro nuevo. */
  corregir?: { aplicacion: AplicacionInyeccion; contexto: ContextoCorreccion }
  onCerrar: () => void
  onGuardado: (m: string) => void
}) {
  const borrador = useBorrador<Datos>(corregir ? claveBorrador('aplicacion_lote', yo.id, `corregir:${corregir.aplicacion.id}`) : claveBorrador('aplicacion_lote', yo.id, `zona:${zona.id || 'sin'}`, [loteInicial, categoriaInicial].filter(Boolean).join('@')))
  const [datosCorreccion] = useState<Datos | null>(() => (corregir ? datosDeAplicacion(corregir.aplicacion) : null))
  const b = datosCorreccion ?? borrador.inicial
  const categorias = inyeccion.categorias
  // El lote es SOLO del catálogo de lotes (lotes + lotes_temporada), de la ZONA elegida y de la temporada ACTIVA (no se elige)
  const catalogoLotes = useMemo(() => {
    const deZona = (inyeccion.lotes ?? []).filter((l) => (l.zona_id ?? SIN_ZONA) === zona.id)
    const activos = deZona.filter((l) => l.activa)
    return activos.length > 0 ? activos : deZona
  }, [inyeccion.lotes, zona.id])
  const temporadaActiva = catalogoLotes.find((l) => l.activa)?.temporada ?? null
  const [lote, setLote] = useState(() => loteCanonico(catalogoLotes, b?.lote ?? loteInicial ?? '') ?? '')
  const [categoria, setCategoria] = useState(b?.categoria ?? categoriaInicial ?? (categorias.length === 1 ? categorias[0].clave : ''))
  const [fechaHora, setFechaHora] = useState(b?.fechaHora ?? aEntradaLocal(ahoraIso()))
  const [area, setArea] = useState<string | null>(b?.area ?? null)
  const catalogoObjetivos = useMemo(() => inyeccion.objetivos ?? [], [inyeccion.objetivos])
  const [objetivosNuevos, setObjetivosNuevos] = useState<ObjetivoCatalogo[]>(b?.objetivosNuevos ?? [])
  const todosObjetivos = useMemo(() => [...catalogoObjetivos, ...objetivosNuevos], [catalogoObjetivos, objetivosNuevos])
  // Objetivo POR PRODUCTO. El de un borrador viejo (uno para todo el registro) vale para los productos sin objetivo propio.
  const [objetivosBase] = useState<string[]>(() => {
    const todos = [...catalogoObjetivos, ...(b?.objetivosNuevos ?? [])]
    const ids = (b?.objetivos ?? []).map((x) => todos.find((o) => o.id === x)?.id ?? todos.find((o) => normalizarObjetivo(o.nombre) === normalizarObjetivo(x))?.id)
    return [...new Set(ids.filter((x): x is string => Boolean(x)))]
  })
  const [objProducto, setObjProducto] = useState<Record<string, string[]>>(b?.objetivosPorProducto ?? {})
  // Por defecto «No, llegó directo» (no descuenta). Solo lo que se marque «Sí» sale de la bodega de una estación.
  const [deEstacion, setDeEstacion] = useState<string[]>(b?.deEstacion ?? [])
  const deBodega = (id: string) => deEstacion.includes(id)
  // 166: la estación de la que salió cada producto (por defecto la que usa en Campo, o la única de la zona)
  const [estacionDe, setEstacionDe] = useState<Record<string, string>>(b?.estacionDe ?? {})
  const defectoEstacion = estacionPorDefecto(estacionesZona, estacionPreferida)
  const estacionDeLinea = (id: string) => {
    const e = estacionDe[id]
    return e && estacionesZona.some((x) => x.id === e) ? e : defectoEstacion
  }
  const nombreEstacion = (id: string) => estacionesZona.find((e) => e.id === id)?.nombre ?? 'estación'
  const objetivosDe = (materialId: string) => objProducto[materialId] ?? objetivosBase
  const [comentario, setComentario] = useState(b?.comentario ?? '')
  const [verObservaciones, setVerObservaciones] = useState(Boolean(b?.comentario))
  const [editadas, setEditadas] = useState<LineaEditable[] | null>(b?.editadas ?? null)
  const [aceptada, setAceptada] = useState<string | null>(null)
  // sql/140 · Registro histórico: día pasado, sin custodia y SIN descontar la bodega (la base lo vuelve a validar)
  const [esHistorico, setEsHistorico] = useState(false)
  const [ficha, setFicha] = useState<string | null>(null)
  const [cicloElegido, setCiclo] = useState(b?.ciclo ?? '')
  useAutoguardado(borrador, { lote, categoria, fechaHora, area, objetivosPorProducto: objProducto, comentario, editadas, objetivosNuevos, deEstacion, ciclo: cicloElegido, estacionDe })

  // El plan de la ZONA (166): los lotes de la zona, de cualquier estación
  const planEstacion = useMemo(
    () => planDeZona(inyeccion.plan, inyeccion.lotes ?? [], inyeccion.estaciones ?? estacionesZona, zona.id, new Set(categorias.map((c) => c.clave))),
    [inyeccion.plan, inyeccion.lotes, inyeccion.estaciones, estacionesZona, zona.id, categorias]
  )
  // Los lotes con plan en la zona salen primero y marcados; se puede elegir cualquier lote de la zona (sin plan = «sin plan»)
  const opcionesLote = useMemo(() => opcionesDeLotes(catalogoLotes, planEstacion.map((p) => p.lote)), [catalogoLotes, planEstacion])

  // Ciclo (166): se aplica por temporada + lote + ciclo; solo los ciclos del plan (nunca texto libre). Uno solo = elegido solo
  const ciclos = useMemo(
    () => (lote ? ciclosParaLote(planEstacion.filter((p) => !categoria || p.categoria_clave === categoria), lote) : []),
    [planEstacion, lote, categoria]
  )
  const ciclo = ciclos.includes(cicloElegido) ? cicloElegido : ciclos.length === 1 ? ciclos[0] : ''
  // Tipo de plan: con uno solo, ya va elegido
  const categoriaEfectiva = categoria || (categorias.length === 1 ? categorias[0].clave : '')

  // La fecha de la aplicación es la que se escribió (hora de Honduras): no se pasa por UTC
  const dia = fechaHora.slice(0, 10) || hoyIso()
  const grupo = useMemo(
    () => (lote ? lineasDelPlan(planEstacion, { lote, categoriaClave: categoriaEfectiva || null, fecha: dia, ciclo: ciclo || null }) : []),
    [planEstacion, lote, categoriaEfectiva, dia, ciclo]
  )
  const sinPlan = Boolean(lote) && grupo.length === 0
  // Área del lote (todas las cohortes del plan): solo para avisar; la base decide
  const areaLote = useMemo(() => areaDelLote(planEstacion, lote), [planEstacion, lote])

  const propuesta = areaPropuesta({ areaPlan: grupo[0]?.area_mz ?? null, areaLote })
  const areaTexto = area ?? (propuesta !== null ? String(propuesta) : '')
  const areaNum = areaTexto.trim() ? num(areaTexto) : NaN

  // TODOS los productos publicados desde AGL: los de Inyección (materiales con iny_activo) y los demás que ya están publicados a las
  // estaciones (mismo catálogo `materiales`; nada de listas paralelas). Primero salen «Del plan» y luego «Otros productos (buscar)».
  const productos = useMemo<Material[]>(() => {
    const deInyeccion: Material[] = inyeccion.materiales.map((m) => ({ id: m.id, codigo: m.codigo, descripcion: m.descripcion, unidad: m.unidad, grupo: m.grupo, origen: 'MARA', validado: true, analisis: false }))
    const ids = new Set(deInyeccion.map((m) => m.id))
    return [...deInyeccion, ...(materialesCampo ?? []).filter((m) => !ids.has(m.id))]
  }, [inyeccion.materiales, materialesCampo])
  const tecnico = (id: string) => inyeccion.materiales.find((m) => m.id === id)
  const nombreDe = (id: string) => tecnico(id)?.descripcion ?? productos.find((m) => m.id === id)?.descripcion ?? 'producto'
  const plan = useMemo(() => new Map(grupo.map((g) => [g.material_id, g.cantidad_plan])), [grupo])
  const datosPlan = useMemo(() => new Map(grupo.map((g) => [g.material_id, g])), [grupo])
  const propuestas = useMemo<LineaEditable[]>(
    () =>
      grupo.length
        ? grupo.map((g) => ({ clave: nuevoId(), material_id: g.material_id, cantidad: String(Math.round(g.cantidad_plan * 100) / 100) }))
        : [{ clave: nuevoId(), material_id: '', cantidad: '' }],
    [grupo]
  )
  const lineas = editadas ?? propuestas

  // 163: se descuenta de la bodega de la estación lo que salió de ahí (por defecto sí); el registro histórico no mueve inventario
  // 166: cada producto se descuenta de la bodega de SU estación
  const usaLinea = (l: LineaEditable) => Boolean(l.material_id) && num(l.cantidad || '0') > 0 && deBodega(l.material_id) && Boolean(estacionDeLinea(l.material_id))
  const saldoLinea = (materialId: string) => saldoDe(estacionDeLinea(materialId)).get(materialId) ?? 0
  const saldos = new Map(lineas.filter((l) => l.material_id && deBodega(l.material_id) && estacionDeLinea(l.material_id)).map((l) => [l.material_id, saldoLinea(l.material_id)]))
  const faltante = esHistorico ? [] : lineas.filter((l) => usaLinea(l) && num(l.cantidad) > saldoLinea(l.material_id))
  // sql/238: en una estación marcada «sin negativos» no hay casilla: se bloquea (o, con «Autorizar saldo», se elige la causa)
  const estacionPorId = (id: string) => estacionesZona.find((e) => e.id === id)
  const sinNegLinea = (l: LineaEditable) => Boolean(estacionPorId(estacionDeLinea(l.material_id))?.sin_negativos)
  const faltanteBloq = faltante.filter(sinNegLinea)
  const faltanteLibre = faltante.filter((l) => !sinNegLinea(l))
  const firmaFaltante = faltanteLibre.map((l) => `${l.material_id}:${l.cantidad.trim()}`).join('|')
  const aceptaNegativo = faltanteLibre.length > 0 && aceptada === firmaFaltante
  const puedeAutorizar = faltanteBloq.every((l) => Boolean(estacionPorId(estacionDeLinea(l.material_id))?.autorizar_saldo))
  const [causaNeg, setCausaNeg] = useState('')
  const bloqueoNeg = faltanteBloq.length > 0 && !(puedeAutorizar && causaNeg)
  const hayMarcada = estacionesZona.some((e) => e.sin_negativos)
  const nombre = nombreDe

  const avisoArea = areaLote !== null && Number.isFinite(areaNum) && areaNum > areaLote + 0.0001
  const avisoLibre =
    faltanteLibre.length > 0 ? (
      <label className="flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-900 ring-1 ring-inset ring-red-100" role="alert" data-alerta-sin-inventario>
        <input type="checkbox" checked={aceptaNegativo} onChange={(e) => setAceptada(e.target.checked ? firmaFaltante : null)} className="h-6 w-6 shrink-0" data-acepta-negativo />
        <span className="min-w-0 flex-1 break-words leading-snug" title={faltante.map((l) => `${nombre(l.material_id)}: hay ${cantidad(saldoLinea(l.material_id))} en ${nombreEstacion(estacionDeLinea(l.material_id))}, aplicas ${l.cantidad}`).join(' · ')}>
          <strong>Sin inventario</strong> en {faltanteLibre.length === 1 ? '1 producto' : `${faltanteLibre.length} productos`} (mira «En bodega» en cada fila).{' '}
          <span className="font-semibold">Marca para confirmar que sí se aplicó.</span>
        </span>
      </label>
    ) : null
  const avisoBloqueo =
    faltanteBloq.length > 0 ? (
      <div className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-950 ring-1 ring-inset ring-red-300" role="alert" data-alerta-sin-negativos>
        <p className="font-bold">{faltanteBloq.map((l) => `${nombre(l.material_id)}: hay ${cantidad(saldoLinea(l.material_id))}, pones ${l.cantidad}`).join(' · ')}</p>
        <p className="mt-0.5 leading-snug">Esa estación no acepta saldos negativos.{puedeAutorizar ? ' Elige la causa para autorizarlo:' : ' Corrige la cantidad.'}</p>
        {puedeAutorizar && (
          <div className="mt-1.5 flex flex-wrap gap-1.5" data-causas-negativo>
            {['Entrega sin registrar', 'Error en saldo inicial o conteo', 'Dosis mayor a la planificada', 'Otra causa'].map((c) => (
              <button key={c} type="button" aria-pressed={causaNeg === c} onClick={() => setCausaNeg(causaNeg === c ? '' : c)}
                className={`min-h-11 rounded-xl border-2 px-3 text-sm font-bold ${causaNeg === c ? 'border-red-700 bg-red-700 text-white' : 'border-red-300 bg-white text-red-900'}`}>
                {causaNeg === c ? '✓ ' : ''}{c}
              </button>
            ))}
          </div>
        )}
      </div>
    ) : null
  const avisoPie = avisoBloqueo || avisoLibre ? <>{avisoBloqueo}{avisoLibre}</> : null

  return (
    <ProveedorCorreccion valor={corregir?.contexto ?? null}>
      <MarcoRegistro
        titulo="Aplicar por lote"
        estacion={marco}
        yo={yo}
        registrar={registrar}
        onCerrar={onCerrar}
        onGuardado={onGuardado}
        borrador={borrador}
        rapido
        avisoPie={avisoPie}
        permisoHistorico={esHistorico}
        construir={({ ubicacion, enNombreDe }) => {
          const fh = deEntradaLocal(fechaHora)
          if (!fh) return 'Indica la fecha y hora de la aplicación.'
          if (Date.parse(fh) > Date.now() + 5 * 60_000) return 'La aplicación no puede ser en el futuro.'
          if (esHistorico && dia >= hoyIso()) return 'El registro histórico es solo de días pasados: elige un día anterior a hoy.'
          const r = leerLineas(lineas.map((l) => ({ ...l, cantidad: l.cantidad })))
          // Sin productos o con error de formato: el mismo texto que da la base
          if ('error' in r) return r.error.startsWith('Agrega') ? 'Indica al menos un producto.' : r.error
          // El objetivo es opcional (sql/176): el jefe de zona o quien tenga permiso lo agrega después
          if (ciclos.length > 0 && !ciclo) return 'Elige el ciclo.'
          if (categorias.length > 1 && !categoriaEfectiva) return 'Elige el tipo de plan.'
          if (esHistorico && !historico) return 'No tienes el permiso de registro histórico.'
          const sinEstacion = esHistorico ? [] : r.lineas.filter((l) => deBodega(l.material_id) && !estacionDeLinea(l.material_id))
          if (sinEstacion.length) return `Elige de qué estación salió: ${[...new Set(sinEstacion.map((l) => nombre(l.material_id)))].join(', ')} (o «No, llegó directo»).`
          if (bloqueoNeg) return puedeAutorizar ? 'Elige la causa para autorizar el saldo negativo.' : 'No alcanza en bodega y esa estación no acepta negativos: corrige la cantidad.'
          if (faltanteLibre.length && !aceptaNegativo) {
            return 'No hay inventario suficiente para algún producto. Marca la casilla roja de abajo (sobre el botón Guardar) para confirmar que de verdad se aplicó, o corrige la cantidad.'
          }
          // La base vuelve a validar; aquí se evita mandar algo que no es del catálogo
          const canonico = loteCanonico(catalogoLotes, lote)
          if (!canonico) return 'Elige el lote de la lista (solo salen los lotes de tu zona).'
          const temporadaPlan = grupo[0]?.temporada ?? planEstacion.find((p) => normLote(p.lote) === normLote(canonico))?.temporada ?? null
          const a = armarAplicacionLote({
            // 166: por zona (sin estación del registro); el histórico va con la estación de su permiso
            estacionId: esHistorico ? historico?.estacion_id ?? null : null,
            zonaId: zona.id,
            lote: canonico,
            categoriaClave: categoriaEfectiva || null,
            temporada: temporadaActiva ?? temporadaDeLote(catalogoLotes, canonico, temporadaPlan) ?? '',
            ciclo: ciclo || grupo[0]?.ciclo || null,
            turnoAglId: grupo[0]?.turno_agl_id ?? null,
            areaMz: areaNum,
            areaLote,
            comentario,
            sinInventario: faltante.length > 0,
            causaNegativo: faltanteBloq.length > 0 && causaNeg ? causaNeg : undefined,
            lineas: r.lineas.map((l) => ({
              ...l,
              de_bodega: !esHistorico && deBodega(l.material_id),
              estacion_id: !esHistorico && deBodega(l.material_id) ? estacionDeLinea(l.material_id) || null : null,
              objetivos: objetivosParaEnviar(objetivosDe(l.material_id), todosObjetivos),
            })),
            fechaHora: fh,
          })
          if ('error' in a) return a.error === 'Indica el área cubierta' ? 'Indica el área cubierta.' : a.error === ERR_SIN_ESTACION ? 'Elige de qué estación salió cada producto.' : a.error
          return [
            crearOperacion('aplicacion_lote', esHistorico ? { ...a.datos, historica: true } : a.datos, {
              ubicacion,
              enNombreDe,
              resumen: `${esHistorico ? 'Inyección HISTÓRICA' : 'Inyección'} por lote · ${lote} · ${r.lineas.length} producto(s)${sinPlan ? ' · sin plan' : ''}`,
            }),
          ]
        }}
      >
        {ficha && tecnico(ficha) && <FichaProducto producto={tecnico(ficha)!} onCerrar={() => setFicha(null)} />}

        <SeccionForm numero={1} titulo="Lote y plan" detalle={`${zona.nombre}${temporadaActiva ? ` · ${temporadaActiva}` : ''}`} dato="paso-lote">
        <div data-selector-lote>
          <SelectorBuscable
            valor={lote}
            opciones={opcionesLote}
            onCambiar={(v) => {
              setLote(v)
              setEditadas(null)
              setArea(null)
            }}
            placeholder="Elegir lote…"
            etiquetaBusqueda="Buscar lote"
            permitirVacio={false}
          />
        </div>
        {catalogoLotes.length === 0 && (
          <p className="-mt-2 text-xs font-semibold text-amber-700" data-sin-catalogo-lotes>
            No hay lotes de esta zona en el teléfono todavía. Conéctate y actualiza para poder elegir el lote.
          </p>
        )}
        {lote && ciclos.length > 0 && (
          <div className="flex flex-col gap-1.5" data-selector-ciclo>
            <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Ciclo</p>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Ciclo">
              {ciclos.map((c) => {
                const marcado = ciclo === c
                return (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={marcado}
                    data-ciclo={c}
                    onClick={() => {
                      setCiclo(c)
                      setEditadas(null)
                      setArea(null)
                    }}
                    className={`min-h-11 rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-inset transition-colors ${
                      marcado ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300'
                    }`}
                  >
                    {marcado ? '✓ ' : ''}
                    {c}
                  </button>
                )
              })}
            </div>
          </div>
        )}
        {sinPlan && (
          <p className="-mt-2 text-xs font-semibold text-amber-700" data-sin-plan>
            Sin plan: se puede registrar igual, pero queda marcado «sin plan».
          </p>
        )}
        {grupo[0] && (
          <p className="-mt-2 text-xs text-slate-600" data-plan-lote>
            Plan: DDT <strong>{grupo[0].ddt ?? '—'}</strong>
            {grupo[0].fecha_plan ? ` · ${grupo[0].fecha_estimada ? '≈ ' : ''}${grupo[0].fecha_plan}` : ''}
            {areaLote !== null ? ` · lote ${cantidad(areaLote)} mz` : ''}
          </p>
        )}

        {categorias.length > 1 && <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Tipo de plan</p>}
        {categorias.length > 1 && (
          <div className="flex flex-wrap gap-2" data-selector-categoria role="group" aria-label="Tipo de plan">
            {categorias.map((c) => {
              const marcado = categoriaEfectiva === c.clave
              return (
                <button
                  key={c.clave}
                  type="button"
                  aria-pressed={marcado}
                  data-categoria={c.clave}
                  onClick={() => {
                    setCategoria(marcado ? '' : c.clave)
                    setEditadas(null)
                  }}
                  className={`min-h-11 rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-inset transition-colors ${
                    marcado ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300'
                  }`}
                >
                  {marcado ? '✓ ' : ''}
                  {etiquetaCategoria(categorias, c.clave)}
                </button>
              )
            })}
          </div>
        )}
        </SeccionForm>

        <SeccionForm numero={2} titulo="Cuándo y cuánto" dato="paso-cuando">
        {historico && (
          <label className="flex items-start gap-2 rounded-xl bg-sky-50 p-3 text-xs leading-snug text-slate-700 ring-1 ring-inset ring-sky-200" data-registro-historico-iny>
            <input
              type="checkbox"
              className="mt-0.5 h-6 w-6 shrink-0"
              checked={esHistorico}
              onChange={(e) => {
                setEsHistorico(e.target.checked)
                if (e.target.checked && fechaHora.slice(0, 10) >= hoyIso()) setFechaHora(`${ayerIso()}T${fechaHora.split('T')[1] ?? '08:00'}`)
              }}
              data-casilla-historico
            />
            <span className="min-w-0 flex-1">
              <strong>Registro histórico</strong> (lo que ya se aplicó antes de usar el sistema): día pasado y NO descuenta el inventario de la
              estación. Permiso hasta el {historico.hasta}
              {historico.dias_restantes <= 0 ? ' (vence hoy)' : ` · te quedan ${historico.dias_restantes} día(s)`}.
            </span>
          </label>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Entrada
            type="datetime-local"
            aria-label="Fecha y hora de la aplicación"
            value={fechaHora}
            onChange={(e) => {
              setFechaHora(e.target.value)
              if (area === null) setEditadas(null)
            }}
            className="w-56 max-w-full"
            data-fecha-hora
          />
          {[['Hoy', hoyIso()], ['Ayer', ayerIso()]].map(([txt, v]) => (
            <button
              key={txt}
              type="button"
              onClick={() => setFechaHora(`${v}T${fechaHora.split('T')[1] ?? '08:00'}`)}
              className={`min-h-11 rounded-full px-3.5 text-sm font-semibold ring-1 ring-inset ${fechaHora.startsWith(v) ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-600 ring-slate-200'}`}
            >
              {txt}
            </button>
          ))}
        </div>

        <Campo etiqueta="Área cubierta (mz)" requerido>
          <div className="flex flex-wrap items-center gap-2">
            <input
              inputMode="decimal"
              value={areaTexto}
              onChange={(e) => setArea(e.target.value.replace(/[^\d.,]/g, ''))}
              placeholder="0"
              aria-label="Área cubierta en manzanas (si cubres solo una parte del lote, escribe esa área)"
              data-area-cubierta
              className="w-28 rounded-lg border border-slate-200 bg-white px-3 py-2 text-right text-base font-semibold tabular-nums focus:border-brand-600 focus:outline-none"
            />
            {propuesta !== null && area !== null && (
              <button type="button" onClick={() => setArea(null)} className="min-h-11 rounded-lg px-2 text-xs font-semibold text-brand-700 hover:bg-brand-50" data-area-propuesta>
                Usar el área del lote ({cantidad(propuesta)})
              </button>
            )}
            {avisoArea && (
              <span className="text-xs font-semibold text-amber-700" data-aviso-area>
                Es mayor que el lote ({cantidad(areaLote!)} mz): la base puede rechazarla.
              </span>
            )}
          </div>
        </Campo>
        </SeccionForm>

        <SeccionForm numero={3} titulo="Productos" dato="paso-productos">
        <div className="flex flex-col gap-2" data-productos-aplicacion>
          {productos.length === 0 && <Alerta tono="ambar">No hay productos publicados desde AGL todavía.</Alerta>}
          <EditorLineas
            materiales={productos}
            lineas={lineas}
            onCambiar={setEditadas}
            saldos={saldos}
            marcarExceso={hayMarcada}
            plan={grupo.length ? plan : undefined}
            etiquetaCantidad="Aplicado"
            pie={(l) => {
              if (!l.material_id) return null
              const t = tecnico(l.material_id)
              const dosis = l.cantidad.trim() ? dosisPorMz(num(l.cantidad), areaNum) : null
              const propios = objetivosDe(l.material_id)
              const otrosSinObjetivo = lineas.filter((x) => x.material_id && x.material_id !== l.material_id && objetivosDe(x.material_id).length === 0).length
              const delPlan = datosPlan.get(l.material_id)
              const controla = delPlan?.controla ?? t?.plagas_controla ?? null
              return (
                <>
                  <div className="mt-2" data-objetivo-producto={l.material_id}>
                    <p className="mb-1 text-xs font-semibold text-slate-700">Objetivo <span className="font-normal text-slate-500">(opcional: si no lo sabes, déjalo; un jefe lo agrega después)</span></p>
                    <SelectorObjetivos
                      compacto
                      titulo={`Objetivo (opcional) de ${nombre(l.material_id)}`}
                      catalogo={catalogoObjetivos}
                      locales={objetivosNuevos}
                      seleccion={propios}
                      onCambiar={(ids) => setObjProducto((x) => ({ ...x, [l.material_id]: ids }))}
                      onAgregado={(o) => setObjetivosNuevos((x) => (x.some((y) => y.id === o.id) || catalogoObjetivos.some((y) => y.id === o.id) ? x : [...x, o]))}
                    />
                    {propios.length > 0 && otrosSinObjetivo > 0 && (
                      <button
                        type="button"
                        onClick={() => setObjProducto((x) => Object.fromEntries([...Object.entries(x), ...lineas.filter((y) => y.material_id && objetivosDe(y.material_id).length === 0).map((y) => [y.material_id, propios])]))}
                        className="min-h-11 text-xs font-semibold text-brand-700 underline"
                        data-objetivo-igual-en-todos
                      >
                        Usar este objetivo en los otros {otrosSinObjetivo} producto(s)
                      </button>
                    )}
                  </div>
                  {!esHistorico && (
                    <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label={`¿${nombre(l.material_id)} salió de la bodega de la estación?`} data-origen-producto={l.material_id}>
                      <span className="text-xs font-semibold text-slate-700">¿Salió de una estación?</span>
                      {[false, true].map((si) => (
                        <button
                          key={String(si)}
                          type="button"
                          aria-pressed={deBodega(l.material_id) === si}
                          onClick={() => setDeEstacion((x) => (si ? (x.includes(l.material_id) ? x : [...x, l.material_id]) : x.filter((y) => y !== l.material_id)))}
                          className={`min-h-11 rounded-full px-4 py-1.5 text-sm font-semibold ring-1 ring-inset ${deBodega(l.material_id) === si ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300'}`}
                          data-de-bodega={si ? 'si' : 'no'}
                        >
                          {si ? 'Sí, de una estación' : 'No, llegó directo'}
                        </button>
                      ))}
                    </div>
                  )}
                  {!esHistorico && deBodega(l.material_id) && (
                    <div className="mt-2 flex flex-wrap items-center gap-2" role="group" aria-label={`¿De qué estación salió ${nombre(l.material_id)}?`} data-estacion-producto={l.material_id}>
                      {estacionesZona.length === 0 ? (
                        <span className="text-xs font-semibold text-amber-700" data-zona-sin-estaciones>
                          Esta zona no tiene estaciones en el teléfono: marca «No, llegó directo» o actualiza con señal.
                        </span>
                      ) : (
                        <>
                          <span className="text-xs font-semibold text-slate-700">Estación:</span>
                          {estacionesZona.map((e) => {
                            const marcada = estacionDeLinea(l.material_id) === e.id
                            const hay = saldoDe(e.id).get(l.material_id) ?? 0
                            return (
                              <button
                                key={e.id}
                                type="button"
                                aria-pressed={marcada}
                                onClick={() => setEstacionDe((x) => ({ ...x, [l.material_id]: e.id }))}
                                className={`min-h-11 rounded-full px-3.5 py-1.5 text-sm font-semibold ring-1 ring-inset ${marcada ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300'}`}
                                data-estacion-linea={e.nombre}
                              >
                                {marcada ? '✓ ' : ''}
                                {e.nombre}
                                <span className={`ml-1 text-xs font-normal tabular-nums ${marcada ? 'text-white' : 'text-slate-500'}`}>{cantidad(hay)}</span>
                              </button>
                            )
                          })}
                        </>
                      )}
                    </div>
                  )}
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-600">
                    {dosis !== null && (
                      <span data-dosis-mz>
                        Dosis: <strong>{cantidad(dosis)}</strong> {t?.unidad ?? ''}/mz
                      </span>
                    )}
                    <span data-ingrediente-activo>
                      I.A.: <strong>{textoDato(t?.ingrediente_activo)}</strong>
                    </span>
                    {grupo.length > 0 && !plan.has(l.material_id) && <span className="font-semibold text-amber-700">fuera del plan</span>}
                    <button type="button" onClick={() => setFicha(l.material_id)} className="min-h-11 rounded-lg px-1 font-semibold text-brand-700 underline" data-abrir-ficha>
                      Ver ficha
                    </button>
                  </div>
                  {(controla || delPlan?.observaciones) && (
                    <p className="text-xs text-slate-500" data-plan-controla>
                      {controla ? `Controla: ${controla}` : ''}
                      {controla && delPlan?.observaciones ? ' · ' : ''}
                      {delPlan?.observaciones ? `Plan: ${delPlan.observaciones}` : ''}
                    </p>
                  )}
                </>
              )
            }}
          />
        </div>
        </SeccionForm>

        {verObservaciones ? (
          <AreaTexto value={comentario} onChange={(e) => setComentario(e.target.value)} rows={2} placeholder="Observaciones (opcional)" aria-label="Observaciones" data-comentario />
        ) : (
          <button type="button" onClick={() => setVerObservaciones(true)} className="min-h-11 w-fit rounded-lg px-1 text-sm font-semibold text-brand-700" data-agregar-observacion>
            ＋ Agregar observaciones
          </button>
        )}
      </MarcoRegistro>
    </ProveedorCorreccion>
  )
}
