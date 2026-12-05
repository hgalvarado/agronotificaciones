'use client'

/**
 * «Tanques»: los tanques fijos asignados a la estación, una fila compacta por tanque con su nivel, saldo y el motor conectado.
 * Tocar la fila abre el detalle (lo último que se recibió) con la acción «Recibir diésel» en ese tanque. Arriba, el botón grande
 * «Recibir diésel» y «Devolver a bodega» (sql/155); quien tiene «Configurar» ve además «Administrar tanques».
 */

import { Boton } from '@/components/ui/Primitivos'
import { Modal } from '@/components/ui/Modal'
import { formatearFechaHoraCorta } from '@/lib/estados'
import { cantidad } from '@/lib/fertirriego/calculos'
import { nombreQuien, quienAjuste, textoAjuste, type EstadoMotores, type TanqueFijo } from '@/lib/motores/estado'
import { semaforoTanque } from '@/lib/motores/senales'
import { FilaToque } from './ElementosMotor'
import { MedidorTanque } from './MedidorTanque'

export function PestanaTanques({
  tanques,
  saldoDe,
  avisoCuadreDe,
  codigoMotor,
  puedeRecibir,
  puedeConfigurar,
  onRecibir,
  onDevolver,
  onAbrir,
  onAdministrar,
}: {
  tanques: TanqueFijo[]
  saldoDe: (id: string) => number
  /** sql/194: «Revisar: no cuadra con el visor (…)» si el tanque no cuadra; null si cuadra. */
  avisoCuadreDe?: (id: string) => string | null
  codigoMotor: (equipoId: string | null) => string | null
  puedeRecibir: boolean
  puedeConfigurar: boolean
  onRecibir: () => void
  /** sql/155: devolver diésel del tanque a bodega. */
  onDevolver: () => void
  onAbrir: (id: string) => void
  onAdministrar: () => void
}) {
  return (
    <div className="flex flex-col gap-2" data-pestana-tanques>
      {puedeRecibir && tanques.length > 0 && (
        <Boton className="min-h-14 w-full text-base" onClick={onRecibir} data-recibir-diesel>
          Recibir combustible
        </Boton>
      )}
      {puedeRecibir && tanques.some((t) => saldoDe(t.id) > 0) && (
        <Boton variante="secundario" className="min-h-11 w-full" onClick={onDevolver} data-devolver-diesel>
          Devolver a bodega
        </Boton>
      )}
      {tanques.length === 0 && (
        <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500 ring-1 ring-inset ring-slate-200" data-sin-tanques>
          {puedeConfigurar ? 'Sin tanques. Asigna uno.' : 'Sin tanques en esta estación.'}
        </p>
      )}
      <div className="flex flex-col gap-1.5">
        {tanques.map((t) => {
          const saldo = saldoDe(t.id)
          const sem = semaforoTanque(saldo, t.capacidad_gal)
          const motor = codigoMotor(t.motor_equipo_id)
          const cuadre = avisoCuadreDe?.(t.id) ?? null
          return (
            <FilaToque
              key={t.id}
              atributos={{ 'data-tanque': t.nombre, 'data-destino': t.id, ...(cuadre ? { 'data-tanque-descuadre': 'si' } : {}) }}
              nivel={cuadre && sem.nivel === 'verde' ? 'amarillo' : sem.nivel}
              titulo={t.nombre}
              linea2={<MedidorTanque saldo={saldo} capacidad={t.capacidad_gal} />}
              linea3={cuadre ?? (motor ? `Motor ${motor}` : 'Sin motor')}
              onToque={() => onAbrir(t.id)}
            />
          )
        })}
      </div>
      {puedeConfigurar && (
        <Boton variante="secundario" className="min-h-11" onClick={onAdministrar} data-administrar-tanques>
          Administrar tanques
        </Boton>
      )}
    </div>
  )
}

export function DetalleTanque({
  tanque,
  saldo,
  motor,
  estado,
  puedeRecibir,
  puedeCambiar = false,
  puedeAlinear = false,
  onRecibir,
  onDevolver,
  onCambiar,
  onAlinear,
  onCerrar,
}: {
  tanque: TanqueFijo
  saldo: number
  motor: string | null
  estado: EstadoMotores
  puedeRecibir: boolean
  /** sql/179: cambiar el motor que usa este tanque. */
  puedeCambiar?: boolean
  /** sql/188: alinear el saldo con el visor (administrador o «Configurar»). */
  puedeAlinear?: boolean
  onAlinear?: () => void
  onRecibir: () => void
  onDevolver: () => void
  onCambiar?: () => void
  onCerrar: () => void
}) {
  const sem = semaforoTanque(saldo, tanque.capacidad_gal)
  // Últimas entradas: recepciones y ajustes contra el visor. Orden: lo último GUARDADO primero (193: una recepción con fecha
  // anterior también se ve arriba al guardarla); cada una muestra la fecha del hecho (dd/mm/aaaa hh:mm, Honduras).
  const recientes = [
    ...estado.recepciones
      .filter((r) => r.tanque_id === tanque.id && !r.anulado_at)
      .map((r) => ({ id: `r${r.id}`, ts: r.fecha_hora, orden: r.recibido_en ?? r.fecha_hora, linea: `+${cantidad(r.galones)} gal`, quien: nombreQuien(estado, r.registrado_por) ?? '', nota: null as string | null })),
    ...(estado.ajustes ?? [])
      .filter((a) => a.tanque_id === tanque.id)
      .map((a) => ({ id: `j${a.id}`, ts: a.fecha_hora, orden: a.fecha_hora, linea: `${a.cantidad > 0 ? '+' : '−'}${cantidad(Math.abs(a.cantidad))} gal`, quien: quienAjuste(a), nota: textoAjuste(a) as string | null })),
  ]
    .sort((x, y) => Date.parse(y.orden) - Date.parse(x.orden))
    .slice(0, 6)
    // guardada más de una hora después de su fecha (p. ej. una recepción de ayer anotada hoy): se dice cuándo se guardó
    .map((r) => ({ ...r, guardadoDespues: Date.parse(r.orden) - Date.parse(r.ts) > 3_600_000 }))
  return (
    <Modal abierto titulo={`Tanque ${tanque.nombre}`} onCerrar={onCerrar}>
      <div className="flex flex-col gap-2" data-detalle-tanque={tanque.nombre}>
        <FilaToque nivel={sem.nivel} titulo="Nivel" linea2={<MedidorTanque saldo={saldo} capacidad={tanque.capacidad_gal} grande />} linea3={motor ? `Motor ${motor}` : 'Sin motor'} />
        <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Últimas entradas</p>
        {recientes.length === 0 && <p className="text-sm text-slate-500">Sin entradas en 45 días.</p>}
        {recientes.map((r) => (
          <p key={r.id} className="text-sm text-slate-700" data-entrada-tanque={r.id}>
            <strong className="tabular-nums text-slate-900">{r.linea}</strong> · {formatearFechaHoraCorta(r.ts)}{r.quien ? ` · ${r.quien}` : ''}
            {r.guardadoDespues ? <span className="block text-xs text-slate-500">Guardado el {formatearFechaHoraCorta(r.orden)}</span> : null}
            {r.nota ? <span className="block text-xs text-slate-500">{r.nota}</span> : null}
          </p>
        ))}
        {puedeRecibir && (
          <Boton className="mt-1 min-h-14 w-full text-base" onClick={onRecibir} data-recibir-en-tanque>
            Recibir combustible
          </Boton>
        )}
        {puedeRecibir && saldo > 0 && (
          <Boton variante="secundario" className="min-h-11 w-full" onClick={onDevolver} data-devolver-en-tanque>
            Devolver a bodega
          </Boton>
        )}
        {puedeCambiar && onCambiar && (
          <Boton variante="secundario" className="min-h-11 w-full" onClick={onCambiar} data-cambiar-motor-tanque>
            Cambiar de motor
          </Boton>
        )}
        {puedeAlinear && onAlinear && (
          <Boton variante="secundario" className="min-h-11 w-full" onClick={onAlinear} data-alinear-visor-tanque>
            Alinear con el visor
          </Boton>
        )}
        <Boton variante="fantasma" className="min-h-11" onClick={onCerrar}>
          Regresar
        </Boton>
      </div>
    </Modal>
  )
}
