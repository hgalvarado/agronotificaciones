'use client'

/**
 * sql/169 · El modo de acceso del módulo para los formularios (MarcoRegistro): en modo «zona» no se pide la custodia,
 * basta el permiso de la acción (la base hace la misma regla).
 *   - porZona: el módulo está en modo «zona».
 *   - permitido: el permiso del módulo para registrar (Motores lo da; Fertirriego usa el de la estación).
 */

import { createContext, useContext, type ReactNode } from 'react'

/** `permisos`: los permisos PROPIOS del módulo que mandan sobre los de la estación de Fertirriego (Motores: «anular»). */
export type ModoRegistro = { porZona: boolean; permitido?: boolean; permisos?: Partial<Record<'aplicar' | 'anular' | 'relevo' | 'trasladar' | 'autorizar_traslado', boolean>> }

const ModoAccesoContexto = createContext<ModoRegistro>({ porZona: false })

export function ProveedorModoAcceso({ valor, children }: { valor: ModoRegistro; children: ReactNode }) {
  return <ModoAccesoContexto.Provider value={valor}>{children}</ModoAccesoContexto.Provider>
}

export function useModoAcceso(): ModoRegistro {
  return useContext(ModoAccesoContexto)
}
