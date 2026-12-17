/**
 * WhatsApp de Honduras: el número se guarda SIEMPRE como «+504 9999-9999» (la base lo corrige igual, sql/230).
 * Puro: sin React ni Supabase.
 */

/** Solo los 8 dígitos locales de lo que haya escrito la persona (acepta 504 al principio). */
function digitosLocales(texto: string): string {
  let d = texto.replace(/\D/g, '')
  if (d.startsWith('504')) d = d.slice(3)
  return d.slice(0, 8)
}

/** Para el campo mientras se escribe: «99887766» → «+504 9988-7766». Vacío = vacío (sin número). */
export function formatearWhatsapp(texto: string): string {
  const d = digitosLocales(texto)
  if (!d) return ''
  return d.length <= 4 ? `+504 ${d}` : `+504 ${d.slice(0, 4)}-${d.slice(4)}`
}

/** ¿Está completo (8 dígitos) o vacío? Vacío es válido: la persona simplemente no tiene WhatsApp registrado. */
export function whatsappValido(texto: string): boolean {
  const d = digitosLocales(texto)
  return d.length === 0 || d.length === 8
}

/** Enlace de WhatsApp. `digitos` = «50499887766» (lo que entrega la base). Con texto ya escrito. */
export function enlaceWhatsapp(digitos: string, texto: string): string {
  return `https://wa.me/${digitos}?text=${encodeURIComponent(texto)}`
}
