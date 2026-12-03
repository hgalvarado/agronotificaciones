'use client'

/**
 * «Objetivo» de un registro ya guardado (sql/177): quien registró pudo dejarlo vacío; el jefe de zona (o quien tenga
 * el permiso «Objetivos») lo agrega o lo cambia producto por producto, sin mover inventario ni anular nada.
 * Se guarda EN LÍNEA (la base valida el permiso y que el registro aún no haya bajado a AGL).
 */

import { useState } from 'react'
import { Alerta, Boton } from '@/components/ui/Primitivos'
import { Modal } from '@/components/ui/Modal'
import { SelectorObjetivos } from './SelectorObjetivos'
import { objetivosParaEnviar, type ObjetivoCatalogo } from '@/lib/inyeccion/objetivos'
import type { AplicacionInyeccion } from '@/lib/inyeccion/estado'

export function FormObjetivosRegistro({
  aplicacion,
  rotulo,
  nombreProducto,
  catalogo,
  guardar,
  onCerrar,
  onGuardado,
}: {
  aplicacion: AplicacionInyeccion
  rotulo: string
  nombreProducto: (id: string) => string
  catalogo: ObjetivoCatalogo[]
  /** Manda los objetivos nuevos (por producto) a la base. */
  guardar: (lineas: { material_id: string; objetivos: { id: string; nombre: string; tipo?: string }[] }[]) => Promise<void>
  onCerrar: () => void
  onGuardado: (m: string) => void
}) {
  const [locales, setLocales] = useState<ObjetivoCatalogo[]>([])
  const [porProducto, setPorProducto] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(aplicacion.lineas.map((l) => [l.material_id, l.objetivo_ids ?? []]))
  )
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function aceptar() {
    setError(null)
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return setError('Necesitas señal para guardar el objetivo.')
    setGuardando(true)
    try {
      const todos = [...catalogo, ...locales]
      await guardar(aplicacion.lineas.map((l) => ({ material_id: l.material_id, objetivos: objetivosParaEnviar(porProducto[l.material_id] ?? [], todos) })))
      onGuardado('Objetivo guardado.')
      onCerrar()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar el objetivo.')
    } finally {
      setGuardando(false)
    }
  }

  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      titulo={`Objetivo · ${rotulo}`}
      pie={
        <div className="flex flex-wrap gap-2">
          <Boton variante="secundario" className="flex-1 basis-32" onClick={onCerrar} disabled={guardando} data-cancelar-objetivos>
            Cancelar
          </Boton>
          <Boton className="flex-1 basis-32" onClick={() => void aceptar()} disabled={guardando} data-guardar-objetivos>
            {guardando ? 'Guardando…' : 'Guardar'}
          </Boton>
        </div>
      }
    >
      <div className="flex flex-col gap-3" data-form-objetivos>
        {error && <Alerta tono="rojo">{error}</Alerta>}
        <p className="text-xs text-slate-600">Elige a qué controla cada producto. No cambia cantidades ni inventario.</p>
        {aplicacion.lineas.map((l) => ( /* ui-ok: pocos productos por registro */
          <div key={l.material_id} className="rounded-xl bg-white p-3 ring-1 ring-inset ring-slate-200" data-objetivo-linea={l.material_id}>
            <p className="mb-1 text-[15px] font-medium text-slate-900">{nombreProducto(l.material_id)}</p>
            <SelectorObjetivos
              compacto
              catalogo={catalogo}
              locales={locales}
              seleccion={porProducto[l.material_id] ?? []}
              onCambiar={(ids) => setPorProducto((x) => ({ ...x, [l.material_id]: ids }))}
              onAgregado={(o) => setLocales((x) => [...x, o])}
              titulo={`Objetivo de ${nombreProducto(l.material_id)}`}
            />
          </div>
        ))}
      </div>
    </Modal>
  )
}
