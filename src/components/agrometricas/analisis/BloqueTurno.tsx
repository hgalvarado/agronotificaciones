'use client'

/**
 * Un turno con sus muestras: por cada tipo, una tabla por DDT (resultado, referencia, desviación con semáforo),
 * la observación, la lectura agronómica y las gráficas por elemento. Lo usan Resultados (pantalla) e Informe (papel).
 */

import { renderizar } from '@/lib/manual/markdown'
import { lecturaAgronomica, textoRango, type GrupoTurno, type PuntoSerie } from '@/lib/agrometricas/analisisPuro'
import type { ConfigAnalisis, Muestra } from '@/lib/agrometricas/analisis'
import { estadosDe } from './ListaMuestras'
import { SemaforoValor } from './Semaforo'
import { GraficaElemento } from './GraficaElemento'

const fechaCorta = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const num = (v: number | null) => (v === null || v === undefined ? '—' : Number(v).toLocaleString('es-HN', { maximumFractionDigits: 3 }))

export function TablaMuestra({ muestra, config }: { muestra: Muestra; config: ConfigAnalisis }) {
  const est = estadosDe(muestra, config).filter((x) => x.valor !== null)
  if (!est.length) return <p className="text-sm text-slate-500">Sin valores.</p>
  return (
    <table className="w-full text-sm" data-tabla-muestra={muestra.id}>
      <thead className="text-left text-xs text-slate-500">
        <tr>
          <th className="py-1 font-medium">Elemento</th>
          <th className="py-1 text-right font-medium">Resultado</th>
          <th className="py-1 text-right font-medium">Referencia</th>
          <th className="py-1 pl-2 font-medium">Desviación</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {est.map((x) => (
          <tr key={x.codigo}>
            <td className="py-1.5 font-medium text-slate-800">{x.nombre}</td>
            <td className="py-1.5 text-right font-semibold text-slate-900">{num(x.valor)}</td>
            <td className="py-1.5 text-right text-slate-600">{textoRango(x.rango)}</td>
            <td className="py-1.5 pl-2"><SemaforoValor evaluacion={x.ev} /></td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function BloqueTurno({ grupo, config, impresion = false }: { grupo: GrupoTurno<Muestra>; config: ConfigAnalisis; impresion?: boolean }) {
  const nombres = Object.fromEntries(config.elementos.map((e) => [e.codigo, e.nombre]))
  return (
    <section className={`flex flex-col gap-3 ${impresion ? 'turno-informe' : 'rounded-2xl border border-slate-200/80 bg-white p-3'}`} data-turno={grupo.turno_ciclo_id}>
      <header className="flex flex-col gap-0.5">
        <h3 className="text-base font-semibold text-slate-900">{grupo.turno}{grupo.ciclo ? ` · ${grupo.ciclo}` : ''}</h3>
        <dl className="grid grid-cols-1 gap-x-4 text-[13px] text-slate-600 sm:grid-cols-2">
          <div><dt className="inline font-medium">Zona: </dt><dd className="inline">{grupo.zona ?? 'Sin zona'}</dd></div>
          <div><dt className="inline font-medium">Área: </dt><dd className="inline">{grupo.area_mz !== null ? `${num(grupo.area_mz)} mz` : '—'}</dd></div>
          <div><dt className="inline font-medium">Variedades: </dt><dd className="inline">{grupo.variedades.length ? grupo.variedades.join(', ') : '—'}</dd></div>
          <div><dt className="inline font-medium">Responsables: </dt><dd className="inline">{grupo.responsables.length ? grupo.responsables.join(', ') : '—'}</dd></div>
        </dl>
      </header>

      {grupo.tipos.map((t) => {
        const serie: PuntoSerie[] = t.muestras.flatMap((m) =>
          m.ddt === null ? [] : estadosDe(m, config).map((x) => ({ ddt: m.ddt as number, elemento: x.codigo, estado: x.ev.estado, valor: x.valor })))
        const lectura = lecturaAgronomica(serie, nombres)
        const elementos = config.elementos.slice().sort((a, b) => a.orden - b.orden)
        return (
          <div key={t.tipo} className="flex flex-col gap-2" data-tipo={t.tipo}>
            <h4 className="text-sm font-semibold text-brand-800">{t.tipo_nombre}</h4>
            {t.muestras.map((m) => (
              <article key={m.id} className="ddt-informe flex flex-col gap-1.5 rounded-xl border border-slate-100 p-2" data-ddt={m.ddt ?? ''}>
                <p className="text-[13px] font-semibold text-slate-800">DDT {m.ddt ?? '—'} <span className="font-normal text-slate-500">· {fechaCorta(m.fecha)}</span></p>
                <TablaMuestra muestra={m} config={config} />
                {m.observacion && <div className="flex flex-col gap-1 rounded-lg bg-slate-50 px-2 py-1.5 text-sm">{renderizar(m.observacion)}</div>}
              </article>
            ))}
            <div className="rounded-xl bg-slate-50 px-3 py-2 text-sm text-slate-700" data-lectura>
              <span className="font-semibold">Lectura: </span>{lectura.join(' ')}
            </div>
            <div className="graficas-informe grid grid-cols-1 gap-2 sm:grid-cols-2">
              {elementos.map((e) => <GraficaElemento key={e.codigo} muestras={t.muestras} elemento={e} tipo={t.tipo} rangos={config.rangos} />)}
            </div>
          </div>
        )
      })}
    </section>
  )
}
