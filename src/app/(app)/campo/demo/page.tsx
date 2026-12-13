import { redirect } from 'next/navigation'
import { getPerfilActual } from '@/lib/auth'
import { DemoCampo } from '@/components/campo-demo/DemoCampo'

/**
 * DEMO de la nueva interfaz de Campo (proyecto prioridad 1, 2026-12-13): inicio de estación, Recibir, Aplicar, Por turno y
 * Traslados. Usa los datos REALES de la estación del usuario (los mismos de /fertirriego) pero NO guarda nada: no hay
 * ningún envío al servidor. No tiene enlace en el menú; se entra por la dirección /campo/demo.
 */
export default async function DemoCampoPage() {
  const { perfil } = await getPerfilActual()
  if (!perfil) redirect('/login')
  return (
    <div className="anim-aparecer mx-auto flex max-w-md flex-col gap-3 px-3 pb-6 pt-2">
      <DemoCampo usuarioId={perfil.id} />
    </div>
  )
}
