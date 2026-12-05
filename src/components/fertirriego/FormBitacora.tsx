'use client'

/**
 * Bitácora de riego de un turno en un día: horas de fertilización y horas de riego (son cosas distintas), % de
 * fertilización (sql/112: sale de aquí y no de AgroMétricas › Parámetros), quién
 * lo ejecutó y, si se quiere, la hora de inicio y fin. NO toca la bodega: la completa después quien sea
 * (el mismo estacionero, el del relevo o el jefe). Lo vacío no borra lo que ya estaba.
 */

import { useMemo, useState } from 'react'
import { Boton, Campo, Entrada } from '@/components/ui/Primitivos'
import { hoyIso } from '@/lib/fechas/zona'
import type { CorreccionVisible, LlamadaCorregir } from '@/lib/fertirriego/corregir'
import { DetalleCorreccion, ProveedorCorreccion, type ContextoCorreccion } from './Correccion'
import { useEsAdmin } from '@/lib/fertirriego/useEsAdmin'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { crearOperacion } from '@/lib/fertirriego/operaciones'
import { claveBorrador, useAutoguardado, useBorrador } from '@/lib/fertirriego/borrador'
import { armarBitacora, horasDesde, type DatosHoras } from '@/lib/fertirriego/horas'
import type { BitacoraRiego, Estacion, Operacion, Persona, Turno } from '@/lib/fertirriego/tipos'
import { CamposHoras } from './CamposHoras'
import { MarcoRegistro } from './MarcoRegistro'

export function FormBitacora({
  estacion,
  yo,
  turno,
  fecha,
  actual,
  turnos = [],
  corregir,
  correccionVisible = null,
  registrar,
  onCerrar,
  onGuardado,
}: {
  estacion: Estacion
  yo: Persona
  turno: Turno
  fecha: string
  actual: BitacoraRiego | null
  /** sql/170: turnos de la estación (para mover las horas a otro turno al corregir). */
  turnos?: Turno[]
  /** sql/170 · Corregir (con «Corregir»): reemplaza las horas del turno y día, aun dejando vacíos o cambiando el día. */
  corregir?: (llamada: LlamadaCorregir) => Promise<void>
  /** sql/170: corrección visible de estas horas (hecha por alguien que no es el administrador). */
  correccionVisible?: CorreccionVisible | null
  registrar: (...ops: Operacion[]) => Promise<void>
  onCerrar: () => void
  onGuardado: (m: string) => void
}) {
  // Un borrador por turno y día
  const borrador = useBorrador<{
    hf: string
    hr: string
    inicio: string
    fin: string
    ejecutor: string
    ejecutor2: string
    ppmCabezal?: string
    ppmCampo?: string
    pct?: string
  }>(claveBorrador('bitacora', yo.id, estacion.id, `${turno.id}@${fecha}`))
  const b = borrador.inicial
  const previas = horasDesde(actual)
  // Piloto 1, punto 8 (sql/99): ppm de cloro; sql/112: % de fertilización (campos en CamposHoras)
  const [horas, setHoras] = useState<DatosHoras>({
    hf: b?.hf ?? previas.hf,
    hr: b?.hr ?? previas.hr,
    inicio: b?.inicio ?? previas.inicio,
    fin: b?.fin ?? previas.fin,
    ppmCabezal: b?.ppmCabezal ?? previas.ppmCabezal,
    ppmCampo: b?.ppmCampo ?? previas.ppmCampo,
    pct: b?.pct ?? previas.pct,
  })
  const [ejecutor, setEjecutor] = useState(b?.ejecutor ?? actual?.ejecutor_id ?? yo.id)
  const [ejecutor2, setEjecutor2] = useState(b?.ejecutor2 ?? actual?.ejecutor2_id ?? '')
  useAutoguardado(borrador, { ...horas, ejecutor, ejecutor2 })

  const personas = [{ id: yo.id, titulo: `${yo.nombre} (yo)` }, ...estacion.personas.filter((p) => p.id !== yo.id).map((p) => ({ id: p.id, titulo: p.nombre }))]
  // sql/170 · Corregir: se puede cambiar el día y el turno, y lo vacío SÍ borra (se reemplaza la fila)
  const puedeCorregir = Boolean(actual && corregir && estacion.permisos.corregir)
  const [corrigiendo, setCorrigiendo] = useState(false)
  const [fechaN, setFechaN] = useState(fecha)
  const [turnoN, setTurnoN] = useState(turno.id)
  const esAdmin = useEsAdmin()
  const valorCorreccion = useMemo<ContextoCorreccion | null>(
    () =>
      corrigiendo && corregir
        ? { tipo: 'bitacora', documentoId: null, extra: { original_turno_ciclo_id: turno.id, original_fecha: fecha }, motivoOpcional: esAdmin, enviar: corregir }
        : null,
    [corrigiendo, corregir, turno.id, fecha, esAdmin]
  )

  return (
    <ProveedorCorreccion valor={valorCorreccion}>
    <MarcoRegistro
      titulo={`Bitácora de riego · ${turno.turno}`}
      estacion={estacion}
      yo={yo}
      sinCustodia
      registrar={registrar}
      onCerrar={onCerrar}
      onGuardado={onGuardado}
      borrador={borrador}
      rapido
      construir={({ ubicacion }) => {
        if (corrigiendo && (!fechaN || fechaN > hoyIso())) return 'El día no puede ser futuro.'
        const r = armarBitacora(horas, {
          estacion_id: estacion.id,
          turno_ciclo_id: corrigiendo ? turnoN : turno.id,
          fecha: corrigiendo ? fechaN : fecha,
          ejecutor_id: ejecutor || null,
          ejecutor2_id: ejecutor2 || null,
        })
        if ('error' in r) return r.error
        if ('vacio' in r) return 'Escribe al menos las horas de fertilización o de riego.'
        return [crearOperacion('bitacora', r.datos, { ubicacion, resumen: `Bitácora de riego · ${turno.turno} · ${fecha}` })]
      }}
    >
      {!corrigiendo && <p className="text-sm text-slate-500">Día {fecha}. No mueve la bodega: es el registro de horas del turno.</p>}
      {correccionVisible && !corrigiendo && (
        <DetalleCorreccion
          correccion={correccionVisible}
          resolutor={{
            persona: (id) => estacion.personas.find((p) => p.id === id)?.nombre ?? (id === yo.id ? yo.nombre : null),
            turno: (id) => turnos.find((t) => t.id === id)?.turno,
          }}
        />
      )}
      {puedeCorregir && !corrigiendo && (
        <Boton variante="secundario" onClick={() => { setCorrigiendo(true); setEjecutor(actual?.ejecutor_id ?? ''); setEjecutor2(actual?.ejecutor2_id ?? '') }} data-corregir-horas>
          Corregir (día, turno o borrar datos)
        </Boton>
      )}
      {corrigiendo && (
        <>
          <Campo etiqueta="Día" requerido>
            <Entrada type="date" value={fechaN} max={hoyIso()} onChange={(e) => setFechaN(e.target.value)} className="w-44" data-fecha-correccion />
          </Campo>
          {turnos.length > 1 && (
            <Campo etiqueta="Turno" requerido>
              <div className="flex flex-wrap gap-2" data-turno-correccion>
                {turnos.map((x) => (
                  <button
                    key={x.id}
                    type="button"
                    aria-pressed={turnoN === x.id}
                    onClick={() => setTurnoN(x.id)}
                    className={`min-h-11 rounded-full px-4 py-2 text-sm font-semibold ring-1 ring-inset ${
                      turnoN === x.id ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300'
                    }`}
                  >
                    {x.turno}
                  </button>
                ))}
              </div>
            </Campo>
          )}
          <p className="text-xs text-slate-500">Lo que dejes vacío se borra.</p>
        </>
      )}
      <CamposHoras valor={horas} onCambiar={setHoras} />
      <Campo etiqueta="Estacionero que lo ejecutó">
        <SelectorBuscable valor={ejecutor} opciones={personas} onCambiar={setEjecutor} placeholder="Elegir…" etiquetaBusqueda="Buscar persona" />
      </Campo>
      <Campo etiqueta="Segundo estacionero (opcional)">
        <SelectorBuscable
          valor={ejecutor2}
          opciones={personas}
          onCambiar={setEjecutor2}
          placeholder="Nadie más"
          etiquetaBusqueda="Buscar persona"
          permitirVacio
          textoVacio="Nadie más"
        />
      </Campo>
    </MarcoRegistro>
    </ProveedorCorreccion>
  )
}
