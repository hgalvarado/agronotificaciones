'use client'

/**
 * «Equipo de la estación»: el titular (o quien tenga el permiso «Armar el equipo de la estación») elige quiénes lo cubren cuando se ausenta.
 * Un apoyo puede hacer todo lo que hace el estacionero, MENOS entregar o recibir la estación (eso es solo del titular). Al cambiar el
 * titular el equipo termina solo. Necesita señal: es una decisión que no puede quedar en un solo teléfono (sql/235).
 */

import { GuiaPaso } from '@/components/ayuda/GuiaPaso'
import { useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { Modal } from '@/components/ui/Modal'
import { Alerta, Boton } from '@/components/ui/Primitivos'
import { mensajeDeError } from '@/lib/errores'
import type { Estacion } from '@/lib/fertirriego/tipos'

export function FormEquipo({ supabase, estacion, onCerrar, onHecho }: { supabase: SupabaseClient; estacion: Estacion; onCerrar: () => void; onHecho: (m: string) => void }) {
  const [activos, setActivos] = useState<Set<string>>(() => new Set((estacion.apoyos ?? []).map((a) => a.id)))
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // solo a quienes pueden registrar (la base lo valida igual); con datos viejos del teléfono, todos los asignados menos el titular
  const candidatos = estacion.apoyables ?? estacion.personas.filter((p) => p.id !== estacion.custodio_id)

  async function cambiar(id: string, sumar: boolean) {
    setOcupado(id)
    setError(null)
    const { error: e } = sumar
      ? await supabase.rpc('fn_fert_apoyo_agregar', { p_estacion: estacion.id, p_perfil: id })
      : await supabase.rpc('fn_fert_apoyo_quitar', { p_estacion: estacion.id, p_perfil: id })
    setOcupado(null)
    if (e) return setError(mensajeDeError(e, 'No se pudo cambiar el equipo.'))
    setActivos((a) => {
      const n = new Set(a)
      if (sumar) n.add(id)
      else n.delete(id)
      return n
    })
    onHecho(sumar ? 'Sumaste apoyo a la estación.' : 'Quitaste a esa persona del equipo.')
  }

  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      titulo={`Equipo · ${estacion.nombre}`}
      pie={
        <Boton className="min-h-14 w-full text-lg" onClick={onCerrar} data-equipo-listo>
          Listo
        </Boton>
      }
    >
      <div className="mb-2 flex justify-end"><GuiaPaso id="equipo" paso="1" /></div>
      <div className="flex flex-col gap-3" data-form-equipo>
        <p className="text-sm text-slate-700">
          Titular: <strong>{estacion.custodio ?? 'nadie'}</strong>. Quienes sumes pueden registrar en la estación cuando el titular se ausente, pero no pueden entregar la estación.
        </p>
        {candidatos.length === 0 ? (
          <Alerta tono="ambar">Nadie más puede sumarse: las personas asignadas a esta estación deben tener un rol que pueda registrar (Fertirriego «Aplicar» o Motores «Registrar»). Pídele al jefe que asigne a alguien en Usuarios.</Alerta>
        ) : (
          <ul className="flex flex-col gap-2">
            {candidatos.map((p) => {
              const esta = activos.has(p.id)
              return (
                <li key={p.id} className={`flex items-center justify-between gap-3 rounded-xl p-3 ring-2 ring-inset ${esta ? 'bg-brand-50 ring-brand-600/50' : 'bg-white ring-slate-300'}`}>
                  <span className="min-w-0">
                    <span className="block truncate text-base font-semibold text-slate-900">{p.nombre}</span>
                    <span className="block text-sm text-slate-600">{esta ? 'Te cubre ahora' : 'No está en el equipo'}</span>
                  </span>
                  <Boton
                    variante={esta ? 'secundario' : 'primario'}
                    className="min-h-12 shrink-0 px-4"
                    disabled={ocupado !== null}
                    onClick={() => void cambiar(p.id, !esta)}
                    data-equipo-persona={p.nombre}
                  >
                    {ocupado === p.id ? '…' : esta ? 'Quitar' : 'Sumar'}
                  </Boton>
                </li>
              )
            })}
          </ul>
        )}
        {error && <Alerta>{error}</Alerta>}
      </div>
    </Modal>
  )
}
