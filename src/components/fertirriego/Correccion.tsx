'use client'

/**
 * «Corregir» (sql/170): el MISMO formulario del registro, ya lleno, dentro de este contexto. MarcoRegistro lo lee y:
 *   - pide el motivo (obligatorio) y el permiso «Corregir» (no la custodia);
 *   - guarda EN LÍNEA con fn_fert_corregir (no por la cola sin señal);
 *   - conserva el ejecutor original y lo que el formulario no muestra (`fijos`).
 * También: el detalle «Corregido» (antes → después) para las correcciones visibles.
 */

import { createContext, useContext, type ReactNode } from 'react'
import { cambiosDe, type CorreccionVisible, type LlamadaCorregir, type Resolutor, type TipoCorregible } from '@/lib/fertirriego/corregir'
import { formatearFechaHoraCorta } from '@/lib/estados'

export type ContextoCorreccion = {
  tipo: TipoCorregible
  /** null solo en las horas (se buscan por turno y día originales, en `extra`). */
  documentoId: string | null
  /** Quien ejecutó el original (no cambia por corregir). */
  ejecutor?: string | null
  /** Lo del original que el formulario no tiene (comentario, hora del conteo, lugar). */
  fijos?: Record<string, unknown>
  /** Datos extra para la base (horas: turno y día originales). */
  extra?: Record<string, unknown>
  /** El administrador corrige sin escribir motivo (no deja huella). */
  motivoOpcional?: boolean
  enviar: (llamada: LlamadaCorregir) => Promise<void>
}

const Contexto = createContext<ContextoCorreccion | null>(null)

export function ProveedorCorreccion({ valor, children }: { valor: ContextoCorreccion | null; children: ReactNode }) {
  return <Contexto.Provider value={valor}>{children}</Contexto.Provider>
}

/** null = registro normal. */
export function useCorreccion(): ContextoCorreccion | null {
  return useContext(Contexto)
}

/** Lo que cambió en una corrección visible: quién, cuándo, motivo y cada campo antes → después. */
export function DetalleCorreccion({ correccion, resolutor }: { correccion: CorreccionVisible; resolutor: Resolutor }) {
  const cambios = cambiosDe(correccion, resolutor)
  return (
    <div className="rounded-xl bg-sky-50 p-3 text-sm text-sky-900 ring-1 ring-inset ring-sky-200" data-detalle-correccion>
      <p className="font-semibold">
        Corregido por {correccion.corregido_por_nombre ?? 'persona sin nombre'} · {formatearFechaHoraCorta(correccion.corregido_en)}
      </p>
      <p className="break-words text-xs">Motivo: {correccion.motivo}</p>
      {cambios.length > 0 && (
        <ul className="mt-2 flex flex-col gap-1 text-xs" data-cambios-correccion>
          {cambios.map((c) => (
            <li key={c.campo} className="break-words" data-cambio={c.campo}>
              <span className="font-semibold">{c.etiqueta}:</span> <span className="line-through opacity-70">{c.antes}</span> → <strong>{c.despues}</strong>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
