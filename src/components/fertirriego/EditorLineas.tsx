'use client'

/**
 * Productos y cantidades de un registro (recepción, aplicación, devolución). Pensado para el pulgar: una fila por
 * producto, teclado numérico, y al lado lo que hay en bodega (y lo planificado, en la aplicación).
 */

import { useMemo } from 'react'
import { SelectorBuscable, type OpcionBuscable } from '@/components/ui/SelectorBuscable'
import { IconPlus, IconTrash } from '@/components/ui/Icons'
import { cantidad } from '@/lib/fertirriego/calculos'
import { nuevoId } from '@/lib/fertirriego/operaciones'
import { CLASE_FERTILIZANTES, clasesParaCrear, ordenarPorClase } from '@/lib/fertirriego/productos'
import type { Material, Operacion } from '@/lib/fertirriego/tipos'
import { useProductosNuevos, type ProductoNuevo } from '@/lib/fertirriego/useProductosNuevos'
import { BotonCalculadora } from './Calculadora'

export type LineaEditable = { clave: string; material_id: string; cantidad: string }

export type CrearProducto = { clases: string[]; unidades: string[]; onCrear: (v: ProductoNuevo) => Material }

/**
 * Opciones del selector de productos por clase: Fertilizantes primero, después cada otra clase (con encabezados
 * solo si hay más de una), «por validar» en los que no están validados.
 */
export function opcionesPorClase(materiales: Material[]): OpcionBuscable[] {
  const ordenados = ordenarPorClase(materiales)
  const conGrupos = new Set(ordenados.map((o) => o.clase)).size > 1
  return ordenados.map(({ material: m, clase }) => ({
    id: m.id,
    titulo: m.descripcion ?? m.codigo,
    subtitulo: [m.codigo, m.unidad, m.validado === false ? 'por validar' : null].filter(Boolean).join(' · '),
    grupo: conGrupos ? clase : undefined,
    destacado: conGrupos && clase === CLASE_FERTILIZANTES,
  }))
}

/** «Agregar producto que no está en la lista» para SelectorBuscable (descripción, unidad y clase). */
export function creacionDeProducto(crear: CrearProducto | undefined) {
  if (!crear) return undefined
  return {
    etiqueta: '¿No encuentras el producto? Agrégalo aquí',
    campos: [
      { key: 'descripcion', label: 'Nombre del producto', requerido: true },
      { key: 'unidad', label: 'Unidad (L, kg, unidad…)', requerido: true, opciones: crear.unidades },
      { key: 'grupo', label: 'Clase (elige o escribe una nueva)', requerido: true, opciones: crear.clases },
    ],
    onCrear: async (v: Record<string, string>): Promise<OpcionBuscable> => {
      const m = crear.onCrear({ descripcion: v.descripcion, unidad: v.unidad, grupo: v.grupo })
      return { id: m.id, titulo: m.descripcion ?? m.codigo, subtitulo: 'nuevo · por validar' }
    },
  }
}

export function EditorLineas({
  materiales,
  lineas,
  onCambiar,
  saldos,
  plan,
  etiquetaPlan = 'Plan',
  etiquetasGrandes = false,
  marcarExceso = false,
  etiquetaCantidad = 'Cantidad',
  crearProducto,
  pie,
  estilo = 'lista',
}: {
  /**
   * 'asistente' (Recibir / Aplicar): los productos vienen ya puestos (nombre fijo, no se cambia por descuido), el
   * botón «Quitar» se ve y se entiende, y agregar otro es un CAMPO para buscarlo (no un botón).
   */
  estilo?: 'lista' | 'asistente'
  /** Contenido bajo cada fila (Inyección: ingrediente activo y dosis/mz). */
  pie?: (linea: LineaEditable) => React.ReactNode
  /**
   * «Agregar producto que no está en la lista» (sin señal; queda «por validar»). El formulario guarda la operación
   * y la manda antes del registro (useProductosNuevos). Sin esto, no se ofrece.
   */
  crearProducto?: CrearProducto
  /** Texto junto a lo planificado (ej. «Plan 7 días» en la recepción). */
  etiquetaPlan?: string
  /** Plan y bodega como etiquetas grandes de color debajo de la cantidad (en vez de texto chico a un lado). */
  etiquetasGrandes?: boolean
  /** Estación «sin negativos»: la cantidad que pasa de lo que hay en bodega se marca en rojo con el motivo. */
  marcarExceso?: boolean
  materiales: Material[]
  lineas: LineaEditable[]
  onCambiar: (lineas: LineaEditable[]) => void
  /** Saldo en bodega por material (con lo pendiente de enviar). */
  saldos?: Map<string, number>
  /** Lo planificado por material (aplicación). */
  plan?: Map<string, number>
  etiquetaCantidad?: string
}) {
  const unidad = (id: string) => materiales.find((m) => m.id === id)?.unidad ?? ''
  const usados = new Set(lineas.map((l) => l.material_id))
  // Con plan (Inyección): primero los productos del plan, marcados «Del plan»; después TODOS los demás para buscarlos (se puede aplicar sin plan)
  const base = opcionesPorClase(materiales)
  const todas = plan && plan.size > 0
    ? [...base.filter((o) => plan.has(o.id)).map((o) => ({ ...o, grupo: 'Del plan', destacado: true })),
       ...base.filter((o) => !plan.has(o.id)).map((o) => ({ ...o, grupo: 'Otros productos (buscar)', destacado: false }))]
    : base
  const opcionesDe = (actual: string) => todas.filter((o) => o.id === actual || !usados.has(o.id))

  function cambiar(clave: string, cambios: Partial<LineaEditable>) {
    onCambiar(lineas.map((l) => (l.clave === clave ? { ...l, ...cambios } : l)))
  }

  return (
    <div className="flex flex-col gap-2" data-lineas>
      {lineas.map((l, i) => {
        // Estilo asistente: una fila sin producto no se muestra (se agrega con el campo de abajo)
        if (estilo === 'asistente' && !l.material_id) return null
        const saldo = saldos?.get(l.material_id)
        const planificado = plan?.get(l.material_id)
        const pasa = marcarExceso && saldo !== undefined && Number(l.cantidad.replace(',', '.')) > saldo
        return (
          <div
            key={l.clave}
            className={`rounded-xl p-2.5 ring-1 ring-inset ${estilo === 'asistente' ? 'bg-white shadow-sm ring-slate-300' : 'ring-slate-200'}`}
            data-linea={i}
            data-linea-codigo={materiales.find((m) => m.id === l.material_id)?.codigo ?? ''}
          >
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                {estilo === 'asistente' && l.material_id ? (
                  <p className="py-1" data-producto-fijo>
                    <span className="block break-words text-lg font-bold leading-snug text-slate-900">{materiales.find((m) => m.id === l.material_id)?.descripcion ?? 'Producto'}</span>
                    <span className="block text-sm text-slate-600">{materiales.find((m) => m.id === l.material_id)?.codigo ?? ''}</span>
                  </p>
                ) : (
                  <SelectorBuscable
                    valor={l.material_id}
                    opciones={opcionesDe(l.material_id)}
                    onCambiar={(id) => cambiar(l.clave, { material_id: id })}
                    placeholder="Elegir producto…"
                    etiquetaBusqueda="Buscar producto"
                    creacionRapida={creacionDeProducto(crearProducto)}
                  />
                )}
              </div>
              {estilo === 'asistente' ? (
                <button
                  type="button"
                  aria-label="Quitar producto"
                  onClick={() => onCambiar(lineas.filter((x) => x.clave !== l.clave))}
                  data-quitar-linea
                  className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg bg-red-50 px-3 text-sm font-bold text-red-700 ring-1 ring-inset ring-red-300 hover:bg-red-100"
                >
                  <IconTrash className="h-4 w-4" />
                  Quitar
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="Quitar producto"
                  onClick={() => onCambiar(lineas.filter((x) => x.clave !== l.clave))}
                  className="mt-1 flex size-11 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-50 hover:text-red-600"
                >
                  <IconTrash className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <label className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-semibold text-slate-500">{etiquetaCantidad}</span>
                <input
                  inputMode="decimal"
                  value={l.cantidad}
                  onChange={(e) => cambiar(l.clave, { cantidad: e.target.value.replace(/[^\d.,]/g, '') })}
                  placeholder="0"
                  data-cantidad={i}
                  className={`w-28 min-w-0 max-w-full rounded-lg border bg-white px-3 py-2 text-right text-base font-semibold tabular-nums focus:outline-none ${pasa ? 'border-red-600 text-red-700 ring-2 ring-red-300 focus:border-red-700' : 'border-slate-200 focus:border-brand-600'}`}
                />
                <span className="text-xs text-slate-500">{unidad(l.material_id)}</span>
              </label>
              <BotonCalculadora unidad={unidad(l.material_id)} onUsar={(v) => cambiar(l.clave, { cantidad: v })} />
              {!etiquetasGrandes && (
              <span className="ml-auto flex flex-wrap gap-x-3 text-xs text-slate-500">
                {planificado !== undefined && (
                  <span data-plan-linea>
                    {etiquetaPlan}: <strong>{cantidad(planificado)}</strong>
                  </span>
                )}
                {saldo !== undefined && l.material_id && (
                  <span className={saldo < 0 ? 'text-red-600' : ''}>
                    En bodega: <strong>{cantidad(saldo)}</strong>
                  </span>
                )}
              </span>
              )}
            </div>
            {etiquetasGrandes && (planificado !== undefined || (saldo !== undefined && l.material_id)) && (
              <div className="mt-2 flex flex-wrap gap-2" data-etiquetas-linea>
                {planificado !== undefined && (
                  <span data-plan-linea className="rounded-lg bg-sky-100 px-2.5 py-1 text-sm font-semibold text-sky-950">
                    📋 Plan: <strong>{cantidad(planificado)}</strong> {unidad(l.material_id)}
                  </span>
                )}
                {saldo !== undefined && l.material_id && (
                  <span data-bodega-linea className={`rounded-lg px-2.5 py-1 text-sm font-semibold ${saldo <= 0 || (planificado !== undefined && saldo < planificado) ? 'bg-red-100 text-red-950' : 'bg-emerald-100 text-emerald-950'}`}>
                    🏬 En bodega: <strong>{cantidad(saldo)}</strong> {unidad(l.material_id)}
                  </span>
                )}
              </div>
            )}
            {pasa && saldo !== undefined && (
              <p className="mt-1.5 text-sm font-bold text-red-700" role="alert" data-pasa-bodega>
                Solo hay {cantidad(saldo)} {unidad(l.material_id)} en bodega.
              </p>
            )}
            {pie?.(l)}
          </div>
        )
      })}
      {estilo === 'asistente' ? (
        <div data-agregar-linea className="flex flex-col gap-1.5">
          <span className="text-sm font-bold text-slate-700">¿Falta un producto? Búscalo aquí</span>
          <SelectorBuscable
            valor=""
            opciones={todas.filter((o) => !usados.has(o.id))}
            onCambiar={(id) => {
              if (!id) return
              onCambiar([...lineas.filter((x) => x.material_id), { clave: nuevoId(), material_id: id, cantidad: '' }])
            }}
            placeholder="Buscar producto…"
            etiquetaBusqueda="Buscar producto"
            permitirVacio={false}
            creacionRapida={creacionDeProducto(crearProducto)}
          />
        </div>
      ) : (
        <button
          type="button"
          data-agregar-linea
          onClick={() => onCambiar([...lineas, { clave: nuevoId(), material_id: '', cantidad: '' }])}
          className="inline-flex min-h-11 w-fit items-center gap-1.5 rounded-lg px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50"
        >
          <IconPlus className="h-4 w-4" />
          Agregar producto
        </button>
      )}
    </div>
  )
}

/**
 * Para los formularios que permiten crear productos en campo: la lista con los creados aquí, las operaciones a
 * mandar antes del registro (`nuevos`, filtrar con productosUsados) y la prop `crearProducto` de EditorLineas.
 * `habilitado` = la base ya tiene la 99 y la persona tiene «Recibir» en la estación (la base lo exige).
 */
export function useCrearProducto(materiales: Material[], inicial: Operacion[] | null | undefined, habilitado: boolean) {
  const p = useProductosNuevos(inicial)
  const todos = useMemo(() => [...materiales, ...p.materiales.filter((n) => !materiales.some((m) => m.id === n.id))], [materiales, p.materiales])
  const crearProducto = useMemo(() => {
    if (!habilitado) return undefined
    const cuenta = new Map<string, number>()
    for (const m of todos) if (m.unidad?.trim()) cuenta.set(m.unidad.trim(), (cuenta.get(m.unidad.trim()) ?? 0) + 1)
    const unidades = [...cuenta.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 6).map(([u]) => u)
    return { clases: clasesParaCrear(todos), unidades, onCrear: p.crear }
  }, [habilitado, todos, p.crear])
  return { nuevos: p.nuevos, materiales: todos, crearProducto }
}

/** Error de leerLineas cuando ninguna fila trae cantidad (cada formulario puede explicarlo a su manera). */
export const SIN_LINEAS = 'Agrega al menos un producto con su cantidad.'

/** Lee las líneas: número válido > 0 (las vacías o en 0 no se registran), sin repetidos. Devuelve el error para mostrar, o las líneas. */
export function leerLineas(lineas: LineaEditable[]): { error: string } | { lineas: { material_id: string; cantidad: number }[] } {
  const validas: { material_id: string; cantidad: number }[] = []
  for (const l of lineas) {
    // Cantidad vacía = ese producto no va (p. ej. del plan no se aplicó el ácido, o solo sobró uno de dos)
    if (!l.cantidad.trim()) continue
    const n = Number(l.cantidad.replace(',', '.'))
    // Cantidad 0 = igual que vacía: ese producto no se registra (no hace falta quitar la fila)
    if (n === 0) continue
    if (!l.material_id) return { error: 'Elige el producto de cada fila (o quita la fila).' }
    if (!Number.isFinite(n) || n < 0) return { error: 'Cada producto necesita una cantidad válida (mayor que cero, o 0 / vacía si no se usó).' }
    if (n > 1_000_000) return { error: 'Una cantidad es demasiado grande. Revisa la unidad.' }
    if (validas.some((v) => v.material_id === l.material_id)) return { error: 'Un producto está repetido: súmalo en una sola fila.' }
    validas.push({ material_id: l.material_id, cantidad: Math.round(n * 10000) / 10000 })
  }
  if (validas.length === 0) return { error: SIN_LINEAS }
  return { lineas: validas }
}
