import { redirect } from 'next/navigation'
import { getPerfilActual, getPermisos, puede } from '@/lib/auth'
import { CampoMotores } from '@/components/motores/CampoMotores'
import { MotoresSoloGeneral } from '@/components/motores/MotoresSoloGeneral'
import { LimiteError } from '@/components/errores/LimiteError'
import { getAccesoCampo } from '@/lib/campo/accesoCampo'
import { modulosCampo } from '@/lib/campo/fichas'

/**
 * Motores y combustible (Campo, bloque 3). El servidor solo comprueba el permiso y entrega quién es: los datos los baja
 * el teléfono (fn_mot_estado_campo y fn_fert_estado_campo) y los guarda para trabajar sin señal.
 */
export default async function MotoresPage() {
  const [permisos, { perfil }, acceso] = await Promise.all([getPermisos(), getPerfilActual(), getAccesoCampo('motores', 'estacionero')])
  const trabaja = puede(permisos, 'motores', 'ver')
  // sql/149: «Vista general» (o «Auditar») sin «Ver» = solo la vista General de solo lectura
  const soloGeneral = !trabaja && (puede(permisos, 'motores', 'ver_general') || puede(permisos, 'motores', 'auditar'))
  if ((!trabaja && !soloGeneral) || !perfil) redirect('/')

  return (
    <div className="anim-aparecer mx-auto flex w-full max-w-2xl flex-col gap-3 p-4 lg:max-w-4xl lg:p-6 2xl:max-w-6xl">
      <LimiteError modulo="motores">
        {soloGeneral ? <MotoresSoloGeneral generadoPor={perfil.nombre} /> : <CampoMotores usuarioId={perfil.id} acceso={acceso} modulos={modulosCampo((p, a) => puede(permisos, p, a))} />}
      </LimiteError>
    </div>
  )
}
