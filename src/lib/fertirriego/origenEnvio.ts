import type { EstadoCampo, Operacion } from './tipos'

export type DatosOrigen = (Pick<EstadoCampo, 'yo' | 'estaciones' | 'materiales'> & Pick<Partial<EstadoCampo>, 'nombres'>) | null | undefined

/** De un envío del teléfono: dónde fue, quién lo hizo y qué llevaba (para decidir antes de corregir). */
export function origenDe(op: Operacion, estado: DatosOrigen) {
  const texto = (v: unknown) => (typeof v === 'string' ? v : '')
  const estacion = estado?.estaciones.find((e) => e.id === texto(op.datos.estacion_id))
  const lote = texto(op.datos.lote)
  const donde = [estacion?.nombre ?? op.lugar ?? '', lote ? `lote ${lote}` : ''].filter(Boolean).join(' · ')

  const nombreDe = (id: string) => estado?.nombres?.[id] ?? estado?.estaciones.flatMap((e) => e.personas ?? []).find((p) => p.id === id)?.nombre
  const yo = estado?.yo.nombre ?? 'Tú'
  const quien = op.en_nombre_de && op.en_nombre_de !== estado?.yo.id ? `${nombreDe(op.en_nombre_de) ?? 'Otra persona'} (lo envió ${yo})` : yo

  const lineas = Array.isArray(op.datos.lineas) ? (op.datos.lineas as { material_id?: string; cantidad?: unknown }[]) : []
  const que = lineas.map((l) => {
    const m = estado?.materiales.find((x) => x.id === l.material_id)
    return [String(l.cantidad ?? ''), m?.unidad ?? '', m?.descripcion ?? 'producto'].filter(Boolean).join(' ')
  })
  return { donde, quien, que }
}
