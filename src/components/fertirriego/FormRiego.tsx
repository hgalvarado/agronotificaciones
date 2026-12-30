'use client'

/** «Regar» (sql/266): un riego sin fertilizante de UN turno, en una sola pantalla, tocando o hablando. */
import { useState } from 'react'
import { Contador } from '@/components/campo/kit'
import { BotonHablar } from '@/components/ui/BotonHablar'
import { Modal } from '@/components/ui/Modal'
import { Alerta } from '@/components/ui/Primitivos'
import { avisoDeTurno, ordenarTurnos } from '@/lib/fertirriego/fichaTurno'
import { crearOperacion } from '@/lib/fertirriego/operaciones'
import type { EstadoCampo, Estacion, Operacion } from '@/lib/fertirriego/tipos'
import { obtenerUbicacion } from '@/lib/fertirriego/ubicacion'
import { hoyIso } from '@/lib/fechas/zona'
import { motivosConPendientes, useRiegos } from '@/lib/riego/datos'
import { entenderRiego, mismoMotivo } from '@/lib/riego/voz'
import { FichaTurno } from './FichaTurno'

const haceDias = (n: number) => new Date(Date.parse(`${hoyIso()}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)
// 0.33 → «20 min», 1.5 → «1 h 30 min»
const enMinutos = (h: number) => {
  const min = Math.round(h * 60)
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`
}
const numero = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 })

export function FormRiego({
  estado,
  estacion,
  usuarioId,
  cola,
  registrar,
  onCerrar,
  onGuardado,
}: {
  estado: EstadoCampo
  estacion: Estacion
  usuarioId: string
  cola: Operacion[]
  registrar: (...ops: Operacion[]) => Promise<void>
  onCerrar: () => void
  onGuardado: (mensaje: string) => void
}) {
  // El mismo orden de «Aplicar»: primero el ciclo en curso
  const turnos = ordenarTurnos(estado.turnos.filter((t) => t.estacion_id === estacion.id && t.activo !== false), hoyIso())
  const ids = turnos.map((t) => t.turno)
  const [desde] = useState(() => haceDias(2))
  const { datos } = useRiegos(usuarioId, desde, 0)
  const motivos = motivosConPendientes(datos?.motivos ?? [], cola)
  const [fecha, setFecha] = useState(hoyIso)
  const [turnoId, setTurnoId] = useState(turnos.length === 1 ? turnos[0].id : '')
  const [horas, setHoras] = useState(1)
  const [motivo, setMotivo] = useState('')
  const [nuevoMotivo, setNuevoMotivo] = useState<string | null>(null)
  const [variosDichos, setVariosDichos] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // Lo hablado solo cambia lo que se entendió: lo demás queda como estaba
  const oir = (texto: string) => {
    const e = entenderRiego(texto, ids, motivos)
    setVariosDichos(e.turnos.length > 1)
    // Con dos turnos dichos no se adivina: se borra el elegido para que toquen cuál
    if (e.turnos.length) setTurnoId(e.turnos.length === 1 ? (turnos.find((t) => t.turno === e.turnos[0])?.id ?? '') : '')
    if (e.horas !== null) setHoras(e.horas)
    if (e.motivo) setMotivo(mismoMotivo(e.motivo, motivos) ?? e.motivo)
    if (e.dia) setFecha(haceDias(e.dia))
    if (e.fecha) {
      const resto = `${String(e.fecha.mes).padStart(2, '0')}-${String(e.fecha.dia).padStart(2, '0')}`
      const anio = Number(hoyIso().slice(0, 4))
      // «27 de diciembre» dicho en enero es del año pasado
      setFecha(`${anio}-${resto}` > hoyIso() ? `${anio - 1}-${resto}` : `${anio}-${resto}`)
    }
  }

  // Si ya existe (aunque lo escriban distinto) se elige ese: nada de motivos repetidos
  const agregar = () => {
    const nombre = (nuevoMotivo ?? '').trim().replace(/\s+/g, ' ')
    if (nombre.length < 3) return
    setMotivo(mismoMotivo(nombre, motivos) ?? nombre.charAt(0).toUpperCase() + nombre.slice(1))
    setNuevoMotivo(null)
  }
  const opciones = motivo && !mismoMotivo(motivo, motivos) ? [...motivos, motivo] : motivos

  const turno = turnos.find((t) => t.id === turnoId)
  const yaEseDia = (datos?.filas ?? []).filter((f) => f.turno_ciclo_id === turnoId && f.fecha === fecha && f.origen === 'Riego').reduce((s, f) => s + f.horas, 0)
  const otroCiclo = turno ? avisoDeTurno(turno, turnos, hoyIso())?.replace('aplicaste', 'regaste') : null
  const falta = !turno
    ? 'Falta: qué turno regaste.'
    : !(horas > 0 && horas <= 24)
      ? 'Pon las horas: más de 0 y hasta 24.'
      : !motivo
        ? 'Falta: el motivo.'
        : !fecha || fecha > hoyIso()
          ? 'La fecha no puede ser futura.'
          : ''

  async function guardar() {
    if (falta || !turno || guardando) return
    setGuardando(true)
    setError(null)
    try {
      const u = await obtenerUbicacion()
      await registrar(
        crearOperacion('riego', { estacion_id: estacion.id, turno_ciclo_id: turno.id, fecha, horas, motivo }, { ubicacion: u.tipo === 'ok' ? u.ubicacion : null, resumen: `Riego · ${turno.turno} · ${numero(horas)} h · ${motivo}` })
      )
      onGuardado(`Riego de ${turno.turno} guardado.`)
      onCerrar()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.')
      setGuardando(false)
    }
  }

  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      titulo="Regar (sin fertilizante)"
      fondoSuave
      pie={
        <div className="flex flex-col gap-2">
          <BotonHablar onFrase={oir} />
          {error && <Alerta>{error}</Alerta>}
          {falta && <p className="text-center text-sm font-medium text-amber-800">{falta}</p>}
          <button type="button" disabled={Boolean(falta) || guardando} onClick={() => void guardar()} className="min-h-14 w-full rounded-xl bg-brand-700 px-4 text-lg font-bold text-white disabled:bg-slate-200 disabled:text-slate-500" data-guardar-riego>
            {falta || !turno ? 'Guardar' : `Guardar · ${turno.turno} · ${numero(horas)} h`}
          </button>
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2" role="group" aria-label="Fecha del riego">
          <input type="date" aria-label="Fecha" value={fecha} max={hoyIso()} onChange={(e) => setFecha(e.target.value)} className="min-h-12 min-w-0 flex-1 rounded-xl bg-white px-3 text-base font-semibold text-slate-900 ring-1 ring-inset ring-slate-300" data-fecha />
          {([['Hoy', 0], ['Ayer', 1]] as const).map(([texto, d]) => (
            <button key={texto} type="button" aria-pressed={fecha === haceDias(d)} onClick={() => setFecha(haceDias(d))} className={`min-h-12 rounded-xl px-3.5 text-sm font-bold ring-1 ring-inset ${fecha === haceDias(d) ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-800 ring-slate-300'}`}>
              {texto}
            </button>
          ))}
        </div>

        {variosDichos && <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm font-semibold text-amber-900">Oí más de un turno. Se anota uno a la vez: toca cuál.</p>}
        <p className="text-base font-semibold text-slate-900">Turno</p>
        {turno && !variosDichos ? (
          <div className="flex items-stretch gap-2" data-turno-elegido>
            <div className="grid flex-1">
              <FichaTurno turno={turno} marcado conMarca onClick={() => setTurnoId('')} />
            </div>
            <button type="button" onClick={() => setTurnoId('')} className="rounded-xl bg-white px-4 text-sm font-bold text-brand-800 ring-1 ring-inset ring-brand-300" data-cambiar-turno>
              Cambiar
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2" data-selector-turno>
            {turnos.length === 0 && <p className="col-span-2 text-sm font-medium text-amber-800">Esta estación no tiene turnos. Cambia de estación.</p>}
            {turnos.map((t) => (
              <FichaTurno
                key={t.id}
                turno={t}
                marcado={turnoId === t.id}
                onClick={() => {
                  setTurnoId(t.id)
                  setVariosDichos(false)
                }}
              />
            ))}
          </div>
        )}
        {turno && otroCiclo && <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm font-semibold text-amber-900">{otroCiclo}</p>}
        {turno && yaEseDia > 0 && <p className="text-sm font-semibold text-sky-800">Ese día ya tiene {numero(yaEseDia)} h: esto se suma.</p>}

        <div className="flex items-center justify-between gap-2 rounded-xl bg-white px-3.5 py-2.5 ring-1 ring-inset ring-slate-300">
          <span className="text-base font-semibold text-slate-900">
            Horas
            {horas > 0 && horas % 1 !== 0 && <span className="block text-sm font-medium text-slate-600" data-en-minutos>= {enMinutos(horas)}</span>}
          </span>
          <Contador valor={horas} onCambiar={setHoras} paso={0.5} etiqueta="horas de riego" />
        </div>

        <p className="text-base font-semibold text-slate-900">Motivo</p>
        <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Motivo">
          {opciones.map((m) => (
            <button key={m} type="button" role="radio" aria-checked={motivo === m} onClick={() => setMotivo(m)} className={`min-h-12 rounded-xl px-2 text-sm font-bold leading-tight ring-1 ring-inset ${motivo === m ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-800 ring-slate-300'}`}>
              {m}
            </button>
          ))}
          {nuevoMotivo === null && (
            <button type="button" onClick={() => setNuevoMotivo('')} className="min-h-12 rounded-xl border-2 border-dashed border-brand-400 bg-white px-2 text-sm font-bold text-brand-800" data-agregar-motivo>
              + Agregar motivo
            </button>
          )}
        </div>
        {nuevoMotivo !== null && (
          <div className="flex gap-2">
            <input autoFocus aria-label="Nombre del motivo" placeholder="Nombre del motivo" maxLength={40} value={nuevoMotivo} onChange={(e) => setNuevoMotivo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && agregar()} className="min-h-12 min-w-0 flex-1 rounded-xl bg-white px-3 text-base text-slate-900 ring-1 ring-inset ring-slate-300" />
            <button type="button" onClick={agregar} disabled={nuevoMotivo.trim().length < 3} className="min-h-12 rounded-xl bg-brand-700 px-4 text-sm font-bold text-white disabled:bg-slate-200 disabled:text-slate-500">
              Agregar
            </button>
            <button type="button" onClick={() => setNuevoMotivo(null)} aria-label="Cancelar motivo nuevo" className="min-h-12 min-w-12 rounded-xl bg-white text-lg font-bold text-slate-600 ring-1 ring-inset ring-slate-300">
              ×
            </button>
          </div>
        )}
      </div>
    </Modal>
  )
}
