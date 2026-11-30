import { redirect } from 'next/navigation'
import { getPermisos, puede } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { Alerta, BotonLink } from '@/components/ui/Primitivos'
import { BotonImprimir } from '@/components/plan/BotonImprimir'
import { InformeAnalisis } from '@/components/agrometricas/analisis/InformeAnalisis'
import { filtrosDeUrlAnalisis, paramsListar } from '@/lib/agrometricas/analisisPuro'
import type { ConfigAnalisis, Muestra } from '@/lib/agrometricas/analisis'
import { ZONA } from '@/lib/fechas'

export const dynamic = 'force-dynamic'

/** Bloques de 1000 (máximo de la base) y tope de 5. */
const POR_BLOQUE = 1000
const TOPE_BLOQUES = 5

/** Carta vertical; cada DDT no se parte; cada turno en hoja nueva; colores respetados. */
const IMPRESION = `
@media print {
  @page { size: letter portrait; margin: 12mm; }
  html, body { background: #fff; }
  .no-imprimir, .print\\:hidden { display: none !important; }
  .hoja-informe { font-size: 9.5pt; line-height: 1.3; }
  .hoja-informe thead { display: table-header-group; }
  .hoja-informe .ddt-informe, .hoja-informe figure, .hoja-informe tr { break-inside: avoid; page-break-inside: avoid; }
  .hoja-informe .turno-informe { break-inside: auto !important; page-break-inside: auto !important; }
  .hoja-informe .turno-informe + .turno-informe { break-before: page; page-break-before: always; }
  .hoja-informe .graficas-informe { grid-template-columns: repeat(2, minmax(0, 1fr)); }
}
`

/**
 * AgroMétricas › Análisis › Informe gerencial (imprimir o guardar PDF). Los filtros llegan en la dirección (los de
 * Resultados). Lo pide el servidor con la sesión de la persona: la base decide qué zonas ve.
 */
export default async function InformeAnalisisPage({ searchParams }: {
  // En esta versión de Next `searchParams` es una promesa.
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const permisos = await getPermisos()
  if (!puede(permisos, 'agrometricas_analisis', 'ver_resultados') && !puede(permisos, 'agrometricas_analisis', 'registrar')
      && !puede(permisos, 'agrometricas_analisis', 'configurar')) redirect('/')

  const filtros = filtrosDeUrlAnalisis(await searchParams)
  const supabase = await createClient()
  let error: string | null = null
  let config: ConfigAnalisis | null = null
  let muestras: Muestra[] = []
  let total = 0

  const c = await supabase.rpc('fn_agm_analisis_config', { p: {} })
  if (c.error) error = c.error.message
  else config = c.data as ConfigAnalisis

  for (let pagina = 0; !error && pagina < TOPE_BLOQUES; pagina++) {
    const { data, error: e } = await supabase.rpc('fn_agm_analisis_listar', { p: paramsListar(filtros, pagina, POR_BLOQUE) })
    if (e) { error = e.message; break }
    const r = data as { total: number; filas: Muestra[] }
    total = r.total
    muestras = muestras.concat(r.filas)
    if (muestras.length >= total || r.filas.length < POR_BLOQUE) break
  }

  const temporadas = [...new Set(muestras.map((m) => m.temporada))]
  const temporada = filtros.temporada[0] ?? (temporadas.length === 1 ? temporadas[0] : temporadas.length ? temporadas.join(', ') : 'Sin temporada')
  const generado = new Intl.DateTimeFormat('es-HN', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date())

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-3 p-4 pb-24 lg:p-6 print:max-w-none print:p-0">
      <style dangerouslySetInnerHTML={{ __html: IMPRESION }} />
      <div className="no-imprimir flex flex-wrap items-center justify-between gap-2">
        <BotonLink href="/agrometricas/analisis" variante="secundario" tamano="md">← Regresar a Análisis</BotonLink>
        <BotonImprimir />
      </div>
      <p className="no-imprimir text-sm text-slate-600">En la ventana de impresión elige «Guardar como PDF», tamaño Carta y vertical.</p>
      {error || !config
        ? <Alerta tono="rojo">No se pudo armar el informe: {error ?? 'sin configuración'}</Alerta>
        : <InformeAnalisis muestras={muestras} config={config} temporada={temporada} generado={generado} total={total} />}
    </div>
  )
}
