import type { EstadoItem, Item } from '@/lib/agrometricas/agendaPura'

/** Lo que las vistas de la agenda necesitan para pintar y marcar. */
export interface Acciones {
  estadoDe: (i: Item) => EstadoItem
  armado: string | null
  alternar: (i: Item) => boolean
  abrir: (i: Item) => void
}
