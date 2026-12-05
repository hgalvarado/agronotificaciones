import { NextResponse, type NextRequest } from 'next/server'
import { timingSafeEqual } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Revisa las aplicaciones del plan que ya tocaban y no se hicieron (alerta `aplicacion_pendiente`, sql/197).
 * Para un cron o AGL (el usuario lo activa después). Protegida por secreto en `x-despacho-secreto`
 * (PUSH_DESPACHO_SECRETO, el mismo de /api/push/despachar). Sin sesión. Una sola llamada a la base, sin bucles.
 * NO envía push: solo abre/resuelve alertas (el envío lo hace /api/push/despachar si el usuario lo activó).
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

function secretoValido(recibido: string | null): boolean {
  const esperado = process.env.PUSH_DESPACHO_SECRETO
  if (!esperado || !recibido) return false
  const a = Buffer.from(recibido)
  const b = Buffer.from(esperado)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function POST(req: NextRequest) {
  if (!secretoValido(req.headers.get('x-despacho-secreto'))) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  }
  const { data, error } = await createAdminClient().rpc('fn_fert_revisar_pendientes', { p_forzar: true })
  if (error) return NextResponse.json({ error: 'No se pudo revisar lo pendiente' }, { status: 500 })
  return NextResponse.json({ ok: true, ...(data as Record<string, unknown>) })
}
