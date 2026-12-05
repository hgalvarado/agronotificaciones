/**
 * Fecha que se muestra de un envío: la del HECHO (lo que la persona escribió: `fecha_hora` o `fecha`), no la hora en que se
 * guardó en el teléfono. Siempre dd/mm/aaaa (y hh:mm cuando hay hora), en hora de Honduras (UTC-6). Puro para probarlo aparte.
 */

const ZONA = 'America/Tegucigalpa'

/** dd/mm/aaaa hh:mm (Honduras) de un instante ISO; el texto tal cual si no se puede leer. */
export function fechaHoraHonduras(iso: string): string {
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return iso
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('es-HN', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(t))
      .map((x) => [x.type, x.value])
  )
  return `${p.day}/${p.month}/${p.year} ${p.hour}:${p.minute}`
}

/** AAAA-MM-DD → dd/mm/aaaa. */
export function diaDmy(dia: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(dia) ? `${dia.slice(8, 10)}/${dia.slice(5, 7)}/${dia.slice(0, 4)}` : dia
}

/** La fecha del hecho de una operación (sus datos), o la de guardado si no trae ninguna. */
export function fechaDelHecho(o: { datos?: Record<string, unknown> | null; creado_en: string }): string {
  const d = o.datos ?? {}
  if (typeof d.fecha_hora === 'string' && d.fecha_hora) return fechaHoraHonduras(d.fecha_hora)
  if (typeof d.fecha === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.fecha)) return diaDmy(d.fecha)
  return fechaHoraHonduras(o.creado_en)
}
