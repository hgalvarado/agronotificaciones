'use client'

/** Aplicar en 3 pasos (demo): qué turno → hoy toca → revisa y guarda. La ficha de turno lleva ciclo; otro ciclo pregunta antes de seguir. */

import { useMemo, useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Boton } from '@/components/ui/Primitivos'
import { ayerIso, hoyIso } from '@/lib/fechas/zona'
import { cantidad, planDelDia } from '@/lib/fertirriego/calculos'
import { avisoDeTurno } from '@/lib/fertirriego/fichaTurno'
import type { EstadoCampo, Estacion, Turno } from '@/lib/fertirriego/tipos'
import { EtiquetaTurno, FichaTurno } from '@/components/fertirriego/FichaTurno'
import { PantallaListo, FilaProducto } from './comun'
import { BarraContexto, Contador, EncabezadoPaso, PieAsistente } from './piezas'

type Linea = { id: string; marcado: boolean; cantidad: number; extra: boolean }

export function AplicarDemo({ estado, estacion, turnos, turnoInicial, onSalir }: { estado: EstadoCampo; estacion: Estacion; saldos?: Map<string, number>; turnos: Turno[]; turnoInicial?: string; onSalir: () => void }) {
  const hoy = hoyIso()
  const [paso, setPaso] = useState(turnoInicial ? 2 : 1)
  const [turno, setTurno] = useState(turnoInicial ?? (turnos.length === 1 ? turnos[0].id : ''))
  const [porConfirmar, setPorConfirmar] = useState<{ id: string; aviso: string } | null>(null)
  const [dia, setDia] = useState<'hoy' | 'ayer'>('hoy')
  const fecha = dia === 'hoy' ? hoy : ayerIso()
  const t = turnos.find((x) => x.id === turno)
  const planFilas = useMemo(() => (turno ? [...planDelDia(estado.plan, turno, fecha).entries()] : []), [estado.plan, turno, fecha])
  const [editadas, setEditadas] = useState<Record<string, Linea>>({})
  const [otro, setOtro] = useState('')
  const [comentario, setComentario] = useState('')
  const [hecho, setHecho] = useState(false)

  const mat = (id: string) => estado.materiales.find((m) => m.id === id)
  const nombreMat = (id: string) => mat(id)?.descripcion ?? mat(id)?.codigo ?? 'Producto'
  // Lo que toca (del plan) + lo extra que agregue la persona; todo editable
  const lineas: Linea[] = useMemo(() => {
    const delPlan = planFilas.map(([id, c]) => editadas[id] ?? { id, marcado: true, cantidad: Math.round(c * 100) / 100, extra: false })
    const extras = Object.values(editadas).filter((l) => l.extra)
    return [...delPlan, ...extras]
  }, [planFilas, editadas])
  const marcadas = lineas.filter((l) => l.marcado && l.cantidad > 0)
  const cambiar = (l: Linea, cambio: Partial<Linea>) => setEditadas((e) => ({ ...e, [l.id]: { ...l, ...cambio } }))

  const elegir = (id: string) => {
    setTurno(id)
    setEditadas({})
  }
  const validacion: Record<number, { ok: boolean; motivo: string }> = {
    1: { ok: Boolean(turno), motivo: 'Elige el turno' },
    2: { ok: marcadas.length > 0, motivo: 'Marca lo que aplicaste' },
    3: { ok: true, motivo: '' },
  }

  if (hecho) {
    return <PantallaListo titulo="Aplicación lista" lineas={[t ? `${t.turno} · ${t.ciclo ?? ''}` : '', `${marcadas.length} producto${marcadas.length === 1 ? '' : 's'}`, dia === 'hoy' ? 'Hoy' : 'Ayer'].filter(Boolean)} onVolver={onSalir} />
  }

  return (
    <>
      <BarraContexto modulo="Aplicar" estacion={estacion.nombre} derecha={<button type="button" onClick={onSalir} className="min-h-12 px-2 text-sm font-semibold text-slate-600">Cancelar</button>} />
      <EncabezadoPaso actual={paso} total={3} pregunta={['¿Qué turno?', 'Hoy toca', 'Revisa y guarda'][paso - 1]} nota={paso === 2 && t ? `${t.turno} · ${t.ciclo ?? ''} · ${dia === 'hoy' ? 'hoy' : 'ayer'}` : undefined} />

      {paso === 1 ? (
        <div className="flex flex-col gap-2" data-paso-contenido="1">
          <div className="flex flex-wrap gap-2" data-selector-turno>
            {turnos.map((x) => (
              <FichaTurno
                key={x.id}
                turno={x}
                marcado={turno === x.id}
                onClick={() => {
                  const aviso = turno === x.id ? null : avisoDeTurno(x, turnos, hoy)
                  if (aviso) setPorConfirmar({ id: x.id, aviso })
                  else elegir(x.id)
                }}
              />
            ))}
          </div>
          {turnos.length === 0 ? <p className="text-base text-slate-600">Esta estación no tiene turnos activos publicados desde AGL.</p> : null}
        </div>
      ) : null}

      {paso === 2 ? (
        <div className="flex flex-col gap-3" data-paso-contenido="2">
          <div className="flex gap-2" role="group" aria-label="Día de aplicación">
            {(['hoy', 'ayer'] as const).map((d) => (
              <button key={d} type="button" aria-pressed={dia === d} onClick={() => { setDia(d); setEditadas({}) }} className={`min-h-12 flex-1 rounded-xl text-base font-semibold ring-1 ring-inset ${dia === d ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300'}`}>
                {d === 'hoy' ? 'Hoy' : 'Ayer'}
              </button>
            ))}
          </div>
          {planFilas.length === 0 ? <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-base font-medium text-amber-900 ring-1 ring-inset ring-amber-600/25">Sin plan {dia === 'hoy' ? 'hoy' : 'ayer'}: lo que apliques va como Extra.</p> : null}
          <ul className="flex flex-col gap-2">
            {lineas.map((l) => (
              <FilaProducto
                key={l.id}
                nombre={nombreMat(l.id)}
                unidad={mat(l.id)?.unidad ?? null}
                nota={l.extra ? undefined : `Plan: ${cantidad(planFilas.find(([id]) => id === l.id)?.[1] ?? 0)}`}
                etiqueta={l.extra ? <span className="ml-1 rounded-full bg-orange-100 px-2 py-0.5 text-xs font-semibold text-orange-800">Extra</span> : null}
                marcado={l.marcado}
                onMarcar={(v) => cambiar(l, { marcado: v })}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-700">Aplicaste</span>
                  <Contador valor={l.cantidad} onCambiar={(n) => cambiar(l, { cantidad: n })} etiqueta={`cantidad de ${nombreMat(l.id)}`} />
                </div>
              </FilaProducto>
            ))}
          </ul>
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">
            + Producto fuera del plan (Extra)
            <select value={otro} onChange={(e) => { const id = e.target.value; setOtro(''); if (id && !lineas.some((l) => l.id === id)) setEditadas((x) => ({ ...x, [id]: { id, marcado: true, cantidad: 1, extra: true } })) }} className="min-h-14 rounded-xl bg-white px-3 text-lg font-medium text-slate-900 ring-1 ring-inset ring-slate-300">
              <option value="">Elegir producto…</option>
              {estado.materiales.filter((m) => !lineas.some((l) => l.id === m.id)).map((m) => (
                <option key={m.id} value={m.id}>{m.descripcion ?? m.codigo}</option>
              ))}
            </select>
          </label>
        </div>
      ) : null}

      {paso === 3 ? (
        <div className="flex flex-col gap-3" data-paso-contenido="3">
          <div className="flex flex-col gap-1.5 rounded-xl bg-white px-3.5 py-3 ring-1 ring-inset ring-slate-200" data-resumen>
            <p className="text-base font-semibold">{t ? <EtiquetaTurno turno={t} siembra /> : '—'}</p>
            <p className="text-base"><span className="font-semibold">Día:</span> {dia === 'hoy' ? 'hoy' : 'ayer'}</p>
            {marcadas.map((l) => (
              <p key={l.id} className="text-base"><span className="font-semibold">{nombreMat(l.id)}</span> · {cantidad(l.cantidad)} {mat(l.id)?.unidad}{l.extra ? ' · Extra' : ''}</p>
            ))}
          </div>
          <details className="rounded-xl bg-white px-3.5 py-2 ring-1 ring-inset ring-slate-200">
            <summary className="flex min-h-12 cursor-pointer items-center text-base font-semibold text-slate-700">Más datos (opcional)</summary>
            <div className="pb-2">
              <textarea value={comentario} onChange={(e) => setComentario(e.target.value)} rows={2} placeholder="Horas de riego, comentario…" className="w-full rounded-xl bg-white px-3 py-2 text-base ring-1 ring-inset ring-slate-300" />
            </div>
          </details>
        </div>
      ) : null}

      <PieAsistente
        onAtras={paso > 1 ? () => setPaso(paso - 1) : undefined}
        onSiguiente={() => (paso < 3 ? setPaso(paso + 1) : setHecho(true))}
        siguiente={paso < 3 ? 'Siguiente' : 'Guardar'}
        deshabilitado={!validacion[paso].ok}
        motivo={validacion[paso].motivo}
      />

      <Modal
        abierto={Boolean(porConfirmar)}
        onCerrar={() => setPorConfirmar(null)}
        titulo="¿Es este turno?"
        pie={
          <>
            <Boton variante="secundario" type="button" onClick={() => setPorConfirmar(null)}>No, cambiar</Boton>
            <Boton type="button" onClick={() => { if (porConfirmar) elegir(porConfirmar.id); setPorConfirmar(null) }}>Sí, es este</Boton>
          </>
        }
      >
        <p className="text-base font-medium text-slate-800">{porConfirmar?.aviso}</p>
      </Modal>
    </>
  )
}
