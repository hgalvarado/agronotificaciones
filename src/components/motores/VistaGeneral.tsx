'use client'

/**
 * Vista GENERAL de Motores (sql/147 y 149; solo lectura; necesita señal): TODOS los motores con su ubicación, el medidor del tanque y la
 * barra de mantenimiento, al día en tiempo real, y al tocar uno su ficha: resumen de la temporada, dónde estuvo y el historial en tabla.
 * La ve quien tiene «Vista general» o «Auditar» (y el administrador); no puede registrar ni modificar nada.
 */

import { Segmentos } from '@/components/campo/kit'
import { VentanaFiltros } from '@/components/ui/VentanaFiltros'
import { BotonFiltros } from '@/components/ui/BotonFiltros'
import { useMemo, useState } from 'react'
import { IconChevronRight } from '@/components/ui/Icons'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { useAvisosCambios } from '@/lib/datos/useAvisosCambios'
import { useMemoria } from '@/lib/memoria/useMemoria'
import { Boton } from '@/components/ui/Primitivos'
import { Modal } from '@/components/ui/Modal'
import { SelectorMultiple } from '@/components/ui/SelectorMultiple'
import { formatearFechaHoraCorta } from '@/lib/estados'
import { cantidad } from '@/lib/fertirriego/calculos'
import { compararPor, pronosticar, textoDias, type OrdenGeneral, type Pronostico } from '@/lib/motores/pronostico'
import { filtrarResumen, type CifrasTemporada, type FichaMotor, type RegistroFicha, type ResumenMotorAuditor, type ResumenTemporadaServidor, type TemporadaInfo, type TramoFicha } from '@/lib/motores/auditoria'
import type { RegistroMotor } from '@/lib/motores/estado'
import { filasDeHoja } from '@/lib/motores/hoja'
import { resumirRegistros } from '@/lib/motores/resumenTemporada'
import { descargarHoja } from '@/lib/motores/hojaArchivo'
import { peorNivel, type Aviso } from '@/lib/motores/senales'
import { useLlamadaRpc } from '@/lib/motores/useLlamadaRpc'
import { DetalleRegistroMotor, fechaCorta } from './DetalleRegistroMotor'
import { BandaNivel, ChipsSenales, EstadoConsulta, etiquetaMotor, FilaToque, InsigniaNivel } from './ElementosMotor'
import { BarraMantenimiento } from './BarraMantenimiento'
import { MedidorTanque } from './MedidorTanque'
import { barraMantenimiento, medidorTanque, type ZonaIndicador } from '@/lib/motores/indicadores'
import { ResumenTemporada } from './ResumenTemporada'
import { BarraVistaHistorial, HojaMotor, type VistaHistorial } from './HojaMotor'

const NOMBRE_ESTADO: Record<string, string> = { EN_ESTACION: 'En estación', TALLER: 'En el taller', RETIRADO: 'Retirado', SIN_ASIGNAR: 'Sin asignar' }
const NOMBRE_NIVEL_FILTRO = [
  { valor: 'rojo', etiqueta: 'Urgente' },
  { valor: 'amarillo', etiqueta: 'Atención' },
  { valor: 'verde', etiqueta: 'Bien' },
  { valor: 'gris', etiqueta: 'Sin dato' },
]
const NOMBRE_MOV: Record<string, string> = { INSTALADO: 'Motor recibido', CAMBIO_TANQUE: 'Cambio de tanque', TRASLADADO: 'Motor movido', RETIRADO: 'Motor retirado', AL_TALLER: 'Al taller', DE_VUELTA: 'De vuelta del taller' }
const NOMBRE_UBICACION: Record<string, string> = { ESTACION: 'En estación', TALLER: 'En el taller', RETIRADO: 'Retirado' }

const TABLAS_VIVAS = ['mot_registros', 'mot_recepciones', 'mot_motores', 'mot_custodias']

export function VistaGeneral({ generadoPor }: { generadoPor: string }) {
  const { datos, cargando, error, recargar } = useLlamadaRpc<ResumenMotorAuditor[]>('fn_mot_motores_resumen', undefined)
  const { datos: temporadasDatos, cargando: cargandoTemp } = useLlamadaRpc<TemporadaInfo[]>('fn_mot_temporadas', undefined)
  // Tiempo real: la base avisa (y al volver a la pantalla); con el freno de useAvisosCambios (sin bucles)
  useAvisosCambios({ tablas: TABLAS_VIVAS, alCambiar: recargar })
  const [zonas, setZonas] = useState<string[]>([])
  const [texto, setTexto] = useState('')
  const [estados, setEstados] = useState<string[]>([])
  const [estaciones, setEstaciones] = useState<string[]>([])
  const [niveles, setNiveles] = useState<string[]>([])
  const [filtros, setFiltros] = useState(false)
  const [ficha, setFicha] = useState<string | null>(null)
  // Orden: normal (por estación) o los de menos días de combustible / mantenimiento más cerca primero (lista plana)
  const [orden, fijarOrden] = useMemoria<OrdenGeneral>('motores-general-orden-v2', 'combustible')
  // Los motores van agrupados por estación (contraídos al abrir; cada persona recuerda cuáles dejó abiertas en su equipo)
  const [abiertos, fijarAbiertos] = useMemoria<string[]>('motores-general-abiertos', [])

  const lista = datos ?? []
  const opcionesEstaciones = useMemo(() => [...new Set(lista.map((m) => m.estacion).filter((x): x is string => Boolean(x)))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true })).map((x) => ({ valor: x, etiqueta: x })), [lista])
  const opcionesZonas = useMemo(() => [...new Set(lista.map((m) => m.zona).filter((x): x is string => Boolean(x)))].sort((a, b) => a.localeCompare(b, 'es', { numeric: true })).map((x) => ({ valor: x, etiqueta: x })), [lista])
  const visibles = useMemo(() => filtrarResumen(lista, { texto, estados, estaciones, niveles, zonas }), [lista, texto, estados, estaciones, niveles, zonas])
  const activos = [texto.trim(), estados.length, estaciones.length, niveles.length, zonas.length].filter(Boolean).length
  const grupos = useMemo(() => {
    const mapa = new Map<string, { clave: string; titulo: string; zona: string | null; motores: ResumenMotorAuditor[]; enEstacion: boolean }>()
    for (const m of visibles) {
      const enEstacion = m.estado === 'EN_ESTACION'
      const titulo = enEstacion ? (m.estacion ?? 'Sin estación') : (NOMBRE_ESTADO[m.estado] ?? m.estado)
      const clave = `${enEstacion ? 'e' : 'x'}:${titulo}`
      const g = mapa.get(clave) ?? { clave, titulo, zona: enEstacion ? (m.zona ?? null) : null, motores: [], enEstacion }
      g.motores.push(m)
      mapa.set(clave, g)
    }
    return [...mapa.values()].sort((a, b) => Number(b.enEstacion) - Number(a.enEstacion) || (a.zona ?? '').localeCompare(b.zona ?? '', 'es', { numeric: true }) || a.titulo.localeCompare(b.titulo, 'es', { numeric: true }))
  }, [visibles])
  const pronosticos = useMemo(() => new Map(visibles.map((m) => [m.equipo_id, pronosticar(m)])), [visibles])
  const ordenados = useMemo(
    () => (orden === 'normal' ? [] : [...visibles].sort((a, b) => compararPor(orden, pronosticos.get(a.equipo_id)!, pronosticos.get(b.equipo_id)!))),
    [orden, visibles, pronosticos]
  )
  const alternar = (clave: string) => fijarAbiertos(abiertos.includes(clave) ? abiertos.filter((x) => x !== clave) : [...abiertos, clave])
  // Buscando o filtrando se muestran todos los grupos abiertos (que no haga falta abrir uno por uno)
  const todosAbiertos = activos > 0

  return (
    <div className="flex flex-col gap-2" data-vista-general>
      <div className="flex items-center justify-between gap-2">
        <BotonFiltros abierto={filtros} activos={activos} onAlternar={() => setFiltros((v) => !v)} data-filtros-general="" />
        <span className="text-xs text-slate-500">{visibles.length} de {lista.length} motores</span>
        <Boton tamano="sm" variante="fantasma" className="min-h-11" onClick={recargar} data-actualizar-general>
          Actualizar
        </Boton>
      </div>
      <VentanaFiltros abierto={filtros} onCerrar={() => setFiltros(false)} resultados={`${visibles.length} de ${lista.length}`}>
        <div className="flex flex-col gap-2 rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
          <input
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Buscar motor, estación, tanque…"
            aria-label="Buscar"
            className="min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-base focus:border-brand-600 focus:outline-none"
          />
          <SelectorMultiple etiqueta="Zona" opciones={opcionesZonas} valores={zonas} onCambiar={setZonas} />
          <SelectorMultiple etiqueta="Dónde está" opciones={Object.entries(NOMBRE_ESTADO).map(([valor, etiqueta]) => ({ valor, etiqueta }))} valores={estados} onCambiar={setEstados} />
          <SelectorMultiple etiqueta="Estación" opciones={opcionesEstaciones} valores={estaciones} onCambiar={setEstaciones} />
          <SelectorMultiple etiqueta="Semáforo" opciones={NOMBRE_NIVEL_FILTRO} valores={niveles} onCambiar={setNiveles} />
          {activos > 0 && (
            <button type="button" className="min-h-11 text-sm font-semibold text-brand-700 underline" onClick={() => { setTexto(''); setEstados([]); setEstaciones([]); setNiveles([]); setZonas([]) }}>
              Quitar filtros
            </button>
          )}
        </div>
      </VentanaFiltros>
      <ResumenGeneral motores={visibles} pron={pronosticos} />
      <p className="text-xs font-semibold text-slate-700">Ordenar la lista por:</p>
      <Segmentos etiqueta="Ordenar la lista" valor={orden} onCambiar={fijarOrden} data="orden-general" opciones={[['combustible', '⛽ Diésel'], ['mantenimiento', '🔧 Mantenim.'], ['normal', 'Por estación']]} />
      <EstadoConsulta cargando={cargando} error={error} vacio={visibles.length === 0} textoVacio={lista.length === 0 ? 'No hay motores.' : 'No hay motores con esos filtros.'} />
      {orden !== 'normal' && ordenados.map((m) => <FilaCompacta key={m.equipo_id} m={m} p={pronosticos.get(m.equipo_id)!} orden={orden} onToque={() => setFicha(m.equipo_id)} />)}
      {orden === 'normal' && grupos.map((g) => {
        const abierto = todosAbiertos || abiertos.includes(g.clave)
        const nivel = peorNivel(g.motores.map((m) => m.ayuda?.nivel ?? 'gris').filter((n): n is 'rojo' | 'amarillo' | 'verde' => n === 'rojo' || n === 'amarillo' || n === 'verde'))
        const tanques = new Map(g.motores.filter((m) => m.tanque_id && m.capacidad_gal).map((m) => [m.tanque_id as string, Math.max((m.capacidad_gal ?? 0) - (m.saldo_gal ?? 0), 0)]))
        const falta = [...tanques.values()].reduce((a, b) => a + b, 0)
        return (
          <section key={g.clave} data-grupo-estacion={g.titulo} className="flex flex-col gap-2">
            <button
              type="button"
              onClick={() => alternar(g.clave)}
              aria-expanded={abierto}
              className="flex min-h-11 w-full items-center gap-2 rounded-xl bg-slate-100 px-3 text-left active:bg-slate-200"
              data-alternar-grupo
            >
              <IconChevronRight className={`h-4 w-4 shrink-0 text-slate-500 transition-transform ${abierto ? 'rotate-90' : ''}`} />
              <span className="min-w-0 flex-1 break-words text-sm font-semibold leading-tight text-slate-900">
                {g.titulo}
                {g.zona ? <span className="ml-1 font-normal text-slate-600">· {g.zona}</span> : null}
                {falta > 0 ? <span className="mt-0.5 block text-xs font-normal text-slate-700">Para llenar: {cantidad(falta)} gal</span> : null}
              </span>
              {nivel === 'rojo' || nivel === 'amarillo' ? <InsigniaNivel nivel={nivel} /> : null}
              <span className="shrink-0 text-xs tabular-nums text-slate-600">{g.motores.length} motor{g.motores.length === 1 ? '' : 'es'}</span>
            </button>
            {abierto && g.motores.map((m) => <FilaCompacta key={m.equipo_id} m={m} p={pronosticos.get(m.equipo_id)!} orden={orden} onToque={() => setFicha(m.equipo_id)} />)}
          </section>
        )
      })}
      {ficha && <FichaMotorAuditor equipoId={ficha} generadoPor={generadoPor} temporadas={temporadasDatos ?? []} temporadasListas={!cargandoTemp} onCerrar={() => setFicha(null)} />}
    </div>
  )
}

const paraLlenar = (m: ResumenMotorAuditor) => (m.tanque_id && m.capacidad_gal ? Math.max(m.capacidad_gal - (m.saldo_gal ?? 0), 0) : null)

/** Arriba de la lista: cuántos motores, cuántos urgen y cuánto diésel hace falta en total (cada tanque se cuenta una vez). */
function ResumenGeneral({ motores, pron }: { motores: ResumenMotorAuditor[]; pron: Map<string, Pronostico> }) {
  const tanques = new Map<string, number>()
  let urgentes = 0
  for (const m of motores) {
    const falta = paraLlenar(m)
    if (m.tanque_id && falta !== null) tanques.set(m.tanque_id, falta)
    const d = pron.get(m.equipo_id)?.diasCombustible
    if (d !== null && d !== undefined && d < 3) urgentes++
  }
  const total = [...tanques.values()].reduce((a, b) => a + b, 0)
  return (
    <p className="rounded-xl bg-brand-50 px-3 py-2 text-sm text-slate-800 ring-1 ring-inset ring-brand-600/20" data-resumen-general>
      <strong className="font-bold text-slate-900">{motores.length}</strong> motores · <strong className={`font-bold ${urgentes ? 'text-amber-800' : 'text-slate-900'}`}>{urgentes}</strong> con diésel para menos de 3 días · faltan <strong className="font-bold text-slate-900">{cantidad(total)} gal</strong> para llenar los tanques
    </p>
  )
}

/** UNA fila corta por motor (con 36 motores la pantalla se lee de un vistazo): quién es, dónde está y cuánto diésel le queda. Al tocarla se abre la ficha completa. */
function FilaCompacta({ m, p, orden, onToque }: { m: ResumenMotorAuditor; p: Pronostico; orden: OrdenGeneral; onToque: () => void }) {
  // UN solo tema por pantalla: según el orden elegido la fila habla de diésel O de mantenimiento (dato y barra coinciden; nada de dos barras mezcladas)
  const verMant = orden === 'mantenimiento'
  const nivel = m.ayuda?.nivel ?? 'gris'
  const dias = p.diasCombustible
  const poco = dias !== null && dias < 3
  const falta = paraLlenar(m)
  const textoDias = !m.tanque_id ? 'Sin tanque' : dias === null ? '' : dias <= 0 ? 'Sin diésel' : `Alcanza ${textoDiasCorto(dias)}`
  const poMant = p.diasMantenimiento !== null && p.diasMantenimiento < 7
  const b = barraMantenimiento({ horas: m.horas_desde_mant ?? 0, estimadas: m.horas_est_desde_mant ?? 0, intervalo: m.intervalo_horas ?? null, aviso: m.aviso_horas ?? null })
  const textoMant = !m.intervalo_horas ? 'Sin intervalo' : p.diasMantenimiento === null ? b.texto : p.diasMantenimiento <= 0 ? 'Le toca ya' : `Le toca en ${textoDiasCorto(p.diasMantenimiento)}`
  const tq = medidorTanque(m.saldo_gal ?? 0, m.capacidad_gal ?? null)
  return (
    <button type="button" onClick={onToque} data-motor-auditor={m.codigo} className="flex min-h-14 w-full items-center gap-2.5 rounded-xl bg-white py-2 pl-2.5 pr-3 text-left ring-1 ring-inset ring-slate-200 active:bg-slate-50">
      <BandaNivel nivel={verMant ? (b.zona === 'gris' ? 'gris' : (b.zona as 'rojo' | 'amarillo' | 'verde')) : (m.tanque_id ? (tq.zona as 'rojo' | 'amarillo' | 'verde' | 'gris') : 'gris')} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline justify-between gap-2">
          <span className="min-w-0 break-words text-[15px] font-semibold leading-tight text-slate-900">{etiquetaMotor(m.codigo, m.nombre)}</span>
          {verMant ? (
            <span className={`shrink-0 text-sm font-bold ${poMant ? 'text-amber-800' : 'text-slate-900'}`}>{poMant ? '⚠ ' : ''}{textoMant}</span>
          ) : (
            <span className={`shrink-0 text-sm font-bold ${poco ? 'text-amber-800' : 'text-slate-900'}`}>{poco ? '⚠ ' : ''}{textoDias}</span>
          )}
        </span>
        <span className="flex items-baseline justify-between gap-2 text-[13px] leading-snug text-slate-700">
          <span className="min-w-0 break-words">{m.estado === 'EN_ESTACION' ? (m.estacion ?? 'Sin estación') : (NOMBRE_ESTADO[m.estado] ?? m.estado)}{m.zona ? ` · ${m.zona}` : ''}</span>
          {!verMant && falta !== null && falta > 0 ? <span className="shrink-0 font-semibold text-slate-900">Llenar {cantidad(falta)} gal</span> : null}
        </span>
        <span className={`mt-1.5 grid gap-3 ${orden === 'normal' ? 'grid-cols-2' : 'grid-cols-1'}`} data-barras-compactas>
          {(orden !== 'mantenimiento') && (
            <BarraFina icono="⛽" nombre="Combustible" pct={m.tanque_id ? tq.pct : null} zona={m.tanque_id ? tq.zona : 'gris'} texto={m.tanque_id ? (orden === 'normal' ? `${cantidad(m.saldo_gal ?? 0)} gal` : `${cantidad(m.saldo_gal ?? 0)} de ${cantidad(m.capacidad_gal ?? 0)} gal`) : 'sin tanque'} />
          )}
          {(orden !== 'combustible') && (m.intervalo_horas ? <BarraFina icono="🔧" nombre="Mantenimiento" pct={b.pct} zona={b.zona} texto={b.texto} /> : <span />)}
        </span>
      </span>
      <IconChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
    </button>
  )
}

const RELLENO_FINA: Record<ZonaIndicador, string> = { rojo: 'bg-red-600', amarillo: 'bg-amber-500', verde: 'bg-emerald-600', gris: 'bg-slate-300' }

/** Barra fina con icono (se lee de un vistazo: el color y el largo dicen si está bien, sin leer). */
function BarraFina({ icono, nombre, pct, zona, texto }: { icono: string; nombre: string; pct: number | null; zona: ZonaIndicador; texto: string }) {
  return (
    <span className="block min-w-0" role="meter" aria-label={`${nombre}: ${texto}`} aria-valuenow={pct ?? 0} aria-valuemin={0} aria-valuemax={100}>
      <span className="flex items-center justify-between gap-1 text-[12px] font-semibold text-slate-700"><span aria-hidden="true">{icono}</span><span className="truncate">{texto}</span></span>
      <span className="mt-0.5 block h-2.5 w-full overflow-hidden rounded-full bg-slate-200"><span className={`block h-full rounded-full ${RELLENO_FINA[zona]}`} style={{ width: `${Math.max(pct ?? 0, pct ? 4 : 0)}%` }} /></span>
    </span>
  )
}

const textoDiasCorto = (d: number) => (d < 1 ? 'menos de 1 día' : d < 2 ? '1 día' : `${Math.floor(d)} días`)

/** Una fila por motor: dónde está, medidor del tanque y barra de mantenimiento a la vista (sin abrir nada). */
function FilaMotorGeneral({ m, p, resaltar, onToque }: { m: ResumenMotorAuditor; p: Pronostico; resaltar?: OrdenGeneral; onToque: () => void }) {
  const nivel = m.ayuda?.nivel ?? 'gris'
  return (
    <div data-motor-auditor={m.codigo}>
      <button type="button" onClick={onToque} className="flex min-h-14 w-full items-center gap-2.5 rounded-xl bg-white py-2 pl-2.5 pr-3 text-left ring-1 ring-inset ring-slate-200 active:bg-slate-50">
        <BandaNivel nivel={nivel} />
        <span className="min-w-0 flex-1">
          <span className="flex items-start justify-between gap-2">
            <span className="block min-w-0 break-words text-[15px] font-medium leading-tight text-slate-900">{etiquetaMotor(m.codigo, m.nombre)}</span>
            {nivel !== 'gris' && <InsigniaNivel nivel={nivel} />}
          </span>
          <span className="mt-0.5 block break-words text-[13px] leading-snug text-slate-700">
            {m.estado === 'EN_ESTACION' ? (m.estacion ?? 'Sin estación') : (NOMBRE_ESTADO[m.estado] ?? m.estado)}
            {m.zona ? ` · ${m.zona}` : ''}
            {m.fecha_ultimo ? ` · último registro ${fechaCorta(m.fecha_ultimo).slice(0, 5)}` : ''}
          </span>
          {/* En el teléfono: combustible arriba y mantenimiento abajo (una sola columna, nada encimado); en pantalla ancha, lado a lado */}
          <span className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2" data-pronostico>
            <span className="block min-w-0">
              <MedidorTanque saldo={m.tanque_id ? (m.saldo_gal ?? 0) : null} capacidad={m.capacidad_gal ?? null} />
              {m.tanque_id && m.capacidad_gal ? (
                <span className="mt-1 block text-sm text-slate-700" data-falta-llenar>
                  Para llenar: <strong className="font-bold text-slate-900">{cantidad(Math.max(m.capacidad_gal - (m.saldo_gal ?? 0), 0))} gal</strong>
                </span>
              ) : null}
              {m.tanque_id && (
                <LineaPronostico
                  texto={p.diasCombustible === null ? textoDias(null) : p.diasCombustible <= 0 ? 'Sin diésel' : `Alcanza para ${textoDias(p.diasCombustible)}`}
                  detalle={p.galDia !== null ? `${cantidad(p.galDia)} gal/día` : null}
                  alerta={p.diasCombustible !== null && p.diasCombustible < 3}
                  fuerte={resaltar === 'combustible'}
                  data-dias-combustible={p.diasCombustible === null ? '' : Math.floor(p.diasCombustible)}
                />
              )}
            </span>
            <span className="block min-w-0">
              <BarraMantenimiento horas={m.horas_desde_mant ?? 0} estimadas={m.horas_est_desde_mant ?? 0} intervalo={m.intervalo_horas ?? null} aviso={m.aviso_horas ?? null} />
              {Boolean(m.intervalo_horas) && (
                <LineaPronostico
                  texto={p.diasMantenimiento === null ? textoDias(null) : p.diasMantenimiento <= 0 ? 'Le toca ya' : `Le toca en ${textoDias(p.diasMantenimiento)}`}
                  detalle={p.horasDia !== null ? `${cantidad(p.horasDia)} h/día` : null}
                  alerta={p.diasMantenimiento !== null && p.diasMantenimiento < 7}
                  fuerte={resaltar === 'mantenimiento'}
                  data-dias-mantenimiento={p.diasMantenimiento === null ? '' : Math.floor(p.diasMantenimiento)}
                />
              )}
            </span>
          </span>
        </span>
        <IconChevronRight className="h-4 w-4 shrink-0 text-slate-400" />
      </button>
    </div>
  )
}

/** Una línea bajo el medidor: «Alcanza para 6 días · 14.4 gal/día». Si es poco, naranja con ⚠ (no solo color). Se parte en dos renglones si no cabe. */
function LineaPronostico({ texto, detalle, alerta, fuerte, ...props }: { texto: string; detalle: string | null; alerta: boolean; fuerte?: boolean } & Record<`data-${string}`, string | number>) {
  return (
    <span className="mt-1 flex flex-wrap items-baseline gap-x-2 leading-snug" {...props}>
      <span className={`text-sm ${fuerte || alerta ? 'font-extrabold' : 'font-bold'} ${alerta ? 'text-amber-800' : 'text-slate-900'}`}>
        {alerta ? '⚠ ' : ''}
        {texto}
      </span>
      {detalle && <span className="text-xs text-slate-600">{detalle}</span>}
    </span>
  )
}

function FichaMotorAuditor({ equipoId, generadoPor, temporadas, temporadasListas, onCerrar }: { equipoId: string; generadoPor: string; temporadas: TemporadaInfo[]; temporadasListas: boolean; onCerrar: () => void }) {
  // Temporada: la activa por defecto; las anteriores o «todo el historial» se piden aquí (sql/149)
  const [temporadaId, setTemporadaId] = useState('')
  const temporada = useMemo(() => (temporadaId === 'todo' ? null : (temporadas.find((t) => t.id === temporadaId) ?? temporadas.find((t) => t.activa) ?? null)), [temporadas, temporadaId])
  const [desde, setDesde] = useState('')
  const [hasta, setHasta] = useState('')
  const [estaciones, setEstaciones] = useState<string[]>([])
  const [codigosSenal, setCodigosSenal] = useState<string[]>([])
  const [limite, setLimite] = useState(40)
  const [abierta, setAbierta] = useState<string | null>(null)
  const [vista, setVista] = useState<VistaHistorial>('lista')
  const argumentos = useMemo(
    () => ({ p_equipo: equipoId, p_desde: desde || temporada?.fecha_inicio || null, p_hasta: hasta || temporada?.fecha_fin || null }),
    [equipoId, desde, hasta, temporada]
  )
  const { datos, cargando, error, recargar } = useLlamadaRpc<FichaMotor>('fn_mot_ficha_completa', argumentos, temporadasListas)
  const argumentosResumen = useMemo(() => ({ p_temporada: temporada?.id ?? null }), [temporada])
  const { datos: resumenSrv } = useLlamadaRpc<ResumenTemporadaServidor>('fn_mot_resumen_temporada', argumentosResumen, temporadasListas && temporadaId !== 'todo')

  const senalesDe = useMemo(() => {
    const m = new Map<string, Aviso[]>()
    for (const s of datos?.senales ?? []) m.set(s.registro_id, [...(m.get(s.registro_id) ?? []), { nivel: s.nivel, codigo: s.codigo, texto: s.texto }])
    return m
  }, [datos])
  const opcionesEstacion = useMemo(() => {
    const ids = new Map<string, string>()
    for (const t of datos?.tramos ?? []) if (t.estacion_id && t.estacion) ids.set(t.estacion_id, t.estacion)
    return [...ids.entries()].map(([valor, etiqueta]) => ({ valor, etiqueta }))
  }, [datos])
  const opcionesSenal = useMemo(() => [...new Set((datos?.senales ?? []).map((s) => s.codigo))].map((c) => ({ valor: c, etiqueta: c.replaceAll('_', ' ').toLowerCase() })), [datos])
  const registros = useMemo(
    () =>
      (datos?.registros ?? []).filter((r) => {
        if (estaciones.length > 0 && !(r.estacion_id && estaciones.includes(r.estacion_id))) return false
        if (codigosSenal.length > 0 && !(senalesDe.get(r.id) ?? []).some((s) => codigosSenal.includes(s.codigo))) return false
        return true
      }),
    [datos, estaciones, codigosSenal, senalesDe]
  )
  const activos = [desde, hasta, estaciones.length, codigosSenal.length].filter(Boolean).length
  const [filtros, setFiltros] = useState(false)
  const m = datos?.motor
  const cifras = useMemo<CifrasTemporada | null>(() => {
    if (!datos) return null
    if (temporadaId === 'todo' || !resumenSrv) return resumirRegistros(datos.registros)
    return resumenSrv.motores.find((x) => x.equipo_id === equipoId) ?? resumirRegistros([])
  }, [datos, resumenSrv, temporadaId, equipoId])
  const tramosResumen = temporadaId === 'todo' ? [] : (resumenSrv?.motores.find((x) => x.equipo_id === equipoId)?.tramos ?? [])
  const opcionesTemporada = useMemo(() => [...temporadas.map((t) => ({ id: t.id, titulo: t.nombre, subtitulo: t.activa ? 'Activa' : undefined })), { id: 'todo', titulo: 'Todo el historial' }], [temporadas])
  const filasTabla = useMemo(() => filasDeHoja(registros, {}, senalesDe), [registros, senalesDe])
  /** PDF: una sección por estación donde estuvo el motor (con su zona y tanque). */
  const exportar = (formato: 'pdf' | 'excel') => {
    if (!m) return
    const tramoDe = new Map((datos?.tramos ?? []).filter((t) => t.estacion_id).map((t) => [t.estacion_id as string, t]))
    const ids = [...new Set(registros.map((r) => r.estacion_id ?? ''))]
    const secciones = ids.map((id) => {
      const t = id ? tramoDe.get(id) : undefined
      return { motor: etiquetaMotor(m.codigo, m.nombre), estacion: t?.estacion ?? m.estacion, zona: t?.zona ?? null, tanque: t?.tanque ?? null, filas: filasDeHoja(registros.filter((r) => (r.estacion_id ?? '') === id), {}, senalesDe) }
    })
    descargarHoja(formato, { secciones, desde, hasta, generadoPor, generadoEn: formatearFechaHoraCorta(new Date().toISOString()) }, `Motor_${m.codigo}`)
  }

  return (
    <Modal abierto ancho="ancho" titulo={`Ficha · ${m?.codigo ?? ''}`} onCerrar={onCerrar}>
      <div className="flex flex-col gap-2" data-ficha-auditor>
        <EstadoConsulta cargando={cargando || !temporadasListas} error={error} vacio={!datos} textoVacio="Sin datos." />
        {datos && m && (
          <>
            <p className="text-xs text-slate-600">
              {m.nombre}
              {m.modelo ? ` · ${m.modelo}` : ''} · {m.estacion ?? NOMBRE_ESTADO[m.estado] ?? m.estado}
              {m.horo_ultimo !== null ? ` · horómetro ${cantidad(m.horo_ultimo)}` : ''}
            </p>
            <div data-selector-temporada>
              <SelectorBuscable
                valor={temporadaId === 'todo' ? 'todo' : (temporada?.id ?? '')}
                opciones={opcionesTemporada}
                onCambiar={setTemporadaId}
                placeholder="Temporada…"
                etiquetaBusqueda="Buscar temporada"
                permitirVacio={false}
              />
            </div>
            <ResumenTemporada cifras={cifras} subtitulo={temporadaId === 'todo' ? 'Todo el historial' : (temporada?.nombre ?? '')}>
              {tramosResumen.length > 1 && (
                <ul className="mt-2 flex flex-col gap-1 border-t border-slate-100 pt-2" data-resumen-tramos>
                  {tramosResumen.map((t) => (
                    <li key={t.id} className="flex items-baseline justify-between gap-2 text-xs text-slate-700">
                      <span className="min-w-0 truncate">{t.estacion ?? 'Estación'}{t.zona ? ` · ${t.zona}` : ''}</span>
                      <span className="shrink-0 tabular-nums">{cantidad(t.horas)} h · {cantidad(t.gal_gastados)} gal{t.rendimiento_gal_h === null ? '' : ` · ${cantidad(t.rendimiento_gal_h)} gal/h`}</span>
                    </li>
                  ))}
                </ul>
              )}
            </ResumenTemporada>
            {datos.ayuda?.mantenimiento && <FilaToque nivel={datos.ayuda.mantenimiento.nivel} titulo="Mantenimiento" linea2={datos.ayuda.mantenimiento.texto} linea3={`${cantidad(m.horas_desde_mant)} h desde el último mantenimiento${m.horas_estimadas_mant > 0 ? ` (${cantidad(m.horas_estimadas_mant)} h estimadas)` : ''}`} />}
            {datos.ayuda?.registro && <FilaToque nivel={datos.ayuda.registro.nivel} titulo="Registro del día" linea2={datos.ayuda.registro.texto} />}
            {datos.ayuda?.tanque && <FilaToque nivel={datos.ayuda.tanque.nivel} titulo="Tanque" linea2={datos.ayuda.tanque.texto} />}

            <h3 className="mt-2 text-xs font-bold uppercase tracking-wide text-slate-500">Dónde estuvo</h3>
            {datos.tramos.length === 0 && <p className="text-sm text-slate-500">Sin tramos.</p>}
            {datos.tramos.map((t) => (
              <FilaTramo key={t.id} t={t} />
            ))}

            {datos.movimientos.length > 0 && <h3 className="mt-2 text-xs font-bold uppercase tracking-wide text-slate-500">Movimientos</h3>}
            {datos.movimientos.map((x) => (
              <FilaToque
                key={x.id}
                nivel={x.anulado_at ? 'gris' : 'info'}
                titulo={<span className={x.anulado_at ? 'line-through opacity-60' : ''}>{NOMBRE_MOV[x.tipo] ?? x.tipo}</span>}
                linea2={`${formatearFechaHoraCorta(x.fecha_hora)}${x.motivo ? ` · ${x.motivo}` : ''}`}
                linea3={`${x.horometro !== null ? `Horómetro ${cantidad(x.horometro)}` : 'Sin horómetro'}${x.registrado_por ? ` · ${x.registrado_por}` : ''}`}
              />
            ))}

            <div className="mt-2 flex items-center justify-between gap-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Días registrados ({registros.length})</h3>
              <BotonFiltros abierto={filtros} activos={activos} onAlternar={() => setFiltros((v) => !v)} />
            </div>
            <VentanaFiltros abierto={filtros} onCerrar={() => setFiltros(false)} resultados={String(registros.length)}>
              <div className="flex flex-col gap-2 rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
                <div className="grid grid-cols-2 gap-2">
                  <label className="text-xs text-slate-600">
                    Desde
                    <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} className="mt-0.5 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-2 text-base" />
                  </label>
                  <label className="text-xs text-slate-600">
                    Hasta
                    <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} className="mt-0.5 min-h-11 w-full rounded-lg border border-slate-200 bg-white px-2 text-base" />
                  </label>
                </div>
                <SelectorMultiple etiqueta="Estación" opciones={opcionesEstacion} valores={estaciones} onCambiar={setEstaciones} />
                <SelectorMultiple etiqueta="Señal" opciones={opcionesSenal} valores={codigosSenal} onCambiar={setCodigosSenal} />
                {activos > 0 && (
                  <button type="button" className="min-h-11 text-sm font-semibold text-brand-700 underline" onClick={() => { setDesde(''); setHasta(''); setEstaciones([]); setCodigosSenal([]) }}>
                    Quitar filtros
                  </button>
                )}
              </div>
            </VentanaFiltros>
            <BarraVistaHistorial vista={vista} onVista={setVista} onExportar={exportar} puedeExportar={registros.length > 0} />
            {registros.length === 0 && <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-500 ring-1 ring-inset ring-slate-200">Nada con esos filtros.</p>}
            {vista === 'tabla' && registros.length > 0 && <HojaMotor titulo={etiquetaMotor(m.codigo, m.nombre)} filas={filasTabla} />}
            {vista === 'lista' && registros.slice(0, limite).map((r) => (
              <FilaRegistroFicha key={r.id} r={r} equipoId={m.equipo_id} senales={senalesDe.get(r.id) ?? []} abierta={abierta === r.id} onToque={() => setAbierta((a) => (a === r.id ? null : r.id))} />
            ))}
            {vista === 'lista' && registros.length > limite && (
              <Boton variante="fantasma" className="min-h-11" onClick={() => setLimite((l) => l + 40)} data-ver-mas>
                Ver más ({registros.length - limite})
              </Boton>
            )}
            <div className="flex gap-2">
              <Boton variante="secundario" className="min-h-11" onClick={recargar}>
                Actualizar
              </Boton>
              <Boton variante="fantasma" className="min-h-11" onClick={onCerrar}>
                Regresar
              </Boton>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

function FilaTramo({ t }: { t: TramoFicha }) {
  const nivel = t.ubicacion === 'ESTACION' ? ((t.dias_sin_registro ?? 0) >= 3 ? 'amarillo' : 'verde') : t.ubicacion === 'TALLER' ? 'info' : 'gris'
  return (
    <FilaToque
      atributos={{ 'data-tramo': t.id }}
      nivel={nivel}
      titulo={t.ubicacion === 'ESTACION' ? (t.estacion ?? 'Estación') : NOMBRE_UBICACION[t.ubicacion]}
      linea2={`${fechaCorta(t.desde.slice(0, 10))} → ${t.hasta ? fechaCorta(t.hasta.slice(0, 10)) : 'hoy'} · horómetro ${t.horo_entrada === null ? '—' : cantidad(t.horo_entrada)} → ${t.horo_salida === null ? (t.hasta ? '—' : 'en uso') : cantidad(t.horo_salida)}`}
      linea3={
        t.ubicacion === 'ESTACION'
          ? `${t.registros} registro${t.registros === 1 ? '' : 's'} · ${cantidad(t.horas)} h${t.horas_estimadas > 0 ? ` (${cantidad(t.horas_estimadas)} estimadas)` : ''} · ${cantidad(t.gal_gastados)} gal gastados · ${cantidad(t.gal_suministrados)} suministrados${t.rendimiento_prom !== null ? ` · ${cantidad(t.rendimiento_prom)} gal/h` : ''}${t.dias_sin_registro ? ` · ${t.dias_sin_registro} día(s) sin registro` : ''}${t.tanque ? ` · tanque ${t.tanque}` : ''}`
          : undefined
      }
    />
  )
}

function FilaRegistroFicha({ r, equipoId, senales, abierta, onToque }: { r: RegistroFicha; equipoId: string; senales: Aviso[]; abierta: boolean; onToque: () => void }) {
  const completo: RegistroMotor = {
    ...r,
    equipo_id: equipoId,
    estacion_id: r.estacion_id ?? '',
    tanque_id: r.tanque_id ?? '',
    registrado_por: null,
  }
  const nivel = r.anulado_at ? 'gris' : peorNivel(senales.map((s) => s.nivel).filter((x) => x !== 'info'))
  return (
    <FilaToque
      atributos={{ 'data-registro-ficha': r.id }}
      nivel={nivel}
      titulo={
        <span className={r.anulado_at ? 'line-through opacity-60' : ''}>
          {fechaCorta(r.fecha).slice(0, 5)} · {cantidad(r.horas)} h · {cantidad(r.gastado_gal)} gal
        </span>
      }
      derecha={r.rendimiento_gal_h === null ? undefined : <span>{cantidad(r.rendimiento_gal_h)} <span className="text-[11px] font-normal text-slate-500">gal/h</span></span>}
      linea2={`Horómetro ${cantidad(r.horo_ini)} → ${cantidad(r.horo_fin)} · Visor ${cantidad(r.visor_ini)} → ${cantidad(r.visor_fin)}`}
      linea3={<ChipsSenales avisos={r.anulado_at ? [] : senales} />}
      onToque={onToque}
      abierta={abierta}
    >
      <DetalleRegistroMotor r={completo} quien={r.registrado_por} senales={senales} />
    </FilaToque>
  )
}
