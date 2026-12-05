/**
 * Fecha de un conteo físico para mostrarla en el formulario (dd/mm/aaaa, día de Honduras) y avisar cuando no es hoy:
 * la «diferencia» se calcula SIEMPRE contra el saldo de hoy (decisión de dinero pendiente del usuario: no se cambia).
 * Sin imports del proyecto (se prueba aparte); misma zona que `lib/fechas/zona` (America/Tegucigalpa, UTC-6).
 */
const DIA = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Tegucigalpa', year: 'numeric', month: '2-digit', day: '2-digit' })

export type FechaConteo = { iso: string; texto: string; esHoy: boolean }

export function fechaConteo(fechaHora?: string | null, hoy: string = DIA.format(new Date())): FechaConteo {
  const t = fechaHora ? Date.parse(fechaHora) : NaN
  const iso = Number.isNaN(t) ? hoy : DIA.format(new Date(t))
  return { iso, texto: `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`, esHoy: iso === hoy }
}
