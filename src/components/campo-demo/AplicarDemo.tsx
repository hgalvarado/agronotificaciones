'use client'

/**
 * Aplicar en 5 pasos (demo): qué turno → qué DDT del plan y cuándo → productos al tanque → horas de riego → revisa y guarda.
 * El DDT se ELIGE (no depende de la fecha). Las horas de riego son un paso completo (mismos campos que la pantalla real).
 */

import { useMemo, useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Boton } from '@/components/ui/Primitivos'
import { aEntradaLocal, hoyIso } from '@/lib/fechas/zona'
import { cantidad, planDelDia } from '@/lib/fertirriego/calculos'
import { aplicacionesDelTurno, ddtsDelTurno, fechasPlanAplicadas, ordenarDdtsParaElegir, textoDdt } from '@/lib/fertirriego/ddt'
import { avisoDeTurno } from '@/lib/fertirriego/fichaTurno'
import { HORAS_VACIAS, type DatosHoras } from '@/lib/fertirriego/horas'
import type { EstadoCampo, Estacion, Turno } from '@/lib/fertirriego/tipos'
import { CamposHoras } from '@/components/fertirriego/CamposHoras'
import { EtiquetaTurno, FichaTurno } from '@/components/fertirriego/FichaTurno'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { PantallaListo, FilaProducto } from './comun'
import { BarraContexto, Contador, EncabezadoPaso, PieAsistente } from '@/components/campo/kit'

type Linea = { id: string; marcado: boolean; cantidad: number; extra: boolean }
const EXTRA = 'extra'
const DIA_CORTO = new Intl.DateTimeFormat('es-HN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const diaCorto = (iso: string) => DIA_CORTO.format(new Date(`${iso}T12:00:00Z`))

export function AplicarDemo({ estado, estacion, saldos, turnos, turnoInicial, fechaPlanInicial, onSalir }: { estado: EstadoCampo; estacion: Estacion; saldos?: Map<string, number>; turnos: Turno[]; turnoInicial?: string; fechaPlanInicial?: string; onSalir: () => void }) {
  const hoy = hoyIso()
  const ahoraLocal = () => aEntradaLocal(new Date().toISOString())
  const [paso, setPaso] = useState(fechaPlanInicial ? 3 : turnoInicial ? 2 : 1)
  const [turno, setTurno] = useState(turnoInicial ?? (turnos.length === 1 ? turnos[0].id : ''))
  const [porConfirmar, setPorConfirmar] = useState<{ id: string; aviso: string } | null>(null)
  const [cuando, setCuando] = useState(ahoraLocal)
  const [elegida, setElegida] = useState<string | null>(fechaPlanInicial ? `plan:${fechaPlanInicial}` : null)
  const [verTodos, setVerTodos] = useState(false)
  const [editadas, setEditadas] = useState<Record<string, Linea>>({})
  const [horas, setHoras] = useState<DatosHoras>(HORAS_VACIAS)
  const [comentario, setComentario] = useState('')
  const [hecho, setHecho] = useState(false)

  const t = turnos.find((x) => x.id === turno)
  const ddts = useMemo(() => ddtsDelTurno(estado.plan, turno), [estado.plan, turno])
  const aplicadas = useMemo(() => fechasPlanAplicadas(ddts, aplicacionesDelTurno(estado.aplicaciones, [], turno, t?.fecha_siembra)), [ddts, estado.aplicaciones, turno, t?.fecha_siembra])
  const ordenados = useMemo(() => ordenarDdtsParaElegir(ddts, aplicadas, cuando.slice(0, 10)), [ddts, aplicadas, cuando])
  // Sin elegir: el primer DDT cercano sin aplicar (no depende de la fecha que escriba la persona)
  const eleccion = elegida ?? (ordenados.find((d) => !d.aplicado)?.fecha ? `plan:${ordenados.find((d) => !d.aplicado)!.fecha}` : turno && ddts.length === 0 ? EXTRA : '')
  const fechaPlan = eleccion.startsWith('plan:') ? eleccion.slice(5) : null
  const ddtElegido = fechaPlan ? (ddts.find((d) => d.fecha === fechaPlan) ?? null) : null
  const planFilas = useMemo(() => (turno && fechaPlan ? [...planDelDia(estado.plan, turno, fechaPlan).entries()] : []), [estado.plan, turno, fechaPlan])
  const pasados = ordenados.filter((d) => d.fecha < hoy).length
  const visibles = verTodos ? [...ordenados].sort((a, b) => a.fecha.localeCompare(b.fecha)) : (() => {
    const primeros = ordenados.slice(0, 6)
    const sel = ordenados.find((d) => d.fecha === fechaPlan)
    return (sel && !primeros.includes(sel) ? [...primeros, sel] : primeros).sort((a, b) => a.fecha.localeCompare(b.fecha))
  })()

  const mat = (id: string) => estado.materiales.find((m) => m.id === id)
  const nombreMat = (id: string) => mat(id)?.descripcion ?? mat(id)?.codigo ?? 'Producto'
  const saldoDe = (id: string) => saldos?.get(id) ?? 0
  const lineas: Linea[] = useMemo(() => {
    const delPlan = planFilas.map(([id, c]) => editadas[id] ?? { id, marcado: true, cantidad: Math.round(c * 100) / 100, extra: false })
    const extras = Object.values(editadas).filter((l) => l.extra)
    return [...delPlan, ...extras]
  }, [planFilas, editadas])
  const marcadas = lineas.filter((l) => l.marcado && l.cantidad > 0)
  const cambiar = (l: Linea, cambio: Partial<Linea>) => setEditadas((e) => ({ ...e, [l.id]: { ...l, ...cambio } }))
  const hayHoras = Boolean(horas.hf || horas.hr || horas.pct || horas.ppmCabezal || horas.ppmCampo || horas.inicio || horas.fin)

  const elegirTurno = (id: string) => {
    setTurno(id)
    setElegida(null)
    setEditadas({})
  }
  const elegirDdt = (v: string) => {
    setElegida(v)
    setEditadas({})
  }
  const validacion: Record<number, { ok: boolean; motivo: string }> = {
    1: { ok: Boolean(turno), motivo: 'Elige el turno' },
    2: { ok: Boolean(eleccion) && Boolean(cuando) && cuando <= ahoraLocal(), motivo: !eleccion ? 'Elige el DDT del plan o «Extra»' : 'La fecha no puede ser futura' },
    3: { ok: marcadas.length > 0, motivo: 'Marca lo que aplicaste' },
    4: { ok: true, motivo: '' },
    5: { ok: true, motivo: '' },
  }
  const etiquetaDdt = ddtElegido ? `DDT ${textoDdt(ddtElegido.ddt)} · ${diaCorto(ddtElegido.fecha)}` : 'Extra (fuera del plan)'

  if (hecho) {
    return <PantallaListo titulo="Aplicación lista" lineas={[t ? `${t.turno} · ${t.ciclo ?? ''}` : '', etiquetaDdt, `${marcadas.length} producto${marcadas.length === 1 ? '' : 's'}`, hayHoras ? 'Con horas de riego' : ''].filter(Boolean)} onVolver={onSalir} />
  }

  return (
    <>
      <BarraContexto modulo="Aplicar" estacion={estacion.nombre} derecha={<button type="button" onClick={onSalir} className="min-h-12 px-2 text-sm font-semibold text-slate-600">Cancelar</button>} />
      <EncabezadoPaso
        actual={paso}
        total={5}
        pregunta={['¿Qué turno?', '¿Qué DDT del plan?', 'Productos al tanque', 'Horas de riego', 'Revisa y guarda'][paso - 1]}
        nota={paso >= 2 && t ? `${t.turno} · ${t.ciclo ?? ''}${paso > 2 ? ` · ${etiquetaDdt}` : ''}` : undefined}
      />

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
                  else elegirTurno(x.id)
                }}
              />
            ))}
          </div>
          {turnos.length === 0 ? <p className="text-base text-slate-600">Esta estación no tiene turnos activos publicados desde AGL.</p> : null}
        </div>
      ) : null}

      {paso === 2 ? (
        <div className="flex flex-col gap-4" data-paso-contenido="2">
          <div className="flex flex-wrap gap-2" data-ddts>
            {visibles.map((d) => {
              const marcado = fechaPlan === d.fecha
              return (
                <button
                  key={d.fecha}
                  type="button"
                  aria-pressed={marcado}
                  data-ddt-chip={d.ddt}
                  onClick={() => elegirDdt(`plan:${d.fecha}`)}
                  className={`flex min-h-14 min-w-[5.5rem] flex-col items-center justify-center rounded-xl px-3 py-1.5 ring-1 ring-inset ${marcado ? 'bg-brand-700 text-white ring-brand-700' : d.aplicado ? 'bg-slate-50 text-slate-400 ring-slate-200' : 'bg-white text-slate-900 ring-slate-300'}`}
                >
                  <span className="text-base font-bold">DDT {textoDdt(d.ddt)}</span>
                  <span className={`text-xs font-semibold ${marcado ? 'text-white/85' : 'text-slate-500'}`}>
                    {diaCorto(d.fecha)}
                    {d.aplicado ? ' · aplicado' : ''}
                  </span>
                </button>
              )
            })}
            <button
              type="button"
              aria-pressed={eleccion === EXTRA}
              data-ddt-chip={EXTRA}
              onClick={() => elegirDdt(EXTRA)}
              className={`min-h-14 rounded-xl px-4 text-base font-bold ring-1 ring-inset ${eleccion === EXTRA ? 'bg-amber-600 text-white ring-amber-600' : 'bg-white text-amber-800 ring-amber-300'}`}
            >
              Extra
            </button>
          </div>
          {ordenados.length > 6 || pasados > 0 ? (
            <button type="button" onClick={() => setVerTodos((v) => !v)} className="min-h-12 rounded-xl text-base font-semibold text-brand-800 ring-1 ring-inset ring-brand-300" data-ver-mas-ddt>
              {verTodos ? 'Ver menos' : pasados > 0 ? `Ver DDT pasados y todos (${ordenados.length})` : `Ver todos (${ordenados.length} DDT en el plan)`}
            </button>
          ) : null}
          {ddts.length === 0 ? <p className="text-base font-medium text-amber-900">Este turno no tiene plan publicado: lo que apliques va como «Extra».</p> : null}
          <label className="flex flex-col gap-1.5 text-sm font-semibold text-slate-700">
            ¿Cuándo aplicaste? (fecha y hora)
            <input type="datetime-local" value={cuando} max={ahoraLocal()} onChange={(e) => setCuando(e.target.value)} className="min-h-14 rounded-xl bg-white px-3 text-lg font-medium text-slate-900 ring-1 ring-inset ring-slate-300" data-cuando />
          </label>
          <p className="-mt-2 text-sm text-slate-500">Por defecto es ahora. Si fue otro día, cámbialo.</p>
        </div>
      ) : null}

      {paso === 3 ? (
        <div className="flex flex-col gap-3" data-paso-contenido="3">
          {planFilas.length === 0 ? <p className="rounded-xl bg-amber-50 px-3.5 py-2.5 text-base font-medium text-amber-900 ring-1 ring-inset ring-amber-600/25">Aplicación extra: agrega los productos que se aplicaron.</p> : null}
          <ul className="flex flex-col gap-2">
            {lineas.map((l) => (
              <FilaProducto
                key={l.id}
                nombre={nombreMat(l.id)}
                unidad={mat(l.id)?.unidad ?? null}
                nota={`${l.extra ? '' : `Plan: ${cantidad(planFilas.find(([id]) => id === l.id)?.[1] ?? 0)} · `}En bodega: ${cantidad(saldoDe(l.id))}`}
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
          <div className="flex flex-col gap-1.5" data-otro-producto>
            <span className="text-sm font-semibold text-slate-700">+ Otro producto (Extra)</span>
            <SelectorBuscable
              valor=""
              opciones={estado.materiales.filter((m) => !lineas.some((l) => l.id === m.id)).map((m) => ({ id: m.id, titulo: m.descripcion ?? m.codigo ?? 'Producto', subtitulo: m.codigo ?? undefined }))}
              onCambiar={(id) => { if (id && !lineas.some((l) => l.id === id)) setEditadas((x) => ({ ...x, [id]: { id, marcado: true, cantidad: 1, extra: true } })) }}
              placeholder="Buscar producto…"
              etiquetaBusqueda="Buscar producto"
            />
          </div>
        </div>
      ) : null}

      {paso === 4 ? (
        <div className="flex flex-col gap-3" data-paso-contenido="4">
          <p className="text-base text-slate-700">Se guardan junto con la aplicación. Si no las tienes ahora, sigue.</p>
          <CamposHoras valor={horas} onCambiar={setHoras} />
        </div>
      ) : null}

      {paso === 5 ? (
        <div className="flex flex-col gap-3" data-paso-contenido="5">
          <div className="flex flex-col gap-1.5 rounded-xl bg-white px-3.5 py-3 ring-1 ring-inset ring-slate-200" data-resumen>
            <p className="text-base font-semibold">{t ? <EtiquetaTurno turno={t} siembra /> : '—'}</p>
            <p className="text-base"><span className="font-semibold">Plan:</span> {etiquetaDdt}</p>
            <p className="text-base"><span className="font-semibold">Aplicado:</span> {cuando.replace('T', ' ')}</p>
            {marcadas.map((l) => (
              <p key={l.id} className="text-base"><span className="font-semibold">{nombreMat(l.id)}</span> · {cantidad(l.cantidad)} {mat(l.id)?.unidad}{l.extra ? ' · Extra' : ''}</p>
            ))}
            <p className="text-base"><span className="font-semibold">Horas de riego:</span> {hayHoras ? `${horas.hr || 0} h riego · ${horas.hf || 0} h fert.${horas.pct ? ` · ${horas.pct}%` : ''}` : 'sin registrar'}</p>
          </div>
          <details open className="rounded-xl bg-white px-3.5 py-2 ring-1 ring-inset ring-slate-200">
            <summary className="flex min-h-12 cursor-pointer items-center text-base font-semibold text-slate-700">Más datos (opcional)</summary>
            <div className="pb-2">
              <textarea value={comentario} onChange={(e) => setComentario(e.target.value)} rows={2} placeholder="Comentario…" className="w-full rounded-xl bg-white px-3 py-2 text-base ring-1 ring-inset ring-slate-300" />
            </div>
          </details>
        </div>
      ) : null}

      <PieAsistente
        onAtras={paso > 1 ? () => setPaso(paso - 1) : undefined}
        onSiguiente={() => (paso < 5 ? setPaso(paso + 1) : setHecho(true))}
        siguiente={paso < 5 ? 'Siguiente' : 'Guardar'}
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
            <Boton type="button" onClick={() => { if (porConfirmar) elegirTurno(porConfirmar.id); setPorConfirmar(null) }}>Sí, es este</Boton>
          </>
        }
      >
        <p className="text-base font-medium text-slate-800">{porConfirmar?.aviso}</p>
      </Modal>
    </>
  )
}
