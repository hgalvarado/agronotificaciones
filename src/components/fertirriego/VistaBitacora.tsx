'use client'

/**
 * Bitácora (kardex) de la estación: cada movimiento con su entrada, salida y saldo, agrupado por día (lo más
 * reciente arriba; lo hecho junto en un mismo registro, p. ej. los productos de una recepción, va en un bloque con sangría), con el nombre de quien lo hizo. Lo pendiente de enviar sale marcado. Tocar una fila abre el
 * DETALLE del registro (y desde ahí, anular / devolver).
 *
 * Piloto 2 (puntos 3 y 4): filtros por turno, producto, tipo, fecha (un día o rango) y cantidad (exacta o entre), en
 * una barra que se abre y cierra; los movimientos de envases (también los de «solo envases») salen en la lista.
 */

import { VentanaFiltros } from '@/components/ui/VentanaFiltros'
import { BotonFiltros } from '@/components/ui/BotonFiltros'
import { useEffect, useMemo, useRef, useState } from 'react'
import { FinHistorial, useCargaAlFinal, type HistorialPorPartes } from '@/components/campo/FinHistorial'
import { Insignia } from '@/components/ui/Primitivos'
import { SelectorMultiple } from '@/components/ui/SelectorMultiple'
import { hoyIso, sumarDias } from '@/lib/fechas/zona'
import { NOMBRE_MOVIMIENTO, cantidad, kardex } from '@/lib/fertirriego/calculos'
import {
  SIN_FILTROS,
  filasDeKardex,
  filasEnvases,
  filasHistoricas,
  filtrarBitacora,
  filtrosActivos,
  nombrePersona,
  ordenarRecientes,
  type FiltrosBitacora,
  type TipoFila,
} from '@/lib/fertirriego/bitacora'
import { lineaRetiro, rotuloDevolucion, vistaDevolucion } from '@/lib/fertirriego/devolucionBodega'
import { idsCorregidos } from '@/lib/fertirriego/corregir'
import { ordenarPorClase } from '@/lib/fertirriego/productos'
import type { EstadoCampo, Operacion } from '@/lib/fertirriego/tipos'
import { detalleAplicacion, indiceDeCumplimiento } from '@/lib/inyeccion/detalleBitacora'
import type { EstadoInyeccion } from '@/lib/inyeccion/estado'
import { InsigniaMovimiento } from './InsigniaMovimiento'
import { Segmentos } from '@/components/campo/kit'
import { esFilaAnulada, sinParejasAnuladas } from '@/lib/fertirriego/anulados'
import { EncabezadoDia } from '@/components/campo/EncabezadoDia'
import { cumplimientoPorAplicacion } from '@/lib/fertirriego/cumplimiento'
import { CumplimientoAplicacion } from './CumplimientoAplicacion'
import { usePintadoPorTramos } from '@/components/campo/usePintadoPorTramos'
import { recortarDias, topeParaDestino } from '@/lib/campo/porTramos'

const RELOJ = new Intl.DateTimeFormat('es-HN', { timeZone: 'America/Tegucigalpa', hour: '2-digit', minute: '2-digit' })
const DIA = new Intl.DateTimeFormat('es-HN', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })

const NOMBRE_TIPO: Record<TipoFila, string> = { ...NOMBRE_MOVIMIENTO, ENVASE: 'Envases', HISTORICO: 'Aplicación histórica' }
const NOMBRE_MOTIVO_ENVASE: Record<string, string> = {
  RECEPCION: 'Envases recibidos',
  ENTREGA: 'Envases entregados',
  CONTEO: 'Envases · ajuste por conteo',
  ANULACION: 'Envases · anulación',
}

/** Origen de la fila: Inyección = movimientos cuyo documento es una aplicación por lote; Fertirriego = todo lo demás. */
type Origen = 'todo' | 'fert' | 'iny'
const esInyeccion = (x: { documento_tipo: string }) => x.documento_tipo === 'aplicacion_lote'
const fechaCorta = (iso: string | null) => (iso ? new Date(`${iso}T12:00:00Z`).toLocaleDateString('es-HN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) : 'sin fecha')

/** Bloques que se pintan de una vez; el resto, conforme se baja. */
const TRAMO = 40

const claseEntrada = 'h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm focus:border-brand-600 focus:outline-none'

export function VistaBitacora({
  estado,
  cola,
  estacionId,
  productos,
  onProductos,
  onAbrir,
  inyeccion = null,
  historial,
  destinos = [],
}: {
  /** Lo último de Inyección que bajó este teléfono (solo lectura): da el detalle de los movimientos de Inyección. */
  inyeccion?: EstadoInyeccion | null
  estado: EstadoCampo
  cola: Operacion[]
  estacionId: string
  /** Productos filtrados (desde «En bodega» llega uno). */
  productos: string[]
  onProductos: (ids: string[]) => void
  onAbrir: (documentoTipo: string, documentoId: string) => void
  /** 232: el libro baja por partes (14 días siempre); esto pide los tramos anteriores al elegir fechas viejas o «Todo». */
  historial?: HistorialPorPartes
  /** Registro o día de un enlace de alerta: se pinta hasta él aunque quede lejos. */
  destinos?: (string | undefined)[]
}) {
  // Por defecto el último mes de TODOS los productos (la bitácora es general: no se limita a un turno ni a un producto)
  const [filtros, setFiltros] = useState<Omit<FiltrosBitacora, 'productos'>>({ ...SIN_FILTROS, desde: sumarDias(hoyIso(), -30), hasta: hoyIso() })
  const [hoja, setHoja] = useState<'libro' | 'resumen'>('libro')
  // 232: una fecha de filtro más vieja que lo bajado pide lo que falta (una vez por fecha; si falla espera al botón «Reintentar»)
  const cubierto = estado.cubierto_desde
  const hayMas = estado.hay_mas ?? true
  const cargarHistorial = historial?.cargar
  const pideFecha = historial && filtros.desde && cubierto && filtros.desde < cubierto && hayMas ? filtros.desde : null
  const yaPedida = useRef<string | null>(null)
  useEffect(() => {
    if (!pideFecha || !cargarHistorial || historial?.cargando || historial?.error) return
    if (yaPedida.current === `${pideFecha}|${cubierto}`) return // ya se pidió y no avanzó (no hay nada más viejo): no se insiste
    yaPedida.current = `${pideFecha}|${cubierto}`
    void cargarHistorial(pideFecha)
    // bucle-ok: una sola petición por fecha elegida y límite de lo bajado; no corre otra vez si no avanzó
  }, [pideFecha, cubierto, cargarHistorial, historial?.cargando, historial?.error])
  const verTodo = !filtros.desde
  const alFinal = useCargaAlFinal(Boolean(historial) && verTodo && hayMas, historial?.cargando ?? false, historial?.error ?? null, () => void cargarHistorial?.())
  const [abiertos, setAbiertos] = useState(false)
  const [modoFecha, setModoFecha] = useState<'dia' | 'rango'>('dia')
  const [modoCantidad, setModoCantidad] = useState<'exacta' | 'entre'>('entre')
  // Bloques contraídos (varios productos hechos en un mismo registro): por defecto todos expandidos
  const [cerrados, setCerrados] = useState<Set<string>>(new Set())
  // Lo anulado o corregido va oculto: se ve con su casilla
  const [verAnulados, setVerAnulados] = useState(false)
  const completas = useMemo(
    () =>
      ordenarRecientes([
        ...filasDeKardex(estado, kardex(estado, cola, estacionId)),
        ...filasEnvases(estado, cola, estacionId),
        ...filasHistoricas(estado, cola, estacionId),
      ]),
    [estado, cola, estacionId]
  )
  const nAnulados = useMemo(
    () => new Set(completas.filter(esFilaAnulada).filter((x) => x.tipo !== 'ANULACION').map((x) => x.documento_id ?? x.clave)).size,
    [completas]
  )
  const todos = useMemo(() => {
    if (verAnulados) return completas
    const limpio = { ...estado, movimientos: sinParejasAnuladas(estado.movimientos) }
    return ordenarRecientes([
      ...filasDeKardex(limpio, kardex(limpio, cola, estacionId)),
      ...filasEnvases(estado, cola, estacionId),
      ...filasHistoricas(estado, cola, estacionId),
    ]).filter((x) => !esFilaAnulada(x))
  }, [verAnulados, completas, estado, cola, estacionId])
  // sql/170: registros corregidos por alguien que no es el administrador (lo del administrador no deja huella aquí)
  const corregidos = useMemo(() => idsCorregidos(estado), [estado])
  const [origen, setOrigen] = useState<Origen>('todo')
  const f: FiltrosBitacora = { ...filtros, productos }
  const filas = useMemo(
    () => filtrarBitacora(origen === 'todo' ? todos : todos.filter((x) => (origen === 'iny' ? esInyeccion(x) : !esInyeccion(x))), { ...filtros, productos }),
    [todos, origen, filtros, productos]
  )
  const hoy = hoyIso()
  // Cumplimiento contra el plan de cada aplicación (con lo que el teléfono ya tiene: plan, turnos, aplicaciones y cola)
  const cumplimientos = useMemo(() => cumplimientoPorAplicacion(estado, cola, estacionId), [estado, cola, estacionId])
  const indiceIny = useMemo(() => indiceDeCumplimiento(inyeccion, estacionId, hoy), [inyeccion, estacionId, hoy])
  const hayIny = useMemo(() => todos.some(esInyeccion), [todos])
  const cuentaDe = (o: Origen) => (o === 'todo' ? todos.length : todos.filter((x) => (o === 'iny' ? esInyeccion(x) : !esInyeccion(x))).length)
  const detalleIny = (x: { documento_id: string | null; material_id: string | null }) =>
    x.documento_id ? detalleAplicacion(inyeccion, indiceIny, cola, x.documento_id, x.material_id, estacionId) : null
  const activos = filtrosActivos(f)

  // Devolución a bodega: el destino CONCRETO y quién retiró (nunca «suministros / bodega / taller» juntos)
  const devDe = (x: { tipo: string; documento_id: string | null }) =>
    x.tipo === 'DEVOLUCION_BODEGA' && x.documento_id ? vistaDevolucion(estado, cola, x.documento_id, (id) => nombrePersona(estado, id)) : null
  const material = (id: string | null) => (id ? estado.materiales.find((m) => m.id === id) : undefined)
  const envase = (id: string | null) => (id ? (estado.envases_tipos ?? []).find((e) => e.id === id)?.nombre : undefined) ?? 'Envase'
  const turno = (id: string) => estado.turnos.find((t) => t.id === id)?.turno
  /** Chip y comparativo con el plan, debajo de la aplicación (una vez por registro; no sale en lo anulado). */
  const tiraCumplimiento = (x: { tipo: string; documento_id: string; anulado: boolean }) => {
    if ((x.tipo !== 'APLICACION' && x.tipo !== 'HISTORICO') || x.anulado) return null
    const c = cumplimientos.get(x.documento_id)
    return c ? (
      <CumplimientoAplicacion c={c} producto={(id) => material(id)?.descripcion ?? material(id)?.codigo ?? 'Producto'} unidad={(id) => material(id)?.unidad ?? ''} />
    ) : null
  }
  const turnosEstacion = estado.turnos.filter((t) => t.estacion_id === estacionId).sort((a, b) => a.turno.localeCompare(b.turno, 'es', { numeric: true }))
  const usados = useMemo(() => new Set(todos.map((x) => x.material_id).filter(Boolean) as string[]), [todos])
  const tiposUsados = useMemo(() => [...new Set(todos.map((x) => x.tipo))], [todos])

  // Por día y, dentro del día, los movimientos del MISMO registro y tipo (p. ej. los productos de una misma recepción) juntos
  // en un bloque. La lista queda en el mismo orden (lo más reciente arriba); el bloque ocupa el lugar de su primer movimiento.
  const dias = useMemo(() => {
    const porDia = new Map<string, Map<string, { clave: string; filas: typeof filas }>>()
    for (const x of filas) {
      let delDia = porDia.get(x.dia)
      if (!delDia) porDia.set(x.dia, (delDia = new Map()))
      const k = x.documento_id ? `${x.documento_id}|${x.tipo}` : x.clave
      const bloque = delDia.get(k)
      if (bloque) bloque.filas.push(x)
      else delDia.set(k, { clave: k, filas: [x] })
    }
    return [...porDia.entries()].map(([dia, bloques]) => ({ dia, bloques: [...bloques.values()] }))
  }, [filas])
  const clavesBloques = dias.flatMap(({ dia, bloques }) => bloques.filter((b) => b.filas.length > 1).map((b) => `${dia}|${b.clave}`))
  const hayBloques = clavesBloques.length > 0
  // Pintar por tramos: al cambiar lo que se ve vuelve al principio; una sincronización no
  const claveVista = JSON.stringify([estacionId, origen, verAnulados, hoja, filtros, productos])
  const { tope, mas: verMas, centinela: finPintado } = usePintadoPorTramos(claveVista, TRAMO, topeParaDestino(dias, destinos, TRAMO))
  const { visibles, quedan } = recortarDias(dias, tope)
  const alternarBloque = (clave: string) =>
    setCerrados((c) => {
      const n = new Set(c)
      if (n.has(clave)) n.delete(clave)
      else n.add(clave)
      return n
    })

  const poner = (cambios: Partial<Omit<FiltrosBitacora, 'productos'>>) => setFiltros((x) => ({ ...x, ...cambios }))

  // ---- Periodo rápido (chips grandes); las fechas del panel de filtros siguen sirviendo para un rango propio ----
  const PERIODOS: [string, string, string, string][] = [
    ['hoy', 'Hoy', hoy, hoy],
    ['7', '7 días', sumarDias(hoy, -7), hoy],
    ['30', 'Mes', sumarDias(hoy, -30), hoy],
    ['todo', 'Todo', '', ''],
  ]
  const periodoActivo = PERIODOS.find(([, , d, h]) => d === filtros.desde && h === filtros.hasta)?.[0] ?? 'otro'

  // ---- Detalle completo de cada asiento: tipo, quién, cuánto, de dónde, a dónde, para qué día, dentro o fuera del plan ----
  const nombreTurno = (id: string | null | undefined) => {
    const t = id ? estado.turnos.find((x) => x.id === id) : null
    return t ? `${t.turno}${t.ciclo ? ` · ${t.ciclo}` : ''}` : null
  }
  function detalleDe(x: (typeof filas)[number]): { k: string; v: string; tono?: 'rojo' | 'ambar' | 'verde' }[] {
    const out: { k: string; v: string; tono?: 'rojo' | 'ambar' | 'verde' }[] = []
    const quien = nombrePersona(estado, x.registrado_por)
    out.push({ k: 'Quién', v: quien ?? 'Persona sin nombre en este teléfono' })
    const dev = devDe(x)
    if (x.tipo === 'RECEPCION') {
      const r = (estado.recepciones ?? []).find((y) => y.id === x.documento_id)
      out.push({ k: 'De dónde', v: [r?.chofer, r?.vehiculo, r?.lugar].filter(Boolean).join(' · ') || 'Entrega de proveedor' })
      out.push({ k: 'A dónde', v: 'Bodega de la estación' })
      const paraT = x.turnos.map((t) => nombreTurno(t)).filter(Boolean).join(', ')
      if (paraT) out.push({ k: 'Para', v: paraT })
      if (r?.documento) out.push({ k: 'Documento', v: r.documento })
    } else if (x.tipo === 'APLICACION' || x.tipo === 'HISTORICO') {
      const ap = estado.aplicaciones.find((y) => y.id === x.documento_id)
      out.push({ k: 'De dónde', v: 'Bodega de la estación' })
      out.push({ k: 'A dónde', v: nombreTurno(x.turnos[0]) ?? 'Turno' })
      if (ap) {
        out.push({ k: 'Aplicado el', v: fechaCorta(String(ap.fecha).slice(0, 10)) })
        const aplico = [nombrePersona(estado, ap.ejecutor_id), nombrePersona(estado, ap.ejecutor2_id)].filter(Boolean).join(' y ')
        if (aplico && aplico !== quien) out.push({ k: 'Aplicó', v: aplico })
        if (ap.extra) out.push({ k: 'Plan', v: 'Fuera del plan (extra)', tono: 'ambar' })
        else if (ap.fecha_plan) out.push({ k: 'Plan', v: `DDT ${ap.ddt_plan ?? '—'} · ${fechaCorta(String(ap.fecha_plan).slice(0, 10))}` })
      }
    } else if (dev) {
      out.push({ k: 'De dónde', v: 'Bodega de la estación' })
      out.push({ k: 'A dónde', v: rotuloDevolucion(dev.destino) })
      out.push({ k: 'Retiró', v: lineaRetiro(dev) })
    } else if (x.tipo === 'TRASLADO_SALIDA' || x.tipo === 'TRASLADO_ENTRADA' || x.tipo === 'TRASLADO_DEVUELTO') {
      const t = (estado.traslados ?? []).find((y) => y.id === x.documento_id)
      if (t) {
        out.push({ k: 'De dónde', v: t.origen })
        out.push({ k: 'A dónde', v: t.destino })
        out.push({ k: 'Motivo', v: t.motivo })
      }
    } else if (x.tipo === 'AJUSTE_CONTEO') {
      out.push({ k: 'Por qué', v: 'Conteo físico de la bodega' })
    } else if (x.tipo === 'DIFERENCIA_RELEVO') {
      out.push({ k: 'Por qué', v: 'Diferencia al recibir la estación' })
    } else if (x.tipo === 'SALDO_INICIAL') {
      out.push({ k: 'Por qué', v: 'Saldo con el que arrancó el sistema' })
    } else if (x.tipo === 'ENVASE') {
      out.push({ k: 'Por qué', v: NOMBRE_MOTIVO_ENVASE[x.motivo ?? ''] ?? 'Envases' })
    }
    if (esInyeccion(x)) {
      const dI = detalleIny(x)
      if (dI) {
        out.push({ k: 'De dónde', v: 'Bodega de la estación' })
        out.push({ k: 'A dónde', v: `${dI.loteRotulo}${dI.area_mz ? ` · ${cantidad(dI.area_mz)} mz` : ''}` })
        out.push({ k: 'Aplicado el', v: fechaCorta(dI.fecha) })
        const l = dI.linea
        if (l) {
          if (!l.en_plan) out.push({ k: 'Plan', v: 'Fuera del plan', tono: 'ambar' })
          else if (l.ddt_plan !== null) out.push({ k: 'Plan', v: `DDT ${l.ddt_plan}${l.ddt_real !== null && l.ddt_real !== l.ddt_plan ? ` (real ${l.ddt_real})` : ''}${l.fecha_plan ? ` · ${fechaCorta(l.fecha_plan)}` : ''}` })
          if (l.objetivos.length > 0) out.push({ k: 'Objetivo', v: l.objetivos.join(', ') })
        }
      }
    }
    return out
  }

  // ---- Totales y resumen del periodo (todos los productos, o los filtrados) ----
  const productosFilas = filas.filter((x) => x.material_id && x.tipo !== 'ENVASE' && x.tipo !== 'HISTORICO')
  const resumenPorProducto = useMemo(() => {
    const m = new Map<string, { entro: number; salio: number; final: number; ultima: number; movs: number }>()
    for (const x of productosFilas) {
      const id = x.material_id as string
      const r = m.get(id) ?? { entro: 0, salio: 0, final: 0, ultima: 0, movs: 0 }
      // Un registro anulado y su «Anulación» se cancelan entre sí: no cuentan, así Entró − Salió = lo que cambió el saldo
      if (!x.anulado && x.tipo !== 'ANULACION') {
        r.entro += x.entrada
        r.salio += x.salida
      }
      r.movs += 1
      const t = Date.parse(x.fecha_hora) || 0
      if (x.saldo !== null && t >= r.ultima) {
        r.ultima = t
        r.final = x.saldo
      }
      m.set(id, r)
    }
    return [...m.entries()].sort((a, b) => (material(a[0])?.descripcion ?? '').localeCompare(material(b[0])?.descripcion ?? '', 'es'))
  }, [productosFilas]) // eslint-disable-line react-hooks/exhaustive-deps
  const unico = productos.length === 1 ? productos[0] : null
  const saldoAnterior = useMemo(() => {
    if (!unico || !filtros.desde) return null
    const previas = todos.filter((x) => x.material_id === unico && x.dia < filtros.desde && x.saldo !== null)
    return previas.length ? (previas[0].saldo as number) : 0 // `todos` va de lo más reciente a lo más antiguo
  }, [todos, unico, filtros.desde])
  const unidadDe = (id: string | null) => (id ? (material(id)?.unidad ?? '') : '')
  const nMov = filas.length
  const nEntradas = productosFilas.filter((x) => x.entrada > 0 && !x.anulado && x.tipo !== 'ANULACION').length
  const nSalidas = productosFilas.filter((x) => x.salida > 0 && !x.anulado && x.tipo !== 'ANULACION').length

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-col gap-3" data-libro-bitacora>
      {hayIny && (
        <div data-origen-bitacora>
          <Segmentos etiqueta="Origen del movimiento" valor={origen} onCambiar={setOrigen} opciones={[['todo', `Todo (${cuentaDe('todo')})`], ['fert', `Fertirriego (${cuentaDe('fert')})`], ['iny', `Inyección (${cuentaDe('iny')})`]]} />
        </div>
      )}

      {(nAnulados > 0 || verAnulados) && (
        <label className="flex min-h-11 items-center gap-2 self-start text-sm font-semibold text-slate-700" data-ver-anulados>
          <input type="checkbox" className="h-5 w-5" checked={verAnulados} onChange={(e) => setVerAnulados(e.target.checked)} />
          Ver anulados y corregidos ({nAnulados})
        </label>
      )}

      <div data-hojas>
        <Segmentos etiqueta="Hoja de la bitácora" valor={hoja} onCambiar={setHoja} opciones={[['libro', '📖 Libro (todo)'], ['resumen', '▦ Resumen']]} />
      </div>

      <div data-periodos>
        <Segmentos etiqueta="Periodo" valor={periodoActivo} onCambiar={(k) => { const p = PERIODOS.find((x) => x[0] === k); if (p) poner({ desde: p[2], hasta: p[3] }) }} opciones={PERIODOS.map(([k, n]) => [k, n] as [string, string])} data="periodo" />
      </div>

      {/* ---- Barra de filtros (se abre y cierra) ---- */}
      <div className="rounded-xl bg-white ring-1 ring-inset ring-slate-200">
        <div className="flex items-center gap-2 px-2 py-1">
          <BotonFiltros abierto={abiertos} activos={activos} onAlternar={() => setAbiertos((v) => !v)} data-filtros-bitacora="" />
          <span className="ml-auto text-xs font-normal text-slate-500" data-cuenta-bitacora={filas.length}>
            {filas.length} movimiento{filas.length === 1 ? '' : 's'}
          </span>
          {activos > 0 && (
            <button
              type="button"
              onClick={() => {
                setFiltros(SIN_FILTROS)
                onProductos([])
              }}
              data-limpiar-filtros
              className="min-h-11 rounded-lg px-2 text-xs font-medium text-brand-700 underline"
            >
              Limpiar
            </button>
          )}
        </div>
        <VentanaFiltros abierto={abiertos} onCerrar={() => setAbiertos(false)} resultados={String(filas.length)}>
          <div className="grid grid-cols-1 gap-3 border-t border-slate-100 p-3 sm:grid-cols-2" data-panel-filtros>
            {turnosEstacion.length > 0 && (
              <div data-filtro-turno>
                <SelectorMultiple
                  etiqueta="Turno"
                  opciones={turnosEstacion.map((t) => ({ valor: t.id, etiqueta: t.turno }))}
                  valores={filtros.turnos}
                  onCambiar={(v) => poner({ turnos: v })}
                />
              </div>
            )}
            <div data-filtro-producto>
              <SelectorMultiple
                etiqueta="Producto"
                opciones={ordenarPorClase(estado.materiales.filter((m) => usados.has(m.id) || productos.includes(m.id))).map(({ material: m, clase }) => ({
                  valor: m.id,
                  etiqueta: `${m.descripcion ?? m.codigo} · ${clase}`,
                }))}
                valores={productos}
                onCambiar={onProductos}
              />
            </div>
            <div data-filtro-tipo>
              <SelectorMultiple
                etiqueta="Tipo"
                opciones={tiposUsados.map((t) => ({ valor: t, etiqueta: NOMBRE_TIPO[t] }))}
                valores={filtros.tipos}
                onCambiar={(v) => poner({ tipos: v as TipoFila[] })}
              />
            </div>

            <div data-filtro-fecha>
              <div className="mb-1 flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Fecha</span>
                <Interruptor
                  opciones={[
                    ['dia', 'Un día'],
                    ['rango', 'Rango'],
                  ]}
                  valor={modoFecha}
                  onCambiar={(m) => {
                    setModoFecha(m as 'dia' | 'rango')
                    if (m === 'dia') poner({ hasta: filtros.desde })
                  }}
                  data="fecha"
                />
              </div>
              {modoFecha === 'dia' ? (
                <input type="date" max={hoyIso()} value={filtros.desde} onChange={(e) => poner({ desde: e.target.value, hasta: e.target.value })} data-filtro-dia className={claseEntrada} />
              ) : (
                <div className="flex gap-2">
                  <input type="date" aria-label="Desde" value={filtros.desde} onChange={(e) => poner({ desde: e.target.value })} data-filtro-desde className={claseEntrada} />
                  <input type="date" aria-label="Hasta" value={filtros.hasta} onChange={(e) => poner({ hasta: e.target.value })} data-filtro-hasta className={claseEntrada} />
                </div>
              )}
            </div>

            <div data-filtro-cantidad>
              <div className="mb-1 flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Cantidad</span>
                <Interruptor
                  opciones={[
                    ['exacta', 'Exacta'],
                    ['entre', 'Entre'],
                  ]}
                  valor={modoCantidad}
                  onCambiar={(m) => {
                    setModoCantidad(m as 'exacta' | 'entre')
                    if (m === 'exacta') poner({ cantidadMax: filtros.cantidadMin })
                  }}
                  data="cantidad"
                />
              </div>
              {modoCantidad === 'exacta' ? (
                <input
                  inputMode="decimal"
                  placeholder="Ej. 25"
                  value={filtros.cantidadMin}
                  onChange={(e) => {
                    const v = e.target.value.replace(/[^\d.,]/g, '')
                    poner({ cantidadMin: v, cantidadMax: v })
                  }}
                  data-filtro-cantidad-exacta
                  className={claseEntrada}
                />
              ) : (
                <div className="flex gap-2">
                  <input inputMode="decimal" placeholder="Mínimo" value={filtros.cantidadMin} onChange={(e) => poner({ cantidadMin: e.target.value.replace(/[^\d.,]/g, '') })} data-filtro-cantidad-min className={claseEntrada} />
                  <input inputMode="decimal" placeholder="Máximo" value={filtros.cantidadMax} onChange={(e) => poner({ cantidadMax: e.target.value.replace(/[^\d.,]/g, '') })} data-filtro-cantidad-max className={claseEntrada} />
                </div>
              )}
            </div>
          </div>
        </VentanaFiltros>
      </div>

      <p className="rounded-xl bg-white px-3.5 py-2 text-base font-semibold text-slate-900 ring-1 ring-inset ring-slate-300" data-alcance-bitacora>
        {productos.length === 0 ? '📚 Todos los productos' : `📚 ${productos.length} producto${productos.length === 1 ? '' : 's'}: ${productos.map((id) => material(id)?.descripcion ?? '—').join(', ')}`}
        {filtros.turnos.length > 0 ? ` · ${filtros.turnos.length} turno${filtros.turnos.length === 1 ? '' : 's'}` : ' · todos los turnos'}
      </p>

      {filas.length === 0 && (
        <p className="rounded-xl bg-white px-4 py-6 text-center text-lg text-slate-700 ring-1 ring-inset ring-slate-300">{todos.length === 0 ? 'Sin movimientos todavía.' : 'Ningún movimiento con estos filtros.'}</p>
      )}

      {hoja === 'resumen' && filas.length > 0 && (
        <article className="overflow-clip rounded-md border-2 border-slate-500 bg-white shadow-sm" data-resumen-libro>
          <header className="bg-brand-700 px-3.5 py-2.5 text-white">
            <p className="text-xs font-bold uppercase tracking-widest text-white/80">Resumen del periodo</p>
            <h3 className="text-xl font-extrabold">{productos.length ? 'Productos elegidos' : 'Todos los productos'}</h3>
          </header>
          <div className="grid grid-cols-[1fr_4rem_4rem_4.2rem] gap-x-1 border-b-2 border-slate-400 px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-700">
            <span>Producto</span>
            <span className="text-right text-emerald-800">Entró</span>
            <span className="text-right text-red-800">Salió</span>
            <span className="text-right">Saldo</span>
          </div>
          {resumenPorProducto.map(([id, r]) => (
            <button key={id} type="button" onClick={() => { onProductos([id]); setHoja('libro') }} className="grid w-full grid-cols-[1fr_4rem_4rem_4.2rem] items-baseline gap-x-1 border-b border-dotted border-slate-400 px-3.5 py-2 text-left" data-resumen-producto={material(id)?.codigo}>
              <span className="min-w-0 break-words text-base font-bold leading-tight text-slate-900">
                {material(id)?.descripcion ?? '—'} <span className="text-xs font-semibold text-slate-600">{unidadDe(id)}</span>
                <span className="block text-xs font-medium text-slate-600">{r.movs} movimiento{r.movs === 1 ? '' : 's'}</span>
              </span>
              <span className="text-right text-base font-extrabold tabular-nums text-emerald-800">{r.entro > 0 ? `+${cantidad(r.entro)}` : ''}</span>
              <span className="text-right text-base font-extrabold tabular-nums text-red-800">{r.salio > 0 ? `−${cantidad(r.salio)}` : ''}</span>
              <span className={`text-right text-base font-extrabold tabular-nums ${r.final < 0 ? 'text-red-700' : 'text-slate-900'}`}>{cantidad(r.final)}</span>
            </button>
          ))}
          <p className="border-t-4 border-double border-slate-700 bg-slate-100 px-3.5 py-2 text-sm font-semibold text-slate-700">Toca un producto para abrir su libro.</p>
        </article>
      )}

      {hoja === 'libro' && filas.length > 0 && (
        <article className="overflow-clip rounded-md border-2 border-slate-500 bg-white shadow-sm" data-libro>
          <header className="bg-brand-700 px-3.5 py-2.5 text-white">
            <p className="text-xs font-bold uppercase tracking-widest text-white/80">Libro de bodega</p>
            <h3 className="text-xl font-extrabold leading-tight">{unico ? (material(unico)?.descripcion ?? 'Producto') : 'Todos los movimientos'}{unico ? <span className="text-base font-bold text-white/80"> ({unidadDe(unico)})</span> : null}</h3>
          </header>
          {saldoAnterior !== null && (
            <div className="flex items-baseline justify-between gap-2 border-b-2 border-slate-400 bg-slate-100 px-3.5 py-2">
              <span className="text-base font-bold uppercase tracking-wide text-slate-800">Saldo anterior</span>
              <span className="text-xl font-extrabold tabular-nums text-slate-900">{cantidad(saldoAnterior)}</span>
            </div>
          )}
          {hayBloques && (
            <div className="flex justify-end gap-3 border-b border-slate-300 px-3.5 text-sm font-bold text-brand-800">
              <button type="button" onClick={() => setCerrados(new Set())} data-expandir-todo className="min-h-11 px-1 underline">Expandir bloques</button>
              <button type="button" onClick={() => setCerrados(new Set(clavesBloques))} data-contraer-todo className="min-h-11 px-1 underline">Contraer bloques</button>
            </div>
          )}
          {visibles.map(({ dia, bloques }) => (
            <section key={dia} data-dia={dia} data-destino={dia}>
              <EncabezadoDia>{DIA.format(new Date(`${dia}T12:00:00Z`))}</EncabezadoDia>
              {bloques.map((b) => {
                const primero = b.filas[0]
                const clave = `${dia}|${b.clave}`
                const abierto = !cerrados.has(clave)
                const esEnvase = primero.tipo === 'ENVASE'
                const titulo = esEnvase
                  ? (NOMBRE_MOTIVO_ENVASE[primero.motivo ?? ''] ?? 'Envases')
                  : primero.tipo === 'HISTORICO'
                    ? 'Aplicación histórica'
                    : devDe(primero)
                      ? rotuloDevolucion(devDe(primero)!.destino)
                      : NOMBRE_MOVIMIENTO[primero.tipo as keyof typeof NOMBRE_MOVIMIENTO]
                const detalle = detalleDe(primero)
                const turnos = primero.turnos.map(turno).filter(Boolean).join(', ')
                return (
                  <div key={clave} className="border-b-2 border-slate-400 [contain-intrinsic-size:auto_280px] [content-visibility:auto]" data-bloque={primero.tipo} data-bloque-cuenta={b.filas.length}>
                    <button
                      type="button"
                      disabled={primero.pendiente && primero.tipo !== 'DEVOLUCION_BODEGA'}
                      onClick={() => onAbrir(primero.documento_tipo, primero.documento_id)}
                      data-bloque-cabecera
                      data-movimiento={primero.tipo}
                      data-destino={`${primero.documento_id} ${primero.clave}`}
                      data-quien={nombrePersona(estado, primero.registrado_por) ?? ''}
                      className={`block w-full px-3.5 pb-1.5 pt-2.5 text-left ${primero.anulado ? 'opacity-60' : ''}`}
                    >
                      <span className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold tabular-nums text-slate-700">{RELOJ.format(new Date(primero.fecha_hora))}</span>
                        <span className={primero.anulado ? 'line-through' : ''}><InsigniaMovimiento tipo={primero.tipo} texto={titulo} /></span>
                        {primero.anulado && <Insignia tono="gris">Anulado</Insignia>}
                        {primero.tipo === 'HISTORICO' && <Insignia tono="azul">Histórico</Insignia>}
                        {corregidos.has(primero.documento_id) && <Insignia tono="violeta">Corregido</Insignia>}
                        {primero.pendiente && <Insignia tono="ambar">por enviar</Insignia>}
                        <span className="ml-auto text-sm font-bold text-brand-800" aria-hidden="true">Detalle ›</span>
                      </span>
                      <dl className="mt-1.5 grid grid-cols-[5.5rem_1fr] gap-x-2 gap-y-0.5" data-detalle-asiento>
                        {detalle.map((d) => (
                          <div key={d.k} className="contents">
                            <dt className="text-sm font-bold text-slate-600">{d.k}</dt>
                            <dd className={`min-w-0 break-words text-base font-semibold ${d.tono === 'ambar' ? 'text-amber-800' : d.tono === 'rojo' ? 'text-red-700' : 'text-slate-900'}`} data-quien-movimiento={d.k === 'Quién' ? '' : undefined}>{d.v}</dd>
                          </div>
                        ))}
                        {turnos && !detalle.some((d) => d.k === 'Para' || d.k === 'A dónde') ? (
                          <div className="contents"><dt className="text-sm font-bold text-slate-600">Turno</dt><dd className="text-base font-semibold text-slate-900">{turnos}</dd></div>
                        ) : null}
                      </dl>
                    </button>
                    {tiraCumplimiento(primero)}
                    <div className="mx-3.5 mb-2.5 overflow-hidden rounded-lg ring-1 ring-inset ring-slate-300">
                      <div className="grid grid-cols-[1fr_4rem_4rem_4.2rem] gap-x-1 bg-slate-100 px-2.5 py-1 text-xs font-extrabold uppercase tracking-wide text-slate-700">
                        <span>{esEnvase ? 'Envase' : 'Producto'}{b.filas.length > 1 ? ` (${b.filas.length})` : ''}</span>
                        <span className="text-right text-emerald-800">Entró</span>
                        <span className="text-right text-red-800">Salió</span>
                        <span className="text-right">Saldo</span>
                      </div>
                      {(abierto ? b.filas : b.filas.slice(0, 1)).map((x) => {
                        const esHist = x.tipo === 'HISTORICO'
                        const nombre = esEnvase ? envase(x.envase_id) : (material(x.material_id)?.descripcion ?? '—')
                        const unidad = esEnvase ? '' : unidadDe(x.material_id)
                        const dosis = esInyeccion(x) ? (detalleIny(x)?.linea?.dosis_mz ?? null) : null
                        return (
                          <button
                            key={x.clave}
                            type="button"
                            disabled={x.pendiente && x.tipo !== 'DEVOLUCION_BODEGA'}
                            onClick={() => onAbrir(x.documento_tipo, x.documento_id)}
                            data-movimiento={x.tipo}
                            data-linea-asiento
                            className={`grid min-h-11 w-full grid-cols-[1fr_4rem_4rem_4.2rem] items-baseline gap-x-1 border-t border-dotted border-slate-400 px-2.5 py-1.5 text-left ${x.anulado ? 'opacity-60' : ''}`}
                          >
                            <span className={`min-w-0 break-words text-base font-bold leading-tight text-slate-900 ${x.anulado ? 'line-through' : ''}`}>
                              {nombre} <span className="text-xs font-semibold text-slate-600">{unidad}</span>
                              {dosis !== null ? <span className="block text-xs font-semibold text-slate-700">{cantidad(dosis)} {unidad}/mz</span> : null}
                            </span>
                            {esHist ? (
                              <span className="col-span-3 text-right text-sm font-bold text-slate-600">{cantidad(x.cantidad ?? 0)} · sin mover inventario</span>
                            ) : (
                              <>
                                <span className="text-right text-base font-extrabold tabular-nums text-emerald-800">{x.entrada ? `+${cantidad(x.entrada)}` : ''}</span>
                                <span className="text-right text-base font-extrabold tabular-nums text-red-800">{x.salida ? `−${cantidad(x.salida)}` : ''}</span>
                                <span className={`text-right text-base font-extrabold tabular-nums ${x.saldo !== null && x.saldo < 0 ? 'text-red-700' : 'text-slate-900'}`}>{x.saldo !== null ? cantidad(x.saldo) : ''}</span>
                              </>
                            )}
                          </button>
                        )
                      })}
                      {b.filas.length > 1 && (
                        <button type="button" onClick={() => alternarBloque(clave)} aria-expanded={abierto} data-bloque-alternar className="min-h-11 w-full border-t border-dotted border-slate-400 bg-slate-50 text-sm font-bold text-brand-800">
                          {abierto ? '▴ Ver menos' : `▾ Ver los ${b.filas.length} productos`}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </section>
          ))}
          {quedan > 0 && (
            <div ref={finPintado} className="border-b-2 border-slate-400 text-center" data-mas-bloques={quedan}>
              <button type="button" onClick={verMas} className="min-h-11 w-full text-sm font-bold text-brand-800 underline">
                Ver más ({quedan} registro{quedan === 1 ? '' : 's'})
              </button>
            </div>
          )}
          <footer className="border-t-4 border-double border-slate-700 bg-slate-100 px-3.5 py-2.5" data-totales-libro>
            <p className="text-xs font-extrabold uppercase tracking-widest text-slate-700">Totales del periodo</p>
            {unico ? (
              (() => {
                const r = resumenPorProducto.find(([id]) => id === unico)?.[1]
                return (
                  <div className="mt-1 grid grid-cols-3 gap-2 text-center">
                    <div><p className="text-xs font-bold uppercase text-slate-600">Entró</p><p className="text-xl font-extrabold tabular-nums text-emerald-800">+{cantidad(r?.entro ?? 0)}</p></div>
                    <div><p className="text-xs font-bold uppercase text-slate-600">Salió</p><p className="text-xl font-extrabold tabular-nums text-red-800">−{cantidad(r?.salio ?? 0)}</p></div>
                    <div className="rounded-lg bg-white py-0.5 ring-2 ring-slate-700"><p className="text-xs font-bold uppercase text-slate-600">Saldo final</p><p className="text-xl font-extrabold tabular-nums text-slate-900">{cantidad(r?.final ?? saldoAnterior ?? 0)}</p></div>
                  </div>
                )
              })()
            ) : (
              <div className="mt-1 grid grid-cols-3 gap-2 text-center">
                <div><p className="text-xs font-bold uppercase text-slate-600">Movimientos</p><p className="text-xl font-extrabold tabular-nums text-slate-900">{nMov}</p></div>
                <div><p className="text-xs font-bold uppercase text-slate-600">Entradas</p><p className="text-xl font-extrabold tabular-nums text-emerald-800">{nEntradas}</p></div>
                <div><p className="text-xs font-bold uppercase text-slate-600">Salidas</p><p className="text-xl font-extrabold tabular-nums text-red-800">{nSalidas}</p></div>
              </div>
            )}
            {!unico && <p className="mt-1 text-center text-sm text-slate-700">Elige un producto en «Filtros» (o en «Resumen») para ver su saldo anterior y final.</p>}
          </footer>
        </article>
      )}
      {historial && hoja === 'libro' && verTodo && quedan === 0 && (
        <FinHistorial cubiertoDesde={cubierto ? `${cubierto.slice(8, 10)}/${cubierto.slice(5, 7)}/${cubierto.slice(0, 4)}` : null} hayMas={hayMas} cargando={historial.cargando} error={historial.error} onCargar={() => void cargarHistorial?.()} centinela={alFinal} />
      )}
    </div>
  )
}

/** Dos opciones pequeñas, una marcada (Un día / Rango; Exacta / Entre). */
function Interruptor({ opciones, valor, onCambiar, data }: { opciones: [string, string][]; valor: string; onCambiar: (v: string) => void; data: string }) {
  return (
    <span className="inline-flex rounded-lg bg-slate-100 p-0.5" role="radiogroup" data-interruptor={data}>
      {opciones.map(([v, t]) => (
        <button
          key={v}
          type="button"
          role="radio"
          aria-checked={valor === v}
          data-opcion={v}
          onClick={() => onCambiar(v)}
          className={`min-h-9 rounded-md px-2.5 text-xs font-semibold ${valor === v ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500'}`}
        >
          {t}
        </button>
      ))}
    </span>
  )
}
