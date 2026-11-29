'use client'

/**
 * Filtros rápidos del Plan de Inyección (pedido 2026-11-29): botones por tipo de plan, ciclo, variedad y DDT.
 * Cada fila: «Todos» + sus valores (se marcan varios). Solo salen las filas con más de un valor. Botones de 44 px.
 */

import type { CategoriaInyeccion } from '@/lib/inyeccion/estado'
import { SIN_FILTRO_PLAN, alternar, etiquetaCategoria, filtrosPuestos, type FiltroPlan } from '@/lib/inyeccion/filtrosPlan'

type Opciones = { variedades: string[]; categorias: string[]; ciclos: string[]; ddts: number[] }

export function FiltrosPlanRapidos({
  opciones,
  valor,
  onCambiar,
  categorias,
}: {
  opciones: Opciones
  valor: FiltroPlan
  onCambiar: (f: FiltroPlan) => void
  categorias: CategoriaInyeccion[]
}) {
  const etiquetaCat = (clave: string) => etiquetaCategoria(categorias, clave)
  const puestos = filtrosPuestos(valor)
  return (
    <div className="flex flex-col gap-1.5" data-filtros-plan>
      {opciones.categorias.length > 1 && (
        <Fila titulo="Tipo" todos={valor.categorias.length === 0} onTodos={() => onCambiar({ ...valor, categorias: [] })} data-filtro="tipo">
          {opciones.categorias.map((c) => (
            <Chip key={c} activo={valor.categorias.includes(c)} onClick={() => onCambiar({ ...valor, categorias: alternar(valor.categorias, c) })} data-filtro-valor={c}>
              {etiquetaCat(c)}
            </Chip>
          ))}
        </Fila>
      )}
      {opciones.ciclos.length > 1 && (
        <Fila titulo="Ciclo" todos={valor.ciclos.length === 0} onTodos={() => onCambiar({ ...valor, ciclos: [] })} data-filtro="ciclo">
          {opciones.ciclos.map((c) => (
            <Chip key={c} activo={valor.ciclos.includes(c)} onClick={() => onCambiar({ ...valor, ciclos: alternar(valor.ciclos, c) })} data-filtro-valor={c}>
              {c}
            </Chip>
          ))}
        </Fila>
      )}
      {opciones.variedades.length > 1 && (
        <Fila titulo="Variedad" todos={valor.variedades.length === 0} onTodos={() => onCambiar({ ...valor, variedades: [] })} data-filtro="variedad">
          {opciones.variedades.map((v) => (
            <Chip key={v} activo={valor.variedades.includes(v)} onClick={() => onCambiar({ ...valor, variedades: alternar(valor.variedades, v) })} data-filtro-valor={v}>
              {v}
            </Chip>
          ))}
        </Fila>
      )}
      {opciones.ddts.length > 1 && (
        <Fila titulo="DDT" todos={valor.ddts.length === 0} onTodos={() => onCambiar({ ...valor, ddts: [] })} data-filtro="ddt">
          {opciones.ddts.map((d) => (
            <Chip key={d} activo={valor.ddts.includes(d)} onClick={() => onCambiar({ ...valor, ddts: alternar(valor.ddts, d) })} data-filtro-valor={String(d)}>
              {d}
            </Chip>
          ))}
        </Fila>
      )}
      {puestos > 0 && (
        <button type="button" onClick={() => onCambiar(SIN_FILTRO_PLAN)} className="min-h-11 w-fit rounded-lg px-2 text-sm font-semibold text-brand-700 underline" data-filtros-quitar>
          Quitar filtros ({puestos})
        </button>
      )}
    </div>
  )
}

function Fila({ titulo, todos, onTodos, children, ...resto }: { titulo: string; todos: boolean; onTodos: () => void; children: React.ReactNode; 'data-filtro'?: string }) {
  return (
    <div className="flex items-center gap-2" {...resto}>
      <span className="w-16 shrink-0 text-xs font-bold uppercase tracking-wide text-slate-500">{titulo}</span>
      {/* una sola línea que se desliza con el dedo: no empuja la pantalla hacia abajo */}
      <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1">
        <Chip activo={todos} onClick={onTodos}>
          Todos
        </Chip>
        {children}
      </div>
    </div>
  )
}

function Chip({ activo, onClick, children, ...resto }: { activo: boolean; onClick: () => void; children: React.ReactNode; 'data-filtro-valor'?: string }) {
  return (
    <button
      type="button"
      aria-pressed={activo}
      onClick={onClick}
      className={`min-h-11 shrink-0 whitespace-nowrap rounded-full px-3.5 text-sm font-semibold ring-1 ring-inset transition-colors ${
        activo ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300'
      }`}
      {...resto}
    >
      {activo ? '✓ ' : ''}
      {children}
    </button>
  )
}
