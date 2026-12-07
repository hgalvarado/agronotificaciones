'use client'

/**
 * Paso 2: el cronograma del lote. Una tarjeta por labor con barra de avance (mz hechas de mz totales), la fecha que toca,
 * los jornales necesarios y los días ya trabajados. Tocar una tarjeta abre el registro. «Hice otra labor» registra algo fuera de plan.
 */

import { useMemo, useState } from 'react'
import { Alerta, Boton, Insignia, type Tono } from '@/components/ui/Primitivos'
import { ordenPrioridad, planDeLote, textoDdt, type EstadoLabor, type FilaPlan, type LoteTurno, type RegistroLabor } from '@/lib/labores/laboresPura'
import type { EstadoLabores } from '@/lib/labores/labores'
import { FormRegistro } from './FormRegistro'
import { DetalleRegistro } from './DetalleRegistro'
import type { PuedeLabores } from './PantallaLabores'

const ESTADO: Record<EstadoLabor, { texto: string; tono: Tono }> = {
  atrasada: { texto: 'Atrasada', tono: 'rojo' },
  hoy: { texto: 'Hoy', tono: 'ambar' },
  en_curso: { texto: 'En curso', tono: 'azul' },
  proxima: { texto: 'Próxima', tono: 'gris' },
  completa: { texto: 'Hecha', tono: 'verde' },
}

const corta = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}` : '—')
const num = (n: number) => String(Math.round(n * 100) / 100).replace('.', ',')

export function CronogramaLote({ lote, estado, hoy, usuarioId, puede, onCambio }: {
  lote: LoteTurno
  estado: EstadoLabores
  hoy: string
  usuarioId: string
  puede: PuedeLabores
  onCambio: (mensaje: string) => void
}) {
  const filas = useMemo(() => ordenPrioridad(planDeLote(lote, estado.catalogo, estado.registros, hoy)), [lote, estado, hoy])
  const [registrando, setRegistrando] = useState<{ laborId: string | null; corrigiendo?: RegistroLabor } | null>(null)
  const [viendo, setViendo] = useState<RegistroLabor | null>(null)
  const puedeRegistrar = puede.registrar && lote.puede_registrar !== false

  return (
    <div className="flex flex-col gap-3" data-cronograma>
      <div className="grid grid-cols-3 gap-2 rounded-2xl border border-slate-200/80 bg-white p-3 text-center">
        <Dato t="Área" v={`${lote.area_mz ?? '—'} mz`} />
        <Dato t={lote.origen === 'trasplante' ? 'Siembra real' : 'Siembra (plan)'} v={corta(lote.fecha_siembra)} />
        <Dato t={lote.partes && lote.partes.length > 1 ? `Variedades (${lote.partes.length} partes)` : 'Variedad'} v={lote.variedad ?? '—'} />
      </div>

      {lote.siembra_dudosa && (
        <Alerta tono="ambar"><span data-siembra-dudosa>Falta la fecha de siembra correcta: el Plan de Siembra dice {lote.siembra_dudosa.slice(8, 10)}/{lote.siembra_dudosa.slice(5, 7)}/{lote.siembra_dudosa.slice(0, 4)}, que está fuera de la temporada. Pide corregirla en el Plan de Siembra de AGL; mientras tanto no se marcan labores atrasadas.</span></Alerta>
      )}
      {!lote.siembra_dudosa && !lote.fecha_siembra && (
        <Alerta tono="ambar"><span data-sin-siembra>Este lote todavía no tiene fecha de siembra: las fechas de las labores se calculan cuando la tenga.</span></Alerta>
      )}
      {puedeRegistrar && (
        <Boton type="button" tamano="lg" onClick={() => setRegistrando({ laborId: null })} data-otra-labor>Hice otra labor</Boton>
      )}

      {filas.length === 0 && <p className="rounded-2xl border border-slate-200 bg-white p-4 text-center text-slate-600">Este lote no tiene labores planificadas.</p>}

      <ul className="flex flex-col gap-2">
        {filas.map((f) => <Tarjeta key={`${f.labor.id}${f.fueraDePlan ? '*' : ''}`} f={f} puedeRegistrar={puedeRegistrar} onTocar={() => setRegistrando({ laborId: f.labor.id })} onDia={setViendo} />)}
      </ul>

      {viendo && (
        <DetalleRegistro registro={viendo} laborNombre={estado.catalogo.find((l) => l.id === viendo.labor_id)?.nombre ?? viendo.labor_id} esAdmin={estado.permisos?.es_admin}
          onCerrar={() => setViendo(null)}
          onCorregir={() => { setRegistrando({ laborId: viendo.labor_id, corrigiendo: viendo }); setViendo(null) }}
          onHecho={(m) => { setViendo(null); onCambio(m) }} />
      )}

      {registrando && (
        <FormRegistro lote={lote} estado={estado} hoy={hoy} usuarioId={usuarioId} laborInicial={registrando.laborId} corrigiendo={registrando.corrigiendo} esAdmin={estado.permisos?.es_admin}
          onCerrar={() => setRegistrando(null)}
          onGuardado={(m) => { setRegistrando(null); onCambio(m) }} />
      )}
    </div>
  )
}

function Dato({ t, v }: { t: string; v: string }) {
  return <div className="min-w-0"><p className="text-xs text-slate-500">{t}</p><p className="truncate text-base font-semibold text-slate-900">{v}</p></div>
}

function Tarjeta({ f, puedeRegistrar, onTocar, onDia }: { f: FilaPlan; puedeRegistrar: boolean; onTocar: () => void; onDia: (r: RegistroLabor) => void }) {
  const e = ESTADO[f.estado]
  const pct = f.areaPlan > 0 ? Math.min(100, Math.round((f.hechas / f.areaPlan) * 100)) : f.hechas > 0 ? 100 : 0
  const color = f.estado === 'completa' ? 'bg-brand-600' : f.estado === 'atrasada' ? 'bg-red-500' : 'bg-sky-500'
  return (
    <li className="rounded-2xl border border-slate-200/80 bg-white shadow-sm">
      <button type="button" disabled={!puedeRegistrar} onClick={onTocar} data-labor={f.labor.id} data-estado={f.estado}
        className="flex w-full flex-col gap-2 rounded-2xl p-3 text-left active:bg-slate-50 disabled:active:bg-white">
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="block text-lg font-semibold leading-tight text-slate-900">{f.labor.nombre}</span>
            <span className="text-sm text-slate-600">
              {f.fueraDePlan ? (f.diasTrabajados.length ? `Hecha el ${corta(f.diasTrabajados[f.diasTrabajados.length - 1].fecha)}` : 'Registrada') : `${f.dia ?? ''} ${corta(f.fecha)} · ${textoDdt(f.labor.ddt)}`}
            </span>
          </span>
          <span className="flex flex-col items-end gap-1">
            {f.fueraDePlan ? <Insignia tono="violeta">Fuera de plan</Insignia> : <Insignia tono={e.tono}>{e.texto}</Insignia>}
          </span>
        </span>
        <span className="h-3 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden>
          <span className={`block h-full rounded-full ${color}`} style={{ width: `${pct}%` }} />
        </span>
        <span className="flex flex-wrap justify-between gap-x-3 text-sm text-slate-700">
          <span>{f.fueraDePlan ? `${num(f.hechas)} mz hechas` : `${num(f.hechas)} de ${num(f.areaPlan)} mz${f.hechas > f.areaPlan + 0.005 ? ' (pasó del área)' : ''}`}</span>
          {!f.fueraDePlan && f.estado !== 'completa' && <span>Faltan {num(f.qpmPlan * f.pendientes)} personas-día</span>}
          {f.qpmReal !== null && (
            <span className={f.semaforo === 'rojo' ? 'font-semibold text-red-700' : f.semaforo === 'ambar' ? 'font-semibold text-amber-700' : 'font-semibold text-brand-800'}>
              {num(f.qpmReal)} personas por mz (plan {num(f.qpmPlan)})
            </span>
          )}
        </span>
      </button>
      {f.diasTrabajados.length > 0 && (
        <span className="flex flex-wrap gap-1.5 px-3 pb-3" data-dias>
          {f.diasTrabajados.map((d) => (
            <button key={d.registro.id} type="button" onClick={() => onDia(d.registro)} data-dia-registro={d.registro.id}
              className="min-h-11 rounded-lg bg-slate-100 px-3 text-sm text-slate-800 active:bg-slate-200">
              {corta(d.fecha)} · {num(d.personas)} pers · {num(d.area)} mz{d.registro.corregido ? ' · corregido' : ''}{d.registro.pendiente ? ' · sin enviar' : ''}
            </button>
          ))}
        </span>
      )}
    </li>
  )
}
