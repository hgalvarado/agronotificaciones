/**
 * Datos de EJEMPLO para la demo (no son de producción ni se guardan): 4 turnos con ~12 DDT cada uno, algunos aplicados,
 * atrasados, de hoy y próximos, con el volumen que se ve en una estación real. Sirven para ver cómo luce «Por turno».
 */

import { hoyIso } from '@/lib/fechas/zona'
import { diasEntre } from '@/lib/fertirriego/ddt'
import type { Aplicacion, BitacoraRiego, EstadoCampo, FilaPlan, Turno } from '@/lib/fertirriego/tipos'

const sumar = (iso: string, dias: number) => new Date(Date.parse(`${iso}T12:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10)

export function datosEjemplo(estado: EstadoCampo): { estado: EstadoCampo; turnos: Turno[] } | null {
  const mats = estado.materiales.filter((m) => m.descripcion && m.unidad).slice(0, 8)
  if (mats.length < 3) return null
  const hoy = hoyIso()
  const def: { nombre: string; ciclo: string; siembra: number; atrasados: number[] }[] = [
    { nombre: 'T1002-T05', ciclo: 'Ciclo 1', siembra: -30, atrasados: [-4, -2] },
    { nombre: 'T1002-T06', ciclo: 'Ciclo 1', siembra: -26, atrasados: [-2] },
    { nombre: 'T1003-T12', ciclo: 'Ciclo 1', siembra: -18, atrasados: [] },
    { nombre: 'T1002-T05', ciclo: 'Ciclo 2', siembra: 40, atrasados: [] },
  ]
  const turnos: Turno[] = []
  const plan: FilaPlan[] = []
  const aplicaciones: Aplicacion[] = []
  const horas: BitacoraRiego[] = []
  const yo = estado.yo?.id ?? null
  const otro = estado.estaciones.flatMap((e) => e.personas).find((p) => p.id !== yo)?.id ?? null
  def.forEach((d, ti) => {
    const id = `ejemplo-${ti}`
    const siembra = sumar(hoy, d.siembra)
    turnos.push({ id, turno: d.nombre, temporada: '2026-2027', ciclo: d.ciclo, fecha_siembra: siembra, estacion_id: null, orden_sap: null, plan: null, area_mz: 18 + ti * 3, activo: true })
    // fechas del plan cada 2 días: de hoy-10 a hoy+12 (el ciclo 2 empieza más adelante)
    for (let off = d.siembra > 0 ? 38 : -10, k = 0; off <= (d.siembra > 0 ? 50 : 12); off += 2, k++) {
      const fecha = sumar(hoy, off)
      const ddt = diasEntre(siembra, fecha)
      const cuantos = 2 + ((k + ti) % 3)
      const filas: FilaPlan[] = []
      for (let p = 0; p < cuantos; p++) {
        const m = mats[(k + p + ti) % mats.length]
        filas.push({ turno_ciclo_id: id, fecha, ddt, material_id: m.id, cantidad: 8 + ((k * 7 + p * 11 + ti * 5) % 40), horas_riego: null })
      }
      plan.push(...filas)
      const aplicado = off < 0 && !d.atrasados.includes(off)
      if (aplicado) {
        horas.push({ turno_ciclo_id: id, fecha, horas_fertilizacion: 2 + (k % 2) * 0.5, horas_riego: 4 + (k % 3), hora_inicio: `${fecha}T08:00:00`, hora_fin: `${fecha}T12:30:00`, ejecutor_id: yo, ejecutor2_id: null, comentario: null, ppm_cloro_cabezal: 1, ppm_cloro_campo: 0.5, pct_fertilizacion: 100 })
        aplicaciones.push({
          id: `${id}-ap-${off}`,
          estacion_id: '',
          turno_ciclo_id: id,
          fecha,
          fecha_hora: `${fecha}T09:00:00-06:00`,
          ejecutor_id: yo,
          ejecutor2_id: off % 4 === 0 ? otro : null,
          comentario: null,
          registrado_por: '',
          anulado_at: null,
          motivo_anulacion: null,
          // el segundo DDT aplicado queda parcial: se ve «Falta»
          lineas: filas.map((f, i) => ({ material_id: f.material_id, cantidad: off === -8 && i === 0 ? Math.round(f.cantidad * 0.6) : f.cantidad })),
          ddt_plan: ddt,
          fecha_plan: fecha,
          extra: false,
        })
      }
    }
  })
  // Una aplicación EXTRA (fuera del plan) en el primer turno
  const m0 = mats[0]
  aplicaciones.push({ id: 'ejemplo-extra', estacion_id: '', turno_ciclo_id: 'ejemplo-0', fecha: sumar(hoy, -5), fecha_hora: `${sumar(hoy, -5)}T15:30:00-06:00`, ejecutor_id: yo, ejecutor2_id: null, comentario: null, registrado_por: '', anulado_at: null, motivo_anulacion: null, lineas: [{ material_id: m0.id, cantidad: 12 }], ddt_plan: null, fecha_plan: null, extra: true })
  return { estado: { ...estado, plan, aplicaciones, bitacora_riego: horas }, turnos }
}
