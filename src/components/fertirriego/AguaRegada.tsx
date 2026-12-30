'use client'

/** «Por turno › Agua regada» (sql/266): m³ acumulados por turno, estación, zona o motivo, con de dónde sale cada uno. */
import { useState } from 'react'
import { Segmentos } from '@/components/campo/kit'
import { Alerta, Insignia, ListaEsqueleto } from '@/components/ui/Primitivos'
import { createClient } from '@/lib/supabase/client'
import type { EstadoCampo, Operacion } from '@/lib/fertirriego/tipos'
import { hoyIso } from '@/lib/fechas/zona'
import { filasPendientes, porEnviar, useRiegos, type FilaAgua } from '@/lib/riego/datos'

type Grupo = 'turno' | 'estacion' | 'zona' | 'motivo'
type Periodo = '7' | '30' | 'todo'

const num = (n: number, d = 0) => n.toLocaleString('en-US', { maximumFractionDigits: d })
const diaCorto = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`
const haceDias = (n: number) => new Date(Date.parse(`${hoyIso()}T12:00:00Z`) - n * 86_400_000).toISOString().slice(0, 10)
const suma = (filas: FilaAgua[], campo: 'horas' | 'm3') => filas.reduce((s, f) => s + (f[campo] ?? 0), 0)
const TONO = { Riego: 'azul', Fertirriego: 'verde', Desinfección: 'ambar' } as const

function claveDe(f: FilaAgua, grupo: Grupo): [string, string] {
  if (grupo === 'turno') return [f.turno_ciclo_id, `${f.turno} · ${f.ciclo ?? ''}`]
  if (grupo === 'estacion') return [f.estacion, f.estacion]
  if (grupo === 'zona') return [f.zona ?? '', f.zona ?? 'Sin zona']
  const categoria = f.origen === 'Riego' ? (f.motivo ?? 'Sin motivo') : f.origen
  return [categoria, categoria]
}

export function AguaRegada({ estado, cola, usuarioId }: { estado: EstadoCampo; cola: Operacion[]; usuarioId: string }) {
  const [grupo, setGrupo] = useState<Grupo>('turno')
  const [periodo, setPeriodo] = useState<Periodo>('30')
  const [abierto, setAbierto] = useState('')
  const [anulando, setAnulando] = useState('')
  const [razon, setRazon] = useState('')
  const [error, setError] = useState<string | null>(null)
  const desde = periodo === 'todo' ? null : haceDias(Number(periodo) - 1)
  const { datos, sinSenal, recargar } = useRiegos(usuarioId, desde, porEnviar(cola))

  if (!datos) return sinSenal ? <Alerta>Necesita señal la primera vez.</Alerta> : <ListaEsqueleto />

  const filas = [...filasPendientes(cola, estado, datos.filas).filter((f) => !desde || f.fecha >= desde), ...datos.filas]
  const grupos = new Map<string, { titulo: string; filas: FilaAgua[] }>()
  for (const f of filas) {
    const [clave, titulo] = claveDe(f, grupo)
    if (!grupos.has(clave)) grupos.set(clave, { titulo, filas: [] })
    grupos.get(clave)!.filas.push(f)
  }
  const sinArea = filas.filter((f) => f.m3 === null).length

  async function anular(id: string) {
    setError(null)
    const { error: e } = await createClient().rpc('fn_riego_anular', { p_id: id, p_motivo: razon })
    if (e) return setError(e.message)
    setAnulando('')
    setRazon('')
    recargar()
  }

  return (
    <div className="flex flex-col gap-3" data-agua>
      <Segmentos etiqueta="Ver por" valor={grupo} onCambiar={(g) => { setGrupo(g); setAbierto('') }} opciones={[['turno', 'Turno'], ['estacion', 'Estación'], ['zona', 'Zona'], ['motivo', 'Motivo']]} />
      <Segmentos etiqueta="Periodo" valor={periodo} onCambiar={setPeriodo} opciones={[['7', '7 días'], ['30', '30 días'], ['todo', 'Todo']]} />
      {sinSenal && <p className="text-sm font-medium text-amber-800">Sin señal: esto es lo último que se bajó.</p>}
      <div className="rounded-xl bg-brand-50 p-4 text-center ring-1 ring-inset ring-brand-200">
        <p className="text-sm font-semibold uppercase text-slate-600">Agua regada</p>
        <p className="text-3xl font-bold tabular-nums text-slate-900" data-total-agua>{num(suma(filas, 'm3'))} m³</p>
        <p className="text-sm text-slate-600">{num(suma(filas, 'horas'), 1)} horas de riego</p>
      </div>
      {sinArea > 0 && <p className="rounded-xl bg-amber-50 px-3 py-2.5 text-sm font-medium text-amber-900">{sinArea === 1 ? '1 registro no suma m³' : `${sinArea} registros no suman m³`}: a su turno le faltan las manzanas.</p>}
      {filas.length === 0 && <p className="text-sm text-slate-500">No hay riegos en este periodo.</p>}
      {/* ui-ok: agrupado por turno, estación, zona o motivo; el detalle solo se pinta al abrir */}
      {[...grupos.entries()].sort((a, b) => a[1].titulo.localeCompare(b[1].titulo, 'es', { numeric: true })).map(([clave, g]) => (
        <div key={clave} className="rounded-xl bg-white ring-1 ring-inset ring-slate-200" data-grupo-agua={g.titulo}>
          <button type="button" aria-expanded={abierto === clave} onClick={() => { setAbierto(abierto === clave ? '' : clave); setError(null) }} className="flex min-h-14 w-full items-center justify-between gap-2 p-3 text-left">
            <span className="min-w-0 break-words text-base font-semibold text-slate-900">{abierto === clave ? '▾' : '▸'} {g.titulo}</span>
            <span className="shrink-0 text-right">
              <span className="block text-lg font-bold tabular-nums text-slate-900">{num(suma(g.filas, 'm3'))} m³</span>
              <span className="block text-xs text-slate-500">{num(suma(g.filas, 'horas'), 1)} h</span>
            </span>
          </button>
          {abierto === clave && (
            <ul className="border-t border-slate-200 px-3 pb-2">
              {grupo === 'turno' && g.filas[0].cama_m && (
                <li className="border-b border-slate-100 py-2 text-sm text-slate-700">Camas cada <b>{num(g.filas[0].cama_m, 2)} m</b> (dato del turno en AGL)</li>
              )}
              {g.filas.slice(0, 100).map((f) => (
                <li key={f.id} className="border-b border-slate-100 py-2 last:border-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <Insignia tono={TONO[f.origen]}>{f.origen}</Insignia>
                      <span className="text-sm text-slate-700">{diaCorto(f.fecha)}{grupo === 'turno' ? '' : ` · ${f.turno}`}</span>
                    </span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900">{num(f.horas, 2)} h{f.m3 === null ? '' : ` · ${num(f.m3)} m³`}</span>
                  </div>
                  <p className="text-xs text-slate-500">{[f.motivo, f.quien, f.pendiente ? 'por enviar' : null].filter(Boolean).join(' · ')}</p>
                  {f.origen === 'Riego' && !f.pendiente && (anulando === f.id ? (
                    <div className="mt-1 flex gap-2">
                      <input autoFocus aria-label="Por qué se anula" placeholder={datos.administra ? 'Por qué (opcional)' : 'Por qué se anula'} value={razon} onChange={(e) => setRazon(e.target.value)} className="min-h-11 min-w-0 flex-1 rounded-xl bg-white px-3 text-sm text-slate-900 ring-1 ring-inset ring-slate-300" />
                      <button type="button" onClick={() => void anular(f.id)} className="min-h-11 rounded-xl bg-red-600 px-3 text-sm font-bold text-white">Anular</button>
                    </div>
                  ) : (
                    <button type="button" onClick={() => { setAnulando(f.id); setRazon(''); setError(null) }} className="min-h-11 text-sm font-bold text-red-700">Anular</button>
                  ))}
                </li>
              ))}
              {g.filas.length > 100 && <li className="py-2 text-xs text-slate-500">Se muestran 100 de {g.filas.length}. El total las incluye todas.</li>}
            </ul>
          )}
        </div>
      ))}
      {error && <Alerta>{error}</Alerta>}
      <details className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">
        <summary className="cursor-pointer font-semibold">¿Cómo se calcula?</summary>
        <p className="mt-2">m³ = horas × manzanas × (7000 ÷ distancia entre camas × 5 goteros × 1.012 lph ÷ 1000). La distancia normal es 1.80 m (19.68 m³ por hora y manzana); el maíz va a 0.80 m (44.28).</p>
        <p className="mt-1">Las horas de riego ya incluyen la fertilización. La desinfección también suma.</p>
      </details>
    </div>
  )
}
