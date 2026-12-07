'use client'

/**
 * Paso 3: registrar lo hecho. Solo dos números (personas y mz avanzadas), con el QPM en vivo en una frase corta.
 * Se puede escoger «Hoy» o «Ayer» (o otra fecha): se registra lo ya hecho. Sin labor elegida = «Hice otra labor» (fuera de plan).
 */

import { useMemo, useState } from 'react'
import { Alerta, Boton, Campo, Entrada } from '@/components/ui/Primitivos'
import { Modal } from '@/components/ui/Modal'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { fraseQpm, parteParaRegistrar, textoDdt, numeroDe, planDeLote, qpm, semaforo, sumarDiasIso, type LoteTurno, type RegistroLabor } from '@/lib/labores/laboresPura'
import { corregirRegistro, guardarRegistro, huboFalloDeRed, mensajeError, type EstadoLabores } from '@/lib/labores/labores'
import { encolar } from '@/lib/labores/cola'

const COLOR = { verde: 'text-brand-800', ambar: 'text-amber-700', rojo: 'text-red-700' } as const

export function FormRegistro({ lote, estado, hoy, usuarioId, laborInicial, corrigiendo, esAdmin, onCerrar, onGuardado }: {
  lote: LoteTurno
  estado: EstadoLabores
  hoy: string
  usuarioId: string
  laborInicial: string | null
  /** Registro a corregir (mismo formulario lleno + motivo). */
  corrigiendo?: RegistroLabor | null
  esAdmin?: boolean
  onCerrar: () => void
  onGuardado: (mensaje: string) => void
}) {
  const [laborId, setLaborId] = useState(corrigiendo?.labor_id ?? laborInicial ?? '')
  const [fecha, setFecha] = useState(corrigiendo?.fecha ?? hoy)
  const [personas, setPersonas] = useState(corrigiendo ? String(corrigiendo.personas).replace('.', ',') : '')
  const [area, setArea] = useState(corrigiendo ? String(corrigiendo.area_mz).replace('.', ',') : '')
  const [nota, setNota] = useState(corrigiendo?.nota ?? '')
  const [motivo, setMotivo] = useState('')
  const [id] = useState(() => crypto.randomUUID())
  const [guardando, setGuardando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const filas = useMemo(() => planDeLote(lote, estado.catalogo, estado.registros, hoy), [lote, estado, hoy])
  const fila = filas.find((f) => f.labor.id === laborId) ?? null
  const labor = estado.catalogo.find((l) => l.id === laborId) ?? null
  const opciones = useMemo(() => estado.catalogo.filter((l) => l.activo !== false)
    .map((l) => ({ id: l.id, titulo: l.nombre, subtitulo: textoDdt(l.ddt), grupo: filas.some((f) => f.labor.id === l.id && !f.fueraDePlan) ? 'En el plan del lote' : 'Otras labores' }))
    .sort((a, b) => a.grupo.localeCompare(b.grupo) || a.titulo.localeCompare(b.titulo)), [estado.catalogo, filas])

  // Al corregir, lo que ya tenía ese mismo registro no cuenta como «hecho» para saber cuánto falta
  const propio = corrigiendo && corrigiendo.labor_id === laborId ? Number(corrigiendo.area_mz) : 0
  const pendientesReales = fila && !fila.fueraDePlan ? fila.pendientes + propio : 0
  const p = numeroDe(personas), a = numeroDe(area)
  const q = p !== null && a !== null ? qpm(p, a) : null
  const plan = labor?.jornal_mz ?? 0
  const sem = semaforo(q, plan)
  const motivoOk = !corrigiendo || esAdmin || motivo.trim().length >= 10
  const listo = Boolean(laborId && fecha && fecha <= hoy && p !== null && a !== null && a > 0 && motivoOk)

  async function guardar() {
    if (!listo || guardando || p === null || a === null) return
    setGuardando(true); setError(null)
    try {
      if (corrigiendo) {
        const c = await corregirRegistro({ id: corrigiendo.id, nuevo_id: id, labor_id: laborId, fecha, personas: p, area_mz: a, nota: nota.trim() || undefined, motivo: motivo.trim() || undefined })
        onGuardado(c.ya_existia ? 'Ya estaba corregido.' : 'Corregido.')
        return
      }
      // El lote puede juntar varias partes (UT y variedades): se anota en la parte a la que le toca esa labor
      const parte = parteParaRegistrar(lote, laborId, estado.catalogo)
      const datos = { id, ciclo: parte.ciclo ?? lote.ciclo ?? '', variedad: parte.variedad ?? null, lote: parte.lote, labor_id: laborId, fecha, personas: p, area_mz: a, nota: nota.trim() || undefined }
      try {
        const r = await guardarRegistro(datos)
        onGuardado(r.ya_existia ? 'Ya estaba guardado.' : 'Guardado.')
      } catch (e) {
        // Sin señal: queda en el teléfono (con su UUID: reenviar no duplica) y se envía solo al volver la señal
        if (!huboFalloDeRed(e)) throw e
        if (!encolar(usuarioId, datos)) throw new Error('No hay espacio en el teléfono para guardar sin señal. Libera espacio o espera tener señal.')
        onGuardado('Guardado en el teléfono. Se envía cuando haya señal.')
      }
    } catch (e) {
      setError(corrigiendo && huboFalloDeRed(e) ? 'Necesitas señal para corregir un registro.' : mensajeError(e)); setGuardando(false)
    }
  }

  return (
    <Modal abierto onCerrar={onCerrar} titulo={corrigiendo ? 'Corregir registro' : laborInicial ? 'Registrar lo de la labor' : 'Hice otra labor'}
      pie={<div className="flex justify-end gap-2">
        <Boton type="button" variante="secundario" onClick={onCerrar} disabled={guardando}>Cancelar</Boton>
        <Boton type="button" tamano="lg" onClick={guardar} disabled={!listo || guardando} data-guardar-labor>{guardando ? 'Guardando…' : 'Guardar'}</Boton>
      </div>}>
      <div className="flex flex-col gap-3" data-form-labor>
        {error && <Alerta tono="rojo">{error}</Alerta>}
        <p className="text-base font-semibold text-slate-900">{lote.nombre ?? lote.lote} · {lote.area_mz ?? '—'} mz{lote.nombre && lote.nombre !== lote.lote ? <span className="font-normal text-slate-600"> · {lote.lote}</span> : null}</p>

        <Campo etiqueta="Labor" requerido>
          <SelectorBuscable valor={laborId} onCambiar={setLaborId} opciones={opciones} permitirVacio={false}
            placeholder="Elige la labor" etiquetaBusqueda="Buscar labor…" />
        </Campo>
        {laborId && fila?.fueraDePlan !== false && !filas.some((f) => f.labor.id === laborId && !f.fueraDePlan) && (
          <Alerta tono="ambar">Esta labor no estaba en el plan de este lote. Se guarda como «fuera de plan».</Alerta>
        )}

        <Campo etiqueta="¿Qué día?" requerido error={fecha > hoy ? 'No se registran días futuros.' : null}>
          <div className="flex flex-wrap items-center gap-2">
            {[{ t: 'Hoy', v: hoy }, { t: 'Ayer', v: sumarDiasIso(hoy, -1) }].map((o) => (
              <button key={o.t} type="button" aria-pressed={fecha === o.v} onClick={() => setFecha(o.v)}
                className={`min-h-11 rounded-xl border px-4 text-sm font-semibold ${fecha === o.v ? 'border-brand-700 bg-brand-50 text-brand-800' : 'border-slate-200 bg-white text-slate-700'}`}>{o.t}</button>
            ))}
            <Entrada type="date" value={fecha} max={hoy} onChange={(e) => setFecha(e.target.value)} className="w-auto" aria-label="Otra fecha" />
          </div>
        </Campo>

        <div className="grid grid-cols-2 gap-3">
          <Campo etiqueta="Personas" requerido>
            <Entrada inputMode="decimal" value={personas} onChange={(e) => setPersonas(e.target.value)} placeholder="0" data-personas />
          </Campo>
          <Campo etiqueta="Manzanas hechas" requerido ayudaVisible ayuda={fila && !fila.fueraDePlan && fila.pendientes > 0 ? `Faltan ${String(fila.pendientes).replace('.', ',')} mz` : undefined}>
            <Entrada inputMode="decimal" value={area} onChange={(e) => setArea(e.target.value)} placeholder="0" data-area />
          </Campo>
        </div>

        {a !== null && fila && !fila.fueraDePlan && a > pendientesReales + 0.005 && (
          <Alerta tono="ambar" data-mas-de-lo-que-falta>Pasaste del área del lote ({String(lote.area_mz ?? '').replace('.', ',')} mz). ¿Está bien?</Alerta>
        )}

        {q !== null && labor && (
          <p className={`rounded-xl bg-slate-50 px-3 py-2 text-base font-semibold ${sem ? COLOR[sem] : 'text-slate-800'}`} data-qpm>
            {String(q).replace('.', ',')} personas por mz · plan {String(plan).replace('.', ',')}{sem ? ` · ${fraseQpm(q, plan)}` : ''}
          </p>
        )}

        {corrigiendo && (
          <Campo etiqueta="Motivo del cambio" ayuda={esAdmin ? 'Como administrador puedes dejarlo vacío.' : 'Cuenta por qué corriges (mínimo 10 letras).'} ayudaVisible>
            <Entrada value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={300} data-motivo-corregir />
          </Campo>
        )}

        {!listo && !guardando && (
          <p className="text-sm text-slate-600" data-falta>
            Falta: {[!laborId && 'la labor', p === null && 'personas', (a === null || a <= 0) && 'manzanas', !motivoOk && 'el motivo'].filter(Boolean).join(', ') || 'revisar la fecha'}.
          </p>
        )}

        <Campo etiqueta="Nota (si quieres)">
          <Entrada value={nota} onChange={(e) => setNota(e.target.value)} maxLength={300} />
        </Campo>
      </div>
    </Modal>
  )
}
