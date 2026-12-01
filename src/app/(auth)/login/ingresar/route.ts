import { NextResponse, type NextRequest } from 'next/server'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { normalizarUsuario, problemaUsuario } from '@/lib/usuarios/alias'
import { FrenoIntentos } from '@/lib/auth/frenoIntentos'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * Entrar con el USUARIO corto («Usuario (AGL)», sql/174) en vez del correo.
 *
 * Vive bajo /login a propósito: el proxy deja pasar sin sesión todo lo que empieza por /login (una ruta /api/… sin
 * sesión se manda al login).
 *
 *   1. El usuario se resuelve a su correo AQUÍ, con la llave de servicio (`fn_correo_por_usuario`, que anon y
 *      authenticated no pueden llamar). El navegador nunca recibe el correo.
 *   2. Se entra con Supabase en el servidor (`@supabase/ssr`): las cookies de sesión quedan en la respuesta, igual
 *      que las escribe el login por correo. El formulario luego hace la misma carga completa a «/».
 *   3. Exista o no el usuario, la respuesta es la misma: «Usuario o contraseña incorrectos» (y, si no existe, una
 *      espera parecida a la de Supabase, para que el tiempo no lo delate).
 *   4. Cuentas inactivas: la función solo responde por perfiles activos; el bloqueo de Auth (ban) lo aplica Supabase
 *      como hoy.
 *   5. Freno: 5 fallas por IP+usuario o 20 por IP en 10 minutos → «Demasiados intentos».
 *   6. Solo JSON y del mismo origen: un formulario de otro sitio no puede hacer entrar a alguien con otra cuenta.
 */

const GENERICO = 'Usuario o contraseña incorrectos.'
const DIEZ_MIN = 10 * 60 * 1000
const frenoUsuario = new FrenoIntentos({ maxFallas: 5, ventanaMs: DIEZ_MIN })
const frenoIp = new FrenoIntentos({ maxFallas: 20, ventanaMs: DIEZ_MIN })

function respuesta(error: string | null, status = 200) {
  return NextResponse.json(error ? { error } : { ok: true }, { status, headers: { 'Cache-Control': 'no-store' } })
}

/** Espera parecida a un ingreso real (300–500 ms) cuando el usuario no existe. */
function esperaPareja(): Promise<void> {
  return new Promise((r) => setTimeout(r, 300 + Math.floor(Math.random() * 200)))
}

function ipDe(request: NextRequest): string {
  const xff = request.headers.get('x-forwarded-for')
  return (xff?.split(',')[0] ?? request.headers.get('x-real-ip') ?? 'sin-ip').trim() || 'sin-ip'
}

function mismoOrigen(request: NextRequest): boolean {
  const origen = request.headers.get('origin')
  if (!origen) return false
  try {
    return new URL(origen).host === (request.headers.get('x-forwarded-host') ?? request.headers.get('host'))
  } catch {
    return false
  }
}

export async function POST(request: NextRequest) {
  if (!(request.headers.get('content-type') ?? '').includes('application/json') || !mismoOrigen(request)) {
    return respuesta('Solicitud no válida.', 400)
  }

  let cuerpo: { usuario?: unknown; password?: unknown }
  try {
    cuerpo = await request.json()
  } catch {
    return respuesta('Solicitud no válida.', 400)
  }
  const usuario = normalizarUsuario(typeof cuerpo.usuario === 'string' ? cuerpo.usuario : '')
  const password = typeof cuerpo.password === 'string' ? cuerpo.password : ''

  const ip = ipDe(request)
  const claveUsuario = `${ip}|${usuario}`
  if (frenoIp.bloqueado(ip) || frenoUsuario.bloqueado(claveUsuario)) {
    return respuesta('Demasiados intentos. Espera unos minutos.', 429)
  }
  const fallar = async () => {
    frenoIp.registrarFalla(ip)
    frenoUsuario.registrarFalla(claveUsuario)
    return respuesta(GENERICO, 401)
  }

  // Un usuario con formato imposible no existe: misma respuesta y misma espera.
  if (!usuario || !password || problemaUsuario(usuario)) {
    await esperaPareja()
    return fallar()
  }

  let correo: string | null = null
  try {
    const { data, error } = await createAdminClient().rpc('fn_correo_por_usuario', { p_usuario: usuario })
    if (error) return respuesta('No se pudo entrar. Intenta de nuevo en un momento.', 503)
    correo = typeof data === 'string' && data ? data : null
  } catch {
    return respuesta('No se pudo entrar. Intenta de nuevo en un momento.', 503)
  }

  if (!correo) {
    await esperaPareja()
    return fallar()
  }

  try {
    const supabase = await createClient()
    const { error } = await supabase.auth.signInWithPassword({ email: correo, password })
    if (error) {
      // Contraseña mala, cuenta bloqueada (ban) o sin confirmar: lo mismo que «no existe».
      if (error.status === 400 || error.code === 'invalid_credentials' || error.code === 'user_banned') return fallar()
      return respuesta('No se pudo entrar. Intenta de nuevo en un momento.', 503)
    }
  } catch {
    return respuesta('No se pudo entrar. Revisa la conexión.', 503)
  }

  frenoUsuario.limpiar(claveUsuario)
  return respuesta(null)
}
