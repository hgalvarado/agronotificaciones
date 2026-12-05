'use client'

/**
 * Aviso «MODO PRUEBA» de las pantallas de Campo (Fertirriego, Inyección y Motores; migraciones 98 y 145).
 * Una estación es de prueba por la columna `prueba_de` (sql/98), que llega como `es_prueba` (sql/191): la MISMA fuente que usa la base.
 * Solo si el dato guardado en el teléfono es anterior a la 191 (no trae `es_prueba`) se mira el prefijo «PRUEBA · » del nombre.
 */
export function esEstacionPrueba(e: { nombre: string; es_prueba?: boolean }): boolean {
  return e.es_prueba ?? e.nombre.startsWith('PRUEBA · ')
}

export function AvisoModoPruebas({ estacion }: { estacion: { nombre: string; es_prueba?: boolean } | null | undefined }) {
  if (!estacion || !esEstacionPrueba(estacion)) return null
  return (
    <div
      className="rounded-xl bg-amber-100 px-3 py-2 text-sm font-bold text-amber-900 ring-1 ring-inset ring-amber-300"
      data-modo-prueba
    >
      MODO PRUEBA · Lo que registres aquí es de práctica: no cuenta y se borrará.
    </div>
  )
}
