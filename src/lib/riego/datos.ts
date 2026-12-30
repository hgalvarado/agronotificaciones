/** Agua regada (sql/266): lo que dice la base + lo que el teléfono aún no envía. Con copia local para trabajar sin señal. */
import { useCallback, useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { EstadoCampo, Operacion } from '@/lib/fertirriego/tipos'
import { mismoMotivo } from './voz'

export type OrigenAgua = 'Riego' | 'Fertirriego' | 'Desinfección'
export type FilaAgua = {
  id: string
  turno_ciclo_id: string
  turno: string
  ciclo: string | null
  area_mz: number | null
  estacion: string
  zona: string | null
  fecha: string
  horas: number
  origen: OrigenAgua
  motivo: string | null
  quien: string | null
  m3_hora_mz: number | null
  cama_m?: number
  m3: number | null
  pendiente?: boolean
}
export type MotivoRiego = { id: string; nombre: string }
export type DatosRiego = { administra: boolean; motivos: MotivoRiego[]; filas: FilaAgua[] }

/** `desde` = null trae todo. `version` cambia cuando sale algo de la cola: se vuelve a pedir. */
export function useRiegos(usuarioId: string, desde: string | null, version: number) {
  const clave = `riego:${usuarioId}:${desde ?? 'todo'}`
  const [estado, setEstado] = useState<{ clave: string; datos: DatosRiego | null }>({ clave: '', datos: null })
  const [sinSenal, setSinSenal] = useState(false)
  const [vuelta, setVuelta] = useState(0)

  useEffect(() => {
    let vivo = true
    void (async () => {
      let copia: DatosRiego | null = null
      try {
        copia = JSON.parse(localStorage.getItem(clave) ?? 'null') as DatosRiego | null
      } catch {
        copia = null
      }
      if (copia && vivo) setEstado({ clave, datos: copia })
      const { data, error } = await createClient().rpc('fn_riego_datos', { p_desde: desde })
      if (!vivo) return
      setSinSenal(Boolean(error))
      if (error) return
      setEstado({ clave, datos: data as DatosRiego })
      try {
        localStorage.setItem(clave, JSON.stringify(data))
      } catch {
        // sin espacio en el teléfono: se sigue con lo que hay en pantalla
      }
    })()
    return () => {
      vivo = false
    }
  }, [clave, desde, version, vuelta])

  const recargar = useCallback(() => setVuelta((v) => v + 1), [])
  return { datos: estado.clave === clave ? estado.datos : null, sinSenal, recargar }
}

const enCola = (cola: Operacion[]) => cola.filter((o) => o.tipo === 'riego' && o.estado_local === 'PENDIENTE')

export const porEnviar = (cola: Operacion[]) => enCola(cola).length

/** Los riegos que siguen en el teléfono, con la misma forma que los de la base. */
export function filasPendientes(cola: Operacion[], estado: EstadoCampo, servidor: FilaAgua[]): FilaAgua[] {
  const ya = new Set(servidor.map((f) => f.id))
  return enCola(cola)
    .filter((o) => !ya.has(o.id))
    .map((o) => {
      const d = o.datos as { turno_ciclo_id: string; estacion_id: string; fecha: string; horas: number; motivo: string }
      const turno = estado.turnos.find((t) => t.id === d.turno_ciclo_id)
      const estacion = estado.estaciones.find((e) => e.id === d.estacion_id)
      // Sin dato del turno todavía: la distancia normal, 1.80 m (19.68 m³ por hora y manzana)
      const porHora = servidor.find((f) => f.turno_ciclo_id === d.turno_ciclo_id && f.m3_hora_mz)?.m3_hora_mz ?? 19.68
      return {
        id: o.id,
        turno_ciclo_id: d.turno_ciclo_id,
        turno: turno?.turno ?? 'Turno',
        ciclo: turno?.ciclo ?? null,
        area_mz: turno?.area_mz ?? null,
        estacion: estacion?.nombre ?? '',
        zona: estacion?.zona ?? null,
        fecha: d.fecha,
        horas: d.horas,
        origen: 'Riego' as const,
        motivo: d.motivo,
        quien: null,
        m3_hora_mz: porHora,
        m3: porHora && turno?.area_mz ? porHora * turno.area_mz * d.horas : null,
        pendiente: true,
      }
    })
}

/** Motivos de la base + los nuevos que aún están en la cola (para no crear dos veces el mismo sin señal). */
export function motivosConPendientes(motivos: MotivoRiego[], cola: Operacion[]): string[] {
  const lista = motivos.map((m) => m.nombre)
  for (const o of enCola(cola)) {
    const nombre = String((o.datos as { motivo?: string }).motivo ?? '')
    if (nombre && !mismoMotivo(nombre, lista)) lista.push(nombre)
  }
  return lista
}
