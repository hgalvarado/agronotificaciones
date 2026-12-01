'use client'

/**
 * Registrar (o editar) una muestra de laboratorio: tipo, ciclo → turno, fecha, lotes/variedad/DDT de solo lectura,
 * los 7 elementos (coma o punto; vacío = no se midió) con semáforo en vivo contra la configuración, y la observación.
 * Necesita señal: la base calcula el DDT y decide el permiso por la zona del turno.
 */

import { useMemo, useState } from 'react'
import { Alerta, Boton, Campo, Entrada, bordeError } from '@/components/ui/Primitivos'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { hoyIso } from '@/lib/fechas/zona'
import { ELEMENTOS, evaluar, numeroDe, rangoPara, textoRango } from '@/lib/agrometricas/analisisPuro'
import {
  COLUMNAS, editarMuestra, guardarMuestra, mensajeError, numeroCiclo,
  type Columna, type ConfigAnalisis, type Muestra, type TurnoAnalisis,
} from '@/lib/agrometricas/analisis'
import { EditorObservacion } from './EditorObservacion'
import { SemaforoValor } from './Semaforo'

export interface Prefill { turnoId?: string; tipo?: string; fecha?: string }

const dias = (desde: string, hasta: string) => {
  const a = Date.UTC(+desde.slice(0, 4), +desde.slice(5, 7) - 1, +desde.slice(8, 10))
  const b = Date.UTC(+hasta.slice(0, 4), +hasta.slice(5, 7) - 1, +hasta.slice(8, 10))
  return Math.round((b - a) / 86_400_000)
}
const aTexto = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v))   // lo que se muestra va en es-HN (punto decimal); al escribir se acepta coma o punto

export function FormMuestra({ config, turnos, prefill, editando, onGuardado, onCancelar }: {
  config: ConfigAnalisis
  turnos: TurnoAnalisis[]
  prefill?: Prefill | null
  /** Muestra a editar (mismo formulario lleno). */
  editando?: Muestra | null
  onGuardado: (mensaje: string) => void
  onCancelar?: () => void
}) {
  const tiposActivos = config.tipos.filter((t) => t.activo || t.codigo === editando?.tipo)
  const registrables = useMemo(() => turnos.filter((t) => t.puede_registrar || t.id === editando?.turno_ciclo_id), [turnos, editando])
  const inicialTurno = editando?.turno_ciclo_id ?? prefill?.turnoId ?? ''
  const [tipo, setTipo] = useState(editando?.tipo ?? prefill?.tipo ?? tiposActivos[0]?.codigo ?? '')
  const [ciclo, setCiclo] = useState<string>(() => numeroCiclo(turnos.find((t) => t.id === inicialTurno)?.ciclo) ?? '')
  const [turnoId, setTurnoId] = useState(inicialTurno)
  const [fecha, setFecha] = useState(editando?.fecha ?? prefill?.fecha ?? hoyIso())
  const [valores, setValores] = useState<Record<Columna, string>>(() =>
    Object.fromEntries(COLUMNAS.map((c) => [c, aTexto(editando?.[c])])) as Record<Columna, string>)
  const [observacion, setObservacion] = useState(editando?.observacion ?? '')
  const [id] = useState(() => editando?.id ?? crypto.randomUUID())
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const hoy = hoyIso()

  const ciclos = useMemo(() => [...new Set(registrables.map((t) => numeroCiclo(t.ciclo)).filter(Boolean) as string[])].sort(), [registrables])
  const opcionesTurno = useMemo(() => registrables
    .filter((t) => !ciclo || numeroCiclo(t.ciclo) === ciclo)
    .map((t) => ({ id: t.id, titulo: t.turno, subtitulo: [t.zona, t.variedad].filter(Boolean).join(' · '), grupo: t.zona ?? 'Sin zona' })),
  [registrables, ciclo])
  const turno = turnos.find((t) => t.id === turnoId) ?? (editando
    ? { id: editando.turno_ciclo_id, turno: editando.turno, ciclo: editando.ciclo, fecha_siembra: editando.fecha_siembra, zona: editando.zona,
        variedad: editando.variedad, variedades: editando.variedades, lotes: editando.lotes } as TurnoAnalisis
    : null)
  const ddt = turno?.fecha_siembra && fecha ? dias(turno.fecha_siembra, fecha) : null

  const numeros = useMemo(() => Object.fromEntries(COLUMNAS.map((c) => [c, numeroDe(valores[c])])) as Record<Columna, number | null>, [valores])
  const errores = useMemo(() => {
    const e: Partial<Record<Columna, string>> = {}
    for (const c of COLUMNAS) {
      const n = numeros[c]
      if (n !== null && Number.isNaN(n)) e[c] = 'Escribe solo el número (ej. 6,5).'
      else if (n !== null && n < 0) e[c] = 'No puede ser negativo.'
      else if (c === 'ph' && n !== null && n > 14) e[c] = 'El pH va de 0 a 14.'
    }
    return e
  }, [numeros])
  const hayValor = COLUMNAS.some((c) => numeros[c] !== null && !Number.isNaN(numeros[c] as number))
  const listo = Boolean(tipo && turnoId && fecha && fecha <= hoy && hayValor && !Object.keys(errores).length)

  async function guardar() {
    if (!listo || guardando) return
    setGuardando(true); setError(null)
    try {
      const cuerpo: Record<string, unknown> = { id, tipo, fecha, observacion }
      for (const c of COLUMNAS) cuerpo[c] = numeros[c] === null ? '' : numeros[c]
      if (editando) {
        const r = await editarMuestra(cuerpo)
        onGuardado(r.cambio ? 'Cambios guardados.' : 'Sin cambios.')
      } else {
        const r = await guardarMuestra({ ...cuerpo, turno_ciclo_id: turnoId })
        onGuardado(r.ya_existia ? 'Esta muestra ya estaba guardada.' : 'Muestra guardada.')
      }
    } catch (e) {
      setError(mensajeError(e))
      setGuardando(false)
    }
  }

  const elementos = ELEMENTOS.map((e) => ({ ...e, ...(config.elementos.find((x) => x.codigo === e.codigo) ?? {}) }))

  return (
    <div className="flex flex-col gap-3" data-form-muestra={editando ? 'editar' : 'nueva'}>
      {error && <Alerta tono="rojo">{error}</Alerta>}

      <Campo etiqueta="Tipo de muestra" requerido>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Tipo de muestra">
          {tiposActivos.map((t) => (
            <button key={t.codigo} type="button" role="radio" aria-checked={tipo === t.codigo} onClick={() => setTipo(t.codigo)} data-tipo={t.codigo}
              className={`min-h-11 rounded-xl border px-4 text-sm font-medium ${tipo === t.codigo ? 'border-brand-700 bg-brand-50 text-brand-800' : 'border-slate-200 bg-white text-slate-700'}`}>
              {t.nombre}
            </button>
          ))}
        </div>
      </Campo>

      {!editando && ciclos.length > 1 && (
        <Campo etiqueta="Ciclo">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Ciclo">
            {['', ...ciclos].map((c) => (
              <button key={c || 'todos'} type="button" role="radio" aria-checked={ciclo === c} data-ciclo={c || 'todos'}
                onClick={() => { setCiclo(c); if (c && turno && numeroCiclo(turno.ciclo) !== c) setTurnoId('') }}
                className={`min-h-11 rounded-xl border px-4 text-sm font-medium ${ciclo === c ? 'border-brand-700 bg-brand-50 text-brand-800' : 'border-slate-200 bg-white text-slate-700'}`}>
                {c ? `Ciclo ${c}` : 'Todos'}
              </button>
            ))}
          </div>
        </Campo>
      )}

      <Campo etiqueta="Turno" requerido>
        {editando
          ? <p className="min-h-11 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-3 text-base text-slate-800">{editando.turno}</p>
          : <SelectorBuscable valor={turnoId} onCambiar={setTurnoId} opciones={opcionesTurno} permitirVacio={false}
              placeholder={opcionesTurno.length ? 'Elige el turno' : 'Sin turnos donde registrar'} etiquetaBusqueda="Buscar turno…" />}
      </Campo>

      <Campo etiqueta="Fecha de la muestra" requerido error={fecha > hoy ? 'No se registran días futuros.' : null}>
        <Entrada type="date" value={fecha} max={hoy} onChange={(e) => setFecha(e.target.value)} className={bordeError(fecha > hoy)} data-fecha />
      </Campo>

      {turno && (
        <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 px-3 py-2 text-sm" data-solo-lectura>
          <div className="col-span-2 min-w-0">
            <p className="text-xs text-slate-500">Lotes</p>
            <p className="truncate font-medium text-slate-800">{turno.lotes?.length ? turno.lotes.map((l) => l.nombre ? `${l.nombre} · ${l.lote}` : l.lote).join(', ') : '—'}</p>
            <p className="text-xs text-slate-500">Variedad: <span className="text-slate-700">{turno.variedades?.length ? turno.variedades.join(', ') : '—'}</span></p>
          </div>
          <div className="text-right">
            <p className="text-xs text-slate-500">DDT</p>
            <p className="text-lg font-semibold text-slate-900" data-ddt>{ddt ?? '—'}</p>
          </div>
        </div>
      )}

      <fieldset className="rounded-xl border border-slate-200/80 px-3 pb-3 pt-1">
        <legend className="px-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">Resultados</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {elementos.map((e) => {
            const n = numeros[e.columna]
            const r = rangoPara(config.rangos, tipo, e.codigo, ddt)
            const ev = n === null || Number.isNaN(n) ? null : evaluar(n, r)
            return (
              <Campo key={e.codigo} etiqueta={`${e.nombre}${e.unidad ? ` (${e.unidad})` : ''}`} error={errores[e.columna] ?? null}
                ayuda={r ? `Referencia ${textoRango(r)}` : undefined}>
                <Entrada inputMode="decimal" value={valores[e.columna]} placeholder={r ? textoRango(r) : '—'} data-elemento={e.columna}
                  onChange={(ev2) => setValores((v) => ({ ...v, [e.columna]: ev2.target.value }))}
                  className={bordeError(errores[e.columna])} />
                {ev && <SemaforoValor evaluacion={ev} />}
              </Campo>
            )
          })}
        </div>
        {!hayValor && <p className="mt-2 text-xs text-slate-500">Vacío = no se midió. Escribe al menos un resultado.</p>}
      </fieldset>

      <Campo etiqueta="Observación técnica">
        <EditorObservacion valor={observacion} onCambiar={setObservacion} disabled={guardando} />
      </Campo>

      <div className="flex flex-wrap justify-end gap-2">
        {onCancelar && <Boton type="button" variante="secundario" onClick={onCancelar} disabled={guardando}>Cancelar</Boton>}
        <Boton type="button" tamano="lg" onClick={guardar} disabled={!listo || guardando} data-guardar-muestra>
          {guardando ? 'Guardando…' : 'Guardar'}
        </Boton>
      </div>
    </div>
  )
}
