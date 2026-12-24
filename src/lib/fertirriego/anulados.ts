/**
 * Bitácora «solo lo bueno»: lo anulado o corregido va oculto y se ve con un botón.
 * Se quita la PAREJA (movimiento + su anulación) antes de calcular el saldo, para que el saldo corrido no dé saltos.
 * Una anulación cuyo original no está cargado se deja en la cuenta (solo se oculta su fila).
 */
export function sinParejasAnuladas<T extends { id: string; anula_id?: string | null }>(movimientos: T[]): T[] {
  const presentes = new Set(movimientos.map((m) => m.id))
  const fuera = new Set<string>()
  for (const m of movimientos) {
    if (m.anula_id && presentes.has(m.anula_id)) {
      fuera.add(m.id)
      fuera.add(m.anula_id)
    }
  }
  return fuera.size ? movimientos.filter((m) => !fuera.has(m.id)) : movimientos
}

/** ¿La fila es de algo anulado (el original tachado, o el asiento «Anulación»)? */
export function esFilaAnulada(f: { anulado: boolean; tipo: string; motivo?: string | null; pendiente?: boolean }): boolean {
  // Una anulación que todavía no se envió se VE: su original aún aparece como bueno y el saldo no debe saltar sin explicación
  if (f.pendiente) return false
  return f.anulado || f.tipo === 'ANULACION' || f.motivo === 'ANULACION'
}
