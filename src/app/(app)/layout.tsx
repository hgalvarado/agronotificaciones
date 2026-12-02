import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import { getMenusRol, getNavegacion, getPantallasMenu, getPerfilActual, getPermisos, getUsuarioActual, getVersionAcceso } from '@/lib/auth'
import { MemoriaUsuario } from '@/lib/memoria/useMemoria'
import { AppShell } from '@/components/ui/AppShell'
import { LogoutButton } from '@/components/ui/LogoutButton'
import { Vigilante } from '@/components/ui/Vigilante'
import { GuardiaSesion } from '@/components/auth/GuardiaSesion'
import { RegistradorErrores } from '@/components/errores/RegistradorErrores'

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  // Ambas llamadas están memorizadas con cache(): getUsuarioActual() se
  // resuelve una vez por request aunque getPerfilActual() también lo use.
  const user = await getUsuarioActual()
  if (!user) redirect('/login')

  // La versión de acceso se lee ANTES que el menú y los permisos (migración 175): si algo cambia entre medio, el
  // navegador lo notará en su próxima revisión en vez de perderlo. null = sin la 175: refresco en vivo apagado.
  const versionAcceso = await getVersionAcceso()

  const [{ perfil, rol, error: errorPerfil }, permisos, navegacion, pantallasMenu, menuRol] = await Promise.all([
    getPerfilActual(),
    getPermisos(),
    getNavegacion(),
    getPantallasMenu(),
    getMenusRol(),
  ])

  // La consulta del perfil falló (no es que falte el perfil): se pide volver a intentar.
  if (!perfil && errorPerfil) {
    return (
      <AvisoCuenta
        titulo="No pudimos cargar tu perfil"
        mensaje="Hubo una falla momentánea de conexión. Recarga la página en unos segundos; tu cuenta no tiene ningún problema."
        recargar
      />
    )
  }

  if (!perfil) {
    return (
      <AvisoCuenta
        titulo="Cuenta pendiente de activación"
        mensaje="Tu usuario existe pero todavía no tiene un perfil asignado. Pide al Administrador que te dé de alta desde el panel de usuarios."
      />
    )
  }

  if (!perfil.activo) {
    return (
      <AvisoCuenta
        titulo="Cuenta desactivada"
        mensaje="Tu acceso fue desactivado. Si crees que es un error, pídele a quien administra el sistema que lo revise en la pantalla de Usuarios."
      />
    )
  }

  return (
    <MemoriaUsuario usuarioId={perfil.id}>
    <AppShell
      nombre={perfil.nombre}
      rolNombre={rol?.nombre ?? 'Sin rol'}
      usuarioId={perfil.id}
      permisos={[...permisos]}
      navegacion={navegacion}
      pantallasMenu={pantallasMenu}
      menusRol={menuRol.filas}
      menusRolFallo={menuRol.error}
      versionAcceso={versionAcceso}
    >
      {/* El vigilante de bucles. Sin `?diagnostico=1` no monta nada y
          no cuesta nada; con el parámetro, avisa en la consola qué se
          está repitiendo antes de que la pestaña se cuelgue.

          El `Suspense` es obligatorio: `useSearchParams` sin él obliga a
          Next a renderizar toda la ruta en el cliente. */}
      <GuardiaSesion />
      <RegistradorErrores usuarioId={perfil.id} />
      <Suspense fallback={children}>
        <Vigilante>{children}</Vigilante>
      </Suspense>
    </AppShell>
    </MemoriaUsuario>
  )
}

function AvisoCuenta({ titulo, mensaje, recargar }: { titulo: string; mensaje: string; recargar?: boolean }) {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-4 px-6 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-xl">
        ⏳
      </div>
      <h1 className="text-lg font-semibold text-slate-900">{titulo}</h1>
      <p className="max-w-sm text-sm text-slate-500">{mensaje}</p>
      {recargar && (
        <a
          href=""
          className="inline-flex min-h-11 items-center rounded-xl bg-slate-900 px-5 text-sm font-medium text-white"
        >
          Reintentar
        </a>
      )}
      <LogoutButton />
    </div>
  )
}
