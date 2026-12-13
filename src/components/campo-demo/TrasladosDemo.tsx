'use client'

/**
 * Traslados (demo): dos pestañas grandes «Mandé» / «Me mandan», estados con color y palabra, y el traslado nuevo en
 * 4 pasos (a dónde → qué se manda → quién autoriza y por qué → revisa). Nada se guarda.
 */

import { useMemo, useState } from 'react'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { cantidad } from '@/lib/fertirriego/calculos'
import type { EstadoCampo, Estacion, Traslado } from '@/lib/fertirriego/tipos'
import { BarraContexto, Contador, EncabezadoPaso, PieAsistente } from '@/components/campo/kit'
import { PantallaListo } from './comun'

const ESTADO: Record<Traslado['estado'], { texto: string; clase: string; icono: string }> = {
  POR_AUTORIZAR: { texto: 'Esperando autorización', clase: 'bg-amber-100 text-amber-900', icono: '⏳' },
  EN_TRANSITO: { texto: 'En camino', clase: 'bg-sky-100 text-sky-900', icono: '🚚' },
  ACEPTADO: { texto: 'Recibido', clase: 'bg-brand-100 text-slate-900', icono: '✔' },
  RECHAZADO: { texto: 'Rechazado', clase: 'bg-red-100 text-red-900', icono: '✖' },
  ANULADO: { texto: 'Cancelado', clase: 'bg-slate-200 text-slate-800', icono: '—' },
}
const MOTIVOS = ['Se acabó el producto', 'Sobra aquí', 'Cambio de plan']

export function TrasladosDemo({ estado, estacion, saldos }: { estado: EstadoCampo; estacion: Estacion; saldos: Map<string, number> }) {
  const [vista, setVista] = useState<'mande' | 'mandan'>('mandan')
  const [nuevo, setNuevo] = useState(false)
  const todos = estado.traslados ?? []
  const mat = (id: string) => estado.materiales.find((m) => m.id === id)
  const mandados = todos.filter((t) => t.origen_id === estacion.id)
  const recibidos = todos.filter((t) => t.destino_id === estacion.id || (t.estado === 'POR_AUTORIZAR' && t.autorizador_id === estado.yo.id))
  const lista = vista === 'mande' ? mandados : recibidos

  if (nuevo) return <NuevoTraslado estado={estado} estacion={estacion} saldos={saldos} onSalir={() => setNuevo(false)} mat={mat} />
  return (
    <div className="flex flex-col gap-3" data-demo-traslados>
      <button type="button" onClick={() => setNuevo(true)} className="min-h-16 rounded-2xl bg-brand-700 text-xl font-bold text-white shadow-sm hover:bg-brand-800" data-nuevo-traslado>
        + Nuevo traslado
      </button>
      <div className="grid grid-cols-2 gap-2" role="tablist">
        {([['mandan', `Me mandan (${recibidos.length})`], ['mande', `Mandé (${mandados.length})`]] as const).map(([k, n]) => (
          <button key={k} type="button" role="tab" aria-selected={vista === k} onClick={() => setVista(k)} className={`min-h-14 rounded-xl text-base font-bold ring-2 ring-inset ${vista === k ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-800 ring-slate-300'}`}>
            {n}
          </button>
        ))}
      </div>
      {lista.length === 0 ? (
        <p className="rounded-xl bg-white px-4 py-6 text-center text-lg text-slate-700 ring-1 ring-inset ring-slate-200">{vista === 'mande' ? 'No has mandado nada.' : 'No te mandan nada.'}</p>
      ) : (
        lista.map((t) => {
          const e = ESTADO[t.estado]
          return (
            <div key={t.id} className="flex flex-col gap-1.5 rounded-xl bg-white px-3.5 py-3 shadow-sm ring-1 ring-inset ring-slate-300">
              <p className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-base font-bold text-slate-900">{t.origen} → {t.destino}</span>
                <span className={`rounded-full px-2.5 py-0.5 text-sm font-bold ${e.clase}`}>{e.icono} {e.texto}</span>
              </p>
              <p className="text-base text-slate-700">{t.motivo}</p>
              {(t.lineas ?? []).map((l) => (
                <p key={l.material_id} className="text-base text-slate-900"><span className="font-semibold">{mat(l.material_id)?.descripcion ?? 'Producto'}</span> · {cantidad(l.cantidad_enviada)} {mat(l.material_id)?.unidad}</p>
              ))}
            </div>
          )
        })
      )}
    </div>
  )
}

function NuevoTraslado({ estado, estacion, saldos, onSalir, mat }: { estado: EstadoCampo; estacion: Estacion; saldos: Map<string, number>; onSalir: () => void; mat: (id: string) => { descripcion?: string | null; unidad?: string | null } | undefined }) {
  const [paso, setPaso] = useState(1)
  const [destino, setDestino] = useState('')
  const [cant, setCant] = useState<Record<string, number>>({})
  const [autoriza, setAutoriza] = useState('')
  const [motivo, setMotivo] = useState('')
  const [hecho, setHecho] = useState(false)
  const [extra, setExtra] = useState<string[]>([])
  const destinos = estado.estaciones.filter((e) => e.id !== estacion.id)
  // Los que tienen saldo + los que se agreguen buscando (en la demo se puede probar aunque no haya saldo)
  const productos = useMemo(() => {
    const ids = new Set<string>([...saldos.entries()].filter(([, v]) => v > 0).map(([id]) => id))
    for (const id of extra) ids.add(id)
    return [...ids].map((id): [string, number] => [id, saldos.get(id) ?? 0]).sort((a, b) => (mat(a[0])?.descripcion ?? '').localeCompare(mat(b[0])?.descripcion ?? ''))
  }, [saldos, extra]) // eslint-disable-line react-hooks/exhaustive-deps
  const elegidos = productos.filter(([id]) => (cant[id] ?? 0) > 0)
  const nombreDestino = destinos.find((e) => e.id === destino)?.nombre ?? ''
  const nombreAutoriza = estacion.personas.find((p) => p.id === autoriza)?.nombre ?? ''
  const ok: Record<number, [boolean, string]> = {
    1: [Boolean(destino), 'Elige a qué estación va'],
    2: [elegidos.length > 0, 'Pon la cantidad de al menos un producto'],
    3: [Boolean(autoriza) && motivo.trim().length >= 3, !autoriza ? 'Elige quién autoriza' : 'Di el motivo'],
    4: [true, ''],
  }
  if (hecho) return <PantallaListo titulo="Traslado enviado" lineas={[`A ${nombreDestino}`, `${elegidos.length} producto${elegidos.length === 1 ? '' : 's'}`, `Autoriza ${nombreAutoriza}`]} onVolver={onSalir} />
  return (
    <>
      <BarraContexto modulo="Nuevo traslado" estacion={estacion.nombre} derecha={<button type="button" onClick={onSalir} className="min-h-12 px-2 text-sm font-semibold text-slate-600">Cancelar</button>} />
      <EncabezadoPaso actual={paso} total={4} pregunta={['¿A dónde va?', '¿Qué se manda?', '¿Quién autoriza y por qué?', 'Revisa y envía'][paso - 1]} />
      {paso === 1 ? (
        <SelectorBuscable valor={destino} opciones={destinos.map((e) => ({ id: e.id, titulo: e.nombre, subtitulo: e.zona ?? undefined }))} onCambiar={setDestino} placeholder="Buscar estación…" etiquetaBusqueda="Buscar estación" permitirVacio={false} />
      ) : null}
      {paso === 2 ? (
        <div className="flex flex-col gap-3">
        {productos.length === 0 ? <p className="rounded-xl bg-white px-3.5 py-3 text-base text-slate-700 ring-1 ring-inset ring-slate-300">Esta estación no tiene saldo. Busca abajo el producto que quieres probar (en la demo se permite).</p> : null}
        <ul className="flex flex-col gap-2">
          {productos.map(([id, saldo]) => (
            <li key={id} className="flex flex-col gap-2 rounded-xl bg-white px-3.5 py-3 shadow-sm ring-1 ring-inset ring-slate-300">
              <p className="flex items-baseline justify-between gap-2">
                <span className="text-lg font-bold text-slate-900">{mat(id)?.descripcion}</span>
                <span className="text-sm text-slate-700">hay {cantidad(saldo)} {mat(id)?.unidad}</span>
              </p>
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-700">Mandas</span>
                <Contador valor={cant[id] ?? 0} onCambiar={(n) => setCant((c) => ({ ...c, [id]: saldo > 0 ? Math.min(saldo, n) : n }))} etiqueta={`cantidad de ${mat(id)?.descripcion}`} />
              </div>
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-1.5" data-agregar-producto-traslado>
          <span className="text-sm font-bold text-slate-700">+ Agregar otro producto</span>
          <SelectorBuscable valor="" opciones={estado.materiales.filter((m) => !productos.some(([id]) => id === m.id)).map((m) => ({ id: m.id, titulo: m.descripcion ?? m.codigo ?? 'Producto', subtitulo: m.codigo ?? undefined }))} onCambiar={(id) => id && setExtra((x) => [...x, id])} placeholder="Buscar producto…" etiquetaBusqueda="Buscar producto" permitirVacio={false} />
        </div>
        </div>
      ) : null}
      {paso === 3 ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-sm font-bold text-slate-700">¿Quién lo autoriza?</span>
            <SelectorBuscable valor={autoriza} opciones={estacion.personas.map((p) => ({ id: p.id, titulo: p.nombre }))} onCambiar={setAutoriza} placeholder="Buscar persona…" etiquetaBusqueda="Buscar persona" permitirVacio={false} />
          </div>
          <div className="flex flex-col gap-2">
            <span className="text-sm font-bold text-slate-700">¿Por qué?</span>
            <div className="flex flex-wrap gap-2">
              {MOTIVOS.map((m) => (
                <button key={m} type="button" aria-pressed={motivo === m} onClick={() => setMotivo(m)} className={`min-h-12 rounded-xl px-3.5 text-base font-semibold ring-2 ring-inset ${motivo === m ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-800 ring-slate-300'}`}>
                  {m}
                </button>
              ))}
            </div>
            <input value={MOTIVOS.includes(motivo) ? '' : motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Otro motivo (escríbelo)" className="min-h-14 rounded-xl bg-white px-3 text-lg ring-1 ring-inset ring-slate-300" />
          </div>
        </div>
      ) : null}
      {paso === 4 ? (
        <div className="flex flex-col gap-1.5 rounded-xl bg-white px-3.5 py-3 shadow-sm ring-1 ring-inset ring-slate-300" data-resumen>
          <p className="text-base"><span className="font-semibold">De:</span> {estacion.nombre}</p>
          <p className="text-base"><span className="font-semibold">A:</span> {nombreDestino}</p>
          {elegidos.map(([id]) => <p key={id} className="text-base"><span className="font-semibold">{mat(id)?.descripcion}</span> · {cantidad(cant[id] ?? 0)} {mat(id)?.unidad}</p>)}
          <p className="text-base"><span className="font-semibold">Autoriza:</span> {nombreAutoriza}</p>
          <p className="text-base"><span className="font-semibold">Motivo:</span> {motivo}</p>
        </div>
      ) : null}
      <PieAsistente onAtras={paso > 1 ? () => setPaso(paso - 1) : undefined} onSiguiente={() => (paso < 4 ? setPaso(paso + 1) : setHecho(true))} siguiente={paso < 4 ? 'Siguiente' : 'Enviar a autorizar'} deshabilitado={!ok[paso][0]} motivo={ok[paso][1]} />
    </>
  )
}
