'use client'

/**
 * Pestaña «Capacidades» de Fertirriego (antes «General»), con filtro por zona y estación: por estación, cuánto cabe de cada solución (Calcio, Vegetativa, Generativa…), cuánto
 * hay y cuánto puede recibir, con el préstamo de tanque Vegetativa↔Generativa ya sumado. Las tarjetas van contraídas y las
 * más críticas (más llenas) arriba. Con el permiso «Capacidad de almacenaje»: cambiar la capacidad (sql/162) y prestar el tanque.
 */

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { indiceDeMapa, type FilaMapaOficial } from '@/lib/zonas/oficial'
import { mapaOficialCacheado } from '@/lib/zonas/mapaOficial'
import { cantidad } from '@/lib/fertirriego/calculos'
import { capacidadesDeEstacion, espacioDisponible, medidorCapacidad, resumenDeNiveles, type CapacidadSolucion, type ZonaCapacidad } from '@/lib/fertirriego/capacidad'
import { TituloSeccion } from '@/components/campo/kit'
import type { EstadoCampo, Estacion } from '@/lib/fertirriego/tipos'

export function VistaGeneralCapacidad({
  estado,
  saldosPorEstacion,
  enLinea,
  onPrestar,
  onCambiarCapacidad,
}: {
  estado: EstadoCampo
  /** Saldo por estación y material (incluye lo pendiente de enviar). */
  saldosPorEstacion: Map<string, Map<string, number>>
  enLinea: boolean
  onPrestar: (estacion: Estacion) => void
  onCambiarCapacidad: (estacion: Estacion) => void
}) {
  const [zonaSel, setZonaSel] = useState('')
  const [estacionSel, setEstacionSel] = useState('')
  // Mapa zona -> oficial (RPC sin filtro de zonas, en caché); si falla o no hay señal, cada zona es la suya
  const [mapaOficial, setMapaOficial] = useState<FilaMapaOficial[]>([])
  useEffect(() => {
    let vivo = true
    mapaOficialCacheado(createClient()).then((m) => { if (vivo) setMapaOficial(m) })
    return () => { vivo = false }
  }, [])
  const { oficialDe } = useMemo(() => indiceDeMapa(mapaOficial), [mapaOficial])
  const nombre = (id: string) => estado.materiales.find((m) => m.id === id)?.descripcion ?? 'Solución'
  const unidad = (id: string) => estado.materiales.find((m) => m.id === id)?.unidad ?? 'L'

  const tarjetas = useMemo(() => {
    return estado.estaciones
      .map((e) => {
        const caps = capacidadesDeEstacion(estado.capacidades, e.id)
        const saldos = saldosPorEstacion.get(e.id) ?? new Map<string, number>()
        const filas = [...caps.values()]
          .filter((c) => c.capacidad_base > 0 || e.permisos.capacidad)
          .map((c) => ({ c, saldo: saldos.get(c.material_id) ?? 0 }))
          .sort((a, b) => nombre(a.c.material_id).localeCompare(nombre(b.c.material_id), 'es'))
        const total = resumenDeNiveles(filas.map((f) => ({ saldo: f.saldo, capacidad: f.c.capacidad })))
        // Lo más crítico de cualquier solución (no el promedio): una solución llena ya es problema
        const peor = Math.max(-1, ...filas.map((f) => resumenDeNiveles([{ saldo: f.saldo, capacidad: f.c.capacidad }]).puntos))
        return { e, caps, filas, total, peor }
      })
      .filter((t) => t.filas.length > 0)
      .sort((a, b) => b.peor - a.peor || a.e.nombre.localeCompare(b.e.nombre, 'es', { numeric: true }))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- el nombre sale de estado.materiales
  }, [estado.estaciones, estado.capacidades, estado.materiales, saldosPorEstacion])

  // Agrupa por zona OFICIAL (sql/223); sin ella, por la zona misma
  const zonaDe = (e: { zona_id: string | null; zona: string | null }) => oficialDe(e.zona_id)?.nombre || e.zona || 'Sin zona'
  const zonas = [...new Set(tarjetas.map((t) => zonaDe(t.e)))].sort((a, b) => a.localeCompare(b, 'es'))
  const zonaActiva = zonas.includes(zonaSel) ? zonaSel : ''
  const deLaZona = tarjetas.filter((t) => !zonaActiva || zonaDe(t.e) === zonaActiva)
  const estacionActiva = deLaZona.some((t) => t.e.id === estacionSel) ? estacionSel : ''
  const mostradas = deLaZona.filter((t) => !estacionActiva || t.e.id === estacionActiva)
  const llenas = mostradas.filter((t) => t.peor >= 85).length

  if (!Array.isArray(estado.capacidades)) {
    return <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-600 ring-1 ring-inset ring-slate-200">Aún no hay capacidades. AGL las publica.</p>
  }
  if (tarjetas.length === 0) {
    return <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-600 ring-1 ring-inset ring-slate-200">Sin capacidades para tus estaciones.</p>
  }

  return (
    <div className="flex flex-col gap-2" data-vista-general-capacidad>
      <div className="flex flex-col gap-2" data-filtro-capacidades>
        {zonas.length > 1 && (
          <FilaFiltro titulo="Zona">
            <ChipFiltro activo={!zonaActiva} onClick={() => { setZonaSel(''); setEstacionSel('') }} data-zona-boton="todas">Todas</ChipFiltro>
            {zonas.map((z) => (
              <ChipFiltro key={z} activo={z === zonaActiva} onClick={() => { setZonaSel(z); setEstacionSel('') }} data-zona-boton={z}>{z}</ChipFiltro>
            ))}
          </FilaFiltro>
        )}
        {deLaZona.length > 1 && (
          <FilaFiltro titulo="Estación">
            <ChipFiltro activo={!estacionActiva} onClick={() => setEstacionSel('')} data-estacion-boton="todas">Todas</ChipFiltro>
            {[...deLaZona].sort((a, b) => a.e.nombre.localeCompare(b.e.nombre, 'es', { numeric: true })).map((t) => (
              <ChipFiltro key={t.e.id} activo={t.e.id === estacionActiva} onClick={() => setEstacionSel(t.e.id)} data-estacion-boton={t.e.nombre}>{t.e.nombre}</ChipFiltro>
            ))}
          </FilaFiltro>
        )}
        <p className="text-xs text-slate-600">
          {mostradas.length} {mostradas.length === 1 ? 'estación' : 'estaciones'}
          {llenas > 0 ? ` · ${llenas} casi ${llenas === 1 ? 'llena' : 'llenas'} o ${llenas === 1 ? 'llena' : 'llenas'}` : ' · ninguna casi llena'}
        </p>
      </div>
      {mostradas.map(({ e, caps, filas, total, peor }) => {
        // Orden: el más lleno primero (lo que más importa evitar)
        const tanques = [...filas].sort((x, y) => (medidorCapacidad(y.saldo, y.c.capacidad).pct ?? -1) - (medidorCapacidad(x.saldo, x.c.capacidad).pct ?? -1))
        return (
          <section key={e.id} data-tarjeta-capacidad={e.nombre} data-destino={e.id} className="flex flex-col gap-2">
            <TituloSeccion texto={e.nombre} cuenta={peor >= 100 ? '⛔ Lleno' : peor >= 85 ? '⚠ Casi lleno' : total.pct === null ? undefined : `${total.pct} %`} />
            {e.zona ? <p className="-mt-1 text-sm font-semibold text-slate-700">{e.zona}</p> : null}
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2 xl:grid-cols-3">
              {tanques.map(({ c, saldo }) => (
                <Tanque key={c.material_id} nombre={nombre(c.material_id)} unidad={unidad(c.material_id)} saldo={saldo} capacidad={c.capacidad} nota={notaPrestamo(c, nombre)} />
              ))}
            </div>
            {e.permisos.capacidad && (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="min-h-12 rounded-xl bg-white text-base font-bold text-brand-800 ring-2 ring-inset ring-brand-600/50 disabled:opacity-50" disabled={!enLinea} onClick={() => onCambiarCapacidad(e)} data-cambiar-capacidad>
                  {enLinea ? 'Cambiar capacidad' : 'Cambiar (necesita señal)'}
                </button>
                {[...caps.values()].some((c) => c.prestable_con) && (
                  <button type="button" className="min-h-12 rounded-xl bg-white text-base font-bold text-brand-800 ring-2 ring-inset ring-brand-600/50 disabled:opacity-50" disabled={!enLinea} onClick={() => onPrestar(e)} data-prestar-tanque>
                    {enLinea ? 'Prestar tanque' : 'Prestar (necesita señal)'}
                  </button>
                )}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}

const ZONA: Record<ZonaCapacidad, { relleno: string; pill: string; texto: string; icono: string }> = {
  verde: { relleno: 'bg-emerald-600', pill: 'bg-brand-100 text-slate-900', texto: 'Hay espacio', icono: '✔' },
  amarillo: { relleno: 'bg-amber-500', pill: 'bg-amber-100 text-amber-900', texto: 'Casi lleno', icono: '⚠' },
  rojo: { relleno: 'bg-red-600', pill: 'bg-red-100 text-red-900', texto: 'Lleno', icono: '⛔' },
  gris: { relleno: 'bg-slate-400', pill: 'bg-slate-200 text-slate-800', texto: 'Tanque prestado', icono: '↔' },
}

/** Un TANQUE (compacto: caben 3 en una vista): nombre y estado, barra de VACÍO a LLENO con el % en grande, y en una sola línea lo que hay y lo que puede recibir. */
function Tanque({ nombre, unidad, saldo, capacidad, nota }: { nombre: string; unidad: string; saldo: number; capacidad: number | null; nota: string | null }) {
  const { pct, zona } = medidorCapacidad(saldo, capacidad)
  const espacio = capacidad && capacidad > 0 ? espacioDisponible(capacidad, saldo) : null
  const z = ZONA[zona]
  return (
    <article className="rounded-md border-2 border-dashed border-slate-400 bg-white px-3 py-2 shadow-sm" data-tanque={nombre} data-medidor-capacidad={zona}>
      <header className="flex items-center justify-between gap-2">
        <h3 className="min-w-0 truncate text-base font-extrabold uppercase tracking-wide text-slate-900">{nombre}</h3>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${z.pill}`}>{z.icono} {z.texto}</span>
      </header>
      <div className="mt-1.5 flex items-center gap-1.5">
        <span aria-hidden="true" className="text-[10px] font-extrabold text-slate-600">VACÍO</span>
        <div className="relative h-7 min-w-0 flex-1 overflow-hidden rounded-md bg-slate-200 ring-2 ring-inset ring-slate-400" role="meter" aria-label={`${nombre} ${pct ?? 0} % lleno`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? 0}>
          {pct !== null && pct > 0 ? <div className={`absolute inset-y-0 left-0 ${z.relleno}`} style={{ width: `${Math.max(pct, 4)}%` }} /> : null}
          {[25, 50, 75].map((m) => <span key={m} aria-hidden="true" className="absolute inset-y-0 w-px bg-white/50" style={{ left: `${m}%` }} />)}
          <span className="absolute inset-0 flex items-center justify-center">{pct === null ? null : <span className="rounded-md bg-white px-1.5 text-base font-extrabold leading-snug text-slate-900 shadow ring-1 ring-slate-400">{pct} %</span>}</span>
        </div>
        <span aria-hidden="true" className="text-[10px] font-extrabold text-slate-600">LLENO</span>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <p className="min-w-0 text-sm text-slate-700">
          Hay <strong className="text-lg font-extrabold tabular-nums text-slate-900">{cantidad(saldo)}</strong> <span className="font-bold">{unidad}</span>
          {capacidad && capacidad > 0 ? <span> de {cantidad(capacidad)}</span> : null}
        </p>
        {espacio !== null && (
          <p className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-right text-sm text-slate-700">
            Recibe <strong className={`text-lg font-extrabold tabular-nums ${espacio === 0 ? 'text-red-700' : 'text-slate-900'}`} data-puede-recibir>{espacio === 0 ? 'nada' : cantidad(espacio)}</strong>{espacio === 0 ? '' : <span className="font-bold"> {unidad}</span>}
          </p>
        )}
      </div>
      {nota ? <p className="mt-1 text-xs font-semibold text-slate-700">↔ {nota}</p> : null}
    </article>
  )
}

function notaPrestamo(c: CapacidadSolucion, nombre: (id: string) => string): string | null {
  if (c.cede_a) return `Su tanque llena ${nombre(c.cede_a)}`
  if (c.recibe_de) return `Usa también el tanque de ${nombre(c.recibe_de)}`
  return null
}

function FilaFiltro({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div role="group" aria-label={titulo}>
      <p className="mb-1 text-xs font-bold uppercase tracking-wide text-slate-700">{titulo}</p>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  )
}

function ChipFiltro({ activo, children, ...props }: { activo: boolean; children: React.ReactNode } & React.ComponentProps<'button'>) {
  return (
    <button
      type="button"
      aria-pressed={activo}
      className={`min-h-11 rounded-xl px-3 text-sm font-bold ring-2 ring-inset focus:outline-none focus-visible:ring-4 focus-visible:ring-brand-400 ${
        activo ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-800 ring-slate-400 hover:ring-brand-500'
      }`}
      {...props}
    >
      {activo && '✓ '}
      {children}
    </button>
  )
}
