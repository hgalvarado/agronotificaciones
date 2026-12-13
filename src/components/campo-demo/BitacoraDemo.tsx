'use client'

/**
 * Bitácora como LIBRO CONTABLE (demo): se lee por producto, como una cuenta: «Saldo anterior», las líneas del día con
 * Entró / Salió / Saldo (el saldo corre de renglón en renglón) y los totales del periodo al pie, con doble raya.
 * La otra hoja es el «Resumen»: todos los productos del periodo en una sola tabla (Entró · Salió · Saldo).
 * Solo se muestra (historial): lo que falta por aplicar vive en Por turno.
 */

import { useMemo, useState } from 'react'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { hoyIso, sumarDias } from '@/lib/fechas/zona'
import { NOMBRE_MOVIMIENTO, cantidad, kardex, type FilaKardex } from '@/lib/fertirriego/calculos'
import { nombrePersona } from '@/lib/fertirriego/bitacora'
import type { EstadoCampo, Estacion } from '@/lib/fertirriego/tipos'

const HORA = new Intl.DateTimeFormat('es-HN', { timeZone: 'America/Tegucigalpa', hour: '2-digit', minute: '2-digit' })
const DIA = new Intl.DateTimeFormat('es-HN', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' })
const diaLargo = (iso: string) => { const t = DIA.format(new Date(`${iso}T12:00:00Z`)); return t.charAt(0).toUpperCase() + t.slice(1) }

const PERIODOS = [
  ['hoy', 'Hoy', 0],
  ['7', '7 días', 7],
  ['30', 'Mes', 30],
  ['todo', 'Todo', -1],
] as const
type Periodo = (typeof PERIODOS)[number][0]

/** Qué pasó, en pocas palabras y con icono (para leerlo sin leer). */
const ICONO: Partial<Record<FilaKardex['tipo'], string>> = { RECEPCION: '↓', APLICACION: '↑', DEVOLUCION_BODEGA: '↩', AJUSTE_CONTEO: '≈', TRASLADO_ENTRADA: '⇦', TRASLADO_SALIDA: '⇨', SALDO_INICIAL: '◆', ANULACION: '✖' }

export function BitacoraDemo({ estado, estacion }: { estado: EstadoCampo; estacion: Estacion }) {
  const [hoja, setHoja] = useState<'libro' | 'resumen'>('libro')
  const [periodo, setPeriodo] = useState<Periodo>('7')
  const [producto, setProducto] = useState('')
  const [abierta, setAbierta] = useState<string | null>(null)
  const hoy = hoyIso()
  const desde = (() => {
    const p = PERIODOS.find((x) => x[0] === periodo)!
    return p[2] === -1 ? '0000-00-00' : sumarDias(hoy, -p[2])
  })()

  const todas = useMemo(() => kardex(estado, [], estacion.id), [estado, estacion.id])
  const porMaterial = useMemo(() => {
    const m = new Map<string, FilaKardex[]>()
    for (const f of todas) m.set(f.material_id, [...(m.get(f.material_id) ?? []), f])
    for (const [, v] of m) v.sort((a, b) => a.fecha_hora.localeCompare(b.fecha_hora))
    return m
  }, [todas])
  const mat = (id: string) => estado.materiales.find((x) => x.id === id)
  const nombre = (id: string) => mat(id)?.descripcion ?? mat(id)?.codigo ?? 'Producto'
  const unidad = (id: string) => mat(id)?.unidad ?? ''
  const ids = [...porMaterial.keys()].sort((a, b) => nombre(a).localeCompare(nombre(b), 'es'))
  // Sin elegir: el producto con más movimientos EN el periodo (si ninguno, el que más tiene en total)
  const movs = (id: string, solo: boolean) => (porMaterial.get(id) ?? []).filter((f) => !solo || f.dia >= desde).length
  const masMovido = (solo: boolean) => ids.map((id) => [id, movs(id, solo)] as const).sort((x, y) => y[1] - x[1])[0]
  const porDefecto = masMovido(true)?.[1] ? masMovido(true)[0] : (masMovido(false)?.[0] ?? '')
  const elegido = ids.includes(producto) ? producto : porDefecto

  const resumenDe = (id: string) => {
    const filas = porMaterial.get(id) ?? []
    const previas = filas.filter((f) => f.dia < desde)
    const anterior = previas.length ? previas[previas.length - 1].saldo : 0
    const delPeriodo = filas.filter((f) => f.dia >= desde)
    const vigentes = delPeriodo.filter((f) => !f.anulado)
    const entro = vigentes.reduce((a, f) => a + f.entrada, 0)
    const salio = vigentes.reduce((a, f) => a + f.salida, 0)
    const final = delPeriodo.length ? delPeriodo[delPeriodo.length - 1].saldo : anterior
    return { anterior, delPeriodo, entro, salio, final }
  }

  const selectorPeriodo = (
    <div className="grid grid-cols-4 gap-2" role="group" aria-label="Periodo">
      {PERIODOS.map(([k, n]) => (
        <button key={k} type="button" aria-pressed={periodo === k} onClick={() => setPeriodo(k)} className={`min-h-12 rounded-xl text-base font-bold ring-2 ring-inset ${periodo === k ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-800 ring-slate-300'}`}>
          {n}
        </button>
      ))}
    </div>
  )

  if (ids.length === 0) return <p className="rounded-xl bg-white px-4 py-5 text-center text-lg text-slate-700 ring-1 ring-inset ring-slate-300">Todavía no hay movimientos en esta estación.</p>

  return (
    <div className="flex flex-col gap-3" data-demo-bitacora>
      <div className="grid grid-cols-2 gap-2" role="tablist">
        {([['libro', '📖 Libro por producto'], ['resumen', '▦ Resumen']] as const).map(([k, n]) => (
          <button key={k} type="button" role="tab" aria-selected={hoja === k} onClick={() => setHoja(k)} className={`min-h-14 rounded-xl text-base font-bold ring-2 ring-inset ${hoja === k ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-800 ring-slate-300'}`}>
            {n}
          </button>
        ))}
      </div>
      {selectorPeriodo}

      {hoja === 'libro' ? (
        <>
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-bold text-slate-700">Producto (cuenta)</span>
            <SelectorBuscable valor={elegido} opciones={ids.map((id) => ({ id, titulo: nombre(id), subtitulo: mat(id)?.codigo ?? undefined }))} onCambiar={setProducto} placeholder="Buscar producto…" etiquetaBusqueda="Buscar producto" permitirVacio={false} />
          </div>
          {(() => {
            const r = resumenDe(elegido)
            const dias = new Map<string, FilaKardex[]>()
            for (const f of r.delPeriodo) dias.set(f.dia, [...(dias.get(f.dia) ?? []), f])
            return (
              <article className="overflow-hidden rounded-md border-2 border-slate-500 bg-white shadow-sm" data-libro>
                <header className="bg-brand-700 px-3.5 py-2.5 text-white">
                  <p className="text-xs font-bold uppercase tracking-widest text-white/80">Libro de bodega · {estacion.nombre}</p>
                  <h3 className="text-xl font-extrabold leading-tight">{nombre(elegido)} <span className="text-base font-bold text-white/80">({unidad(elegido)})</span></h3>
                </header>
                <div className="flex items-baseline justify-between gap-2 border-b-2 border-slate-400 bg-slate-100 px-3.5 py-2">
                  <span className="text-base font-bold uppercase tracking-wide text-slate-800">Saldo anterior</span>
                  <span className="text-xl font-extrabold tabular-nums text-slate-900">{cantidad(r.anterior)}</span>
                </div>
                <div className="grid grid-cols-[1fr_3.4rem_3.4rem_3.9rem] gap-x-1 border-b-2 border-slate-400 px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-700">
                  <span>Concepto</span><span className="text-right text-emerald-800">Entró</span><span className="text-right text-red-800">Salió</span><span className="text-right">Saldo</span>
                </div>
                {r.delPeriodo.length === 0 ? <p className="px-3.5 py-5 text-center text-base text-slate-700">No hay movimientos en este periodo.</p> : null}
                {[...dias.entries()].reverse().map(([d, filas]) => (
                  <section key={d}>
                    <h4 className="border-y border-slate-300 bg-slate-200 px-3.5 py-1 text-sm font-extrabold text-slate-900">{diaLargo(d)}</h4>
                    {[...filas].reverse().map((f) => {
                      const quien = nombrePersona(estado, f.registrado_por)
                      const turno = f.turno_ciclo_id ? estado.turnos.find((t) => t.id === f.turno_ciclo_id)?.turno : null
                      const abre = abierta === f.clave
                      return (
                        <button key={f.clave} type="button" onClick={() => setAbierta(abre ? null : f.clave)} aria-expanded={abre} className={`block w-full border-b border-dotted border-slate-400 bg-[linear-gradient(to_right,transparent_calc(100%-0px),transparent)] px-3.5 py-2 text-left ${f.anulado ? 'opacity-60' : ''}`}>
                          <span className="grid grid-cols-[1fr_3.4rem_3.4rem_3.9rem] items-baseline gap-x-1">
                            <span className="min-w-0">
                              <span className={`block break-words text-base font-bold leading-tight text-slate-900 ${f.anulado ? 'line-through' : ''}`}>
                                <span aria-hidden="true" className="mr-1 text-brand-800">{ICONO[f.tipo] ?? '•'}</span>
                                {NOMBRE_MOVIMIENTO[f.tipo]}
                              </span>
                              <span className="block text-sm text-slate-700">{HORA.format(new Date(f.fecha_hora))}{turno ? ` · ${turno}` : ''}{f.pendiente ? ' · por enviar' : ''}{f.anulado ? ' · anulado' : ''}</span>
                            </span>
                            <span className="text-right text-base font-extrabold tabular-nums text-emerald-800">{f.entrada > 0 ? `+${cantidad(f.entrada)}` : ''}</span>
                            <span className="text-right text-base font-extrabold tabular-nums text-red-800">{f.salida > 0 ? `−${cantidad(f.salida)}` : ''}</span>
                            <span className="text-right text-base font-extrabold tabular-nums text-slate-900">{cantidad(f.saldo)}</span>
                          </span>
                          {abre ? (
                            <span className="mt-1.5 block rounded-lg bg-slate-100 px-2.5 py-1.5 text-sm text-slate-800">
                              Registró: <strong>{quien ?? 'sin nombre'}</strong>{turno ? <> · Turno: <strong>{turno}</strong></> : null} · {f.documento_tipo}
                            </span>
                          ) : null}
                        </button>
                      )
                    })}
                  </section>
                ))}
                <footer className="border-t-4 border-double border-slate-700 bg-slate-100 px-3.5 py-2.5">
                  <p className="text-xs font-extrabold uppercase tracking-widest text-slate-700">Totales del periodo</p>
                  <div className="mt-1 grid grid-cols-3 gap-2 text-center">
                    <div><p className="text-xs font-bold uppercase text-slate-600">Entró</p><p className="text-xl font-extrabold tabular-nums text-emerald-800">+{cantidad(r.entro)}</p></div>
                    <div><p className="text-xs font-bold uppercase text-slate-600">Salió</p><p className="text-xl font-extrabold tabular-nums text-red-800">−{cantidad(r.salio)}</p></div>
                    <div className="rounded-lg bg-white py-0.5 ring-2 ring-slate-700"><p className="text-xs font-bold uppercase text-slate-600">Saldo final</p><p className={`text-xl font-extrabold tabular-nums ${r.final < 0 ? 'text-red-700' : 'text-slate-900'}`}>{cantidad(r.final)}</p></div>
                  </div>
                </footer>
              </article>
            )
          })()}
        </>
      ) : (
        <article className="overflow-hidden rounded-md border-2 border-slate-500 bg-white shadow-sm" data-resumen-libro>
          <header className="bg-brand-700 px-3.5 py-2.5 text-white">
            <p className="text-xs font-bold uppercase tracking-widest text-white/80">Resumen · {estacion.nombre}</p>
            <h3 className="text-xl font-extrabold">Todos los productos</h3>
          </header>
          <div className="grid grid-cols-[1fr_3.4rem_3.4rem_3.9rem] gap-x-1 border-b-2 border-slate-400 px-3.5 py-1.5 text-xs font-extrabold uppercase tracking-wide text-slate-700">
            <span>Producto</span><span className="text-right text-emerald-800">Entró</span><span className="text-right text-red-800">Salió</span><span className="text-right">Saldo</span>
          </div>
          {ids.map((id) => {
            const r = resumenDe(id)
            return (
              <button key={id} type="button" onClick={() => { setProducto(id); setHoja('libro') }} className="grid w-full grid-cols-[1fr_3.4rem_3.4rem_3.9rem] items-baseline gap-x-1 border-b border-dotted border-slate-400 px-3.5 py-2 text-left">
                <span className="min-w-0 break-words text-base font-bold leading-tight text-slate-900">{nombre(id)} <span className="text-xs font-semibold text-slate-600">{unidad(id)}</span></span>
                <span className="text-right text-base font-extrabold tabular-nums text-emerald-800">{r.entro > 0 ? `+${cantidad(r.entro)}` : ''}</span>
                <span className="text-right text-base font-extrabold tabular-nums text-red-800">{r.salio > 0 ? `−${cantidad(r.salio)}` : ''}</span>
                <span className={`text-right text-base font-extrabold tabular-nums ${r.final < 0 ? 'text-red-700' : 'text-slate-900'}`}>{cantidad(r.final)}</span>
              </button>
            )
          })}
          <p className="border-t-4 border-double border-slate-700 bg-slate-100 px-3.5 py-2 text-sm font-semibold text-slate-700">Toca un producto para abrir su libro.</p>
        </article>
      )}
    </div>
  )
}
