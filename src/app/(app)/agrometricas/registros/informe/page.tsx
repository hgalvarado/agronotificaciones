import { redirect } from 'next/navigation'
import { getPermisos, puede } from '@/lib/auth'
import { createClient } from '@/lib/supabase/server'
import { Alerta, BotonLink } from '@/components/ui/Primitivos'
import { BotonImprimir } from '@/components/plan/BotonImprimir'
import { InformeRegistros } from '@/components/agrometricas/InformeRegistros'
import { filtrarLocal, nombreZona, paramsConsulta, type Registro } from '@/lib/agrometricas/registrosPura'
import { filtrosDeUrl } from '@/lib/agrometricas/informeRegistros'
import { conSubturno } from '@/lib/agrometricas/subturnos'
import { ZONA } from '@/lib/fechas'

export const dynamic = 'force-dynamic'

/** Bloques de 1000 (máximo de la base) y tope de 5: un informe de más de 5000 registros no se lee en papel. */
const POR_BLOQUE = 1000
const TOPE_BLOQUES = 5

/** Carta horizontal, letra fija, filas que no se parten y títulos de columna repetidos; cada turno en hoja nueva. */
const IMPRESION = `
@media print {
  @page { size: letter landscape; margin: 9mm; }
  html, body { background: #fff; zoom: 1; -webkit-text-size-adjust: 100%; text-size-adjust: 100%; }
  .no-imprimir, .print\\:hidden { display: none !important; }
  .hoja-informe { font-size: 9pt; line-height: 1.25; gap: 0.5rem; }
  .hoja-informe table { width: 100%; page-break-inside: auto; }
  .hoja-informe thead { display: table-header-group; }
  .hoja-informe tr { page-break-inside: avoid; break-inside: avoid; }
  .hoja-informe figure { break-inside: avoid; page-break-inside: avoid; }
  .hoja-informe section { break-inside: auto !important; page-break-inside: auto !important; }
}
`

/**
 * AgroMétricas › Registros de parámetros › Informe para imprimir o guardar como PDF. Los filtros llegan en la dirección
 * (los mismos de la pantalla). Lo pide el servidor con la sesión de la persona: la base decide qué ve (zonas, «Ver registros»).
 */
export default async function InformeRegistrosPage({ searchParams }: {
  // En esta versión de Next `searchParams` es una promesa.
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const permisos = await getPermisos()
  if (!puede(permisos, 'agrometricas', 'ver') && !puede(permisos, 'agrometricas', 'ver_registros')) redirect('/')

  const filtros = filtrosDeUrl(await searchParams)
  const supabase = await createClient()
  let registros: Registro[] = []
  let total = 0
  let error: string | null = null
  for (let pagina = 0; pagina < TOPE_BLOQUES; pagina++) {
    const { data, error: e } = await supabase.rpc('fn_agm_mis_registros', { p: paramsConsulta(filtros, pagina, POR_BLOQUE) })
    if (e) { error = e.message; break }
    const r = data as { total: number; registros: Registro[] }
    total = r.total
    registros = registros.concat(conSubturno(r.registros))
    if (registros.length >= total || r.registros.length < POR_BLOQUE) break
  }
  const visibles = filtrarLocal(registros, filtros)
  // Si se recortó localmente (varias temporadas/zonas/turnos), el total que importa es el de lo que se muestra
  const totalMostrable = registros.length >= total ? visibles.length : Math.max(visibles.length, total)
  const zonas = filtros.zona.map((id) => nombreZona(registros.find((r) => r.zona_id === id)?.zona) || '').filter(Boolean)
  const generado = new Intl.DateTimeFormat('es-HN', { timeZone: ZONA, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date())

  return (
    <div className="mx-auto flex max-w-[1140px] flex-col gap-3 p-4 pb-24 lg:p-6 print:max-w-none print:p-0">
      <style dangerouslySetInnerHTML={{ __html: IMPRESION }} />
      <div className="no-imprimir flex flex-wrap items-center justify-between gap-2">
        <BotonLink href="/agrometricas/registros" variante="secundario" tamano="md">← Regresar a Registros</BotonLink>
        <BotonImprimir />
      </div>
      <p className="no-imprimir text-sm text-slate-600">En la ventana de impresión elige «Guardar como PDF», tamaño Carta y horizontal.</p>
      {error
        ? <Alerta tono="rojo">No se pudo armar el informe: {error}</Alerta>
        : <InformeRegistros registros={visibles} filtros={filtros} total={totalMostrable} generado={generado} zonas={zonas} />}
    </div>
  )
}
