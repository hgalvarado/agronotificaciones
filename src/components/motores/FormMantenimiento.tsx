'use client'

/**
 * Trabajo hecho en un motor, con DOS entradas claras (sql/236):
 *  · «Mantenimiento programado» (cambio de aceite, filtros…): REINICIA el contador de horas. Pide el permiso «Registrar mantenimiento».
 *  · «Falla o arreglo» (una banda, una fuga, un ruido…): queda anotado en el historial del motor y NO reinicia nada; lo reporta quien registra.
 * El tipo no se elige dentro del formulario: lo decide el botón con el que se entró, así nadie reinicia el contador por error.
 */

import { useState } from 'react'
import { Campo } from '@/components/ui/Primitivos'
import { CampoDictado } from '@/components/ui/CampoDictado'
import { aEntradaLocal, ahoraIso, deEntradaLocal } from '@/lib/fechas/zona'
import { claveBorrador, useAutoguardado, useBorrador } from '@/lib/fertirriego/borrador'
import { crearOperacion } from '@/lib/fertirriego/operaciones'
import type { Estacion, Operacion, Persona } from '@/lib/fertirriego/tipos'
import type { MotorEstacion } from '@/lib/motores/estado'
import { MarcoRegistro } from '@/components/fertirriego/MarcoRegistro'

type Datos = { fechaHora: string; horometro: string; nota: string; hechoPor: string }
export type ModoMantenimiento = 'programado' | 'falla'

const TEXTOS = {
  programado: {
    titulo: 'Mantenimiento programado',
    aviso: 'Cambio de aceite, filtros… Al guardarlo el contador de horas del motor vuelve a 0.',
    nota: 'Qué se cambió (aceite, filtros…)',
    notaRequerida: false,
  },
  falla: {
    titulo: 'Falla o arreglo',
    aviso: 'Una banda, una fuga, un ruido… Queda anotado en el historial del motor. NO reinicia el contador de mantenimiento.',
    nota: 'Qué pasó y qué se hizo (cambié la banda, había una fuga…)',
    notaRequerida: true,
  },
} as const

export function FormMantenimiento({
  motor,
  estacion,
  yo,
  modo = 'programado',
  registrar,
  onCerrar,
  onGuardado,
}: {
  motor: MotorEstacion
  estacion: Estacion
  yo: Persona
  modo?: ModoMantenimiento
  registrar: (...ops: Operacion[]) => Promise<void>
  onCerrar: () => void
  onGuardado: (m: string) => void
}) {
  const t = TEXTOS[modo]
  const borrador = useBorrador<Datos>(claveBorrador('motor_mantenimiento', yo.id, estacion.id, `${motor.equipo_id}:${modo}`))
  const b = borrador.inicial
  const [fechaHora, setFechaHora] = useState(b?.fechaHora ?? aEntradaLocal(ahoraIso()))
  const [horometro, setHorometro] = useState(b?.horometro ?? (motor.horo_ultimo !== null ? String(motor.horo_ultimo) : ''))
  const [nota, setNota] = useState(b?.nota ?? '')
  const [hechoPor, setHechoPor] = useState(b?.hechoPor ?? '')
  useAutoguardado(borrador, { fechaHora, horometro, nota, hechoPor })
  const tipo = modo === 'programado' ? 'PREVENTIVO' : 'CORRECTIVO'

  return (
    <MarcoRegistro
      titulo={`${t.titulo} · ${motor.codigo}`}
      estacion={estacion}
      yo={yo}
      registrar={registrar}
      onCerrar={onCerrar}
      onGuardado={onGuardado}
      borrador={borrador}
      sinCustodia
      avisoPie={<p className={`rounded-xl px-3 py-2 text-sm font-medium ring-1 ring-inset ${modo === 'programado' ? 'bg-amber-50 text-amber-900 ring-amber-300' : 'bg-sky-50 text-sky-900 ring-sky-200'}`} data-aviso-mantenimiento={modo}>{t.aviso}</p>}
      construir={({ ubicacion, enNombreDe }) => {
        const fh = deEntradaLocal(fechaHora)
        if (!fh) return 'Falta la fecha y hora.'
        if (Date.parse(fh) > Date.now() + 5 * 60_000) return 'La fecha no puede ser futura.'
        const h = horometro.trim() ? Number(horometro.replace(',', '.')) : null
        if (h !== null && (!Number.isFinite(h) || h < 0)) return 'Horómetro: escribe un número.'
        if (t.notaRequerida && nota.trim().length < 5) return 'Cuenta qué pasó y qué se hizo (mínimo unas palabras).'
        return [
          crearOperacion(
            'motor_mantenimiento',
            { equipo_id: motor.equipo_id, estacion_id: motor.estacion_id ?? undefined, fecha_hora: fh, horometro: h, tipo, nota: nota.trim() || null, hecho_por: hechoPor.trim() || null },
            { ubicacion, enNombreDe, resumen: `${t.titulo} · ${motor.codigo}` }
          ),
        ]
      }}
    >
      <Campo etiqueta="Fecha y hora" requerido>
        <input
          type="datetime-local"
          value={fechaHora}
          onChange={(e) => setFechaHora(e.target.value)}
          data-fecha-hora
          className="min-h-11 w-60 rounded-lg border border-slate-200 bg-white px-3 py-2 text-base focus:border-brand-600 focus:outline-none"
        />
      </Campo>
      <Campo etiqueta="Horómetro al hacerlo">
        <input
          inputMode="decimal"
          value={horometro}
          onChange={(e) => setHorometro(e.target.value.replace(/[^\d.,]/g, ''))}
          data-horometro
          className="min-h-11 w-40 rounded-lg border border-slate-200 bg-white px-3 py-2 text-right text-base tabular-nums focus:border-brand-600 focus:outline-none"
        />
      </Campo>
      <Campo etiqueta={t.notaRequerida ? 'Qué pasó y qué se hizo' : 'Nota'} requerido={t.notaRequerida}>
        <CampoDictado value={nota} onChange={setNota} rows={4} placeholder={t.nota} />
      </Campo>
      <Campo etiqueta="¿Quién lo hizo? (si no fuiste tú)">
        <input
          value={hechoPor}
          onChange={(e) => setHechoPor(e.target.value)}
          maxLength={80}
          placeholder="Nombre del mecánico, del taller…"
          data-hecho-por
          className="min-h-12 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base focus:border-brand-600 focus:outline-none"
        />
      </Campo>
    </MarcoRegistro>
  )
}
