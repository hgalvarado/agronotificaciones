import { notFound, redirect } from 'next/navigation'
import { getPerfilActual } from '@/lib/auth'
import { DemoCampo } from '@/components/campo-demo/DemoCampo'

/**
 * DEMO de la nueva interfaz de Campo (proyecto prioridad 1, 2026-12-13): inicio de estación, Recibir, Aplicar, Por turno y
 * Traslados. Usa los datos REALES de la estación del usuario (los mismos de /fertirriego) pero NO guarda nada: no hay
 * ningún envío al servidor. Solo existe en desarrollo: en producción esta ruta no existe (404).
 */
export default async function DemoCampoPage() {
  if (process.env.NODE_ENV === 'production') notFound()
  const { perfil } = await getPerfilActual()
  if (!perfil) redirect('/login')
  return (
    <div className="anim-aparecer mx-auto flex max-w-md flex-col gap-3 px-3 pb-6 pt-2">
      <DemoCampo usuarioId={perfil.id} />
    </div>
  )
}
