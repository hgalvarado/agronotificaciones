import { redirect } from 'next/navigation'
import { getPermisos, puede } from '@/lib/auth'
import { PantallaLabores } from '@/components/labores/PantallaLabores'

/** Campo › Labores Culturales. El servidor solo decide qué botones se muestran; la base decide los datos y el alcance por zona. */
export default async function LaboresCulturalesPage() {
  const permisos = await getPermisos()
  const p = {
    ver: puede(permisos, 'labores_culturales', 'ver'),
    registrar: puede(permisos, 'labores_culturales', 'registrar'),
    anular: puede(permisos, 'labores_culturales', 'anular'),
    corregir: puede(permisos, 'labores_culturales', 'corregir'),
    eliminarCompleto: puede(permisos, 'labores_culturales', 'eliminar_completo'),
  }
  if (!Object.values(p).some(Boolean)) redirect('/')
  return (
    <div className="anim-aparecer mx-auto flex max-w-2xl flex-col gap-3 p-4 pb-24 lg:p-6">
      <PantallaLabores puede={p} />
    </div>
  )
}
