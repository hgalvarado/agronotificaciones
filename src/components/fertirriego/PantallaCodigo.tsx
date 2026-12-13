'use client'

/**
 * El código de entrega de quien ENTREGA la estación: UN solo código de 6 dígitos que vale 24 horas (sql/226). Se
 * genera una vez y se guarda en el teléfono mientras valga (abrir la pantalla otra vez muestra el MISMO código).
 * Se puede compartir por WhatsApp o copiar; el compañero lo escribe en «Recibir estación», aunque no haya señal.
 */

import { useEffect, useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Alerta, Boton } from '@/components/ui/Primitivos'
import { codigoEntregaEn, pasoEntregaDe, venceCodigoEntrega, type LlavePersona } from '@/lib/fertirriego/codigo'
import { aEntradaLocal } from '@/lib/fechas/zona'
import { crearTarjetaCodigo } from '@/lib/fertirriego/imagenCodigo'

/** «13/11 a las 12:10» (hora de Honduras). */
function cuando(ms: number): string {
  const [f, h] = aEntradaLocal(new Date(ms).toISOString()).split('T')
  return `${f.slice(8, 10)}/${f.slice(5, 7)} a las ${h}`
}

type Guardado = { valor: string; vence: number }

/** Se llama al hacer una entrega NUEVA o al cancelarla: el siguiente código se genera de nuevo (vale 24 h desde ese momento). */
export function olvidarCodigoEntrega(perfilId: string, estacion: string) {
  try {
    localStorage.removeItem(`fert_codigo_entrega:${perfilId}:${estacion}`)
  } catch {
    /* sin almacenamiento */
  }
}

export function PantallaCodigo({
  llave,
  estacion,
  onCerrar,
  onCancelarEntrega,
}: {
  llave: LlavePersona | null
  estacion: string
  onCerrar: () => void
  onCancelarEntrega?: () => void
}) {
  const [codigo, setCodigo] = useState<Guardado | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const clave = llave ? `fert_codigo_entrega:${llave.perfil_id}:${estacion}` : ''

  useEffect(() => {
    if (!llave) return
    let vivo = true
    void (async () => {
      const ahora = Date.now()
      try {
        const g = JSON.parse(localStorage.getItem(clave) ?? 'null') as Guardado | null
        // Mientras valga (con 30 min de margen), se muestra EL MISMO código
        if (g && /^\d{6}$/.test(g.valor) && g.vence > ahora + 30 * 60_000) {
          if (vivo) setCodigo(g)
          return
        }
      } catch {
        /* sin almacenamiento: se genera uno */
      }
      const nuevo: Guardado = { valor: await codigoEntregaEn(llave.llave, pasoEntregaDe(ahora)), vence: venceCodigoEntrega(ahora) }
      try {
        localStorage.setItem(clave, JSON.stringify(nuevo))
      } catch {
        /* igual se muestra */
      }
      if (vivo) setCodigo(nuevo)
    })()
    return () => {
      vivo = false
    }
  }, [llave, clave])

  const partido = codigo ? `${codigo.valor.slice(0, 3)} ${codigo.valor.slice(3)}` : '··· ···'
  const nombre = llave?.nombre ?? 'Tu compañero'
  const texto = codigo ? `${nombre} te está entregando la estación ${estacion}.\nTu código: ${partido}\nVale 24 horas (hasta el ${cuando(codigo.vence)}). Escríbelo en «Recibir estación».` : ''

  /** Manda una TARJETA (imagen) con «Fulano te está entregando la estación X» y el código; si el teléfono no puede mandar imágenes, el mismo mensaje en texto. */
  async function compartir() {
    if (!codigo) return
    try {
      const blob = await crearTarjetaCodigo({ nombre, estacion, codigo: codigo.valor, vence: cuando(codigo.vence) })
      if (blob && typeof navigator.canShare === 'function') {
        const archivo = new File([blob], `codigo-entrega-${codigo.valor}.png`, { type: 'image/png' })
        if (navigator.canShare({ files: [archivo] })) {
          await navigator.share({ files: [archivo], text: texto })
          return
        }
      }
      if (navigator.share) await navigator.share({ text: texto })
      else {
        await navigator.clipboard.writeText(texto)
        setAviso('Copiado. Pégalo en WhatsApp.')
      }
    } catch {
      /* cerró la ventana de compartir */
    }
  }
  async function copiar() {
    try {
      await navigator.clipboard.writeText(codigo?.valor ?? '')
      setAviso('Copiado.')
    } catch {
      setAviso('No se pudo copiar. Escríbelo.')
    }
  }

  return (
    <Modal
      abierto
      onCerrar={onCerrar}
      titulo={`Código de entrega · ${estacion}`}
      fondoSuave
      pie={
        <div className="flex gap-2">
          {onCancelarEntrega && (
            <Boton variante="secundario" className="min-h-14 flex-1" onClick={onCancelarEntrega} data-cancelar-entrega>
              Cancelar la entrega
            </Boton>
          )}
          <Boton className="min-h-14 flex-1 text-lg" onClick={onCerrar}>
            Listo
          </Boton>
        </div>
      }
    >
      {!llave ? (
        <Alerta tono="ambar">
          Este teléfono todavía no tiene tu llave de relevo. Ábrelo una vez con señal (después funciona sin señal) o pide a tu compañero que te
          reciba iniciando sesión en este teléfono.
        </Alerta>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="rounded-md border-2 border-dashed border-slate-400 bg-white px-4 py-5 text-center shadow-sm">
            <p className="text-lg font-bold leading-snug text-slate-900" data-frase-codigo>
              <span className="font-extrabold">{nombre}</span> te está entregando la estación <span className="font-extrabold text-brand-800">{estacion}</span>
            </p>
            <p className="mt-2 text-sm font-extrabold uppercase tracking-widest text-slate-700">Tu código</p>
            <p className="my-2 font-mono text-6xl font-extrabold tracking-[0.15em] text-slate-900" data-codigo-relevo={codigo?.valor ?? ''} aria-live="polite">
              {partido}
            </p>
            <p className="text-base font-bold text-slate-900">Vale 24 horas</p>
            {codigo && <p className="text-base text-slate-700" data-vence-codigo>Hasta el {cuando(codigo.vence)}</p>}
          </div>
          <p className="text-base text-slate-800">
            Mándalo por WhatsApp o déjalo escrito en la estación. Tu compañero lo escribe en <strong>«Recibir estación»</strong>. No lo compartas con nadie más.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <Boton className="min-h-14 text-base" onClick={() => void compartir()} disabled={!codigo} data-compartir-codigo>
              Compartir imagen
            </Boton>
            <Boton variante="secundario" className="min-h-14 text-base" onClick={() => void copiar()} disabled={!codigo} data-copiar-codigo>
              Copiar
            </Boton>
          </div>
          {aviso && <p className="text-center text-sm font-semibold text-slate-700">{aviso}</p>}
        </div>
      )}
    </Modal>
  )
}
