'use client'

/**
 * Resultados («Ver resultados»): filtros (zona, turno, DDT, variedad, tipo; SIEMPRE la temporada activa, sin selector
 * propio: sql/173), por turno la tabla por DDT con
 * semáforo, la lectura agronómica y las gráficas por elemento. «Informe» abre la versión para imprimir con los mismos filtros.
 * La base decide qué zonas ve cada persona.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { Alerta, Boton, BotonLink, EstadoVacio, ListaEsqueleto } from '@/components/ui/Primitivos'
import { SelectorMultiple } from '@/components/ui/SelectorMultiple'
import { useMemoria } from '@/lib/memoria/useMemoria'
import { listarMuestras, mensajeError, type ConfigAnalisis, type Muestra, type TurnoAnalisis } from '@/lib/agrometricas/analisis'
import {
  agruparPorTurno, FILTROS_RESULTADOS_VACIOS, paramsListar, urlInformeAnalisis, type FiltrosResultados,
} from '@/lib/agrometricas/analisisPuro'
import { BloqueTurno } from './BloqueTurno'

const LIMITE = 1000

const unicos = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b))

export function Resultados({ config, turnos }: { config: ConfigAnalisis; turnos: TurnoAnalisis[] }) {
  const [filtros, setFiltros] = useMemoria<FiltrosResultados>('agrometricas:analisis:resultados', FILTROS_RESULTADOS_VACIOS)
  const f: FiltrosResultados = { ...FILTROS_RESULTADOS_VACIOS, ...filtros }
  const [filas, setFilas] = useState<Muestra[]>([])
  const [total, setTotal] = useState(0)
  const [temporada, setTemporada] = useState<string | null>(null)
  const [cargando, setCargando] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [intento, setIntento] = useState(0)
  const lectura = useRef(0)
  const clave = JSON.stringify(paramsListar(f, 0, LIMITE))

  useEffect(() => {
    const mia = ++lectura.current
    const t = setTimeout(async () => {
      setCargando(true); setError(null)
      try {
        const r = await listarMuestras(JSON.parse(clave))
        if (mia !== lectura.current) return
        setFilas(r.filas); setTotal(r.total); setTemporada(r.temporada ?? null)
      } catch (e) {
        if (mia === lectura.current) setError(mensajeError(e))
      } finally {
        if (mia === lectura.current) setCargando(false)
      }
    }, 250)
    return () => clearTimeout(t)
  }, [clave, intento])

  const opciones = useMemo(() => {
    const ddts = [...new Set(config.ddt_plan.map((d) => d.ddt))].sort((a, b) => a - b)
    return {
      zonas: [...new Map(turnos.filter((t) => t.zona_id).map((t) => [t.zona_id as string, t.zona ?? 'Sin zona'])).entries()]
        .sort((a, b) => a[1].localeCompare(b[1])).map(([valor, etiqueta]) => ({ valor, etiqueta })),
      turnos: turnos.slice().sort((a, b) => a.turno.localeCompare(b.turno))
        .map((t) => ({ valor: t.id, etiqueta: `${t.turno}${t.ciclo ? ` · ${t.ciclo}` : ''}` })),
      ddts: ddts.map((d) => ({ valor: String(d), etiqueta: `DDT ${d}` })),
      variedades: unicos(turnos.flatMap((t) => t.variedades ?? [])).map((v) => ({ valor: v, etiqueta: v })),
      tipos: config.tipos.filter((t) => t.activo).map((t) => ({ valor: t.codigo, etiqueta: t.nombre })),
    }
  }, [config, turnos])

  const grupos = useMemo(() => agruparPorTurno(filas), [filas])
  const poner = (k: keyof FiltrosResultados) => (v: string[]) => setFiltros({ ...f, [k]: v })
  const hayFiltros = (Object.keys(FILTROS_RESULTADOS_VACIOS) as (keyof FiltrosResultados)[]).some((k) => f[k].length)

  return (
    <div className="flex flex-col gap-3" data-resultados>
      <div className="flex flex-wrap items-end gap-2" data-filtros-resultados>
        <SelectorMultiple etiqueta="Zona" opciones={opciones.zonas} valores={f.zonas} onCambiar={poner('zonas')} />
        <SelectorMultiple etiqueta="Turno" opciones={opciones.turnos} valores={f.turnos} onCambiar={poner('turnos')} />
        <SelectorMultiple etiqueta="DDT" opciones={opciones.ddts} valores={f.ddts} onCambiar={poner('ddts')} />
        <SelectorMultiple etiqueta="Variedad" opciones={opciones.variedades} valores={f.variedades} onCambiar={poner('variedades')} />
        <SelectorMultiple etiqueta="Tipo" opciones={opciones.tipos} valores={f.tipos} onCambiar={poner('tipos')} />
        {hayFiltros && <Boton type="button" variante="secundario" onClick={() => setFiltros(FILTROS_RESULTADOS_VACIOS)}>Quitar filtros</Boton>}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">{cargando ? 'Cargando…' : `${filas.length} ${filas.length === 1 ? 'muestra' : 'muestras'} en ${grupos.length} ${grupos.length === 1 ? 'turno' : 'turnos'}${temporada ? ` · ${temporada}` : ''}`}</p>
        <BotonLink href={urlInformeAnalisis(f)} variante="secundario" tamano="md" data-informe>Informe gerencial</BotonLink>
      </div>
      {total > filas.length && <Alerta tono="ambar">Se muestran {filas.length} de {total}. Usa los filtros para acotar.</Alerta>}

      {error && (
        <div className="flex flex-col gap-2">
          <Alerta tono="rojo">{error}</Alerta>
          <Boton type="button" variante="secundario" className="self-start" onClick={() => setIntento((n) => n + 1)}>Reintentar</Boton>
        </div>
      )}
      {!error && cargando && !filas.length && <ListaEsqueleto filas={3} />}
      {!error && !cargando && !filas.length && <EstadoVacio titulo="Sin resultados" descripcion="No hay análisis con estos filtros." />}
      {grupos.map((g, i) => <BloqueTurno key={g.turno_ciclo_id} grupo={g} config={config} numero={i + 1} />)}
    </div>
  )
}
