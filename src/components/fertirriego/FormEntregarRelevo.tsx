'use client'

/**
 * Entregar la estación (cambio de jornada). Bitácora de novedades OBLIGATORIA por turno de la estación: qué quedó
 * en aplicación, qué quedó preparado en tanques, qué falta. Al guardar, quien entrega QUEDA BLOQUEADO en la
 * estación y se le muestra su código para que el siguiente lo escriba en su teléfono.
 */

import { useMemo, useState } from 'react'
import { AreaTexto, Campo } from '@/components/ui/Primitivos'
import { hoyIso } from '@/lib/fechas/zona'
import { diasEntre } from '@/lib/fertirriego/ddt'
import { ordenarTurnos } from '@/lib/fertirriego/fichaTurno'
import { crearOperacion } from '@/lib/fertirriego/operaciones'
import { Ticket } from '@/components/campo/kit'
import { claveBorrador, useAutoguardado, useBorrador } from '@/lib/fertirriego/borrador'
import type { EstadoCampo, EstadoNovedad, Estacion, Operacion, Persona } from '@/lib/fertirriego/tipos'
import { EtiquetaTurno } from './FichaTurno'
import { MarcoRegistro } from './MarcoRegistro'
import { olvidarCodigoEntrega } from './PantallaCodigo'

export const ESTADOS_NOVEDAD: { valor: EstadoNovedad; nombre: string; corto: string; icono: string }[] = [
  { valor: 'EN_APLICACION', nombre: 'Todavía en aplicación', corto: 'En aplicación', icono: '▶' },
  { valor: 'PREPARADO', nombre: 'Preparado en tanques', corto: 'Preparado', icono: '◍' },
  { valor: 'PENDIENTE', nombre: 'Pendiente (no se ha empezado)', corto: 'Pendiente', icono: '⏳' },
  { valor: 'TERMINADO', nombre: 'Terminado', corto: 'Terminado', icono: '✔' },
]

/** Turnos con movimiento reciente (plan o aplicación entre hace 3 días y dentro de 3): son los que se preguntan primero. */
const VENTANA_DIAS = 3

export function FormEntregarRelevo({
  estado,
  estacion,
  yo,
  registrar,
  onCerrar,
  onGuardado,
}: {
  estado: EstadoCampo
  estacion: Estacion
  yo: Persona
  registrar: (...ops: Operacion[]) => Promise<void>
  onCerrar: () => void
  onGuardado: (m: string) => void
}) {
  // Solo los turnos activos de la estación; primero los de movimiento reciente, el resto detrás de un botón
  const activos = useMemo(() => ordenarTurnos(estado.turnos.filter((t) => t.estacion_id === estacion.id && t.activo !== false), hoyIso()), [estado.turnos, estacion.id])
  const { recientes, otros } = useMemo(() => {
    const hoy = hoyIso()
    const con = new Set<string>()
    for (const p of estado.plan) if (Math.abs(diasEntre(hoy, String(p.fecha).slice(0, 10))) <= VENTANA_DIAS) con.add(p.turno_ciclo_id)
    for (const a of estado.aplicaciones) if (!a.anulado_at && Math.abs(diasEntre(hoy, String(a.fecha).slice(0, 10))) <= VENTANA_DIAS) con.add(a.turno_ciclo_id)
    let r = activos.filter((t) => con.has(t.id))
    if (r.length === 0) r = activos.slice(0, 3)
    return { recientes: r, otros: activos.filter((t) => !r.includes(t)) }
  }, [activos, estado.plan, estado.aplicaciones])
  const turnos = activos
  const [verOtros, setVerOtros] = useState(false)
  const [pasoN, setPasoN] = useState(1)
  const visiblesTurnos = verOtros ? [...recientes, ...otros] : recientes
  type Novedades = Record<string, { estado: EstadoNovedad | ''; nota: string }>
  const borrador = useBorrador<{ novedades: Novedades; nota: string }>(claveBorrador('relevo', yo.id, estacion.id))
  const [novedades, setNovedades] = useState<Novedades>(borrador.inicial?.novedades ?? {})
  const [nota, setNota] = useState(borrador.inicial?.nota ?? '')
  useAutoguardado(borrador, { novedades, nota })

  return (
    <MarcoRegistro
      titulo="Entregar estación"
      estacion={estacion}
      yo={yo}
      registrar={registrar}
      onCerrar={onCerrar}
      onGuardado={onGuardado}
      borrador={borrador}
      textoGuardar="Entregar y mostrar mi código"
      asistente={{
        actual: pasoN,
        total: 2,
        pregunta: pasoN === 1 ? '¿Cómo dejas los turnos?' : 'Revisa y entrega',
        guia: { id: 'entregar', paso: String(pasoN) },
        nota: pasoN === 1 ? 'Solo los de estos días. Toca el estado de cada uno.' : undefined,
        puedeSeguir: pasoN === 2 || turnos.length === 0 || turnos.some((t) => Boolean(novedades[t.id]?.estado)),
        motivo: 'Marca cómo dejas al menos un turno',
        onAtras: () => setPasoN(1),
        onSiguiente: () => setPasoN(2),
      }}
      construir={({ ubicacion }) => {
        const lista = turnos
          .map((t) => ({ turno_ciclo_id: t.id, estado: novedades[t.id]?.estado ?? '', nota: (novedades[t.id]?.nota ?? '').trim() }))
          .filter((n) => n.estado || n.nota)
        if (turnos.length && lista.some((n) => !n.estado)) return 'Indica el estado de cada turno donde escribiste algo.'
        if (!lista.length && !nota.trim()) return 'Marca cómo dejas al menos un turno (paso 1) o escribe una novedad.'
        // Una entrega NUEVA genera un código nuevo (no se reusa el de una entrega cancelada)
        olvidarCodigoEntrega(yo.id, estacion.nombre)
        return [
          crearOperacion(
            'relevo_entregar',
            { estacion_id: estacion.id, novedades: lista, nota: nota.trim() || null },
            { ubicacion, resumen: `Entrega de estación · ${estacion.nombre}` }
          ),
        ]
      }}
    >
      {pasoN === 1 && (
        <>
          <p className="text-base text-slate-700">Al entregar ya no podrás registrar aquí hasta que recibas la estación otra vez.</p>
          {turnos.length > 0 && (
            <div className="flex flex-col gap-3" data-novedades>
              {visiblesTurnos.map((t) => (
                <div key={t.id} className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-inset ring-slate-300" data-novedad-turno={t.turno}>
                  <p className="mb-2 text-lg font-bold text-slate-900">
                    <EtiquetaTurno turno={t} siembra />
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    {ESTADOS_NOVEDAD.map((e) => {
                      const marcado = novedades[t.id]?.estado === e.valor
                      return (
                        <button
                          key={e.valor}
                          type="button"
                          aria-pressed={marcado}
                          data-estado-novedad={e.valor}
                          onClick={() => setNovedades({ ...novedades, [t.id]: { estado: marcado ? '' : e.valor, nota: novedades[t.id]?.nota ?? '' } })}
                          className={`flex min-h-14 items-center justify-center gap-2 rounded-xl px-2 text-base font-bold ring-2 ring-inset ${marcado ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-800 ring-slate-300'}`}
                        >
                          <span aria-hidden="true">{e.icono}</span>
                          {e.corto}
                        </button>
                      )
                    })}
                  </div>
                  <input
                    value={novedades[t.id]?.nota ?? ''}
                    onChange={(ev) => setNovedades({ ...novedades, [t.id]: { estado: novedades[t.id]?.estado ?? '', nota: ev.target.value } })}
                    placeholder="Nota (opcional): ej. va por la mitad del tanque"
                    className="mt-2 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base"
                  />
                </div>
              ))}
              {otros.length > 0 && (
                <button
                  type="button"
                  aria-pressed={verOtros}
                  onClick={() => setVerOtros((v) => !v)}
                  className="min-h-14 rounded-xl bg-white text-base font-bold text-brand-800 ring-2 ring-inset ring-brand-600/50 hover:bg-brand-50"
                  data-ver-otros-turnos
                >
                  {verOtros ? 'Ocultar los demás turnos' : `+ ${otros.length} turno${otros.length === 1 ? '' : 's'} más`}
                </button>
              )}
            </div>
          )}
        </>
      )}
      {pasoN === 2 && (
        <>
          <Ticket
            titulo="Entrega de estación"
            subtitulo={estacion.nombre}
            filas={[{ etiqueta: 'Entrega', valor: yo.nombre }]}
            encabezadoLineas="Turno · cómo lo dejas"
            lineas={turnos
              .filter((t) => novedades[t.id]?.estado || (novedades[t.id]?.nota ?? '').trim())
              .map((t) => ({
                nombre: `${t.turno}${t.ciclo ? ` · ${t.ciclo}` : ''}`,
                detalle: (novedades[t.id]?.nota ?? '').trim() || undefined,
                cantidad: ESTADOS_NOVEDAD.find((e) => e.valor === novedades[t.id]?.estado)?.corto ?? 'Sin estado',
                resalte: novedades[t.id]?.estado ? undefined : ('rojo' as const),
              }))}
            nota={nota.trim() || undefined}
          />
          <Campo etiqueta="Novedades de la estación">
            <AreaTexto value={nota} onChange={(e) => setNota(e.target.value)} rows={3} placeholder="Bombas, tanques, fugas, lo que deba saber quien recibe…" data-nota-relevo />
          </Campo>
          <p className="text-base text-slate-700">Al guardar te aparece tu código de 6 dígitos (vale 24 horas) para pasárselo a tu compañero.</p>
        </>
      )}
    </MarcoRegistro>
  )
}
