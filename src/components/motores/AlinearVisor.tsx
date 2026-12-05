'use client'

/**
 * «Alinear con el visor» (sql/188): muestra saldo, visor esperado y diferencia del tanque y, al confirmar, asienta el ajuste
 * auditado (AJUSTE_VISOR). Solo para quien tiene «Configurar» de Motores o es administrador (la base lo vuelve a exigir).
 */

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Alerta, Boton } from '@/components/ui/Primitivos'
import { Modal } from '@/components/ui/Modal'
import { cantidad } from '@/lib/fertirriego/calculos'
import { fraseDiferencia } from '@/lib/motores/cuadre'
import { useAccionUnica } from '@/lib/ui/useAccionUnica'

type Cuadre = { nombre: string; saldo: number; esperado: number | null; diferencia: number; hay_visor: boolean }

export function AlinearVisor({
  tanqueId,
  nombre,
  onCerrar,
  onAlineado,
}: {
  tanqueId: string
  nombre?: string
  onCerrar: () => void
  onAlineado?: (ajuste: number) => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const [cuadre, setCuadre] = useState<Cuadre | null>(null)
  const [error, setError] = useState<string | null>(null)
  const { ocupado, ejecutar } = useAccionUnica()

  // bucle-ok: una sola lectura al abrir la ventana
  useEffect(() => {
    let vivo = true
    void supabase.rpc('fn_mot_cuadre_tanque', { p_tanque: tanqueId }).then(({ data, error: e }) => {
      if (!vivo) return
      if (e || !data) setError('No se pudo leer el cuadre. Revisa la señal.')
      else setCuadre(data as Cuadre)
    })
    return () => {
      vivo = false
    }
  }, [supabase, tanqueId])

  // F8: un clic = un ajuste; los clics extra no llaman a la base ni cambian el mensaje
  function alinear() {
    return ejecutar(async () => {
      setError(null)
      const { data, error: e } = await supabase.rpc('fn_mot_alinear_tanque', { p_tanque: tanqueId })
      if (e) {
        setError(e.message || 'No se pudo alinear.')
        return
      }
      onAlineado?.(Number(data ?? 0))
      onCerrar()
    })
  }

  const sinDiferencia = cuadre !== null && cuadre.hay_visor && cuadre.diferencia === 0
  return (
    <Modal abierto titulo="Alinear con el visor" onCerrar={onCerrar}>
      <div className="flex flex-col gap-3" data-alinear-visor>
        <p className="text-base font-semibold text-slate-900">{cuadre?.nombre ?? nombre ?? 'Tanque'}</p>
        {error && <Alerta tono="rojo">{error}</Alerta>}
        {!cuadre && !error && <p className="text-sm text-slate-500">Calculando…</p>}
        {cuadre && !cuadre.hay_visor && <Alerta tono="ambar">Sin registro diario: no hay visor para alinear.</Alerta>}
        {cuadre && cuadre.hay_visor && (
          <dl className="flex flex-col gap-1 rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
            <div className="flex items-baseline justify-between gap-3 text-sm text-slate-700">
              <dt>El sistema dice que hay</dt>
              <dd className="tabular-nums">{cantidad(cuadre.saldo)} gal</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 text-sm text-slate-700">
              <dt>Según el visor debería haber</dt>
              <dd className="tabular-nums">{cantidad(cuadre.esperado ?? 0)} gal</dd>
            </div>
            <div className="flex items-baseline justify-between gap-3 border-t border-slate-200 pt-2 text-lg font-semibold text-slate-900">
              <dt>{cuadre.diferencia === 0 ? 'Cuadra' : 'Diferencia'}</dt>
              <dd className="tabular-nums" data-alinear-diferencia>
                {cuadre.diferencia === 0 ? '0 gal' : fraseDiferencia(cuadre.saldo, cuadre.esperado ?? 0)}
              </dd>
            </div>
          </dl>
        )}
        {cuadre && cuadre.hay_visor && !sinDiferencia && (
          <p className="text-sm text-slate-600">Al alinear, el tanque queda igual a lo que marca el visor. Queda anotado el ajuste.</p>
        )}
        {sinDiferencia && <p className="text-sm text-slate-600">Ya cuadra. No hay nada que alinear.</p>}
        {cuadre && cuadre.hay_visor && !sinDiferencia && (
          <Boton className="min-h-14 w-full text-base" disabled={ocupado} onClick={() => void alinear()} data-alinear-confirmar>
            {ocupado ? 'Alineando…' : 'Alinear con el visor'}
          </Boton>
        )}
        <Boton variante="fantasma" className="min-h-11" onClick={onCerrar}>
          Regresar
        </Boton>
      </div>
    </Modal>
  )
}
