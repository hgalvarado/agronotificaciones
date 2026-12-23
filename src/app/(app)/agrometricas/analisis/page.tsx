import { redirect } from 'next/navigation'
import { getPerfilActual, getPermisos, puede } from '@/lib/auth'
import { PantallaAnalisis } from '@/components/agrometricas/analisis/PantallaAnalisis'

/** AgroMétricas › Análisis de extractor y savia. El servidor solo decide qué pestañas se muestran; la base decide los datos. */
export default async function AnalisisPage() {
  const [{ perfil }, permisos] = await Promise.all([getPerfilActual(), getPermisos()])
  if (!perfil) redirect('/login')
  const p = {
    ver: puede(permisos, 'agrometricas_analisis', 'ver'),
    registrar: puede(permisos, 'agrometricas_analisis', 'registrar'),
    verResultados: puede(permisos, 'agrometricas_analisis', 'ver_resultados'),
    configurar: puede(permisos, 'agrometricas_analisis', 'configurar'),
    agenda: puede(permisos, 'agrometricas_analisis', 'mi_agenda'),
  }
  if (!p.ver && !p.registrar && !p.verResultados && !p.configurar && !p.agenda) redirect('/')
  return (
    <div className="anim-aparecer mx-auto flex max-w-5xl flex-col gap-3 p-4 pb-24 lg:p-6">
      <PantallaAnalisis puede={p} perfilId={perfil.id} />
    </div>
  )
}
