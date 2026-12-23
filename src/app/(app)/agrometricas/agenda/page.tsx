import { redirect } from 'next/navigation'

/** La agenda vive en Análisis de extractor y savia › Seguimiento. Esta ruta queda por los avisos ya enviados y los accesos guardados. */
export default async function AgendaPage({ searchParams }: { searchParams: Promise<{ avisos?: string }> }) {
  const { avisos } = await searchParams
  redirect(avisos === '1' ? '/agrometricas/analisis?avisos=1' : '/agrometricas/analisis')
}
