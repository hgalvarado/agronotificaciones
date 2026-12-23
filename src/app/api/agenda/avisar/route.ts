import { NextResponse, type NextRequest } from 'next/server'
import webpush from 'web-push'
import { timingSafeEqual } from 'node:crypto'
import { createAdminClient } from '@/lib/supabase/admin'

/**
 * Envía el aviso diario de «Mi agenda» de análisis. Lo llama pg_cron (sql/251) solo cuando a alguien le toca.
 * Sin sesión: la protege el mismo secreto del despacho de alertas. La base marca cada hueco como atendido antes de devolverlo,
 * así que llamar de más no repite avisos.
 */
export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

type Envio = { suscripcion_id: string; endpoint: string; p256dh: string; auth: string }
type Aviso = { titulo: string; cuerpo: string; envios: Envio[] }

function secretoValido(recibido: string | null): boolean {
  const esperado = process.env.PUSH_DESPACHO_SECRETO
  if (!esperado || !recibido) return false
  const a = Buffer.from(recibido)
  const b = Buffer.from(esperado)
  return a.length === b.length && timingSafeEqual(a, b)
}

export async function POST(req: NextRequest) {
  if (!secretoValido(req.headers.get('x-despacho-secreto'))) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  const publica = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  const privada = process.env.VAPID_PRIVATE_KEY
  const asunto = process.env.VAPID_SUBJECT
  if (!publica || !privada || !asunto) return NextResponse.json({ error: 'Faltan las llaves VAPID en el servidor' }, { status: 503 })
  webpush.setVapidDetails(asunto, publica, privada)

  const db = createAdminClient()
  const { data, error } = await db.rpc('fn_agm_agenda_plan_avisos')
  if (error) return NextResponse.json({ error: 'No se pudo armar el aviso' }, { status: 500 })

  let enviados = 0
  let fallos = 0
  for (const aviso of (data ?? []) as Aviso[]) {
    const payload = JSON.stringify({ titulo: aviso.titulo.slice(0, 60), cuerpo: aviso.cuerpo.slice(0, 160), url: '/agrometricas/analisis?avisos=1', tag: 'agenda-analisis' })
    for (const e of aviso.envios) {
      try {
        await webpush.sendNotification({ endpoint: e.endpoint, keys: { p256dh: e.p256dh, auth: e.auth } }, payload, { TTL: 6 * 3600, urgency: 'high' })
        enviados++
      } catch (err) {
        fallos++
        const codigo = (err as { statusCode?: number }).statusCode
        // El teléfono ya no existe: no volver a intentarlo.
        if (codigo === 404 || codigo === 410) await db.from('push_suscripciones').update({ activa: false }).eq('id', e.suscripcion_id)
      }
    }
  }
  return NextResponse.json({ enviados, fallos })
}
