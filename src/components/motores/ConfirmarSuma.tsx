'use client'

/**
 * Ventana flotante «Revisa antes de guardar» (diseño 2026-12-04): muestra la suma del tanque («hoy recibes 100 y tenías 43 →
 * quedarán 143 gal») y los avisos de cuadre. No aparece para el administrador ni para quien tenga «Registrar sin alertas de cuadre».
 * Uso: `const { pedir, dialogo } = useConfirmarSuma()`; en `construir`: `if (!(await pedir({...}))) return 'Revisa los datos.'`.
 */

import { useCallback, useRef, useState } from 'react'
import { Boton } from '@/components/ui/Primitivos'
import { Modal } from '@/components/ui/Modal'
import type { AvisoCuadre } from '@/lib/motores/cuadre'

export type PedidoSuma = {
  titulo: string
  /** Líneas de la suma, de arriba abajo; la última se resalta (el resultado). */
  lineas: { texto: string; valor: string }[]
  avisos: AvisoCuadre[]
  /** Saldo (u otra cifra) con que se armó la cuenta: si cambia en vivo mientras la ventana está abierta, se avisa y no se confirma. */
  clave?: string
}

/** `claveViva`: la misma cifra que `clave` del pedido, leída en vivo (p. ej. el saldo del tanque que llega por Realtime). */
export function useConfirmarSuma(claveViva?: string) {
  const [pedido, setPedido] = useState<PedidoSuma | null>(null)
  const resolver = useRef<((v: boolean) => void) | null>(null)

  /** `pausa` (del formulario): mientras la ventana está abierta el botón de guardar NO dice «Guardando…». */
  const pedir = useCallback((p: PedidoSuma, pausa?: (enPausa: boolean) => void) => {
    return new Promise<boolean>((res) => {
      // Si el teclado del teléfono está abierto (campo de galones con el foco), el primer toque solo lo cerraba y la ventana
      // se movía: el toque caía fuera de «Sí, es correcto». Se quita el foco ANTES de abrirla.
      if (typeof document !== 'undefined') (document.activeElement as HTMLElement | null)?.blur?.()
      pausa?.(true)
      resolver.current = (v) => {
        pausa?.(false)
        res(v)
      }
      setPedido(p)
    })
  }, [])

  const cerrar = useCallback((v: boolean) => {
    resolver.current?.(v)
    resolver.current = null
    setPedido(null)
  }, [])

  const cambio = pedido?.clave !== undefined && claveViva !== undefined && claveViva !== pedido.clave
  const dialogo = pedido ? (
    <Modal abierto titulo="Revisa antes de guardar" onCerrar={() => cerrar(false)}>
      <div className="flex flex-col gap-3" data-confirmar-suma>
        <p className="text-base font-semibold text-slate-900">{pedido.titulo}</p>
        <dl className="flex flex-col gap-1 rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
          {pedido.lineas.map((l, i) => (
            <div key={i} className={`flex items-baseline justify-between gap-3 ${i === pedido.lineas.length - 1 ? 'border-t border-slate-200 pt-2 text-lg font-bold text-slate-900' : 'text-sm text-slate-700'}`}>
              <dt>{l.texto}</dt>
              <dd className="tabular-nums" data-suma-valor={i}>{l.valor}</dd>
            </div>
          ))}
        </dl>
        {pedido.avisos.map((a) => (
          <p key={a.codigo} className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900 ring-1 ring-inset ring-amber-600/30" data-aviso-cuadre={a.codigo} role="alert">
            {a.texto}
          </p>
        ))}
        {cambio ? (
          <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-900 ring-1 ring-inset ring-red-600/30" role="alert" data-suma-cambio>
            El tanque cambió mientras revisabas (otra persona guardó algo). Regresa y revisa la cuenta.
          </p>
        ) : (
          <Boton className="min-h-14 w-full text-base" onClick={() => cerrar(true)} data-confirmar-suma-si>
            Sí, es correcto
          </Boton>
        )}
        <Boton variante="fantasma" className="min-h-11" onClick={() => cerrar(false)} data-confirmar-suma-no>
          Regresar y revisar
        </Boton>
      </div>
    </Modal>
  ) : null

  return { pedir, dialogo }
}
