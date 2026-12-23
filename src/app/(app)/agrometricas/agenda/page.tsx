import { redirect } from 'next/navigation'
import { getPerfilActual, getPermisos, puede } from '@/lib/auth'
import { PantallaAgenda } from '@/components/agrometricas/agenda/PantallaAgenda'

/** AgroMétricas › Mi agenda de análisis de extractor y savia (sql/251). El servidor solo decide si entra; la base decide los datos. */
export default async function AgendaAnalisisPage() {
  const [{ perfil }, permisos] = await Promise.all([getPerfilActual(), getPermisos()])
  if (!perfil) redirect('/login')
  if (!puede(permisos, 'agrometricas_analisis', 'mi_agenda')) redirect('/')
  return (
    <div className="anim-aparecer mx-auto flex max-w-md flex-col gap-3 px-3 pb-24 pt-2">
      <PantallaAgenda perfilId={perfil.id} />
    </div>
  )
}
