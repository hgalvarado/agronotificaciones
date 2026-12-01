import { NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { exigirPermiso } from '@/lib/permisos/portero'
import { normalizarUsuario, problemaUsuario } from '@/lib/usuarios/alias'

/**
 * GET /api/usuarios/disponible?usuario=pestrella&excluir=<id>
 * ¿Ese «Usuario (AGL)» está libre? Para la validación en vivo de la ficha de Usuarios (sql/174).
 * Solo quien puede crear o editar usuarios (matriz de Permisos). Mira TODAS las personas (también las que un jefe de
 * zona no ve): el usuario es único en todo el sistema. Solo dice libre/ocupado, nunca quién lo tiene.
 */
export async function GET(request: NextRequest) {
  const editar = await exigirPermiso('usuarios', 'editar')
  if (editar.denegado) {
    const crear = await exigirPermiso('usuarios', 'crear')
    if (crear.denegado) return crear.denegado
  }

  const usuario = normalizarUsuario(request.nextUrl.searchParams.get('usuario'))
  const excluir = request.nextUrl.searchParams.get('excluir') ?? ''
  if (!usuario) return NextResponse.json({ libre: true })
  const problema = problemaUsuario(usuario)
  if (problema) return NextResponse.json({ libre: false, problema })

  try {
    // La columna se guarda siempre en minúsculas (disparador de la 174): basta la igualdad.
    let q = createAdminClient().from('perfiles').select('id').eq('usuario', usuario).limit(1)
    if (/^[0-9a-f-]{36}$/i.test(excluir)) q = q.neq('id', excluir)
    const { data, error } = await q
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ libre: (data ?? []).length === 0 })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : 'Error inesperado.' }, { status: 500 })
  }
}
