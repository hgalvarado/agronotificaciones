import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { redirect } from 'next/navigation'
import { getPerfilActual, getPermisos, puede } from '@/lib/auth'
import { CampoFertirriego } from '@/components/fertirriego/CampoFertirriego'
import { LimiteError } from '@/components/errores/LimiteError'
import { getAccesoCampo } from '@/lib/campo/accesoCampo'
import { modulosCampo } from '@/lib/campo/fichas'

/** El Manual del estacionero (docs/manuales). next.config lo incluye en el despliegue; si faltara, no hay botón. */
async function leerManual(): Promise<string | null> {
  try {
    return await readFile(path.join(process.cwd(), 'docs', 'manuales', '01-estacionero-fertirriego.md'), 'utf8')
  } catch {
    return null
  }
}

/**
 * Fertirriego · app de campo (Etapa B). El servidor solo comprueba el permiso y entrega quién es: los datos los
 * baja el teléfono (fn_fert_estado_campo) y los guarda para trabajar sin señal.
 */
export default async function FertirriegoPage() {
  const [permisos, { perfil }, manual, acceso] = await Promise.all([getPermisos(), getPerfilActual(), leerManual(), getAccesoCampo('fertirriego', 'estacionero')])
  if (!puede(permisos, 'fertirriego', 'ver') || !perfil) redirect('/')

  return (
    <div className="anim-aparecer mx-auto flex w-full max-w-2xl flex-col gap-3 p-4 lg:max-w-4xl lg:p-6 2xl:max-w-6xl">
      <LimiteError modulo="fertirriego">
        <CampoFertirriego usuarioId={perfil.id} manual={manual} acceso={acceso} modulos={modulosCampo((p, a) => puede(permisos, p, a))} />
      </LimiteError>
    </div>
  )
}
