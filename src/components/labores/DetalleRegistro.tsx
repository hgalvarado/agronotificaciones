'use client'

/**
 * Un registro de labor ya guardado: corregir, anular o eliminar por completo. Qué botones salen lo decide la base
 * (banderas `puede_*` del registro, según la matriz de permisos y la zona); aquí no se mira ningún rol.
 */

import { useState } from 'react'
import { Alerta, Boton, Campo, Entrada } from '@/components/ui/Primitivos'
import { Modal } from '@/components/ui/Modal'
import type { RegistroLabor } from '@/lib/labores/laboresPura'
import { anularRegistro, eliminarCompleto, huboFalloDeRed, mensajeError } from '@/lib/labores/labores'

type Paso = 'ver' | 'anular' | 'eliminar'
const num = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',')

export function DetalleRegistro({ registro: r, laborNombre, esAdmin, onCerrar, onCorregir, onHecho }: {
  registro: RegistroLabor
  laborNombre: string
  /** El administrador puede eliminar por completo sin escribir motivo (la base lo decide igual). */
  esAdmin?: boolean
  onCerrar: () => void
  onCorregir: () => void
  onHecho: (mensaje: string) => void
}) {
  const [paso, setPaso] = useState<Paso>('ver')
  const [motivo, setMotivo] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const letras = motivo.trim().length
  const ok = letras >= 10 || (paso !== 'ver' && Boolean(esAdmin))

  async function ejecutar() {
    if (!ok || trabajando) return
    setTrabajando(true); setError(null)
    try {
      if (paso === 'anular') { await anularRegistro(r.id, motivo.trim()); onHecho('Anulado.') }
      else { await eliminarCompleto(r.id, motivo.trim()); onHecho('Eliminado por completo.') }
    } catch (e) {
      setError(huboFalloDeRed(e) ? 'Necesitas señal para esto.' : mensajeError(e)); setTrabajando(false)
    }
  }

  return (
    <Modal abierto onCerrar={onCerrar} titulo={laborNombre}>
      <div className="flex flex-col gap-3" data-detalle-registro>
        {error && <Alerta tono="rojo">{error}</Alerta>}
        <div className="rounded-xl bg-slate-50 px-3 py-2 text-base text-slate-800">
          <p className="font-semibold">{r.fecha.slice(8, 10)}/{r.fecha.slice(5, 7)}/{r.fecha.slice(0, 4)}</p>
          <p>{num(Number(r.personas))} personas · {num(Number(r.area_mz))} mz</p>
          {r.nota && <p className="text-sm text-slate-600">{r.nota}</p>}
          {r.creado_por_nombre && <p className="text-sm text-slate-600">Registró: {r.creado_por_nombre}</p>}
          {r.corregido && <p className="text-sm font-semibold text-amber-700">Corregido</p>}
          {r.pendiente && <p className="text-sm font-semibold text-sky-700" data-pendiente>Guardado en el teléfono: se envía cuando haya señal.</p>}
        </div>

        {paso === 'ver' && r.pendiente && <p className="text-center text-slate-600">Cuando se envíe podrás corregirlo o anularlo.</p>}
        {paso === 'ver' && !r.pendiente && (
          <div className="flex flex-col gap-2">
            {r.puede_corregir && <Boton type="button" tamano="lg" onClick={onCorregir} data-corregir>Corregir</Boton>}
            {r.puede_anular && <Boton type="button" tamano="lg" variante="secundario" onClick={() => setPaso('anular')} data-anular>Anular</Boton>}
            {r.puede_eliminar && <Boton type="button" tamano="lg" variante="peligro" onClick={() => setPaso('eliminar')} data-eliminar-completo>Eliminar por completo</Boton>}
            {!r.puede_corregir && !r.puede_anular && !r.puede_eliminar && <p className="text-center text-slate-600">No tienes permiso para cambiar este registro.</p>}
          </div>
        )}

        {paso !== 'ver' && (
          <div className="flex flex-col gap-3">
            <Alerta tono={paso === 'eliminar' ? 'rojo' : 'ambar'}>
              {paso === 'anular' ? 'El registro dejará de contar, pero queda guardado como anulado.' : 'Se borra del todo y NO se puede deshacer. Queda una copia de auditoría en AGL.'}
            </Alerta>
            <Campo etiqueta="Motivo" requerido ayuda={esAdmin ? 'Como administrador puedes dejarlo vacío.' : `Mínimo 10 letras (${letras}/10)`} ayudaVisible>
              <Entrada value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} data-motivo />
            </Campo>
            <div className="flex justify-end gap-2">
              <Boton type="button" variante="secundario" onClick={() => { setPaso('ver'); setMotivo(''); setError(null) }} disabled={trabajando}>Regresar</Boton>
              <Boton type="button" tamano="lg" variante={paso === 'eliminar' ? 'peligro' : 'primario'} onClick={ejecutar} disabled={!ok || trabajando} data-confirmar>
                {trabajando ? 'Un momento…' : paso === 'anular' ? 'Anular' : 'Eliminar por completo'}
              </Boton>
            </div>
          </div>
        )}
      </div>
    </Modal>
  )
}
