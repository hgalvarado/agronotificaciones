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

/**
 * Carta vertical, márgenes de 8–10 mm. Cada turno empieza en hoja nueva (salvo el primero); tabla, cifras, notas y cada
 * gráfica no se parten; letra de 9–10 pt (nunca menos de 9); gráficas en 5 columnas; colores respetados.
 * Meta: 1 hoja por turno.
 */
const IMPRESION = `
@media print {
  @page { size: letter portrait; margin: 8mm 10mm; }
  html, body { background: #fff; }
  .no-imprimir, .print\\:hidden { display: none !important; }
  .hoja-informe { font-size: 9.5pt; line-height: 1.25; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .hoja-informe .text-xs, .hoja-informe .text-\\[11px\\], .hoja-informe .text-\\[10px\\] { font-size: 9pt !important; }
  .hoja-informe .text-\\[13px\\], .hoja-informe .text-sm { font-size: 9.5pt !important; }
  .hoja-informe .text-\\[14px\\] { font-size: 10.5pt !important; }
  .hoja-informe .text-base { font-size: 12pt !important; }
  .hoja-informe .encabezado-informe .text-2xl { font-size: 16pt !important; line-height: 1.15 !important; }
  .hoja-informe .encabezado-informe .text-lg { font-size: 12pt !important; line-height: 1.2 !important; }
  .hoja-informe .encabezado-informe { padding-top: 4pt !important; padding-bottom: 4pt !important; gap: 0 !important; }
  .hoja-informe .titulo-notas { display: none !important; }
  .hoja-informe thead { display: table-header-group; }
  .hoja-informe .tabla-informe { overflow: visible !important; }
  .hoja-informe .sticky { position: static !important; }
  .hoja-informe .celda-informe, .hoja-informe .fila-informe > * { padding-top: 1pt !important; padding-bottom: 1pt !important; }
  .hoja-informe .tabla-informe, .hoja-informe .cifras-informe, .hoja-informe .ddt-informe, .hoja-informe figure,
  .hoja-informe tr, .hoja-informe .lectura-informe, .hoja-informe .cabeza-turno, .hoja-informe .pie-informe {
    break-inside: avoid; page-break-inside: avoid;
  }
  .hoja-informe .cabeza-turno, .hoja-informe .titulo-graficas { break-after: avoid; page-break-after: avoid; }
  .hoja-informe .turno-informe { gap: 3pt !important; break-inside: auto !important; page-break-inside: auto !important; }
  .hoja-informe .turno-informe + .turno-informe { break-before: page; page-break-before: always; }
  .hoja-informe .graficas-turno { gap: 2pt !important; }
  .hoja-informe table { line-height: 1.15 !important; }
  .hoja-informe .notas-informe { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 3pt !important; }
  .hoja-informe figure { padding: 2pt 3pt 1pt !important; }
  .hoja-informe .pie-informe svg { height: 7pt !important; }
  .hoja-informe .pie-informe p { margin-top: 0 !important; }
  .hoja-informe .cifra-informe { padding-top: 1pt !important; padding-bottom: 1pt !important; }
  .hoja-informe thead th { padding-top: 2pt !important; padding-bottom: 2pt !important; }
  .hoja-informe .pie-informe { margin-top: 0 !important; }
  .hoja-informe .notas-anteriores li { font-size: 9pt !important; white-space: normal !important; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .hoja-informe .nota-informe p, .hoja-informe .nota-informe li { font-size: 9pt !important; line-height: 1.25 !important; }
  .hoja-informe .nota-informe h2, .hoja-informe .nota-informe h3, .hoja-informe .nota-informe h4 { font-size: 9.5pt !important; margin: 1pt 0 0 !important; }
  .hoja-informe .graficas-informe { grid-template-columns: repeat(5, minmax(0, 1fr)) !important; gap: 3pt !important; }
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
  let temporadaActiva: string | null = null

  const c = await supabase.rpc('fn_agm_analisis_config', { p: {} })
  if (c.error) error = c.error.message
  else config = c.data as ConfigAnalisis

  for (let pagina = 0; !error && pagina < TOPE_BLOQUES; pagina++) {
    const { data, error: e } = await supabase.rpc('fn_agm_analisis_listar', { p: paramsListar(filtros, pagina, POR_BLOQUE) })
    if (e) { error = e.message; break }
    const r = data as { total: number; temporada?: string | null; filas: Muestra[] }
    total = r.total
    temporadaActiva = r.temporada ?? temporadaActiva
    muestras = muestras.concat(r.filas)
    if (muestras.length >= total || r.filas.length < POR_BLOQUE) break
  }

  // Siempre la temporada activa (sql/173: fn_agm_analisis_listar la pone sola); el histórico vive en AGL.
  const temporadas = [...new Set(muestras.map((m) => m.temporada))]
  const temporada = temporadaActiva ?? (temporadas.length === 1 ? temporadas[0] : temporadas.length ? temporadas.join(', ') : 'Sin temporada')
  const generado = new Intl.DateTimeFormat('es-HN', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date())

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-3 p-4 pb-24 lg:p-6 print:max-w-none print:p-0">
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
