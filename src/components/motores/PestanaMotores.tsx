'use client'

/**
 * «Motores»: los motores de la estación, una tarjeta por motor con su medidor de combustible y su barra de mantenimiento. Tocar la
 * tarjeta abre el detalle; las acciones de todos los días (Registrar día, Recibir combustible) van a la vista en cada motor.
 * «Asignar motor» es secundario y va al final.
 */

import { useMemo, useState } from 'react'
import { Boton } from '@/components/ui/Primitivos'
import { Modal } from '@/components/ui/Modal'
import { IconChevronRight } from '@/components/ui/Icons'
import { cantidad } from '@/lib/fertirriego/calculos'
import { useMemoria } from '@/lib/memoria/useMemoria'
import type { VistaMotor } from '@/lib/motores/vistaMotor'
import type { ReemplazoMotor } from '@/lib/motores/estado'

/** Fecha corta en hora de Honduras (UTC-6) para «En reparación desde …». */
const FECHA_REPARACION = new Intl.DateTimeFormat('es-HN', { timeZone: 'America/Tegucigalpa', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const fechaCortaReparacion = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : FECHA_REPARACION.format(d) }
import { BandaNivel, etiquetaMotor, FilaToque, InsigniaNivel } from './ElementosMotor'
import { BarraMantenimiento } from './BarraMantenimiento'
import { proximoMantenimientoHoro } from '@/lib/motores/mantenimiento'
import { MedidorTanque } from './MedidorTanque'


export type AccionMotor = 'registro' | 'recibir' | 'mover' | 'retirar' | 'reemplazo' | 'mantenimiento' | 'falla' | 'historial'

function TarjetaMotor({ v, puedeRegistrar, onAbrir, onRegistrar, onRecibir }: { v: VistaMotor; puedeRegistrar: boolean; onAbrir: () => void; onRegistrar: () => void; onRecibir: () => void }) {
  const m = v.motor
  // Tarjeta COMPACTA (en el teléfono real una tarjeta larga ocupaba toda la pantalla): nombre, dos barras, los dos botones del día y UNA línea
  // visible que lleva a todo lo demás.
  return (
    <div data-motor={m.codigo} className="overflow-hidden rounded-xl bg-white ring-1 ring-inset ring-slate-200">
      <button type="button" onClick={onAbrir} className="flex w-full items-stretch gap-2 py-2 pl-2.5 pr-2 text-left active:bg-slate-50">
        <BandaNivel nivel={v.ayuda.nivel} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center justify-between gap-2">
            <span className="block min-w-0 truncate text-base font-semibold leading-tight text-slate-900">{etiquetaMotor(m.codigo, m.nombre)}</span>
            {v.ayuda.nivel !== 'gris' && <InsigniaNivel nivel={v.ayuda.nivel} />}
          </span>
          <span className="mt-1 block">
            {m.tanque ? <MedidorTanque saldo={v.saldo} capacidad={m.tanque.capacidad_gal} /> : <span className="text-xs text-slate-600">Sin tanque</span>}
          </span>
          <span className="mt-1 block">
            <BarraMantenimiento horas={v.horas} estimadas={v.estimadas} intervalo={m.intervalo_horas} aviso={m.aviso_horas} proximo={proximoMantenimientoHoro(m.horo_ultimo, m.intervalo_horas, v.horas)} />
          </span>
        </span>
      </button>
      {puedeRegistrar && (
        <div className="grid grid-cols-2 gap-2 px-2.5 pb-2">
          <Boton tamano="sm" className="min-h-12 px-2" onClick={onRegistrar} data-registrar-dia>
            Registrar día
          </Boton>
          {m.tanque && (
            <Boton tamano="sm" variante="secundario" className="min-h-12 px-2" onClick={onRecibir} data-recibir-combustible>
              Llegó combustible
            </Boton>
          )}
        </div>
      )}
      <button type="button" onClick={onAbrir} data-que-mas className="flex min-h-12 w-full items-center justify-between gap-2 bg-brand-50 px-3 text-left text-base font-semibold text-slate-900 active:bg-brand-100">
        ¿Qué más puedo hacer?
        <IconChevronRight className="h-5 w-5 shrink-0 text-brand-700" />
      </button>
    </div>
  )
}

export function PestanaMotores({
  vistas,
  puedeAsignar,
  puedeRegistrar,
  onAsignar,
  onMantenimientoFuera,
  onAbrir,
  onRegistrar,
  onRecibir,
  enReparacion = [],
  puedeReactivar = false,
  onReactivar,
}: {
  vistas: VistaMotor[]
  puedeAsignar: boolean
  puedeRegistrar: boolean
  onAsignar: () => void
  /** Mantenimiento de un motor que no está en ninguna estación (taller, retirado…). Sin valor = sin permiso o sin motores. */
  onMantenimientoFuera?: () => void
  onAbrir: (equipoId: string) => void
  onRegistrar: (equipoId: string) => void
  onRecibir: (equipoId: string) => void
  /** sql/160: motores de esta estación en reparación con un reemplazo temporal. */
  enReparacion?: ReemplazoMotor[]
  puedeReactivar?: boolean
  onReactivar?: (equipoId: string) => void
}) {
  // Orden propio de cada persona (el que más usa, primero): se recuerda en su equipo; los motores nuevos van al final
  const [orden, fijarOrden] = useMemoria<string[]>('motores-orden', [])
  const [ordenando, setOrdenando] = useState(false)
  const lista = useMemo(() => {
    const pos = (id: string) => { const i = orden.indexOf(id); return i < 0 ? Number.MAX_SAFE_INTEGER : i }
    return vistas.map((v, i) => ({ v, i })).sort((a, b) => pos(a.v.motor.equipo_id) - pos(b.v.motor.equipo_id) || a.i - b.i).map((x) => x.v)
  }, [vistas, orden])
  const mover = (id: string, d: -1 | 1) => {
    const ids = lista.map((x) => x.motor.equipo_id)
    const i = ids.indexOf(id), j = i + d
    if (i < 0 || j < 0 || j >= ids.length) return
    ;[ids[i], ids[j]] = [ids[j], ids[i]]
    fijarOrden(ids)
  }
  return (
    <div className="flex flex-col gap-2" data-pestana-motores>
      {vistas.length === 0 && (
        <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500 ring-1 ring-inset ring-slate-200" data-sin-motores>
          {puedeAsignar ? 'Sin motores. Asigna uno.' : 'Sin motores en esta estación.'}
        </p>
      )}
      <div data-motores className="flex flex-col gap-2">
        {lista.map((v, k) => (
          <div key={v.motor.equipo_id} data-destino={v.motor.equipo_id} className="flex items-stretch gap-1.5">
            <div className="min-w-0 flex-1">
          <TarjetaMotor
            v={v}
            puedeRegistrar={puedeRegistrar}
            onAbrir={() => onAbrir(v.motor.equipo_id)}
            onRegistrar={() => onRegistrar(v.motor.equipo_id)}
            onRecibir={() => onRecibir(v.motor.equipo_id)}
          />
            </div>
            {ordenando && (
              <div className="flex shrink-0 flex-col justify-center gap-1">
                <button type="button" disabled={k === 0} onClick={() => mover(v.motor.equipo_id, -1)} aria-label="Subir" className="min-h-11 min-w-11 rounded-lg bg-white text-lg text-slate-700 ring-1 ring-inset ring-slate-300 disabled:opacity-30" data-subir-motor>▲</button>
                <button type="button" disabled={k === lista.length - 1} onClick={() => mover(v.motor.equipo_id, 1)} aria-label="Bajar" className="min-h-11 min-w-11 rounded-lg bg-white text-lg text-slate-700 ring-1 ring-inset ring-slate-300 disabled:opacity-30" data-bajar-motor>▼</button>
              </div>
            )}
          </div>
        ))}
      </div>
      {lista.length > 1 && (
        <button type="button" onClick={() => setOrdenando((o) => !o)} className="min-h-11 self-center rounded-lg px-3 text-sm font-medium text-slate-600 underline" data-ordenar-motores>
          {ordenando ? 'Listo' : 'Cambiar el orden de los motores'}
        </button>
      )}
      {enReparacion.length > 0 && (
        <div className="flex flex-col gap-2" data-en-reparacion>
          {enReparacion.map((r) => (
            <div key={r.id} className="flex flex-col gap-2 rounded-xl bg-amber-50 p-3 ring-1 ring-inset ring-amber-600/30" data-reparacion={r.danado_codigo ?? r.motor_danado}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                <p className="text-base font-bold text-amber-950">🔧 {r.danado_codigo ?? 'Motor'} · En reparación</p>
                <p className="text-xs font-semibold text-amber-900">desde {fechaCortaReparacion(r.desde)}</p>
              </div>
              <p className="text-sm text-amber-900">
                Lo reemplaza <strong>{r.sustituto_codigo ?? 'otro motor'}</strong>
                {r.origen_estacion ? ` (de ${r.origen_estacion})` : ' (de repuesto)'}.
              </p>
              {puedeReactivar && onReactivar && (
                <Boton className="min-h-12" onClick={() => onReactivar(r.motor_danado)} data-reactivar-motor>
                  Ya está reparado · Reactivar
                </Boton>
              )}
            </div>
          ))}
        </div>
      )}
      {puedeAsignar && (
        <button type="button" onClick={onAsignar} className="min-h-11 self-center rounded-lg px-3 text-sm font-medium text-brand-700 underline" data-asignar-motor>
          Asignar motor
        </button>
      )}
      {onMantenimientoFuera && (
        <button type="button" onClick={onMantenimientoFuera} className="min-h-11 self-center rounded-lg px-3 text-sm font-medium text-brand-700 underline" data-mant-fuera>
          Mantenimiento a un motor que está fuera (taller)
        </button>
      )}
    </div>
  )
}

/** Detalle de un motor: el medidor y la barra con su dato, y, solo aquí, las acciones menos frecuentes. */
export function DetalleMotor({
  vista,
  puedeRegistrar,
  puedeMover,
  puedeRetirar,
  puedeReemplazar = false,
  puedeMantenimiento,
  puedeReportarFalla = false,
  onAccion,
  onCerrar,
}: {
  vista: VistaMotor
  puedeRegistrar: boolean
  puedeMover: boolean
  puedeRetirar: boolean
  /** sql/160: reemplazo temporal (retirar + recibir o mover). */
  puedeReemplazar?: boolean
  puedeMantenimiento: boolean
  /** sql/236: quien registra puede reportar una falla o arreglo (no reinicia el contador). */
  puedeReportarFalla?: boolean
  onAccion: (a: AccionMotor) => void
  onCerrar: () => void
}) {
  const { motor, ayuda } = vista
  const instalado = motor.estado === 'EN_ESTACION'
  return (
    <Modal abierto titulo={`Motor ${motor.codigo}`} onCerrar={onCerrar}>
      <div className="flex flex-col gap-2" data-detalle-motor={motor.codigo}>
        <p className="text-xs text-slate-600">
          {motor.nombre}
          {motor.modelo ? ` · ${motor.modelo}` : ''}
        </p>
        <h3 className="mt-1 text-lg font-semibold text-slate-900">Lo que puedes hacer con este motor</h3>
        <ul className="flex flex-col gap-2" data-acciones-motor>
          {[
            { id: 'historial', ver: true, titulo: 'Ver lo registrado de este motor', texto: 'Días, combustible, fallas y mantenimientos.', dato: 'data-historial-motor' },
            { id: 'falla', ver: puedeReportarFalla, titulo: 'Registrar una falla o reparación', texto: 'Banda, fuga, ruido… queda anotado. No reinicia el mantenimiento.', dato: 'data-reportar-falla' },
            { id: 'mantenimiento', ver: puedeMantenimiento, titulo: 'Registrar mantenimiento programado', texto: 'Preventivo: cambio de filtros y aceite. El contador vuelve a 0.', dato: 'data-registrar-mantenimiento' },
            { id: 'reemplazo', ver: instalado && puedeReemplazar, titulo: 'Motor dañado: poner otro en su lugar', texto: 'Este queda en reparación y otro trabaja con el mismo tanque.', dato: 'data-reemplazo-motor' },
            { id: 'mover', ver: instalado && puedeMover, titulo: 'Pasar el motor a otra estación', texto: 'Se lo lleva otra estación; el tanque se queda aquí.', dato: 'data-mover-motor' },
            { id: 'retirar', ver: instalado && puedeRetirar, titulo: 'Sacar el motor de la estación', texto: 'Ya no trabaja aquí (taller, retiro…).', dato: 'data-retirar-motor' },
          ]
            .filter((x) => x.ver)
            .map((x, i) => (
              <li key={x.id}>
                <button type="button" onClick={() => onAccion(x.id as AccionMotor)} {...{ [x.dato]: '' }} className="flex min-h-14 w-full items-center gap-3 rounded-xl bg-white px-3 py-2 text-left ring-1 ring-inset ring-slate-300 active:bg-slate-50">
                  <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-700 text-sm font-bold text-white">{i + 1}</span>
                  <span className="min-w-0">
                    <span className="block text-base font-semibold leading-tight text-slate-900">{x.titulo}</span>
                    <span className="block text-sm leading-snug text-slate-700">{x.texto}</span>
                  </span>
                </button>
              </li>
            ))}
        </ul>
        <h3 className="mt-2 text-base font-semibold text-slate-900">Cómo está el motor</h3>
        <FilaToque
          nivel={ayuda.mantenimiento.nivel}
          titulo="Mantenimiento"
          linea2={<BarraMantenimiento horas={vista.horas} estimadas={vista.estimadas} intervalo={motor.intervalo_horas} aviso={motor.aviso_horas} proximo={proximoMantenimientoHoro(motor.horo_ultimo, motor.intervalo_horas, vista.horas)} />}
          linea3={`${cantidad(vista.horas)} h desde el último${vista.estimadas > 0 ? ` · ${cantidad(vista.estimadas)} h estimadas` : ''}`}
        />
        {ayuda.registro && (
          <FilaToque
            nivel={ayuda.registro.nivel}
            titulo="Registro del día"
            linea2={ayuda.registro.texto}
            linea3={motor.horo_ultimo !== null ? `Horómetro ${cantidad(motor.horo_ultimo)}${motor.visor_ultimo !== null ? ` · visor ${cantidad(motor.visor_ultimo)} gal` : ''}` : undefined}
          />
        )}
        {ayuda.tanque && (
          <FilaToque nivel={ayuda.tanque.nivel} titulo={motor.tanque ? `Tanque ${motor.tanque.nombre}` : 'Tanque'} linea2={<MedidorTanque saldo={vista.saldo} capacidad={motor.tanque?.capacidad_gal ?? null} grande />} />
        )}

        <Boton variante="fantasma" className="min-h-11" onClick={onCerrar}>
          Regresar
        </Boton>
      </div>
    </Modal>
  )
}
