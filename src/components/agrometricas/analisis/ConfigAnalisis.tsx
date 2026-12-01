'use client'

/**
 * Configuración (acción «Configurar»): (a) DDT plan por variedad; (b) referencias por tipo × elemento con varios tramos
 * de DDT; (c) tipos de muestra; (d) variedades excluidas (sql/173: del catálogo; sus turnos no se analizan). DDT de 1 a
 * 200 y el plan de todas («*») nunca vacío. AGL manda: lo que se cambia aquí queda en la bitácora (quién, cuándo, antes, después)
 * y AGL lo adopta al «Publicar a campo». Un solo «Guardar»: la base solo anota lo que cambió de verdad.
 */

import { useMemo, useState } from 'react'
import { Acordeon } from '@/components/ui/Acordeon'
import { Alerta, Boton, Campo, Entrada } from '@/components/ui/Primitivos'
import { SelectorMultiple } from '@/components/ui/SelectorMultiple'
import { DDT_MAX, DDT_MIN, ELEMENTOS, ddtValido, numeroDe, quitarDdt as quitarDelPlan } from '@/lib/agrometricas/analisisPuro'
import { guardarConfig, mensajeError, type ConfigAnalisis as Config, type TurnoAnalisis } from '@/lib/agrometricas/analisis'

type Tramo = { ddt_desde: string; ddt_hasta: string; minimo: string; maximo: string }
type TipoBorrador = { codigo: string; nombre: string; activo: boolean; orden: number; nuevo?: boolean }
const s = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v))   // lo que se muestra va en es-HN (punto decimal); al escribir se acepta coma o punto
const clave = (tipo: string, el: string) => `${tipo}|${el}`

function borradorRangos(config: Config): Record<string, Tramo[]> {
  const r: Record<string, Tramo[]> = {}
  for (const x of config.rangos) {
    const k = clave(x.tipo, x.elemento)
    ;(r[k] ??= []).push({ ddt_desde: String(x.ddt_desde), ddt_hasta: String(x.ddt_hasta), minimo: s(x.minimo), maximo: s(x.maximo) })
  }
  return r
}
function borradorPlan(config: Config, turnos: TurnoAnalisis[]): Record<string, number[]> {
  const r: Record<string, number[]> = { '*': [] }
  for (const t of turnos) for (const v of t.variedades ?? []) r[v] ??= []
  for (const p of config.ddt_plan) (r[p.variedad] ??= []).push(Number(p.ddt))
  for (const k of Object.keys(r)) r[k] = [...new Set(r[k])].sort((a, b) => a - b)
  return r
}

export function ConfigAnalisis({ config, turnos, onGuardada }: { config: Config; turnos: TurnoAnalisis[]; onGuardada: (c: Config, cambios: number) => void }) {
  const [plan, setPlan] = useState(() => borradorPlan(config, turnos))
  const [rangos, setRangos] = useState(() => borradorRangos(config))
  const [tipos, setTipos] = useState<TipoBorrador[]>(() => config.tipos.map((t) => ({ ...t })))
  const [tipoRef, setTipoRef] = useState(config.tipos.find((t) => t.activo)?.codigo ?? config.tipos[0]?.codigo ?? '')
  const [nuevoDdt, setNuevoDdt] = useState<Record<string, string>>({})
  const [nuevoTipo, setNuevoTipo] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [excluidas, setExcluidas] = useState<string[]>(() => config.variedades_excluidas ?? [])
  const [abiertas, setAbiertas] = useState<Record<string, boolean>>({ plan: true, excluidas: false, rangos: false, tipos: false })
  const catalogo = useMemo(() => {
    const nombres = new Map<string, string>()
    for (const v of [...(config.variedades_catalogo ?? []), ...excluidas]) if (v && !nombres.has(v.toLowerCase())) nombres.set(v.toLowerCase(), v)
    return [...nombres.values()].sort((a, b) => a.localeCompare(b)).map((v) => ({ valor: v, etiqueta: v }))
  }, [config.variedades_catalogo, excluidas])

  const variedades = useMemo(() => Object.keys(plan).sort((a, b) => (a === '*' ? -1 : b === '*' ? 1 : a.localeCompare(b))), [plan])

  function agregarDdt(v: string) {
    const n = ddtValido(nuevoDdt[v])
    if (n === null) { setError(`El DDT va de ${DDT_MIN} a ${DDT_MAX} (ni vacío ni 0).`); return }
    setError(null)
    setPlan((p) => ({ ...p, [v]: [...new Set([...(p[v] ?? []), n])].sort((a, b) => a - b) }))
    setNuevoDdt((x) => ({ ...x, [v]: '' }))
  }
  const quitarDdt = (v: string, n: number) => {
    const r = quitarDelPlan(plan[v] ?? [], n, v)
    setAviso(r.repuesto ? 'El plan de todas las variedades no puede quedar vacío: volvió al estándar.' : null)
    setPlan((p) => ({ ...p, [v]: r.ddts }))
  }

  const cambiarTramo = (k: string, i: number, campo: keyof Tramo, valor: string) =>
    setRangos((r) => ({ ...r, [k]: (r[k] ?? []).map((t, j) => (j === i ? { ...t, [campo]: valor } : t)) }))
  const agregarTramo = (k: string) => setRangos((r) => {
    const previos = r[k] ?? []
    const desde = previos.length ? previos[previos.length - 1].ddt_hasta : '0'
    return { ...r, [k]: [...previos, { ddt_desde: desde, ddt_hasta: '', minimo: '', maximo: '' }] }
  })
  const quitarTramo = (k: string, i: number) => setRangos((r) => ({ ...r, [k]: (r[k] ?? []).filter((_, j) => j !== i) }))

  function armar(): Record<string, unknown> | string {
    const rangosP: unknown[] = []
    for (const t of tipos.filter((x) => !x.nuevo)) {
      for (const e of ELEMENTOS) {
        const tramos = []
        for (const tr of rangos[clave(t.codigo, e.codigo)] ?? []) {
          const d = numeroDe(tr.ddt_desde), h = numeroDe(tr.ddt_hasta), mi = numeroDe(tr.minimo), ma = numeroDe(tr.maximo)
          if (d === null || h === null || Number.isNaN(d) || Number.isNaN(h) || h < d) return `${t.nombre} · ${e.nombre}: revisa los DDT del tramo.`
          if ((mi === null && ma === null) || Number.isNaN(mi as number) || Number.isNaN(ma as number)) return `${t.nombre} · ${e.nombre}: escribe mínimo o máximo.`
          if (mi !== null && ma !== null && ma < mi) return `${t.nombre} · ${e.nombre}: el máximo es menor que el mínimo.`
          tramos.push({ ddt_desde: d, ddt_hasta: h, minimo: mi, maximo: ma })
        }
        rangosP.push({ tipo: t.codigo, elemento: e.codigo, tramos })
      }
    }
    return {
      tipos: tipos.map((t) => ({ codigo: t.nuevo ? '' : t.codigo, nombre: t.nombre.trim(), activo: t.activo, orden: t.orden })),
      ddt_plan: variedades.map((v) => ({ variedad: v, ddts: plan[v] ?? [] })),
      rangos: rangosP,
      variedades_excluidas: excluidas,
    }
  }

  async function guardar() {
    const p = armar()
    if (typeof p === 'string') { setError(p); return }
    if (tipos.some((t) => !t.nombre.trim())) { setError('Cada tipo de muestra necesita un nombre.'); return }
    setGuardando(true); setError(null)
    try {
      const r = await guardarConfig(p)
      setTipos(r.config.tipos.map((t) => ({ ...t })))
      setRangos(borradorRangos(r.config))
      setPlan(borradorPlan(r.config, turnos))
      setExcluidas(r.config.variedades_excluidas ?? [])
      setAviso(null)
      onGuardada(r.config, r.cambios)
    } catch (e) {
      setError(mensajeError(e))
    } finally {
      setGuardando(false)
    }
  }

  const tiposRef = tipos.filter((t) => !t.nuevo)

  return (
    <div className="flex flex-col gap-3" data-config-analisis>
      <p className="text-sm text-slate-600">AGL manda: lo que cambies aquí queda anotado y AGL lo adopta.</p>
      {error && <Alerta tono="rojo">{error}</Alerta>}
      {aviso && <Alerta tono="ambar">{aviso}</Alerta>}

      <Acordeon titulo="DDT del plan por variedad" abierto={abiertas.plan} onAlternar={() => setAbiertas((a) => ({ ...a, plan: !a.plan }))}>
        <div className="flex flex-col gap-3" data-config-plan>
          {variedades.map((v) => (
            <div key={v} className="flex flex-col gap-1.5" data-variedad={v}>
              <p className="text-sm font-medium text-slate-800">{v === '*' ? 'Todas las variedades' : v}
                {v !== '*' && !(plan[v] ?? []).length && <span className="font-normal text-slate-500"> · usa el de todas</span>}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                {(plan[v] ?? []).map((d) => (
                  <button key={d} type="button" onClick={() => quitarDdt(v, d)} aria-label={`Quitar DDT ${d}`} data-ddt-chip={d}
                    className="min-h-11 rounded-full border border-slate-300 px-3 text-sm text-slate-800 hover:bg-slate-50">
                    {d} <span aria-hidden="true" className="text-slate-500">×</span>
                  </button>
                ))}
                <Entrada inputMode="numeric" value={nuevoDdt[v] ?? ''} placeholder="DDT" className="w-20" aria-label={`Agregar DDT a ${v === '*' ? 'todas' : v}`}
                  onChange={(e) => setNuevoDdt((x) => ({ ...x, [v]: e.target.value }))}
                  onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); agregarDdt(v) } }} />
                <Boton type="button" variante="suave" onClick={() => agregarDdt(v)}>Agregar</Boton>
              </div>
            </div>
          ))}
        </div>
      </Acordeon>

      <Acordeon titulo="Variedades excluidas" abierto={abiertas.excluidas} onAlternar={() => setAbiertas((a) => ({ ...a, excluidas: !a.excluidas }))}>
        <div className="flex flex-col gap-2" data-config-excluidas>
          <p className="text-sm text-slate-600">No se les hacen análisis: un turno cuya primera variedad está aquí no sale en Seguimiento, Muestras ni Resultados.</p>
          <SelectorMultiple etiqueta="Variedades" opciones={catalogo} valores={excluidas} onCambiar={setExcluidas} />
        </div>
      </Acordeon>

      <Acordeon titulo="Referencias (mínimo y máximo)" abierto={abiertas.rangos} onAlternar={() => setAbiertas((a) => ({ ...a, rangos: !a.rangos }))}>
        <div className="flex flex-col gap-3" data-config-rangos>
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tipo de muestra">
            {tiposRef.map((t) => (
              <button key={t.codigo} type="button" role="radio" aria-checked={tipoRef === t.codigo} onClick={() => setTipoRef(t.codigo)}
                className={`min-h-11 rounded-xl border px-4 text-sm font-medium ${tipoRef === t.codigo ? 'border-brand-700 bg-brand-50 text-brand-800' : 'border-slate-200 bg-white text-slate-700'}`}>
                {t.nombre}
              </button>
            ))}
          </div>
          {ELEMENTOS.map((e) => {
            const k = clave(tipoRef, e.codigo)
            const tramos = rangos[k] ?? []
            return (
              <fieldset key={k} className="rounded-xl border border-slate-200/80 px-3 pb-3 pt-1" data-rango={k}>
                <legend className="px-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">{e.nombre}</legend>
                {!tramos.length && <p className="py-1 text-sm text-slate-500">Sin referencia.</p>}
                {tramos.map((tr, i) => (
                  <div key={i} className="grid grid-cols-4 items-end gap-2 py-1">
                    <Campo etiqueta="DDT desde"><Entrada inputMode="numeric" value={tr.ddt_desde} onChange={(ev) => cambiarTramo(k, i, 'ddt_desde', ev.target.value)} /></Campo>
                    <Campo etiqueta="Hasta"><Entrada inputMode="numeric" value={tr.ddt_hasta} onChange={(ev) => cambiarTramo(k, i, 'ddt_hasta', ev.target.value)} /></Campo>
                    <Campo etiqueta="Mín."><Entrada inputMode="decimal" value={tr.minimo} onChange={(ev) => cambiarTramo(k, i, 'minimo', ev.target.value)} /></Campo>
                    <Campo etiqueta="Máx."><Entrada inputMode="decimal" value={tr.maximo} onChange={(ev) => cambiarTramo(k, i, 'maximo', ev.target.value)} /></Campo>
                    <button type="button" onClick={() => quitarTramo(k, i)} className="col-span-4 min-h-11 justify-self-end rounded-lg px-3 text-sm text-red-600 hover:bg-red-50">
                      Quitar tramo
                    </button>
                  </div>
                ))}
                <Boton type="button" variante="suave" onClick={() => agregarTramo(k)}>Agregar tramo</Boton>
              </fieldset>
            )
          })}
          <p className="text-xs text-slate-500">Si dos tramos se tocan (0–30 y 30–61), el DDT 30 usa el que empieza en 30.</p>
        </div>
      </Acordeon>

      <Acordeon titulo="Tipos de muestra" abierto={abiertas.tipos} onAlternar={() => setAbiertas((a) => ({ ...a, tipos: !a.tipos }))}>
        <div className="flex flex-col gap-2" data-config-tipos>
          {tipos.map((t, i) => (
            <div key={`${t.codigo}-${i}`} className="flex items-center gap-2">
              <Entrada value={t.nombre} aria-label="Nombre del tipo" onChange={(e) => setTipos((x) => x.map((y, j) => (j === i ? { ...y, nombre: e.target.value } : y)))} />
              <label className="flex min-h-11 shrink-0 items-center gap-2 text-sm text-slate-700">
                {/* ui-ok: interruptor «Activo» del tipo, no selección de fila */}
                <input type="checkbox" className="h-5 w-5" checked={t.activo} onChange={(e) => setTipos((x) => x.map((y, j) => (j === i ? { ...y, activo: e.target.checked } : y)))} />
                Activo
              </label>
            </div>
          ))}
          <div className="flex items-center gap-2">
            <Entrada value={nuevoTipo} placeholder="Nuevo tipo (ej. Hoja)" onChange={(e) => setNuevoTipo(e.target.value)} data-nuevo-tipo />
            <Boton type="button" variante="suave" disabled={!nuevoTipo.trim()}
              onClick={() => { setTipos((x) => [...x, { codigo: '', nombre: nuevoTipo.trim(), activo: true, orden: x.length + 1, nuevo: true }]); setNuevoTipo('') }}>
              Agregar
            </Boton>
          </div>
        </div>
      </Acordeon>

      <Boton type="button" tamano="lg" onClick={guardar} disabled={guardando} data-guardar-config>
        {guardando ? 'Guardando…' : 'Guardar'}
      </Boton>
    </div>
  )
}
