'use client'

/**
 * Resumen para decidir (jefes y supervisores): qué tan al día vamos, dónde hay atrasos, si la gente rinde lo previsto y
 * cuánta gente hace falta por semana. Todo sale de los mismos datos que el cronograma (sin pedir nada más a la base),
 * con barras simples, colores de semáforo y frases cortas.
 */

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { indiceDeMapa, type FilaMapaOficial } from '@/lib/zonas/oficial'
import { mapaOficialCacheado } from '@/lib/zonas/mapaOficial'
import { Insignia } from '@/components/ui/Primitivos'
import { fraseQpm, lunesDe, resumenGlobal, sumarDiasIso, type Semaforo } from '@/lib/labores/laboresPura'
import type { EstadoLabores } from '@/lib/labores/labores'

const num = (n: number | null | undefined, d = 1) => (n === null || n === undefined ? '—' : String(Math.round(n * 10 ** d) / 10 ** d).replace('.', ','))
const COLOR: Record<'verde' | 'ambar' | 'rojo', string> = { verde: 'text-brand-800', ambar: 'text-amber-700', rojo: 'text-red-700' }
const BARRA: Record<'verde' | 'ambar' | 'rojo', string> = { verde: 'bg-brand-600', ambar: 'bg-amber-500', rojo: 'bg-red-500' }
const corta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`
const nivel = (p: number | null): 'verde' | 'ambar' | 'rojo' => (p === null || p >= 85 ? 'verde' : p >= 60 ? 'ambar' : 'rojo')

function Tarjeta({ titulo, valor, pie, tono }: { titulo: string; valor: string; pie?: string; tono?: Semaforo | 'neutro' }) {
  return (
    <div className="flex min-h-24 flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-3" data-resumen-tarjeta={titulo}>
      <p className="text-sm text-slate-600">{titulo}</p>
      <p className={`text-3xl font-semibold ${tono && tono !== 'neutro' ? COLOR[tono] : 'text-slate-900'}`}>{valor}</p>
      {pie && <p className="text-sm text-slate-600">{pie}</p>}
    </div>
  )
}

function Bloque({ titulo, ayuda, children }: { titulo: string; ayuda?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-3">
      <h2 className="text-base font-semibold text-slate-900">{titulo}</h2>
      {ayuda && <p className="mb-2 text-sm text-slate-600">{ayuda}</p>}
      {children}
    </section>
  )
}

export function ResumenLabores({ estado }: { estado: EstadoLabores }) {
  const [zona, setZona] = useState('')
  const zonas = useMemo(() => [...new Set(estado.lotes.map((l) => l.zona).filter(Boolean) as string[])].sort(), [estado.lotes])
  const lotes = useMemo(() => estado.lotes.filter((l) => !zona || l.zona === zona), [estado.lotes, zona])
  // Mapa zona -> oficial (RPC en caché; sin señal o sin la sql/223, cada zona es la suya)
  const [mapaOficial, setMapaOficial] = useState<FilaMapaOficial[]>([])
  useEffect(() => {
    let vivo = true
    mapaOficialCacheado(createClient()).then((m) => { if (vivo) setMapaOficial(m) })
    return () => { vivo = false }
  }, [])
  const r = useMemo(() => {
    const { oficialDe } = indiceDeMapa(mapaOficial)
    return resumenGlobal(lotes, estado.catalogo, estado.registros, estado.hoy, (z) => oficialDe(z)?.nombre ?? z ?? 'Sin zona')
  }, [lotes, estado, mapaOficial])

  // Ventana de semanas alrededor de hoy: 2 atrás y 4 adelante (las semanas sin nada también se muestran para ver el hueco)
  const semanas = useMemo(() => {
    const base = lunesDe(estado.hoy)
    const m = new Map(r.semanas.map((s) => [s.desde, s]))
    return Array.from({ length: 7 }, (_, i) => {
      const desde = sumarDiasIso(base, (i - 2) * 7)
      return m.get(desde) ?? { desde, semana: 0, necesarios: 0, usados: 0 }
    })
  }, [r.semanas, estado.hoy])
  const maxSem = Math.max(1, ...semanas.map((s) => Math.max(s.necesarios, s.usados)))

  if (estado.lotes.length === 0) return <p className="rounded-2xl border border-slate-200 bg-white p-4 text-center text-slate-600">No hay lotes en tus zonas por ahora.</p>

  return (
    <div className="flex flex-col gap-3" data-resumen>
      {zonas.length > 1 && (
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Zona">
          {['', ...zonas].map((z) => (
            <button key={z || 'todas'} type="button" role="radio" aria-checked={zona === z} onClick={() => setZona(z)}
              className={`min-h-11 rounded-xl border px-4 text-sm font-semibold ${zona === z ? 'border-brand-700 bg-brand-50 text-brand-800' : 'border-slate-200 bg-white text-slate-700'}`}>
              {z || 'Todas'}
            </button>
          ))}
        </div>
      )}

      <div className="grid grid-cols-2 gap-2">
        <Tarjeta titulo="Al día" valor={r.cumplimiento === null ? '—' : `${num(r.cumplimiento, 0)} %`} tono={r.cumplimiento === null ? 'neutro' : nivel(r.cumplimiento)}
          pie="de lo que ya tocaba hacer" />
        <Tarjeta titulo="Atrasadas" valor={String(r.atrasadas)} tono={r.atrasadas > 0 ? 'rojo' : 'verde'} pie={`${r.hoy} para hoy · ${r.enCurso} en curso`} />
        <Tarjeta titulo="Personas por mz" valor={num(r.qpmReal, 2)} tono={r.semaforoQpm ?? 'neutro'}
          pie={r.qpmPlan ? `plan ${num(r.qpmPlan, 2)} · ${fraseQpm(r.qpmReal, r.qpmPlan)}` : 'sin registros aún'} />
        <Tarjeta titulo="Lotes" valor={String(r.lotes)} pie={zona || 'todas tus zonas'} tono="neutro" />
      </div>

      {r.porZona.length > 1 && <Bloque titulo="Cómo va cada zona" ayuda="Barra = lo hecho de lo que ya tocaba.">
        <ul className="flex flex-col gap-3" data-grafica="zonas">
          {r.porZona.map((z) => (
            <li key={z.zona} className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-semibold text-slate-900">{z.zona} <span className="font-normal text-slate-600">· {z.lotes} lote{z.lotes === 1 ? '' : 's'}</span></span>
                <span className="flex items-center gap-1.5">
                  {z.atrasadas > 0 && <Insignia tono="rojo">{z.atrasadas} atrasada{z.atrasadas === 1 ? '' : 's'}</Insignia>}
                  <span className="text-slate-800">{z.cumplimiento === null ? '—' : `${num(z.cumplimiento, 0)} %`}</span>
                </span>
              </div>
              <div className="h-3 w-full overflow-hidden rounded-full bg-slate-100" aria-hidden>
                <div className={`h-full rounded-full ${BARRA[nivel(z.cumplimiento)]}`} style={{ width: `${Math.min(100, z.cumplimiento ?? 0)}%` }} />
              </div>
            </li>
          ))}
        </ul>
      </Bloque>}

      <Bloque titulo="Gente por semana" ayuda="Gris = gente que pide el plan. Verde = gente que ya trabajó (personas-día).">
        <ul className="flex flex-col gap-2" data-grafica="semanas">
          {semanas.filter((s) => s.necesarios > 0 || s.usados > 0 || s.desde === lunesDe(estado.hoy)).map((s) => (
            <li key={s.desde} className={`flex flex-col gap-1 ${s.desde === lunesDe(estado.hoy) ? 'rounded-xl bg-slate-50 p-1.5' : ''}`}>
              <div className="flex justify-between text-sm text-slate-700">
                <span>{s.desde === lunesDe(estado.hoy) ? 'Esta semana' : `Semana del ${corta(s.desde)}`}</span>
                <span>{num(s.necesarios, 0)} plan · {num(s.usados, 0)} trabajaron</span>
              </div>
              <div className="flex flex-col gap-1" aria-hidden>
                <div className="h-2.5 rounded-full bg-slate-400" style={{ width: `${(s.necesarios / maxSem) * 100}%`, minWidth: s.necesarios > 0 ? 4 : 0 }} />
                <div className="h-2.5 rounded-full bg-brand-600" style={{ width: `${(s.usados / maxSem) * 100}%`, minWidth: s.usados > 0 ? 4 : 0 }} />
              </div>
            </li>
          ))}
        </ul>
      </Bloque>

      <Bloque titulo="Dónde se gasta más gente de la prevista" ayuda="Personas por mz contra el plan (QPM). Menos es mejor.">
        {r.porLabor.length === 0 ? <p className="text-slate-600">Todavía no hay labores registradas.</p> : (
          <ul className="flex flex-col gap-3" data-grafica="qpm">
            {r.porLabor.slice(0, 6).map((l) => {
              const t = l.semaforo ?? 'verde'
              const max = Math.max(l.qpmPlan, l.qpmReal ?? 0, 0.0001)
              return (
                <li key={l.id} className="flex flex-col gap-1">
                  <div className="flex justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate font-semibold text-slate-900">{l.nombre}</span>
                    <span className={`shrink-0 font-semibold ${COLOR[t]}`}>{num(l.qpmReal, 2)} <span className="font-normal text-slate-600">/ plan {num(l.qpmPlan, 2)}</span></span>
                  </div>
                  <div className="flex flex-col gap-1" aria-hidden>
                    <div className="h-2.5 rounded-full bg-slate-400" style={{ width: `${(l.qpmPlan / max) * 100}%` }} />
                    <div className={`h-2.5 rounded-full ${BARRA[t]}`} style={{ width: `${((l.qpmReal ?? 0) / max) * 100}%` }} />
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </Bloque>
    </div>
  )
}
