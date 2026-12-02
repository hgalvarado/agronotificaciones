'use client'

/**
 * «Así ve su menú»: el menú real de una persona, armado con la MISMA regla que usa su teléfono (`construirMenu`):
 * junta el menú de cada uno de sus roles (el principal primero) y deja solo lo que sus permisos le dejan abrir.
 * Lee lo GUARDADO en la base (permisos de la persona y menús de los roles). Si quien mira no puede leer los menús
 * (no tiene «Diseñar menú»), no muestra nada.
 */

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Esqueleto } from '@/components/ui/Primitivos'
import { IconoMenu } from '@/components/ui/iconosMenu'
import { PANTALLAS_CATALOGO } from '@/lib/catalogos/grupos'
import type { PantallaDeMenu } from '@/lib/navegacion/menuBase'
import { construirMenu, tieneDesde, type MenuDeRol, type NodoMenu } from '@/lib/navegacion/menuRol'

type FilaMenu = { rol_id: number; nodos: NodoMenu[]; inicio: string | null; incluir_resto: boolean }
type Estado = { permisos: string[]; menus: FilaMenu[] } | 'no-disponible' | null

export function MenuDePersona({
  perfilId,
  rolPrincipal,
  rolesIds,
  pantallasMenu,
}: {
  perfilId: string
  rolPrincipal: number
  rolesIds: number[]
  pantallasMenu: PantallaDeMenu[]
}) {
  const [estado, setEstado] = useState<Estado>(null)

  useEffect(() => {
    let vivo = true
    const supabase = createClient()
    void Promise.all([supabase.rpc('fn_permisos_de_perfil', { p_perfil: perfilId }), supabase.rpc('fn_menus_roles')]).then(
      ([perm, menus]) => {
        if (!vivo) return
        if (perm.error || menus.error) return setEstado('no-disponible')
        setEstado({
          permisos: ((perm.data as { recurso: string; accion: string }[] | null) ?? []).map((p) => `${p.recurso}:${p.accion}`),
          menus: (menus.data as FilaMenu[] | null) ?? [],
        })
      },
    )
    return () => {
      vivo = false
    }
  }, [perfilId])

  const menu = useMemo(() => {
    if (!estado || estado === 'no-disponible') return null
    const ids = Array.from(new Set([rolPrincipal, ...rolesIds]))
    const deRol: MenuDeRol[] = ids.map((id) => {
      const m = estado.menus.find((x) => x.rol_id === id)
      return { rol_id: id, principal: id === rolPrincipal, disenado: !!m, nodos: m?.nodos ?? null, inicio: m?.inicio ?? null, incluir_resto: m?.incluir_resto ?? true }
    })
    return construirMenu({ menus: deRol, tiene: tieneDesde(estado.permisos), pantallasMenu, pantallasCatalogo: PANTALLAS_CATALOGO })
  }, [estado, rolPrincipal, rolesIds, pantallasMenu])

  if (estado === 'no-disponible') return <p className="text-xs text-slate-400" data-menu-persona="no-disponible">No se pudo leer el menú de esta persona.</p>
  if (estado === null || !menu) return <Esqueleto className="h-20 w-full" />

  return (
    <div data-menu-persona="listo">
      {menu.entradas.length === 0 ? (
        <p className="text-sm text-amber-700">Con sus permisos no vería nada en el menú.</p>
      ) : (
        <ul className="flex flex-col gap-0.5">
          {menu.entradas.map((e) => (
            <li key={e.href} data-menu-persona-entrada={e.etiqueta}>
              <span className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm font-medium text-slate-700">
                <IconoMenu nombre={e.icono} className="h-4 w-4 text-slate-400" />
                {e.etiqueta}
              </span>
              {e.hijos && e.hijos.length > 1 && (
                <ul className="ml-6 border-l border-slate-200 pl-2">
                  {e.hijos.map((h) => (
                    <li key={h.href} className="py-1 text-xs text-slate-500">{h.etiqueta}</li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
