'use client'

/**
 * «Historial de movimientos» de un tanque (sql/198): todo lo que entró y salió, el más reciente primero, con el MOTOR de cada
 * movimiento (el que estaba instalado cuando se hizo; «Solo tanque» si no había). Filtros compactos por tipo y por motor.
 * Usa los mismos eventos que el Historial de la estación (lib/motores/movimientos.ts).
 */

import { useMemo, useState } from 'react'
import { formatearFechaHoraCorta } from '@/lib/estados'
import { cantidad } from '@/lib/fertirriego/calculos'
import { nombreQuien, type EstadoMotores } from '@/lib/motores/estado'
import { eventosEstacion, filtrarEventos, type EventoBase, type TipoEvento } from '@/lib/motores/movimientos'
import { DESTINOS_DEVOLUCION } from '@/lib/fertirriego/devolucionBodega'
import { DatoHoja, FilaToque } from './ElementosMotor'

const TIPOS: [TipoEvento, string][] = [
  ['registro', 'Consumos'],
  ['recepcion', 'Recepciones'],
  ['devolucion', 'Devoluciones'],
  ['movimiento', 'Cambios de motor'],
]
const MOV: Record<string, string> = { INSTALADO: 'Motor instalado', CAMBIO_TANQUE: 'Cambio de motor', TRASLADADO: 'Motor movido', RETIRADO: 'Motor retirado', AL_TALLER: 'Al taller', DE_VUELTA: 'De vuelta del taller' }
const LIMITE = 30

export function HistorialTanque({ estado, tanqueId, estacionId, codigoDe }: { estado: EstadoMotores; tanqueId: string; estacionId: string; codigoDe: (id: string) => string }) {
  const [tipos, setTipos] = useState<TipoEvento[]>([])
  const [motor, setMotor] = useState<string | null>(null)
  const [abierta, setAbierta] = useState<string | null>(null)
  const [limite, setLimite] = useState(LIMITE)
  const delTanque = useMemo(() => filtrarEventos(eventosEstacion(estado, estacionId), { tanque: tanqueId }), [estado, estacionId, tanqueId])
  const motores = useMemo(() => [...new Set(delTanque.map((e) => e.motorId).filter((x): x is string => Boolean(x)))], [delTanque])
  const lista = useMemo(() => filtrarEventos(delTanque, { tipos, motores: motor ? [motor] : [] }), [delTanque, tipos, motor])
  const alternarTipo = (t: TipoEvento) => setTipos((l) => (l.includes(t) ? l.filter((x) => x !== t) : [...l, t]))
  const chip = (activo: boolean) => `min-h-11 rounded-lg px-2.5 text-xs font-bold ring-1 ring-inset ${activo ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300'}`

  return (
    <div className="flex flex-col gap-2" data-historial-tanque>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Tipo">
        {TIPOS.map(([t, txt]) => (
          <button key={t} type="button" aria-pressed={tipos.includes(t)} onClick={() => alternarTipo(t)} className={chip(tipos.includes(t))} data-filtro-tipo-tanque={t}>
            {txt}
          </button>
        ))}
      </div>
      {motores.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Motor">
          <button type="button" aria-pressed={motor === null} onClick={() => setMotor(null)} className={chip(motor === null)} data-filtro-motor-tanque="todos">
            Todos
          </button>
          {motores.map((m) => (
            <button key={m} type="button" aria-pressed={motor === m} onClick={() => setMotor(m)} className={chip(motor === m)} data-filtro-motor-tanque={codigoDe(m)}>
              {codigoDe(m)}
            </button>
          ))}
        </div>
      )}
      {lista.length === 0 && <p className="text-sm text-slate-500">Nada con esos filtros.</p>}
      {lista.slice(0, limite).map((e) => (
        <Fila key={e.clave} e={e} estado={estado} codigoDe={codigoDe} abierta={abierta === e.clave} onToque={() => setAbierta((a) => (a === e.clave ? null : e.clave))} />
      ))}
      {lista.length > limite && (
        <button type="button" className="min-h-11 text-sm font-semibold text-brand-700 underline" onClick={() => setLimite((l) => l + LIMITE)} data-ver-mas-tanque>
          Ver más ({lista.length - limite})
        </button>
      )}
    </div>
  )
}

function Fila({ e, estado, codigoDe, abierta, onToque }: { e: EventoBase; estado: EstadoMotores; codigoDe: (id: string) => string; abierta: boolean; onToque: () => void }) {
  const motor = e.motorId ? codigoDe(e.motorId) : e.tipo === 'movimiento' ? codigoDe(e.ref.equipo_id) : 'Solo tanque'
  const signo = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${cantidad(Math.abs(n))} gal`
  const titulo =
    e.tipo === 'registro' ? `Consumo · ${signo(e.galones)}`
    : e.tipo === 'recepcion' ? `Recibido · ${signo(e.galones)}`
    : e.tipo === 'devolucion' ? `Devuelto a ${(DESTINOS_DEVOLUCION.find((d) => d.id === e.ref.destino)?.nombre ?? e.ref.destino).toLowerCase()} · ${signo(e.galones)}`
    : (MOV[e.ref.tipo] ?? e.ref.tipo)
  const quien =
    e.tipo === 'devolucion' ? (e.ref.registrado_por_nombre ?? nombreQuien(estado, e.ref.registrado_por))
    : e.tipo === 'movimiento' ? null
    : nombreQuien(estado, e.ref.registrado_por)
  const linea2 = [
    formatearFechaHoraCorta(e.ts),
    e.tipo === 'registro' ? `${cantidad(e.ref.horas)} h${e.ref.rpm === null ? '' : ` · ${cantidad(e.ref.rpm)} rpm`}` : null,
    quien,
  ].filter(Boolean).join(' · ')
  return (
    <FilaToque
      atributos={{ 'data-mov-tanque': e.tipo, 'data-mov-motor': motor }}
      nivel={e.anulado ? 'gris' : e.tipo === 'recepcion' ? 'verde' : 'info'}
      titulo={
        <span className={`flex flex-wrap items-center gap-1.5 ${e.anulado ? 'line-through opacity-60' : ''}`}>
          {titulo}
          <span className="rounded-md bg-slate-100 px-1.5 text-[11px] font-bold text-slate-700 ring-1 ring-inset ring-slate-300" data-chip-motor>{motor}</span>
        </span>
      }
      linea2={linea2}
      onToque={onToque}
      abierta={abierta}
    >
      <div className="mx-3 mb-2 mt-1 rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200" data-detalle-mov-tanque>
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2">
          <DatoHoja etiqueta="Fecha y hora" valor={formatearFechaHoraCorta(e.ts)} />
          <DatoHoja etiqueta="Motor" valor={motor} />
          {e.tipo !== 'movimiento' && <DatoHoja etiqueta="Cantidad" valor={signo(e.galones)} />}
          {e.tipo === 'registro' && (
            <>
              <DatoHoja etiqueta="Horas" valor={cantidad(e.ref.horas)} />
              <DatoHoja etiqueta="RPM" valor={e.ref.rpm === null ? null : cantidad(e.ref.rpm)} />
              <DatoHoja etiqueta="Visor" valor={`${cantidad(e.ref.visor_ini)} → ${cantidad(e.ref.visor_fin)}`} />
              <DatoHoja etiqueta="Horómetro" valor={`${cantidad(e.ref.horo_ini)} → ${cantidad(e.ref.horo_fin)}`} />
            </>
          )}
          {e.tipo === 'devolucion' && <DatoHoja etiqueta="Saldo después" valor={e.ref.saldo_despues === null ? null : `${cantidad(e.ref.saldo_despues)} gal`} />}
          {e.tipo === 'movimiento' && <DatoHoja etiqueta="Motivo" valor={e.ref.motivo} ancho />}
          {quien && <DatoHoja etiqueta="Registró" valor={quien} />}
        </dl>
        {e.anulado && <p className="mt-2 text-xs font-semibold text-red-700">Anulado</p>}
      </div>
    </FilaToque>
  )
}
