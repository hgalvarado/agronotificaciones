'use client'

/**
 * sql/169 · Cómo se registra en cada módulo de Campo (vale para TODOS los roles):
 *   - «Por estacionero»: hay que tener la estación a cargo (custodia) o «Registrar por otro».
 *   - «Por zona del rol»: basta el permiso de la acción y que la estación o el lote sea de su alcance (sus zonas,
 *     sus estaciones o todas, según Permisos). Para digitadores de campo que no son estacioneros.
 * Se guarda al instante (fn_guardar_modo_acceso); si la base lo rechaza, vuelve atrás.
 */

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Alerta, Tarjeta, TarjetaEncabezado } from '@/components/ui/Primitivos'
import { mensajeDeError } from '@/lib/errores'
import type { ModoAcceso } from '@/lib/campo/pestanas'

export type ModuloModo = { codigo: string; nombre: string; modo: ModoAcceso }

const OPCIONES: { valor: ModoAcceso; nombre: string; detalle: string }[] = [
  { valor: 'estacionero', nombre: 'Por estacionero', detalle: 'Registra quien tiene la estación a cargo.' },
  { valor: 'zona', nombre: 'Por zona del rol', detalle: 'Registra quien tiene el permiso, en sus zonas.' },
]

export function ModoAccesoCampo({ modulos }: { modulos: ModuloModo[] }) {
  const supabase = createClient()
  const [lista, setLista] = useState(modulos)
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  if (lista.length === 0) return null

  async function cambiar(codigo: string, modo: ModoAcceso) {
    const antes = lista
    setLista((l) => l.map((m) => (m.codigo === codigo ? { ...m, modo } : m)))
    setOcupado(codigo)
    setError(null)
    const { error: e } = await supabase.rpc('fn_guardar_modo_acceso', { p_pantalla: codigo, p_modo: modo })
    if (e) {
      setLista(antes)
      setError(mensajeDeError(e))
    }
    setOcupado(null)
  }

  return (
    <Tarjeta>
      <TarjetaEncabezado titulo="Campo · Cómo se registra" />
      <div className="flex flex-col gap-3 p-4" data-modo-acceso>
        <p className="text-xs text-slate-500">Vale para todos los roles. Las pestañas se dan por rol, abajo.</p>
        {error && <Alerta>{error}</Alerta>}
        {lista.map((m) => (
          <div key={m.codigo} className="flex flex-wrap items-center gap-2" data-modo-modulo={m.codigo}>
            <span className="min-w-32 flex-1 text-sm font-medium text-slate-800">{m.nombre}</span>
            <div className="flex flex-wrap gap-1" role="group" aria-label={`Cómo se registra en ${m.nombre}`}>
              {OPCIONES.map((o) => (
                <button
                  key={o.valor}
                  type="button"
                  disabled={ocupado === m.codigo}
                  aria-pressed={m.modo === o.valor}
                  title={o.detalle}
                  data-modo={o.valor}
                  onClick={() => m.modo !== o.valor && void cambiar(m.codigo, o.valor)}
                  className={`min-h-11 rounded-lg px-3 text-sm font-semibold ring-1 ring-inset transition-all disabled:opacity-50 ${
                    m.modo === o.valor ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-600 ring-slate-200 hover:ring-slate-400'
                  }`}
                >
                  {o.nombre}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </Tarjeta>
  )
}
