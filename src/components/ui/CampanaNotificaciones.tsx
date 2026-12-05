'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { createPortal } from 'react-dom'
import { createClient } from '@/lib/supabase/client'
import { crearSondeo } from '@/lib/datos/frenos'
import { IconCampana, IconTicket, IconX } from './Icons'
import { formatearFechaHora } from '@/lib/estados'
import { anclarA, type Anclaje } from '@/lib/ui/anclaje'
import { haceCuanto, urlDeAlerta, type DestinoAlerta } from '@/lib/alertas/destinos'
import { textoAlerta } from '@/lib/motores/cuadre'

type Aviso = {
  id: number
  tipo: 'TICKET_CERRADO' | 'TICKET_REVISION' | 'TICKET_REABIERTO'
  mensaje: string
  ticket_id: string | null
  created_at: string
}

/** Alerta de Campo tal como la devuelve fn_alertas_listar (solo lo que la campana muestra). */
type AlertaCampana = {
  id: string
  gravedad: string
  titulo: string
  cuerpo: string
  url: string
  destino: DestinoAlerta | null
  datos?: unknown
  creada_at: string
  actualizada_at?: string
  estado_usuario: 'nueva' | 'leida' | 'atendida'
}
const BORDE_ALERTA: Record<string, string> = { alta: 'border-l-red-500', media: 'border-l-amber-500', baja: 'border-l-slate-300' }

const TONOS: Record<Aviso['tipo'], { etiqueta: string; clase: string }> = {
  TICKET_CERRADO: { etiqueta: 'Cerrado', clase: 'bg-slate-100 text-slate-600' },
  TICKET_REVISION: { etiqueta: 'A revisión', clase: 'bg-blue-50 text-blue-700' },
  TICKET_REABIERTO: { etiqueta: 'Reabierto', clase: 'bg-amber-50 text-amber-700' },
}

/** Cada cuánto se vuelve a preguntar por el contador, en milisegundos. */
const INTERVALO = 60_000   // el reloj despierta cada minuto, pero el sondeo compartido deja pasar una consulta cada 2
const sondeo = crearSondeo(120_000)
// El número se comparte entre las dos campanas (escritorio y celular): solo una consulta, las dos lo muestran
let ultimoNumero = 0
const oyentes = new Set<(n: number) => void>()
// Alertas de Campo sin leer (sql/154): mismo sondeo, misma consulta cada 2 min; 0 si la persona no tiene el permiso
let ultimoAlertas = 0
const oyentesAlertas = new Set<(n: number) => void>()

/**
 * Campana de avisos.
 *
 * **Las DOS variantes van por portal desde la 71.** La del celular ya iba:
 * el encabezado tiene `backdrop-blur`, y cualquier ancestro con filtro o
 * transform se convierte en el marco de referencia de los elementos
 * `fixed`. La de escritorio se dibujaba DENTRO de la barra lateral, que
 * tiene su propio desplazamiento, así que el panel se recortaba contra el
 * borde de la barra y quedaba medio tapado —el mismo fallo que ya se
 * arregló en los selectores: no es cuestión de `z-index`, el recorte lo
 * hace el padre—.
 *
 * Dónde cae lo decide `anclarPanel`, que mira los cuatro bordes y voltea
 * el panel si no cabe. Es la misma cuenta que usan los demás paneles del
 * sistema, así que el gesto se comporta igual en todos.
 */
export function CampanaNotificaciones({ compacta = false, puedeAlertas = false }: { compacta?: boolean; puedeAlertas?: boolean }) {
  const supabase = createClient()
  const [pendientes, setPendientes] = useState(ultimoNumero)
  const [alertas, setAlertas] = useState(ultimoAlertas)
  const [abierto, setAbierto] = useState(false)
  const [avisos, setAvisos] = useState<Aviso[] | null>(null)
  const [listaAlertas, setListaAlertas] = useState<AlertaCampana[]>([])
  const contenedor = useRef<HTMLDivElement>(null)
  const boton = useRef<HTMLButtonElement>(null)
  /** Dónde cae el panel de escritorio. Se calcula al abrir, no al pintar. */
  const [caja, setCaja] = useState<Anclaje | null>(null)
  // El panel del celular vive en el body por el portal, así que no está
  // dentro de `contenedor`: sin su propia referencia, tocar el panel para
  // desplazarlo contaría como un clic de afuera y lo cerraría.
  const refPanel = useRef<HTMLDivElement>(null)

  useEffect(() => {
    // La función va DENTRO del efecto a propósito. La regla
    // `react-hooks/set-state-in-effect` de Next 16 marca cualquier llamada
    // que actualice estado de forma sincrónica en el cuerpo del efecto;
    // declarada aquí, el setState ocurre después del await y la regla queda
    // conforme. De paso se evita depender de la identidad del cliente.

    // Sólo se pide el número, no la lista: es una sola función en la base y
    // se puede consultar cada minuto sin que pese.
    async function contar() {
      // Freno: la campana se monta dos veces (escritorio y celular) y el foco repite: como mucho una consulta cada
      // 2 min por pestaña, compartida entre las dos instancias
      // Mínimo 2 min, nunca con la pestaña oculta ni sin red, y sin reintento inmediato (lib/datos/frenos.ts)
      if (!sondeo(Date.now(), document.visibilityState === 'visible', navigator.onLine !== false)) return
      try {
        // 165: avisos y alertas en UNA llamada; sin la 165 en la base, las dos de antes
        let data: unknown = null
        let nAlertas: unknown = null
        const juntos = await supabase.rpc('fn_campana_conteos')
        if (!juntos.error && juntos.data && typeof juntos.data === 'object') {
          const c = juntos.data as { notificaciones?: unknown; alertas?: unknown }
          data = c.notificaciones
          nAlertas = c.alertas
        } else {
          data = (await supabase.rpc('fn_notificaciones_pendientes')).data
          nAlertas = (await supabase.rpc('fn_alertas_no_leidas')).data
        }
        if (typeof data === 'number') {
          const n = data
          ultimoNumero = n
          oyentes.forEach((f) => f(n))
        }
        if (typeof nAlertas === 'number') {
          const n = nAlertas
          ultimoAlertas = n
          oyentesAlertas.forEach((f) => f(n))
        }
      } catch {
        /* sin señal: se conserva el número anterior; el próximo intento es en 2 min como mínimo */
      }
    }

    oyentes.add(setPendientes)
    oyentesAlertas.add(setAlertas)
    contar()
    const id = setInterval(contar, INTERVALO)

    // Al volver a la pestaña se refresca de una vez, sin esperar el minuto:
    // es justo el momento en que uno mira la campana.
    const alVolver = () => {
      if (document.visibilityState === 'visible') contar()
    }
    document.addEventListener('visibilitychange', alVolver)

    return () => {
      oyentes.delete(setPendientes)
      oyentesAlertas.delete(setAlertas)
      clearInterval(id)
      document.removeEventListener('visibilitychange', alVolver)
    }
  }, [supabase])

  useEffect(() => {
    if (!abierto) return
    const fuera = (e: MouseEvent) => {
      const destino = e.target as Node
      if (contenedor.current?.contains(destino)) return
      if (refPanel.current?.contains(destino)) return
      setAbierto(false)
    }
    const tecla = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAbierto(false)
    }
    document.addEventListener('mousedown', fuera)
    document.addEventListener('keydown', tecla)
    return () => {
      document.removeEventListener('mousedown', fuera)
      document.removeEventListener('keydown', tecla)
    }
  }, [abierto])

  async function alternar() {
    if (abierto) {
      setAbierto(false)
      setCaja(null)
      return
    }
    // La posición se lee en el CLIC y no durante el render: mirar
    // `ref.current` en el cuerpo del render es lo que prohíbe
    // `react-hooks/refs`.
    if (!compacta && boton.current) {
      setCaja(anclarA(boton.current, { ancho: 320, altoDeseado: 420 }))
    }
    setAbierto(true)
    setAvisos(null)

    const { data } = await supabase
      .from('notificaciones')
      .select('id, tipo, mensaje, ticket_id, created_at')
      .order('created_at', { ascending: false })
      .limit(30)
    setAvisos((data as Aviso[] | null) ?? [])

    // Alertas de Campo: se ven AQUÍ (ya no hay un módulo «Alertas» en el menú). Solo las abiertas, las más nuevas primero.
    if (alertas > 0) {
      const r = await supabase.rpc('fn_alertas_listar', { p: { limite: 12 } })
      const filas = !r.error && Array.isArray(r.data) ? (r.data as AlertaCampana[]) : []
      setListaAlertas(filas.filter((f) => f.estado_usuario !== 'atendida').slice(0, 6))
    } else {
      setListaAlertas([])
    }

    // Abrir el panel cuenta como haberlas visto. La marca se guarda por
    // usuario en la base, así que si las ves en la computadora el puntito
    // tampoco vuelve a salir en el teléfono.
    if (pendientes > 0) {
      setPendientes(0)
      await supabase.rpc('fn_marcar_notificaciones_leidas')
    }
  }

  const clasesPanel = compacta
    ? 'fixed inset-x-3 top-16 z-50 max-h-[70svh] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[var(--shadow-raised)]'
    : 'fixed z-50 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-[var(--shadow-raised)]'

  const estiloPanel =
    compacta || !caja
      ? undefined
      : { left: caja.left, top: caja.top, width: caja.ancho, maxHeight: caja.maxAlto }

  const panel = !abierto ? null : (
    <>
      {compacta && <div className="fixed inset-0 z-40 bg-slate-900/20" aria-hidden="true" />}
      <div ref={refPanel} className={clasesPanel} style={estiloPanel}>
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <p className="text-sm font-bold text-slate-900">Avisos</p>
          <button
            onClick={() => setAbierto(false)}
            className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-100"
            aria-label="Cerrar avisos"
          >
            <IconX className="h-4 w-4" />
          </button>
        </div>

        {alertas > 0 && (
          <div data-campana-alertas className="border-b border-slate-100 bg-red-50/60">
            <p className="px-4 pt-2 text-[11px] font-bold uppercase tracking-wide text-red-700">Alertas de Campo · {alertas}</p>
            {listaAlertas.length === 0 ? (
              <p className="px-4 py-2 text-sm text-slate-500">Cargando…</p>
            ) : (
              listaAlertas.map((f) => (
                <Link
                  key={`${f.id}|${f.actualizada_at ?? f.creada_at}`}
                  href={urlDeAlerta(f)}
                  onClick={() => {
                    setAbierto(false)
                    if (f.estado_usuario === 'nueva') void supabase.rpc('fn_alertas_marcar', { p_ids: [f.id], p_accion: 'leida', p_nota: null })
                  }}
                  className={`block min-h-11 border-l-4 px-4 py-2 text-sm transition-colors hover:bg-red-50 ${BORDE_ALERTA[f.gravedad] ?? BORDE_ALERTA.baja}`}
                >
                  <span className="block font-semibold text-slate-900">{f.titulo}</span>
                  <span className="mt-0.5 block text-slate-600">{textoAlerta(f)}</span>
                  <span className="mt-1 block text-[11px] text-slate-500">{haceCuanto(f.actualizada_at ?? f.creada_at)} · Toca para ir al registro</span>
                </Link>
              ))
            )}
            <Link href="/alertas" onClick={() => setAbierto(false)} className="flex min-h-11 items-center px-4 text-sm font-semibold text-red-700 underline">
              Ver todas, atender y configurar avisos
            </Link>
          </div>
        )}
        {alertas === 0 && puedeAlertas && (
          <Link href="/alertas" onClick={() => setAbierto(false)} data-campana-alertas-pie className="flex min-h-11 items-center border-b border-slate-100 px-4 text-sm font-semibold text-brand-700 underline">
            Alertas de Campo: ver todas y configurar avisos
          </Link>
        )}
        <div
          className="overflow-y-auto overscroll-contain"
          style={{ maxHeight: compacta ? 'calc(70svh - 3.25rem)' : (caja?.maxAlto ?? 420) - 52 }}
        >
          {avisos === null ? (
            <p className="px-4 py-8 text-center text-sm text-slate-400">Cargando…</p>
          ) : avisos.length === 0 ? (
            <p className="px-4 py-8 text-center text-sm text-slate-400">
              Nada nuevo. Aquí van a caer los tickets que se cierren o se manden a revisión.
            </p>
          ) : (
            avisos.map((a) => {
              const tono = TONOS[a.tipo] ?? TONOS.TICKET_CERRADO
              const cuerpo = (
                <div className="flex items-start gap-2.5">
                  <span className="mt-0.5 shrink-0 text-slate-300">
                    <IconTicket className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm leading-snug text-slate-700">{a.mensaje}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                      <span className={`rounded px-1.5 py-0.5 font-semibold ${tono.clase}`}>
                        {tono.etiqueta}
                      </span>
                      {formatearFechaHora(a.created_at)}
                    </p>
                  </div>
                </div>
              )
              return a.ticket_id ? (
                <Link
                  key={a.id}
                  href={`/tickets/${a.ticket_id}`}
                  onClick={() => setAbierto(false)}
                  className="block border-b border-slate-50 px-4 py-3 transition-colors last:border-0 hover:bg-slate-50"
                >
                  {cuerpo}
                </Link>
              ) : (
                <div key={a.id} className="border-b border-slate-50 px-4 py-3 last:border-0">
                  {cuerpo}
                </div>
              )
            })
          )}
        </div>
      </div>
    </>
  )

  return (
    <div ref={contenedor} className="relative">
      <button
        ref={boton}
        onClick={alternar}
        className="relative rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
        aria-label={pendientes + alertas > 0 ? `${pendientes + alertas} avisos sin leer` : 'Avisos'}
        title="Avisos"
      >
        <IconCampana />
        {pendientes + alertas > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-[18px] text-white ring-2 ring-white">
            {pendientes + alertas > 99 ? '99+' : pendientes + alertas}
          </span>
        )}
      </button>

      {/* Las dos variantes al `body`. La de escritorio también: la barra
          lateral tiene su propio desplazamiento y recortaba el panel. */}
      {panel && typeof document !== 'undefined' ? createPortal(panel, document.body) : null}
    </div>
  )
}
