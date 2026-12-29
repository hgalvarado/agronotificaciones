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
 * Carta vertical. En pantalla la hoja es una carta con sus márgenes (se reduce entera si la pantalla es angosta); al
 * imprimir los márgenes los pone @page y la hoja toma el ancho del papel (nada de anchos fijos que la corran de lado).
 * Un turno por hoja, gráficas en 5 columnas, nada partido, colores respetados.
 */
const IMPRESION = `
.hoja-informe { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.hoja-informe .hojas { counter-reset: hoja; display: flex; flex-direction: column; gap: 16px; }
.hoja-pagina { counter-increment: hoja; box-sizing: border-box; display: flex; flex-direction: column; flex-shrink: 0; gap: 7pt;
  width: 216mm; min-height: 278mm; margin: 0 auto; padding: 8mm 10mm; background: #fff; box-shadow: 0 1px 8px rgb(0 0 0 / .15);
  font-size: 9.5pt; line-height: 1.3; break-inside: avoid; }
@media screen { .hoja-informe .hojas { zoom: var(--escala, 1); } }
.hoja-pagina .num-hoja::after { content: "Página " counter(hoja); }
.hoja-pagina .membrete-informe { border-bottom: 4px solid #00913a; box-shadow: 0 3px 0 #ffcc00; padding-bottom: 6px; margin-bottom: 4px; }
.hoja-pagina .turno-informe { gap: 7pt; }
.hoja-pagina .text-xs, .hoja-pagina .text-\\[11px\\], .hoja-pagina .text-\\[10px\\] { font-size: 9pt !important; }
.hoja-pagina .text-\\[13px\\], .hoja-pagina .text-sm { font-size: 9.5pt !important; }
.hoja-pagina .text-\\[14px\\] { font-size: 10.5pt !important; }
.hoja-pagina .tabla-informe { overflow: visible !important; }
.hoja-pagina .sticky { position: static !important; }
.hoja-pagina .celda-informe, .hoja-pagina .fila-informe > * { padding-top: 2pt !important; padding-bottom: 2pt !important; }
.hoja-pagina thead th { padding-top: 3pt !important; padding-bottom: 3pt !important; }
.hoja-pagina table { line-height: 1.2 !important; }
.hoja-pagina .cifras-informe { grid-template-columns: repeat(6, minmax(0, 1fr)) !important; gap: 5pt !important; }
.hoja-pagina .cifra-informe { padding-top: 3pt !important; padding-bottom: 3pt !important; }
.hoja-pagina .lectura-informe { padding-top: 3pt; padding-bottom: 3pt; }
.hoja-pagina .notas-informe, .hoja-pagina .notas-anteriores { grid-template-columns: repeat(2, minmax(0, 1fr)) !important; gap: 6pt !important; }
.hoja-pagina .notas-anteriores li, .hoja-pagina .nota-informe p, .hoja-pagina .nota-informe li { font-size: 9pt !important; line-height: 1.3 !important; }
.hoja-pagina .graficas-informe { grid-template-columns: repeat(5, minmax(0, 1fr)) !important; gap: 5pt !important; }
.hoja-pagina.densa .graficas-informe { grid-template-columns: repeat(6, minmax(0, 1fr)) !important; }
.hoja-pagina figure { padding: 3pt 4pt 2pt !important; }
.hoja-pagina .pie-informe { margin-top: auto; }
@media print {
  @page { size: letter portrait; margin: 8mm 10mm; }
  html, body { background: #fff; }
  .no-imprimir, .print\\:hidden { display: none !important; }
  .hoja-informe .hojas { gap: 0; display: block; }
  .fixed, [data-pedir-avisos] { display: none !important; }
  .hoja-pagina { width: 100% !important; min-height: calc(250mm / var(--z, 1)) !important; margin: 0 !important; padding: 0; box-shadow: none; }
  .hoja-pagina + .hoja-pagina { break-before: page; page-break-before: always; }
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

  // La finca es solo un dato del encabezado: si no llega, el informe sale sin ella.
  const fincas = ((await supabase.rpc('fn_agm_analisis_finca')).data ?? {}) as Record<string, string>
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
        : <InformeAnalisis muestras={muestras} config={config} fincas={fincas} temporada={temporada} generado={generado} total={total} />}
    </div>
  )
}
