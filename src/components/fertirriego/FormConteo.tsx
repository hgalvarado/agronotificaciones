'use client'

/**
 * Conteo físico de la bodega. El primero de cada producto es el SALDO INICIAL; los siguientes ajustan la
 * diferencia contra lo que dice el sistema (la base guarda las dos cifras). Lo que no se cuenta se deja vacío.
 */

import { useMemo, useState } from 'react'
import { Campo } from '@/components/ui/Primitivos'
import { Ticket } from '@/components/campo/kit'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { ahoraIso } from '@/lib/fechas/zona'
import { cantidad } from '@/lib/fertirriego/calculos'
import { crearOperacion } from '@/lib/fertirriego/operaciones'
import { agruparPorClase, productosUsados } from '@/lib/fertirriego/productos'
import { BotonCalculadora } from './Calculadora'
import { creacionDeProducto, opcionesPorClase, useCrearProducto } from './EditorLineas'
import { claveBorrador, useAutoguardado, useBorrador } from '@/lib/fertirriego/borrador'
import type { EstadoCampo, Estacion, Operacion, Persona } from '@/lib/fertirriego/tipos'
import { MarcoRegistro } from './MarcoRegistro'
import { fechaConteo } from '@/lib/fertirriego/conteoFecha'
import { useCorreccion } from './Correccion'

export function FormConteo({
  estado,
  estacion,
  yo,
  saldos,
  saldosEnvases,
  inicial,
  registrar,
  onCerrar,
  onGuardado,
}: {
  /** sql/170 · Corregir: el conteo original (dentro de ProveedorCorreccion). */
  inicial?: { extra: string[]; contado: Record<string, string>; envases?: Record<string, string> }
  estado: EstadoCampo
  estacion: Estacion
  yo: Persona
  saldos: Map<string, number>
  /** Envases por tipo en la estación (con lo pendiente). Piloto 1 (sql/99): entran al conteo. */
  saldosEnvases?: Map<string, number>
  registrar: (...ops: Operacion[]) => Promise<void>
  onCerrar: () => void
  onGuardado: (m: string) => void
}) {
  const con99 = Array.isArray(estado.envases_tipos)
  // Se proponen los productos que la estación maneja: con saldo o en el plan de sus turnos
  const sugeridos = useMemo(() => {
    const turnos = new Set(estado.turnos.filter((t) => t.estacion_id === estacion.id).map((t) => t.id))
    const ids = new Set([...saldos.keys(), ...estado.plan.filter((p) => turnos.has(p.turno_ciclo_id)).map((p) => p.material_id)])
    return estado.materiales.filter((m) => ids.has(m.id))
  }, [estado, estacion.id, saldos])

  const correccion = useCorreccion()
  const fecha = fechaConteo(correccion ? (correccion.fijos?.fecha_hora as string | null | undefined) : null)
  const borrador = useBorrador<{
    extra: string[]
    contado: Record<string, string>
    envases?: Record<string, string>
    productosNuevos?: Operacion[]
  }>(claveBorrador('conteo', yo.id, estacion.id, correccion ? `corregir@${correccion.documentoId}` : ''))
  const ini = borrador.inicial ?? inicial
  const [extra, setExtra] = useState<string[]>(ini?.extra ?? [])
  const [contado, setContado] = useState<Record<string, string>>(ini?.contado ?? {})
  const [envases, setEnvases] = useState<Record<string, string>>(ini?.envases ?? {})
  const productos = useCrearProducto(estado.materiales, borrador.inicial?.productosNuevos, con99 && estacion.permisos.recibir)
  useAutoguardado(borrador, { extra, contado, envases, productosNuevos: productos.nuevos })
  const lista = [...sugeridos, ...productos.materiales.filter((m) => extra.includes(m.id) && !sugeridos.some((s) => s.id === m.id))]
  const tiposEnvase = estado.envases_tipos ?? []

  // ---- Asistente: productos → envases → recibo ----
  const hayEnvases = con99 && tiposEnvase.length > 0
  const pasos = (hayEnvases ? ['productos', 'envases', 'revisa'] : ['productos', 'revisa']) as ('productos' | 'envases' | 'revisa')[]
  const [pasoN, setPasoN] = useState(correccion ? pasos.length : 1)
  const paso = pasos[Math.min(pasoN, pasos.length) - 1]
  const num = (v: string) => Number(v.replace(',', '.'))
  const contados = lista.filter((m) => (contado[m.id] ?? '').trim() && Number.isFinite(num(contado[m.id])) && num(contado[m.id]) >= 0)
  const malos = lista.find((m) => (contado[m.id] ?? '').trim() && !(Number.isFinite(num(contado[m.id])) && num(contado[m.id]) >= 0))
  const envasesContados = tiposEnvase.filter((t) => (envases[t.id] ?? '').trim())
  const seguir = {
    productos: { ok: !malos && (contados.length > 0 || envasesContados.length > 0), motivo: malos ? `Revisa la cantidad de ${malos.descripcion ?? malos.codigo}` : 'Escribe lo contado de al menos un producto' },
    envases: { ok: true, motivo: '' },
    revisa: { ok: true, motivo: '' },
  }
  const PREGUNTA = { productos: '¿Cuánto hay de cada producto?', envases: '¿Cuántos envases hay?', revisa: 'Revisa y guarda' }

  return (
    <MarcoRegistro
      titulo="Conteo físico"
      estacion={estacion}
      yo={yo}
      registrar={registrar}
      onCerrar={onCerrar}
      onGuardado={onGuardado}
      borrador={borrador}
      rapido
      asistente={{
        actual: pasoN,
        total: pasos.length,
        pregunta: PREGUNTA[paso],
        guia: { id: 'contar', paso },
        nota: paso === 'productos' ? 'Escribe lo que hay físicamente. Lo que no cuentes, déjalo vacío.' : undefined,
        puedeSeguir: seguir[paso].ok,
        motivo: seguir[paso].motivo,
        onAtras: () => setPasoN((n) => Math.max(1, n - 1)),
        onSiguiente: () => setPasoN((n) => Math.min(pasos.length, n + 1)),
      }}
      construir={({ ubicacion, enNombreDe }) => {
        const lineas: { material_id: string; cantidad_real: number }[] = []
        for (const m of lista) {
          const v = (contado[m.id] ?? '').trim()
          if (!v) continue
          const n = Number(v.replace(',', '.'))
          if (!Number.isFinite(n) || n < 0) return `La cantidad contada de ${m.descripcion ?? m.codigo} no es válida.`
          lineas.push({ material_id: m.id, cantidad_real: Math.round(n * 10000) / 10000 })
        }
        const contadosEnvases: { envase_id: string; cantidad_real: number }[] = []
        if (con99) {
          for (const t of tiposEnvase) {
            const v = (envases[t.id] ?? '').trim()
            if (!v) continue
            const n = Number(v)
            if (!Number.isInteger(n) || n < 0 || n > 100_000) return `Los envases (${t.nombre}) se cuentan en números enteros.`
            contadosEnvases.push({ envase_id: t.id, cantidad_real: n })
          }
        }
        if (!lineas.length && !contadosEnvases.length) return 'Escribe lo contado de al menos un producto.'
        const datos: Record<string, unknown> = { estacion_id: estacion.id, fecha_hora: ahoraIso(), lineas }
        if (contadosEnvases.length) datos.envases = contadosEnvases
        const resumen = [lineas.length ? `${lineas.length} producto(s)` : null, contadosEnvases.length ? `${contadosEnvases.length} envase(s)` : null]
          .filter(Boolean)
          .join(' · ')
        return [
          ...productosUsados(productos.nuevos, lineas.map((l) => l.material_id)).map((o) => ({ ...o, ubicacion })),
          crearOperacion('conteo', datos, { ubicacion, enNombreDe, resumen: `Conteo · ${resumen}` }),
        ]
      }}
    >
      {paso === 'productos' && (
        <>
          <p className="text-base font-bold text-slate-800" data-fecha-conteo>
            Fecha del conteo: {fecha.texto}
          </p>
          {!fecha.esHoy && (
            <p role="note" className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-950 ring-1 ring-inset ring-amber-600/30" data-aviso-fecha-conteo>
              La diferencia se calcula contra el saldo de hoy, no del {fecha.texto}.
            </p>
          )}
          <div className="flex flex-col gap-3" data-conteo>
            {lista.length === 0 && <p className="rounded-xl bg-white px-3 py-3 text-base text-slate-700 ring-1 ring-inset ring-slate-300">Agrega los productos que vas a contar.</p>}
            {lista.map((m) => {
              const sistema = saldos.get(m.id)
              const v = contado[m.id] ?? ''
              const dif = v.trim() ? num(v) - (sistema ?? 0) : null
              return (
                <div key={m.id} className="flex flex-col gap-2 rounded-xl bg-white p-3 shadow-sm ring-1 ring-inset ring-slate-300" data-conteo-material={m.codigo}>
                  <p className="flex items-start justify-between gap-3">
                    <span className="min-w-0">
                      <span className="block break-words text-lg font-bold leading-snug text-slate-900">{m.descripcion ?? m.codigo}</span>
                      <span className="block text-sm text-slate-600">{m.codigo}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-sm font-semibold text-slate-700">El sistema dice</span>
                      <span className="block text-xl font-extrabold tabular-nums text-slate-900">{sistema === undefined ? 'sin registros' : cantidad(sistema)} <span className="text-sm font-bold text-slate-700">{sistema === undefined ? '' : m.unidad}</span></span>
                    </span>
                  </p>
                  <div className="flex items-center gap-2">
                    <span className="text-base font-bold text-slate-900">Hay</span>
                    <input
                      inputMode="decimal"
                      value={v}
                      onChange={(e) => setContado({ ...contado, [m.id]: e.target.value.replace(/[^\d.,]/g, '') })}
                      placeholder="0"
                      className="min-h-12 w-28 rounded-xl border-2 border-slate-400 bg-white px-3 text-right text-xl font-bold tabular-nums focus:border-brand-600 focus:outline-none"
                    />
                    <span className="text-base font-bold text-slate-700">{m.unidad}</span>
                    <BotonCalculadora unidad={m.unidad} onUsar={(valor) => setContado((c) => ({ ...c, [m.id]: valor }))} />
                    {dif !== null && Number.isFinite(dif) && dif !== 0 && (
                      <span className={`ml-auto rounded-full px-2.5 py-0.5 text-sm font-extrabold ${dif < 0 ? 'bg-red-100 text-red-900' : 'bg-brand-100 text-slate-900'}`}>{dif > 0 ? '+' : ''}{cantidad(dif)}</span>
                    )}
                    {dif === 0 && <span className="ml-auto rounded-full bg-brand-100 px-2.5 py-0.5 text-sm font-extrabold text-slate-900">✔ Cuadra</span>}
                  </div>
                </div>
              )
            })}
          </div>
          <div className="flex flex-col gap-1.5" data-contar-otro>
            <span className="text-sm font-bold text-slate-700">+ Contar otro producto</span>
            <SelectorBuscable
              valor=""
              opciones={opcionesPorClase(productos.materiales).filter((o) => !lista.some((l) => l.id === o.id))}
              onCambiar={(id) => id && setExtra((e) => [...e, id])}
              placeholder="Buscar producto…"
              etiquetaBusqueda="Buscar producto"
              permitirVacio={false}
              creacionRapida={creacionDeProducto(productos.crearProducto)}
            />
          </div>
        </>
      )}

      {paso === 'envases' && (
        <div className="flex flex-col gap-3" data-conteo-envases>
          {tiposEnvase.map((t) => {
            const sistema = saldosEnvases?.get(t.id) ?? 0
            const v = envases[t.id] ?? ''
            const dif = v.trim() ? Number(v) - sistema : null
            return (
              <div key={t.id} className="flex flex-col gap-2 rounded-xl bg-white p-3 shadow-sm ring-1 ring-inset ring-slate-300" data-conteo-envase={t.nombre}>
                <p className="flex items-baseline justify-between gap-3">
                  <span className="text-lg font-bold text-slate-900">{t.nombre}</span>
                  <span className="text-sm font-semibold text-slate-700">el sistema dice <strong className="text-xl font-extrabold text-slate-900">{sistema}</strong></span>
                </p>
                <div className="flex items-center gap-2">
                  <span className="text-base font-bold text-slate-900">Hay</span>
                  <input
                    inputMode="numeric"
                    value={v}
                    onChange={(e) => setEnvases({ ...envases, [t.id]: e.target.value.replace(/\D/g, '').slice(0, 6) })}
                    placeholder="0"
                    className="min-h-12 w-28 rounded-xl border-2 border-slate-400 bg-white px-3 text-right text-xl font-bold tabular-nums focus:border-brand-600 focus:outline-none"
                  />
                  {dif !== null && Number.isFinite(dif) && dif !== 0 && <span className={`ml-auto rounded-full px-2.5 py-0.5 text-sm font-extrabold ${dif < 0 ? 'bg-red-100 text-red-900' : 'bg-brand-100 text-slate-900'}`}>{dif > 0 ? '+' : ''}{dif}</span>}
                  {dif === 0 && <span className="ml-auto rounded-full bg-brand-100 px-2.5 py-0.5 text-sm font-extrabold text-slate-900">✔ Cuadra</span>}
                </div>
              </div>
            )
          })}
          <p className="text-base text-slate-700">Si no los contaste, déjalos vacíos y sigue.</p>
        </div>
      )}

      {paso === 'revisa' && (
        <Ticket
          titulo="Recibo de conteo"
          subtitulo={estacion.nombre}
          filas={[{ etiqueta: 'Fecha', valor: fecha.texto }, { etiqueta: 'Cuenta', valor: yo.nombre }]}
          encabezadoLineas="Producto · lo que hay"
          lineas={[
            ...contados.map((m) => {
              const sis = saldos.get(m.id)
              const dif = num(contado[m.id]) - (sis ?? 0)
              return { nombre: m.descripcion ?? m.codigo ?? 'Producto', detalle: sis === undefined ? 'Saldo inicial' : dif === 0 ? `Sistema ${cantidad(sis)} · cuadra` : `Sistema ${cantidad(sis)} · diferencia ${dif > 0 ? '+' : ''}${cantidad(dif)}`, cantidad: `${cantidad(num(contado[m.id]))} ${m.unidad ?? ''}`.trim(), resalte: dif < 0 ? ('rojo' as const) : dif > 0 ? ('ambar' as const) : undefined }
            }),
            ...envasesContados.map((t) => {
              const sis = saldosEnvases?.get(t.id) ?? 0
              const dif = Number(envases[t.id]) - sis
              return { nombre: `Envase: ${t.nombre}`, detalle: dif === 0 ? `Sistema ${sis} · cuadra` : `Sistema ${sis} · diferencia ${dif > 0 ? '+' : ''}${dif}`, cantidad: String(Number(envases[t.id])), resalte: dif < 0 ? ('rojo' as const) : dif > 0 ? ('ambar' as const) : undefined }
            }),
          ]}
          total={{ etiqueta: 'Contados', valor: String(contados.length + envasesContados.length) }}
        />
      )}
    </MarcoRegistro>
  )
}
