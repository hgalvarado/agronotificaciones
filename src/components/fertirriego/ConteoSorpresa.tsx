'use client'

/**
 * Conteo sorpresa (sql/240). El administrador le pide a una estación que cuente; el estacionero ve un aviso, escribe lo que HAY (sin ver lo que
 * dice el sistema) y lo envía. La base compara: si cuadra, se cierra sola; si no, NO cambia ningún saldo: queda un pendiente para el administrador,
 * que pone la causa y decide si ajusta. Necesita señal (la comparación la hace el servidor, no el teléfono).
 *   · AvisoConteoPedido: el aviso que ve quien cuenta + su formulario.
 *   · ConteosPedidos: lo que ve el administrador en «Revisar» (pedir, cancelar, resolver diferencias).
 */

import { useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Alerta, AreaTexto, Boton } from '@/components/ui/Primitivos'
import { Modal } from '@/components/ui/Modal'
import { cantidad } from '@/lib/fertirriego/calculos'
import { useLlamadaRpc } from '@/lib/motores/useLlamadaRpc'
import { formatearFechaHoraCorta } from '@/lib/estados'
import type { Estacion } from '@/lib/fertirriego/tipos'

type ProductoContar = { material_id: string; nombre: string; codigo: string | null; unidad: string | null }
type Pendiente = { id: string; nota: string | null; pedido_en: string; productos: ProductoContar[] }
type LineaConteo = { material_id: string; nombre: string; unidad: string | null; sistema: number; contado: number; diferencia: number; causa: string | null; ajustado: boolean }
type PedidoRevision = {
  id: string
  estado: 'PENDIENTE' | 'CUADRA' | 'DIFERENCIA' | 'RESUELTO' | 'CANCELADO'
  nota: string | null
  pedido_en: string
  pedido_por: string | null
  respondido_en: string | null
  respondido_por: string | null
  comentario: string | null
  productos: number
  lineas: LineaConteo[]
}
type Revision = { puede_resolver: boolean; pedidos: PedidoRevision[] }

const CAUSAS = ['Entrega sin registrar', 'Error en saldo inicial o conteo', 'Dosis mayor a la planificada', 'Otra causa']
const num = (n: number) => cantidad(Number(n))

/* ------------------------------------------------------------------ */
/* Quien cuenta                                                        */
/* ------------------------------------------------------------------ */

export function AvisoConteoPedido({ estacion }: { estacion: Estacion }) {
  const args = useMemo(() => ({ p_estacion: estacion.id }), [estacion.id])
  const { datos, recargar } = useLlamadaRpc<Pendiente[]>('fn_fert_conteo_pendientes', args)
  const [abierto, setAbierto] = useState<Pendiente | null>(null)

  // Al volver a la aplicación (o llegar el aviso) se vuelve a mirar: es una consulta mínima, no baja ningún estado
  // bucle-ok: `recargar` es estable (useCallback sin dependencias) y solo se llama al volver a la pantalla, no al terminar la consulta
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState === 'visible') recargar()
    }
    document.addEventListener('visibilitychange', alVolver)
    return () => document.removeEventListener('visibilitychange', alVolver)
  }, [recargar])

  const pendientes = Array.isArray(datos) ? datos : []
  if (pendientes.length === 0 && !abierto) return null
  return (
    <>
      {pendientes.map((p) => (
        <button
          key={p.id}
          type="button"
          onClick={() => setAbierto(p)}
          className="flex min-h-14 w-full items-center gap-3 rounded-2xl border-2 border-sky-600 bg-sky-50 px-4 py-2 text-left"
          data-conteo-pedido
        >
          <span aria-hidden className="text-2xl">📋</span>
          <span className="min-w-0 flex-1">
            <span className="block text-base font-semibold text-slate-900">Te pidieron contar</span>
            <span className="block text-sm text-slate-900">{p.nota ?? `${p.productos.length} productos · cuenta lo que hay`}</span>
          </span>
          <span className="rounded-xl bg-sky-700 px-3 py-2 text-sm font-semibold text-white">Contar</span>
        </button>
      ))}
      {abierto && (
        <FormConteoPedido
          pedido={abierto}
          estacion={estacion}
          onCerrar={() => setAbierto(null)}
          onEnviado={() => {
            setAbierto(null)
            recargar()
          }}
        />
      )}
    </>
  )
}

function FormConteoPedido({ pedido, estacion, onCerrar, onEnviado }: { pedido: Pendiente; estacion: Estacion; onCerrar: () => void; onEnviado: () => void }) {
  const supabase = useMemo(() => createClient(), [])
  const [valores, setValores] = useState<Record<string, string>>({})
  const [comentario, setComentario] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [listo, setListo] = useState(false)

  const faltan = pedido.productos.filter((p) => !/^\s*\d+([.,]\d+)?\s*$/.test(valores[p.material_id] ?? ''))

  async function enviar() {
    if (faltan.length > 0) {
      setError(`Falta contar: ${faltan.slice(0, 3).map((p) => p.nombre).join(', ')}${faltan.length > 3 ? '…' : ''}. Escribe 0 si no hay.`)
      return
    }
    setEnviando(true)
    setError(null)
    const { error: e } = await supabase.rpc('fn_fert_conteo_responder', {
      p_pedido: pedido.id,
      p_lineas: pedido.productos.map((p) => ({ material_id: p.material_id, cantidad_real: (valores[p.material_id] ?? '').replace(',', '.').trim() })),
      p_comentario: comentario.trim() || null,
    })
    setEnviando(false)
    if (e) {
      setError(/fetch|network|Failed|Load failed/i.test(e.message) || !navigator.onLine ? 'Sin señal: el conteo se envía con conexión. Tus cantidades siguen aquí.' : e.message)
      return
    }
    setListo(true)
  }

  return (
    <Modal
      abierto
      onCerrar={listo ? onEnviado : onCerrar}
      titulo={`Contar · ${estacion.nombre}`}
      fondoSuave
      pie={
        listo ? (
          <Boton className="min-h-12 w-full" onClick={onEnviado}>Listo</Boton>
        ) : (
          <Boton className="min-h-12 w-full" disabled={enviando} onClick={() => void enviar()} data-enviar-conteo>
            {enviando ? 'Enviando…' : 'Enviar conteo'}
          </Boton>
        )
      }
    >
      {listo ? (
        <div className="flex flex-col items-center gap-2 py-6 text-center" data-conteo-enviado>
          <span aria-hidden className="text-5xl">✓</span>
          <p className="text-lg font-semibold text-slate-900">Conteo enviado</p>
          <p className="text-sm text-slate-900">Gracias. Lo revisa el administrador.</p>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {error && <Alerta tono="rojo">{error}</Alerta>}
          <p className="text-sm font-semibold text-slate-900">Escribe lo que HAY en la bodega ahora. Si no hay, escribe 0.</p>
          {pedido.productos.map((p) => (
            <label key={p.material_id} className="flex flex-col gap-1 rounded-2xl border border-slate-300 bg-white p-3">
              <span className="text-base font-semibold text-slate-900">{p.nombre}</span>
              <span className="flex items-center gap-2">
                <input
                  inputMode="decimal"
                  value={valores[p.material_id] ?? ''}
                  onChange={(e) => setValores((v) => ({ ...v, [p.material_id]: e.target.value }))}
                  placeholder="Escribe"
                  aria-label={`Cantidad de ${p.nombre}`}
                  className="min-h-12 w-full rounded-xl border-2 border-slate-400 px-3 text-right text-xl font-semibold"
                  data-contado={p.material_id}
                />
                <span className="w-12 text-sm font-semibold uppercase text-slate-800">{p.unidad ?? ''}</span>
              </span>
            </label>
          ))}
          <AreaTexto rows={2} value={comentario} onChange={(e) => setComentario(e.target.value)} placeholder="¿Algo que quieras decir? (opcional)" />
        </div>
      )}
    </Modal>
  )
}

/* ------------------------------------------------------------------ */
/* Administrador                                                       */
/* ------------------------------------------------------------------ */

const ETIQUETA: Record<PedidoRevision['estado'], { texto: string; clase: string }> = {
  PENDIENTE: { texto: 'Esperando', clase: 'bg-amber-100 text-amber-950' },
  CUADRA: { texto: 'Cuadra', clase: 'bg-emerald-100 text-emerald-950' },
  DIFERENCIA: { texto: 'Con diferencias', clase: 'bg-red-100 text-red-950' },
  RESUELTO: { texto: 'Resuelto', clase: 'bg-slate-200 text-slate-900' },
  CANCELADO: { texto: 'Cancelado', clase: 'bg-slate-200 text-slate-900' },
}

export function ConteosPedidos({ estacion, productos }: { estacion: Estacion; productos: { material_id: string; nombre: string }[] }) {
  const supabase = useMemo(() => createClient(), [])
  const args = useMemo(() => ({ p_estacion: estacion.id }), [estacion.id])
  const { datos, error, recargar } = useLlamadaRpc<Revision>('fn_fert_conteo_revision', args)
  const [pidiendo, setPidiendo] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)

  // Sin permiso para pedir conteos esta sección no existe
  if (error || !datos) return null

  async function cancelar(id: string) {
    const { error: e } = await supabase.rpc('fn_fert_conteo_cancelar', { p_pedido: id })
    setAviso(e ? e.message : 'Conteo cancelado.')
    recargar()
  }

  const hayPendiente = datos.pedidos.some((p) => p.estado === 'PENDIENTE')
  return (
    <section className="flex flex-col gap-2" data-conteos-pedidos>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold text-slate-900">Conteos pedidos</h3>
        <Boton className="min-h-11" disabled={hayPendiente} onClick={() => setPidiendo(true)} data-pedir-conteo>
          Pedir conteo
        </Boton>
      </div>
      {hayPendiente && <p className="text-sm text-slate-900">Ya hay un conteo esperando respuesta en esta estación.</p>}
      {aviso && <Alerta tono="ambar">{aviso}</Alerta>}
      {datos.pedidos.length === 0 && <p className="text-sm text-slate-900">Todavía no has pedido ningún conteo aquí.</p>}
      {datos.pedidos.map((p) => (
        <TarjetaPedido key={p.id} pedido={p} puedeResolver={datos.puede_resolver} onCancelar={() => void cancelar(p.id)} onCambio={recargar} />
      ))}
      {pidiendo && (
        <FormPedir
          estacion={estacion}
          productos={productos}
          onCerrar={() => setPidiendo(false)}
          onPedido={() => {
            setPidiendo(false)
            setAviso('Listo: se le avisó a la estación.')
            recargar()
          }}
        />
      )}
    </section>
  )
}

function FormPedir({ estacion, productos, onCerrar, onPedido }: { estacion: Estacion; productos: { material_id: string; nombre: string }[]; onCerrar: () => void; onPedido: () => void }) {
  const supabase = useMemo(() => createClient(), [])
  const [elegidos, setElegidos] = useState<string[]>([])
  const [nota, setNota] = useState('')
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function pedir() {
    setTrabajando(true)
    setError(null)
    const { error: e } = await supabase.rpc('fn_fert_conteo_pedir', { p_estacion: estacion.id, p_materiales: elegidos.length ? elegidos : null, p_nota: nota.trim() || null })
    setTrabajando(false)
    if (e) return setError(e.message)
    onPedido()
  }

  return (
    <Modal abierto onCerrar={onCerrar} titulo={`Pedir conteo · ${estacion.nombre}`} fondoSuave pie={<Boton className="min-h-12 w-full" disabled={trabajando} onClick={() => void pedir()}>{trabajando ? 'Enviando…' : 'Pedir conteo'}</Boton>}>
      <div className="flex flex-col gap-3">
        {error && <Alerta tono="rojo">{error}</Alerta>}
        <p className="text-sm font-semibold text-slate-900">La estación recibe un aviso y cuenta SIN ver lo que dice el sistema.</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Productos a contar" data-productos-conteo>
          <button
            type="button"
            aria-pressed={elegidos.length === 0}
            onClick={() => setElegidos([])}
            className={`min-h-11 rounded-xl border-2 px-3 text-sm font-semibold ${elegidos.length === 0 ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-400 bg-white text-slate-900'}`}
          >
            {elegidos.length === 0 ? '✓ ' : ''}Todos los productos
          </button>
          {productos.map((p) => {
            const si = elegidos.includes(p.material_id)
            return (
              <button
                key={p.material_id}
                type="button"
                aria-pressed={si}
                onClick={() => setElegidos((e) => (si ? e.filter((x) => x !== p.material_id) : [...e, p.material_id]))}
                className={`min-h-11 rounded-xl border-2 px-3 text-sm font-semibold ${si ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-slate-400 bg-white text-slate-900'}`}
              >
                {si ? '✓ ' : ''}{p.nombre}
              </button>
            )
          })}
        </div>
        <AreaTexto rows={2} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Mensaje para la estación (opcional)" />
      </div>
    </Modal>
  )
}

function TarjetaPedido({ pedido, puedeResolver, onCancelar, onCambio }: { pedido: PedidoRevision; puedeResolver: boolean; onCancelar: () => void; onCambio: () => void }) {
  const supabase = useMemo(() => createClient(), [])
  const et = ETIQUETA[pedido.estado]
  const [causa, setCausa] = useState<Record<string, string>>({})
  const [trabajando, setTrabajando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function resolver(l: LineaConteo, ajustar: boolean) {
    const c = causa[l.material_id]
    if (!c) return setError('Elige primero la causa de la diferencia.')
    setTrabajando(true)
    setError(null)
    const { error: e } = await supabase.rpc('fn_fert_conteo_resolver', { p_pedido: pedido.id, p_material: l.material_id, p_causa: c, p_ajustar: ajustar })
    setTrabajando(false)
    if (e) return setError(e.message)
    onCambio()
  }

  return (
    <div className="rounded-2xl border border-slate-300 bg-white p-3" data-pedido-conteo={pedido.estado}>
      <div className="flex items-center justify-between gap-2">
        <span className={`rounded-full px-3 py-1 text-sm font-semibold ${et.clase}`}>{et.texto}</span>
        <span className="text-sm text-slate-900">{formatearFechaHoraCorta(pedido.pedido_en)}</span>
      </div>
      <p className="mt-1 text-sm text-slate-900">
        Lo pidió {pedido.pedido_por ?? '—'} · {pedido.productos} producto(s)
        {pedido.respondido_en ? ` · lo contó ${pedido.respondido_por ?? '—'} el ${formatearFechaHoraCorta(pedido.respondido_en)}` : ''}
      </p>
      {pedido.nota && <p className="text-sm text-slate-900">«{pedido.nota}»</p>}
      {pedido.comentario && <p className="text-sm italic text-slate-900">Comentó: {pedido.comentario}</p>}
      {error && <Alerta tono="rojo">{error}</Alerta>}
      {pedido.estado === 'PENDIENTE' && (
        <Boton variante="secundario" className="mt-2 min-h-11" onClick={onCancelar}>Cancelar el pedido</Boton>
      )}
      {pedido.lineas.length > 0 && (
        <div className="mt-2 flex flex-col gap-2">
          {pedido.lineas.map((l) => {
            const dif = Math.abs(l.diferencia) > 0.001
            return (
              <div key={l.material_id} className={`rounded-xl border p-2 ${dif && !l.causa ? 'border-red-500' : 'border-slate-200'}`}>
                <p className="text-sm font-semibold text-slate-900">{l.nombre}</p>
                <p className="text-sm text-slate-900">
                  Sistema {num(l.sistema)} · Contó {num(l.contado)}
                  {dif ? <strong className={l.diferencia < 0 ? 'text-red-800' : 'text-sky-800'}> · {l.diferencia > 0 ? '+' : ''}{num(l.diferencia)} {l.unidad ?? ''}</strong> : ' · ✓ cuadra'}
                </p>
                {dif && l.causa && <p className="text-sm text-slate-900">Causa: {l.causa}{l.ajustado ? ' · saldo ajustado' : ' · saldo sin cambios'}</p>}
                {dif && !l.causa && puedeResolver && pedido.estado === 'DIFERENCIA' && (
                  <div className="mt-1 flex flex-col gap-2">
                    <div className="flex flex-wrap gap-1.5">
                      {CAUSAS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          aria-pressed={causa[l.material_id] === c}
                          onClick={() => setCausa((x) => ({ ...x, [l.material_id]: x[l.material_id] === c ? '' : c }))}
                          className={`min-h-11 rounded-xl border-2 px-3 text-sm font-semibold ${causa[l.material_id] === c ? 'border-slate-900 bg-slate-900 text-white' : 'border-slate-400 bg-white text-slate-900'}`}
                        >
                          {causa[l.material_id] === c ? '✓ ' : ''}{c}
                        </button>
                      ))}
                    </div>
                    <div className="flex gap-2">
                      <Boton className="min-h-11 flex-1" disabled={trabajando} onClick={() => void resolver(l, true)}>Ajustar saldo</Boton>
                      <Boton variante="secundario" className="min-h-11 flex-1" disabled={trabajando} onClick={() => void resolver(l, false)}>Dejar saldo igual</Boton>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
