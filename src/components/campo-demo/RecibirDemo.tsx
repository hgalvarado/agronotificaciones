'use client'

/** Recibir en 4 pasos (demo): quién entregó → qué llegó → envases → revisa y guarda. Envases DENTRO de Recibir (decidido 2026-12-13). */

import { useMemo, useState } from 'react'
import { aEntradaLocal, hoyIso } from '@/lib/fechas/zona'
import { cantidad, productosDelPlan } from '@/lib/fertirriego/calculos'
import type { EstadoCampo, Estacion, Turno } from '@/lib/fertirriego/tipos'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { FichaTurno } from '@/components/fertirriego/FichaTurno'
import { PantallaListo, FilaProducto } from './comun'
import { BarraContexto, Contador, EncabezadoPaso, PieAsistente } from '@/components/campo/kit'

type Linea = { id: string; marcado: boolean; cantidad: number }
type Env = { llenos: number; vacios: number }

export function RecibirDemo({ estado, estacion, turnos, onSalir }: { estado: EstadoCampo; estacion: Estacion; saldos?: Map<string, number>; turnos?: Turno[]; onSalir: () => void }) {
  const turnosEstacion = turnos ?? []
  const hoy = hoyIso()
  const [paso, setPaso] = useState(1)
  const [chofer, setChofer] = useState('')
  const [vehiculo, setVehiculo] = useState('')
  const [paraTurnos, setParaTurnos] = useState<string[]>([])
  const ahoraLocal = () => aEntradaLocal(new Date().toISOString())
  const [cuando, setCuando] = useState(ahoraLocal)
  const [propios, setPropios] = useState<{ id: string; nombre: string }[]>([])
  const [nuevoEnvase, setNuevoEnvase] = useState('')
  const plan = useMemo(() => productosDelPlan(estado.plan, estado.turnos, estacion.id, hoy, 7), [estado.plan, estado.turnos, estacion.id, hoy])
  const [lineas, setLineas] = useState<Linea[]>(() => plan.materiales.map((id) => ({ id, marcado: false, cantidad: 0 })))
  const tiposCatalogo = estado.envases_tipos ?? []
  const tipos = [...tiposCatalogo, ...propios]
  const [env, setEnv] = useState<Record<string, Env>>({})
  const [sinEnvases, setSinEnvases] = useState(false)
  const [documento, setDocumento] = useState('')
  const [comentario, setComentario] = useState('')
  const [hecho, setHecho] = useState(false)

  const mat = (id: string) => estado.materiales.find((m) => m.id === id)
  const nombreMat = (id: string) => mat(id)?.descripcion ?? mat(id)?.codigo ?? 'Producto'
  const choferNombre = estado.choferes.find((c) => c.id === chofer)?.nombre ?? ''
  const vehiculos = useMemo(() => {
    const ultimos = new Map(estado.choferes_vehiculos.filter((x) => x.chofer_id === chofer).map((x) => [x.vehiculo_id, x.ultima_vez]))
    return [...estado.vehiculos].sort((a, b) => (ultimos.get(b.id) ?? '').localeCompare(ultimos.get(a.id) ?? '') || a.placa.localeCompare(b.placa))
  }, [estado.vehiculos, estado.choferes_vehiculos, chofer])
  const marcadas = lineas.filter((l) => l.marcado && l.cantidad > 0)
  const saldoEnvase = (id: string) => estado.envases_saldos?.find((s) => s.estacion_id === estacion.id && s.envase_id === id)?.saldo ?? 0
  const hayEnvases = Object.values(env).some((e) => e.llenos > 0 || e.vacios > 0)
  const set = (id: string, cambio: Partial<Linea>) => setLineas((ls) => ls.map((l) => (l.id === id ? { ...l, ...cambio } : l)))

  const validacion: Record<number, { ok: boolean; motivo: string }> = {
    1: { ok: Boolean(chofer) && Boolean(cuando) && cuando <= ahoraLocal(), motivo: !chofer ? 'Elige quién entregó' : 'La fecha no puede ser futura' },
    2: { ok: marcadas.length > 0, motivo: 'Marca al menos un producto y su cantidad' },
    3: { ok: sinEnvases || hayEnvases || tipos.length === 0, motivo: 'Cuenta los envases o toca «Sin envases»' },
    4: { ok: true, motivo: '' },
  }

  if (hecho) {
    return (
      <PantallaListo
        titulo="Recepción lista"
        lineas={[`${marcadas.length} producto${marcadas.length === 1 ? '' : 's'}`, choferNombre ? `Entregó ${choferNombre}` : '', sinEnvases ? 'Sin envases' : hayEnvases ? 'Con envases' : ''].filter(Boolean)}
        onVolver={onSalir}
      />
    )
  }

  return (
    <>
      <BarraContexto modulo="Recibir producto" estacion={estacion.nombre} derecha={<button type="button" onClick={onSalir} className="min-h-12 px-2 text-sm font-semibold text-slate-600">Cancelar</button>} />
      <EncabezadoPaso
        actual={paso}
        total={4}
        pregunta={['¿Quién entregó?', '¿Qué llegó?', '¿Qué pasó con los envases?', 'Revisa y guarda'][paso - 1]}
        nota={paso === 2 ? 'Productos del plan de la estación. Si llegó otro, agrégalo abajo.' : undefined}
      />

      {paso === 1 ? (
        <div className="flex flex-col gap-4" data-paso-contenido="1">
          <div className="flex flex-col gap-1.5" data-selector-chofer>
            <span className="text-sm font-semibold text-slate-700">Chofer</span>
            <SelectorBuscable valor={chofer} opciones={estado.choferes.map((c) => ({ id: c.id, titulo: c.nombre }))} onCambiar={setChofer} placeholder="Elegir chofer…" etiquetaBusqueda="Buscar chofer" permitirVacio={false} />
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-semibold text-slate-700">Vehículo (opcional)</span>
            <SelectorBuscable valor={vehiculo} opciones={vehiculos.map((v) => ({ id: v.id, titulo: v.placa, subtitulo: v.tipo ?? undefined }))} onCambiar={setVehiculo} placeholder="Sin elegir" etiquetaBusqueda="Buscar placa" textoVacio="Sin elegir" />
          </div>
          {turnosEstacion.length > 0 ? (
            <div className="flex flex-col gap-1.5" data-turnos-recepcion>
              <span className="text-sm font-semibold text-slate-700">¿Para qué turnos es? (opcional, puedes marcar varios)</span>
              <div className="flex flex-wrap gap-2">
                {turnosEstacion.map((t) => {
                  const marcado = paraTurnos.includes(t.id)
                  return <FichaTurno key={t.id} turno={t} marcado={marcado} onClick={() => setParaTurnos((x) => (marcado ? x.filter((y) => y !== t.id) : [...x, t.id]))} />
                })}
              </div>
            </div>
          ) : null}
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">
            ¿Cuándo llegó? (fecha y hora)
            <input type="datetime-local" value={cuando} max={ahoraLocal()} onChange={(e) => setCuando(e.target.value)} className="min-h-14 rounded-xl bg-white px-3 text-lg font-medium text-slate-900 ring-1 ring-inset ring-slate-300" data-cuando />
          </label>
          <p className="text-sm text-slate-500">Por defecto es ahora. Si fue otro día, cámbialo.</p>
        </div>
      ) : null}

      {paso === 2 ? (
        <div className="flex flex-col gap-3" data-paso-contenido="2">
          {plan.materiales.length === 0 ? <p className="rounded-xl bg-white px-3.5 py-2.5 text-base text-slate-600 ring-1 ring-inset ring-slate-200">No hay plan para los próximos 7 días: agrega lo que llegó.</p> : null}
          <ul className="flex flex-col gap-2">
            {lineas.map((l) => (
              <FilaProducto
                key={l.id}
                nombre={nombreMat(l.id)}
                unidad={mat(l.id)?.unidad ?? null}
                nota={plan.proximos.get(l.id) ? `Plan próximos 7 días: ${cantidad(plan.proximos.get(l.id) ?? 0)}` : 'En el plan'}
                marcado={l.marcado}
                onMarcar={(v) => set(l.id, { marcado: v, cantidad: v && l.cantidad === 0 ? Math.max(1, Math.round(plan.proximos.get(l.id) ?? 1)) : l.cantidad })}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-700">Llegó</span>
                  <Contador valor={l.cantidad} onCambiar={(n) => set(l.id, { cantidad: n })} etiqueta={`cantidad de ${nombreMat(l.id)}`} />
                </div>
              </FilaProducto>
            ))}
          </ul>
          <div className="flex flex-col gap-1.5" data-otro-producto>
            <span className="text-sm font-semibold text-slate-700">+ Otro producto</span>
            <SelectorBuscable
              valor=""
              opciones={estado.materiales.filter((m) => !lineas.some((l) => l.id === m.id)).map((m) => ({ id: m.id, titulo: m.descripcion ?? m.codigo ?? 'Producto', subtitulo: m.codigo ?? undefined }))}
              onCambiar={(id) => { if (id && !lineas.some((l) => l.id === id)) setLineas((ls) => [...ls, { id, marcado: true, cantidad: 1 }]) }}
              placeholder="Buscar producto…"
              etiquetaBusqueda="Buscar producto"
            />
          </div>
        </div>
      ) : null}

      {paso === 3 ? (
        <div className="flex flex-col gap-3" data-paso-contenido="3">
          {tipos.map((t) => {
            const e = env[t.id] ?? { llenos: 0, vacios: 0 }
            return (
              <div key={t.id} className="flex flex-col gap-2.5 rounded-xl bg-white px-3.5 py-3 ring-1 ring-inset ring-slate-200" data-envase={t.nombre}>
                <p className="flex items-baseline justify-between">
                  <span className="text-lg font-semibold text-slate-900">{t.nombre}</span>
                  {saldoEnvase(t.id) < 0 ? (
                    <span className="text-sm font-semibold text-amber-800">falta contar (hay {saldoEnvase(t.id)})</span>
                  ) : (
                    <span className="text-sm text-slate-500">hay {saldoEnvase(t.id)} en la estación</span>
                  )}
                </p>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-700">Llegaron llenos</span>
                  <Contador valor={e.llenos} onCambiar={(n) => { setSinEnvases(false); setEnv({ ...env, [t.id]: { ...e, llenos: n } }) }} etiqueta={`${t.nombre} llenos`} />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-700">Se llevó vacíos</span>
                  <Contador valor={e.vacios} onCambiar={(n) => { setSinEnvases(false); setEnv({ ...env, [t.id]: { ...e, vacios: n } }) }} etiqueta={`${t.nombre} vacíos`} />
                </div>
              </div>
            )
          })}
          <div className="flex gap-2" data-otro-envase>
            <input value={nuevoEnvase} onChange={(e) => setNuevoEnvase(e.target.value)} placeholder="Otro envase (ej. Tambo)" className="min-h-14 min-w-0 flex-1 rounded-xl bg-white px-3 text-lg ring-1 ring-inset ring-slate-300" />
            <button
              type="button"
              disabled={!nuevoEnvase.trim()}
              onClick={() => { const n = nuevoEnvase.trim(); if (n) { setPropios((p) => [...p, { id: `nuevo:${n}`, nombre: n }]); setNuevoEnvase(''); setSinEnvases(false) } }}
              className="min-h-14 rounded-xl bg-brand-700 px-4 text-base font-semibold text-white disabled:opacity-40"
            >
              + Agregar
            </button>
          </div>
          <button
            type="button"
            aria-pressed={sinEnvases}
            onClick={() => { setSinEnvases((v) => !v); setEnv({}) }}
            className={`min-h-14 rounded-xl text-lg font-semibold ring-1 ring-inset ${sinEnvases ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-brand-800 ring-brand-300 hover:bg-brand-50'}`}
            data-sin-envases
          >
            {sinEnvases ? '✓ Sin envases' : 'Sin envases'}
          </button>
        </div>
      ) : null}

      {paso === 4 ? (
        <div className="flex flex-col gap-3" data-paso-contenido="4">
          <div className="flex flex-col gap-1.5 rounded-xl bg-white px-3.5 py-3 ring-1 ring-inset ring-slate-200" data-resumen>
            <p className="text-base"><span className="font-semibold">Entregó:</span> {choferNombre || '—'}</p>
            {paraTurnos.length ? <p className="text-base"><span className="font-semibold">Para:</span> {turnosEstacion.filter((t) => paraTurnos.includes(t.id)).map((t) => t.turno).join(', ')}</p> : null}
            <p className="text-base"><span className="font-semibold">Llegó:</span> {cuando.replace('T', ' ')}</p>
            {marcadas.map((l) => (
              <p key={l.id} className="text-base"><span className="font-semibold">{nombreMat(l.id)}</span> · {cantidad(l.cantidad)} {mat(l.id)?.unidad}</p>
            ))}
            <p className="text-base">
              <span className="font-semibold">Envases:</span>{' '}
              {sinEnvases ? 'sin envases' : tipos.filter((t) => (env[t.id]?.llenos ?? 0) + (env[t.id]?.vacios ?? 0) > 0).map((t) => `${t.nombre} ${env[t.id]?.llenos ?? 0} llenos · ${env[t.id]?.vacios ?? 0} vacíos`).join(' / ') || '—'}
            </p>
          </div>
          <details open className="rounded-xl bg-white px-3.5 py-2 ring-1 ring-inset ring-slate-200">
            <summary className="flex min-h-12 cursor-pointer items-center text-base font-semibold text-slate-700">Más datos (opcional)</summary>
            <div className="flex flex-col gap-3 pb-2">
              <input value={documento} onChange={(e) => setDocumento(e.target.value)} placeholder="Remisión / vale" className="min-h-12 rounded-xl bg-white px-3 text-base ring-1 ring-inset ring-slate-300" />
              <textarea value={comentario} onChange={(e) => setComentario(e.target.value)} rows={2} placeholder="Ej. llegó un barril golpeado" className="rounded-xl bg-white px-3 py-2 text-base ring-1 ring-inset ring-slate-300" />
            </div>
          </details>
        </div>
      ) : null}

      <PieAsistente
        onAtras={paso > 1 ? () => setPaso(paso - 1) : undefined}
        onSiguiente={() => (paso < 4 ? setPaso(paso + 1) : setHecho(true))}
        siguiente={paso < 4 ? 'Siguiente' : 'Guardar'}
        deshabilitado={!validacion[paso].ok}
        motivo={validacion[paso].motivo}
      />
    </>
  )
}
