'use client'

/**
 * Pestaña «Revisar» (sql/238): para quien revisa los saldos de una estación (administrador, auditor o quien tenga «Revisar saldos»).
 * Es de SOLO LECTURA sobre los movimientos: nada de aquí cambia un saldo. Dos vistas:
 *   1) los productos de la estación, los que están en negativo primero;
 *   2) la LÍNEA DE TIEMPO de un producto: cada movimiento en orden, con el saldo corriendo y marcado el momento en que pasó a negativo,
 *      quién lo hizo, cuándo ocurrió y cuándo se registró, y si usó la casilla «sin inventario» o una autorización con causa.
 * El administrador marca la estación «sin negativos» cuando todo está en 0 o más (la base hace cumplir la marca: ya no acepta negativos).
 * Necesita señal (es una consulta a la base). Las notas de la revisión quedan guardadas por producto.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import { Alerta, AreaTexto, Boton } from '@/components/ui/Primitivos'
import { IconChevronLeft, IconChevronRight } from '@/components/ui/Icons'
import { cantidad } from '@/lib/fertirriego/calculos'
import { formatearFechaHoraCorta } from '@/lib/estados'
import { useLlamadaRpc } from '@/lib/motores/useLlamadaRpc'
import type { Estacion } from '@/lib/fertirriego/tipos'
import { BandaNivel } from '@/components/motores/ElementosMotor'
import { ConteosPedidos } from './ConteoSorpresa'

type ProductoSaldo = { material_id: string; nombre: string; codigo: string | null; unidad: string | null; saldo: number; ultimo_movimiento: string | null; notas: number }
type SaldosEstacion = { sin_negativos: boolean; puede_marcar?: boolean; activado_en: string | null; activado_por: string | null; productos: ProductoSaldo[] }
type Movimiento = {
  id: string
  fecha_hora: string
  registrado_el: string
  tipo: string
  cantidad: number
  saldo: number
  documento_tipo: string
  quien: string | null
  en_nombre_de: string | null
  anula: boolean
  con_casilla: boolean
  observaciones: string[] | null
  causa_negativo: string | null
  comentario: string | null
}
type Linea = {
  material: { id: string; nombre: string; codigo: string | null; unidad: string | null } | null
  saldo_actual: number
  movimientos: Movimiento[]
  notas: { id: string; nota: string; cuando: string; quien: string | null }[]
}

const TIPO: Record<string, string> = {
  RECEPCION: 'Recepción',
  APLICACION: 'Aplicación',
  APLICACION_LOTE: 'Aplicación (Inyección)',
  ANULACION: 'Anulación',
  SALDO_INICIAL: 'Saldo inicial',
  AJUSTE_CONTEO: 'Ajuste por conteo',
  DIFERENCIA_RELEVO: 'Diferencia de relevo',
  TRASLADO_SALIDA: 'Traslado enviado',
  TRASLADO_ENTRADA: 'Traslado recibido',
  TRASLADO_DEVUELTO: 'Traslado devuelto',
  DEVOLUCION_BODEGA: 'Devuelto a bodega',
}
const nombreTipo = (t: string) => TIPO[t] ?? t.charAt(0) + t.slice(1).toLowerCase().replace(/_/g, ' ')
const fechaDia = (iso: string) => new Date(iso).toLocaleDateString('es-HN', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Tegucigalpa' })
const diasEntre = (a: string, b: string) => Math.abs(new Date(a).getTime() - new Date(b).getTime()) / 86_400_000
const num = (n: number | null | undefined) => cantidad(Number(n ?? 0))

export function RevisionSaldos({ estacion }: { estacion: Estacion }) {
  const supabase = useMemo(() => createClient(), [])
  const [producto, setProducto] = useState<ProductoSaldo | null>(null)
  const args = useMemo(() => ({ p_estacion: estacion.id }), [estacion.id])
  const { datos, cargando, error, recargar } = useLlamadaRpc<SaldosEstacion>('fn_fert_saldos_estacion', args)
  const [aviso, setAviso] = useState<string | null>(null)
  const [trabajando, setTrabajando] = useState(false)
  const [confirmar, setConfirmar] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [quitando, setQuitando] = useState(false)

  const productos = datos?.productos ?? []
  const negativos = productos.filter((p) => p.saldo < -0.0001)

  async function marcar(activar: boolean) {
    setTrabajando(true)
    setAviso(null)
    const { error: e } = await supabase.rpc('fn_fert_sin_negativos', { p_estacion: estacion.id, p_activar: activar, p_nota: activar ? null : motivo })
    setTrabajando(false)
    if (e) {
      setAviso(e.message)
      return
    }
    setConfirmar(false)
    setQuitando(false)
    setMotivo('')
    setAviso(activar ? 'Listo: la estación ya no acepta saldos negativos.' : 'Listo: la estación volvió a aceptar saldos negativos.')
    recargar()
  }

  if (producto) return <LineaTiempo estacion={estacion} producto={producto} onVolver={() => { setProducto(null); recargar() }} />

  return (
    <div className="flex flex-col gap-3" data-revisar-saldos>
      {aviso && <Alerta tono="ambar">{aviso}</Alerta>}
      {error && <Alerta tono="rojo">{error}</Alerta>}
      {datos && (
        <div
          className={`rounded-2xl border-2 p-3 ${datos.sin_negativos ? 'border-emerald-600 bg-emerald-50' : negativos.length > 0 ? 'border-red-500 bg-red-50' : 'border-amber-500 bg-amber-50'}`}
          data-estado-sin-negativos={datos.sin_negativos ? 'si' : 'no'}
        >
          {datos.sin_negativos ? (
            <>
              <p className="text-base font-extrabold text-slate-900">✓ Sin negativos</p>
              <p className="text-sm text-slate-900">
                La base ya no acepta que un producto quede en negativo en {estacion.nombre}
                {datos.activado_en ? ` (desde ${fechaDia(datos.activado_en)}${datos.activado_por ? `, por ${datos.activado_por}` : ''})` : ''}.
              </p>
              {!datos.puede_marcar ? null : !quitando ? (
                <button type="button" onClick={() => setQuitando(true)} className="mt-1 min-h-11 text-sm font-bold underline">
                  Quitar la marca
                </button>
              ) : (
                <div className="mt-2 flex flex-col gap-2">
                  <AreaTexto rows={2} value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="¿Por qué se quita la marca?" />
                  <div className="flex gap-2">
                    <Boton variante="secundario" className="min-h-11 flex-1" onClick={() => setQuitando(false)}>Cancelar</Boton>
                    <Boton className="min-h-11 flex-1" disabled={trabajando || motivo.trim().length < 5} onClick={() => void marcar(false)}>Quitar la marca</Boton>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              <p className="text-base font-extrabold text-slate-900">
                {negativos.length > 0 ? `${negativos.length} producto${negativos.length === 1 ? '' : 's'} en negativo` : 'Todo en 0 o más'}
              </p>
              <p className="text-sm text-slate-800">
                {negativos.length > 0
                  ? 'Toca uno para ver cómo llegó a negativo. Cuando todos estén en 0 o más podrás marcar la estación.'
                  : 'Cuando la revises, márcala: desde ese momento ya no acepta saldos negativos.'}
              </p>
              {!datos.puede_marcar ? (
                <p className="mt-1 text-sm font-semibold text-slate-800">Solo el administrador marca la estación cuando todo está en 0 o más.</p>
              ) : !confirmar ? (
                <Boton className="mt-2 min-h-12 w-full" disabled={negativos.length > 0} onClick={() => setConfirmar(true)} data-marcar-sin-negativos>
                  Marcar: esta estación ya no acepta negativos
                </Boton>
              ) : (
                <div className="mt-2 flex flex-col gap-2">
                  <p className="text-sm font-bold text-slate-900">¿Seguro? Después, quien registre algo que no alcance será rechazado (solo pasa con «Autorizar saldo» y una causa).</p>
                  <div className="flex gap-2">
                    <Boton variante="secundario" className="min-h-11 flex-1" onClick={() => setConfirmar(false)}>Cancelar</Boton>
                    <Boton className="min-h-11 flex-1" disabled={trabajando} onClick={() => void marcar(true)}>Sí, marcarla</Boton>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}
      {cargando && !datos && <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-600">Cargando…</p>}
      <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Productos de {estacion.nombre}</p>
      <div className="flex flex-col gap-2">
        {productos.map((p) => {
          const neg = p.saldo < -0.0001
          return (
            <button
              key={p.material_id}
              type="button"
              onClick={() => setProducto(p)}
              data-revisar-producto={p.material_id}
              className="flex min-h-14 w-full items-center gap-2.5 rounded-xl bg-white py-2 pl-2.5 pr-3 text-left ring-1 ring-inset ring-slate-200"
            >
              <BandaNivel nivel={neg ? 'rojo' : 'verde'} />
              <span className="min-w-0 flex-1">
                <span className="block break-words text-[15px] font-semibold leading-tight text-slate-900">{p.nombre}</span>
                <span className="block text-xs text-slate-600">
                  {p.ultimo_movimiento ? `Último movimiento ${fechaDia(p.ultimo_movimiento)}` : 'Sin movimientos'}
                  {p.notas > 0 ? ` · ${p.notas} nota${p.notas === 1 ? '' : 's'}` : ''}
                </span>
              </span>
              <span className={`shrink-0 text-lg font-semibold tabular-nums ${neg ? 'text-red-700' : 'text-slate-900'}`}>
                {num(p.saldo)} <span className="text-xs font-semibold text-slate-600">{p.unidad ?? ''}</span>
              </span>
              <IconChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
            </button>
          )
        })}
        {datos && productos.length === 0 && <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-600">Esta estación todavía no tiene movimientos.</p>}
      </div>
      <ConteosPedidos estacion={estacion} productos={productos.map((p) => ({ material_id: p.material_id, nombre: p.nombre }))} />
    </div>
  )
}

function LineaTiempo({ estacion, producto, onVolver }: { estacion: Estacion; producto: ProductoSaldo; onVolver: () => void }) {
  const supabase = useMemo(() => createClient(), [])
  const args = useMemo(() => ({ p_estacion: estacion.id, p_material: producto.material_id }), [estacion.id, producto.material_id])
  const { datos, cargando, error, recargar } = useLlamadaRpc<Linea>('fn_fert_linea_tiempo', args)
  const [nota, setNota] = useState('')
  const [guardando, setGuardando] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)
  const cruce = useRef<HTMLDivElement | null>(null)

  const movs = datos?.movimientos ?? []
  // primer movimiento que lo dejó por debajo de 0 (y cada vez que volvió a cruzar)
  const cruces = useMemo(() => new Set(movs.filter((m, i) => m.saldo < -0.0001 && (i === 0 ? true : movs[i - 1].saldo >= -0.0001)).map((m) => m.id)), [movs])
  const primero = movs.find((m) => cruces.has(m.id))?.id
  useEffect(() => {
    cruce.current?.scrollIntoView({ block: 'center' })
  }, [primero, movs.length])

  async function guardarNota() {
    setGuardando(true)
    setAviso(null)
    const { error: e } = await supabase.rpc('fn_fert_revision_nota', { p_estacion: estacion.id, p_material: producto.material_id, p_nota: nota })
    setGuardando(false)
    if (e) {
      setAviso(e.message)
      return
    }
    setNota('')
    recargar()
  }

  return (
    <div className="flex flex-col gap-3" data-linea-tiempo>
      <button type="button" onClick={onVolver} className="inline-flex min-h-11 items-center gap-1 self-start rounded-lg px-1 text-sm font-bold text-brand-800" data-volver-productos>
        <IconChevronLeft className="h-4 w-4" /> Productos
      </button>
      <div className="rounded-2xl bg-white p-3 ring-1 ring-inset ring-slate-300">
        <p className="text-lg font-extrabold leading-tight text-slate-900">{producto.nombre}</p>
        <p className="text-sm text-slate-700">
          Saldo hoy:{' '}
          <strong className={`tabular-nums ${(datos?.saldo_actual ?? producto.saldo) < -0.0001 ? 'text-red-700' : 'text-slate-900'}`}>
            {num(datos?.saldo_actual ?? producto.saldo)} {producto.unidad ?? ''}
          </strong>{' '}
          · {estacion.nombre}
        </p>
      </div>
      {error && <Alerta tono="rojo">{error}</Alerta>}
      {cargando && !datos && <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-600">Cargando…</p>}
      <div className="flex flex-col gap-2">
        {movs.map((m) => {
          const entra = m.cantidad >= 0
          const neg = m.saldo < -0.0001
          const esCruce = cruces.has(m.id)
          const tarde = diasEntre(m.fecha_hora, m.registrado_el) >= 1
          return (
            <div key={m.id} ref={m.id === primero ? cruce : undefined} data-movimiento={m.tipo} className="flex gap-2.5 rounded-xl bg-white py-2 pl-2.5 pr-3 ring-1 ring-inset ring-slate-200">
              <BandaNivel nivel={neg ? 'rojo' : entra ? 'verde' : 'gris'} />
              <div className="min-w-0 flex-1">
              {esCruce && <p className="mb-1 text-sm font-semibold text-red-800">⚠ Aquí pasó a negativo</p>}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold leading-tight text-slate-900">
                    {nombreTipo(m.tipo)} <span className={`tabular-nums ${entra ? 'text-emerald-700' : 'text-red-700'}`}>{entra ? '+' : ''}{num(m.cantidad)}</span>
                  </p>
                  <p className="text-xs text-slate-700">
                    {formatearFechaHoraCorta(m.fecha_hora)}
                    {tarde ? ` · registrado el ${fechaDia(m.registrado_el)}` : ''}
                  </p>
                  <p className="text-xs text-slate-600">
                    {m.quien ?? '—'}
                    {m.en_nombre_de ? ` (a nombre de ${m.en_nombre_de})` : ''}
                  </p>
                </div>
                <p className={`shrink-0 text-right text-lg font-semibold tabular-nums ${neg ? 'text-red-700' : 'text-slate-900'}`}>
                  <span className="block text-[11px] font-semibold text-slate-600">Saldo</span>
                  {num(m.saldo)}
                </p>
              </div>
              {(m.con_casilla || m.causa_negativo || m.comentario) && (
                <div className="mt-1.5 flex flex-wrap gap-1.5 text-xs">
                  {m.con_casilla && <span className="rounded-md px-2 py-0.5 font-semibold text-red-800 ring-1 ring-inset ring-red-300">Casilla «sin inventario»</span>}
                  {m.causa_negativo && <span className="rounded-md px-2 py-0.5 font-semibold text-amber-900 ring-1 ring-inset ring-amber-400">Autorizado: {m.causa_negativo}</span>}
                  {m.comentario && <span className="rounded-md px-2 py-0.5 text-slate-800 ring-1 ring-inset ring-slate-300">{m.comentario}</span>}
                </div>
              )}
              </div>
            </div>
          )
        })}
      </div>
      <div className="rounded-2xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-300" data-notas-revision>
        <p className="text-sm font-bold text-slate-900">Notas de la revisión</p>
        {(datos?.notas ?? []).map((n) => (
          <p key={n.id} className="mt-1.5 rounded-lg bg-white p-2 text-sm text-slate-900 ring-1 ring-inset ring-slate-200">
            {n.nota}
            <span className="block text-xs text-slate-600">{n.quien ?? '—'} · {formatearFechaHoraCorta(n.cuando)}</span>
          </p>
        ))}
        <AreaTexto rows={2} value={nota} onChange={(e) => setNota(e.target.value)} placeholder="Qué se encontró al revisar con la bitácora física…" className="mt-2" />
        {aviso && <p className="mt-1 text-sm font-semibold text-red-700">{aviso}</p>}
        <Boton className="mt-2 min-h-11 w-full" disabled={guardando || nota.trim().length < 5} onClick={() => void guardarNota()}>
          Guardar nota
        </Boton>
      </div>
    </div>
  )
}
