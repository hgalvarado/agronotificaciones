'use client'

/**
 * Recibir diésel al TANQUE de la estación (sql/147): se elige el tanque (de los tanques fijos asignados a la estación; con uno solo
 * ya viene elegido) y no se toca la bodega. Operación `diesel_recibir`. El chofer y el vehículo son los del catálogo de campo
 * (mismos selectores que Recibir producto).
 */

import { useMemo, useState } from 'react'
import { AreaTexto, Campo, Entrada } from '@/components/ui/Primitivos'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { aEntradaLocal, ahoraIso, deEntradaLocal } from '@/lib/fechas/zona'
import { claveBorrador, useAutoguardado, useBorrador } from '@/lib/fertirriego/borrador'
import { crearOperacion } from '@/lib/fertirriego/operaciones'
import { contarLetras } from '@/lib/fertirriego/corregir'
import type { Chofer, EstadoCampo, Estacion, Operacion, Persona, Vehiculo } from '@/lib/fertirriego/tipos'
import type { EstadoMotores, RecepcionMotor, TanqueFijo } from '@/lib/motores/estado'
import { exentoDeAlertasCuadre, predecir, recepcionesRecientes, saldoLibro, ventanaRecepcion, type Libro } from '@/lib/motores/cuadre'
import { useConfirmarSuma } from './ConfirmarSuma'
import { CajaLectura, CajaResultado } from './CajasMotor'
import { armarRecepcionDiesel } from '@/lib/motores/registroDiario'
import { SelectorChofer, SelectorVehiculo } from '@/components/fertirriego/ChoferVehiculo'
import { MarcoRegistro } from '@/components/fertirriego/MarcoRegistro'

/** Más de 5 min en el futuro (reloj del teléfono). */
const esFutura = (iso: string) => Date.parse(iso) > Date.now() + 5 * 60_000

/** Porcentaje lleno del tanque, para dibujarlo. */
const nivel = (gal: number, capacidad: number | null | undefined) => (capacidad ? Math.min(100, Math.max(0, (gal / capacidad) * 100)) : 0)

type Datos = { tanque?: string; fechaHora: string; galones: string; chofer: string; vehiculo: string; comentario: string; nuevos: Operacion[]; choferesAqui: Chofer[]; vehiculosAqui: Vehiculo[] }

export function FormRecibirDiesel({
  tanques,
  tanqueInicial,
  fechaInicial,
  saldoDe,
  corregir,
  motivoOpcional = false,
  motores,
  libro,
  campo,
  estacion,
  yo,
  registrar,
  onCerrar,
  onGuardado,
}: {
  /** Los tanques de la estación (fijos). */
  tanques: TanqueFijo[]
  /** El tanque que ya viene elegido (el del motor o el que se tocó). */
  tanqueInicial?: string
  /** Día (AAAA-MM-DD) con el que viene la recepción (el del registro que la pidió); sin esto, ahora. */
  fechaInicial?: string
  /** Saldo del tanque contando lo pendiente de enviar. */
  saldoDe: (tanqueId: string) => number
  /** Solo administrador: corrige una recepción ya guardada (se anula la vieja y se guarda la corregida, con motivo). */
  corregir?: RecepcionMotor
  /** Administrador: corregir sin motivo y sin huella (sql/178). */
  motivoOpcional?: boolean
  /** Estado de Motores: para la ventana de suma antes de guardar (registros, recepciones y exentos). */
  motores?: EstadoMotores
  /** sql/194: el libro del teléfono (lo bajado + la cola) con las reglas de la base: la ventana predice lo mismo que hará la base. */
  libro?: Libro | null
  campo: EstadoCampo
  estacion: Estacion
  yo: Persona
  registrar: (...ops: Operacion[]) => Promise<void>
  onCerrar: () => void
  onGuardado: (m: string) => void
}) {
  const borrador = useBorrador<Datos>(claveBorrador('diesel_recibir', yo.id, estacion.id, corregir ? `corregir-${corregir.id}` : tanques.length === 1 ? tanques[0].id : ''))
  const b = borrador.inicial
  const [tanque, setTanque] = useState(b?.tanque ?? corregir?.tanque_id ?? tanqueInicial ?? (tanques.length === 1 ? tanques[0].id : ''))
  const [fechaHora, setFechaHora] = useState(b?.fechaHora ?? (corregir ? aEntradaLocal(corregir.fecha_hora) : fechaInicial ? `${fechaInicial}T12:00` : aEntradaLocal(ahoraIso())))
  const [galones, setGalones] = useState(b?.galones ?? (corregir ? String(corregir.galones) : ''))
  const [chofer, setChofer] = useState(b?.chofer ?? corregir?.chofer_id ?? '')
  const [vehiculo, setVehiculo] = useState(b?.vehiculo ?? corregir?.vehiculo_id ?? '')
  const [comentario, setComentario] = useState(b?.comentario ?? corregir?.comentario ?? '')
  const [motivo, setMotivo] = useState('')
  const [aceptaNegativo, setAceptaNegativo] = useState(false)
  const [nuevos, setNuevos] = useState<Operacion[]>(b?.nuevos ?? [])
  const [choferesAqui, setChoferesAqui] = useState<Chofer[]>(b?.choferesAqui ?? [])
  const [vehiculosAqui, setVehiculosAqui] = useState<Vehiculo[]>(b?.vehiculosAqui ?? [])
  useAutoguardado(borrador, { tanque, fechaHora, galones, chofer, vehiculo, comentario, nuevos, choferesAqui, vehiculosAqui })

  const choferes = useMemo(() => [...campo.choferes, ...choferesAqui], [campo.choferes, choferesAqui])
  const vehiculos = useMemo(() => [...campo.vehiculos, ...vehiculosAqui], [campo.vehiculos, vehiculosAqui])
  const g = Number(galones.replace(',', '.'))
  const [dia = '', hora = ''] = fechaHora.split('T')
  const elegido = tanques.find((t) => t.id === tanque)
  const hay = tanque ? saldoDe(tanque) : 0
  // al corregir, el saldo ya trae la recepción vieja: se descuenta para no contarla dos veces
  const antes = Math.round((hay - (corregir && corregir.tanque_id === tanque ? Number(corregir.galones) : 0)) * 100) / 100
  const noCabe = Boolean(elegido?.capacidad_gal) && g > 0 && antes + g > (elegido?.capacidad_gal ?? 0)
  const { pedir, dialogo } = useConfirmarSuma(libro && tanque ? String(saldoLibro(libro, tanque)) : undefined)

  return (
    <MarcoRegistro
      titulo={corregir ? `Corregir recepción · ${estacion.nombre}` : `Llegó combustible · ${estacion.nombre}`}
      guia={{ id: 'motor_diesel', paso: '1' }}
      {...(corregir ? { permiso: 'anular' as const, sinCustodia: true, textoGuardar: 'Guardar corrección' } : {})}
      estacion={estacion}
      yo={yo}
      registrar={registrar}
      onCerrar={onCerrar}
      onGuardado={onGuardado}
      borrador={borrador}
      rapido
      construir={async ({ ubicacion, enNombreDe, pausa }) => {
        if (tanques.length === 0) return 'Sin tanques. Pide uno a Torre de Control.'
        if (corregir && !motivoOpcional && contarLetras(motivo) < 10) return 'Escribe por qué se corrige (mínimo 10 letras).'
        const fh = deEntradaLocal(fechaHora)
        if (!fh) return 'Falta la fecha y hora.'
        if (esFutura(fh)) return 'La fecha no puede ser futura.'
        const a = armarRecepcionDiesel({
          estacionId: estacion.id,
          tanqueId: tanque || null,
          galones: g,
          fechaHora: fh,
          choferId: chofer || null,
          vehiculoId: vehiculo || null,
          comentario,
        })
        if ('error' in a) return a.error
        // diseño 2026-12-04: la suma antes de guardar (no para el administrador ni para quien tenga «Registrar sin alertas de cuadre»)
        if (!corregir && motores && libro && !exentoDeAlertasCuadre(motores)) {
          const t = tanques.find((x) => x.id === tanque)
          // sql/194: la ventana usa la MISMA cuenta que hará la base (predecir); la fecha es el día de Honduras, no el de UTC
          const e = predecir(libro, { id: 'previo', tipo: 'diesel_recibir', datos: a.datos }).explicacion
          if (e) {
            const r = ventanaRecepcion(e, { galones: g, capacidad: t?.capacidad_gal ?? null, recientes: recepcionesRecientes(motores, tanque) })
            const ok = await pedir({ titulo: r.titulo, lineas: r.lineas, avisos: r.avisos, clave: String(saldoLibro(libro, tanque)) }, pausa)
            if (!ok) return 'Revisa los datos y guarda cuando estén bien.'
          }
        }
        // sql/150: corregir = UNA sola operación que anula la vieja y guarda la nueva en la misma transacción (todo o nada)
        const datos = corregir ? { ...a.datos, corrige_id: corregir.id, ...(motivo.trim() ? { motivo: `Corrección: ${motivo.trim()}` } : {}), ...(aceptaNegativo ? { acepta_saldo_negativo: true } : {}) } : a.datos
        const nueva = crearOperacion('diesel_recibir', datos, { ubicacion, enNombreDe: corregir ? (corregir.registrado_por ?? enNombreDe) : enNombreDe, resumen: `${corregir && (!motivoOpcional || motivo.trim()) ? 'Recepción CORREGIDA' : 'Combustible recibido'} · ${tanques.find((t) => t.id === tanque)?.nombre ?? estacion.nombre} · ${g} gal` })
        return [...nuevos, nueva]
      }}
    >
      <p className="text-center text-sm text-slate-700" data-bodega-recibir>
        Entra al <strong>tanque</strong>, no a la bodega.
      </p>
      {dialogo}
      {/* junto: en el teléfono debe caber sin bajar */}
      <div className="flex flex-col gap-2">
      <Campo etiqueta="🛢️ ¿En qué tanque se descargó?" requerido>
        <div data-selector-tanque-diesel>
          {/* con pocos tanques se ven dibujados; con muchos, el selector con búsqueda */}
          {tanques.length > 0 && tanques.length <= 4 ? (
            <div className={tanques.length === 1 ? 'grid' : 'grid grid-cols-2 gap-2'}>
              {tanques.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTanque(t.id)}
                  aria-pressed={tanque === t.id}
                  className={`flex min-h-16 items-center gap-2 rounded-xl p-1.5 text-left text-xs text-slate-600 ${tanque === t.id ? 'border-[3px] border-brand-700 bg-brand-50' : 'border border-slate-300 bg-white'}`}
                  data-tanque-opcion={t.id}
                >
                  <span className="relative h-11 w-8 shrink-0 overflow-hidden rounded-md border-2 border-slate-900" aria-hidden>
                    <span className="absolute inset-x-0 bottom-0 bg-brand-600" style={{ height: `${nivel(saldoDe(t.id), t.capacidad_gal)}%` }} />
                  </span>
                  <span className="min-w-0 break-words">
                    <strong className="block text-sm text-slate-900">{t.nombre}</strong>
                    {saldoDe(t.id)} gal{t.capacidad_gal ? ` de ${t.capacidad_gal}` : ''}
                    <span className="block">{t.motor_equipo_id ? 'con motor' : 'sin motor'}</span>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <SelectorBuscable
              valor={tanque}
              opciones={tanques.map((t) => ({
                id: t.id,
                titulo: t.nombre,
                subtitulo: `${saldoDe(t.id)} gal${t.capacidad_gal ? ` de ${t.capacidad_gal}` : ''}${t.motor_equipo_id ? ' · con motor' : ' · sin motor'}`,
              }))}
              onCambiar={setTanque}
              placeholder="Elegir tanque…"
              etiquetaBusqueda="Buscar tanque"
              permitirVacio={false}
            />
          )}
        </div>
      </Campo>
      <div className="flex flex-col gap-1.5">
        <div className={elegido ? 'grid grid-cols-[minmax(0,2.7fr)_minmax(0,1fr)] gap-1.5' : 'grid'}>
          <CajaLectura grande etiqueta="⛽ ¿Cuántos galones llegaron?" aria="Galones recibidos" valor={galones} onCambiar={setGalones} dato="data-galones" mal={noCabe} />
          {elegido && <CajaResultado etiqueta="Quedará" valor={g > 0 ? String(Math.round((antes + g) * 100) / 100) : '—'} mal={noCabe} data-quedara />}
        </div>
        {elegido && elegido.capacidad_gal ? (
          <div className="relative mt-1.5 h-5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
            <span className="absolute inset-y-0 left-0 bg-brand-700" style={{ width: `${nivel(antes, elegido.capacidad_gal)}%` }} />
            <span
              className="absolute inset-y-0 bg-lima-500"
              style={{ left: `${nivel(antes, elegido.capacidad_gal)}%`, width: `${Math.max(0, nivel(antes + (g > 0 ? g : 0), elegido.capacidad_gal) - nivel(antes, elegido.capacidad_gal))}%` }}
            />
          </div>
        ) : null}
        {elegido && <p className="mt-1 text-xs text-slate-600">Hay {hay} gal{elegido.capacidad_gal ? ` de ${elegido.capacidad_gal}` : ''}.</p>}
        {noCabe && <p className="text-xs font-semibold text-red-800" role="alert" data-no-cabe>⚠️ Pasa de la capacidad del tanque.</p>}
      </div>
      {/* la recepción se anota aparte del registro del día: su fecha y su hora son propias */}
      <div className="grid grid-cols-2 gap-2 max-[359px]:grid-cols-1">
        <Campo etiqueta="📅 Fecha" requerido>
          <Entrada type="date" value={dia} max={aEntradaLocal(ahoraIso()).slice(0, 10)} onChange={(e) => setFechaHora(`${e.target.value}T${hora}`)} data-fecha-hora />
        </Campo>
        <Campo etiqueta="🕒 Hora" requerido>
          <Entrada type="time" value={hora} onChange={(e) => setFechaHora(`${dia}T${e.target.value}`)} data-hora />
        </Campo>
      </div>
      <Campo etiqueta="¿Quién entregó? (chofer)">
        <SelectorChofer
          valor={chofer}
          onCambiar={setChofer}
          choferes={choferes}
          onNuevo={(op, c) => {
            setNuevos((n) => [...n, op])
            setChoferesAqui((x) => [...x, c])
          }}
        />
      </Campo>
      <Campo etiqueta="Vehículo">
        <SelectorVehiculo
          valor={vehiculo}
          onCambiar={setVehiculo}
          vehiculos={vehiculos}
          chofer={chofer}
          choferesVehiculos={campo.choferes_vehiculos}
          onNuevo={(op, v) => {
            setNuevos((n) => [...n, op])
            setVehiculosAqui((x) => [...x, v])
          }}
        />
      </Campo>
      {corregir && (
        <Campo etiqueta="Motivo de la corrección" requerido={!motivoOpcional}>
          <AreaTexto value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} placeholder="Qué estaba mal" data-motivo-correccion />
        </Campo>
      )}
      {corregir && (
        <label className="flex min-h-11 items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={aceptaNegativo} onChange={(e) => setAceptaNegativo(e.target.checked)} data-acepta-saldo-negativo />
          Aceptar si el tanque queda en negativo
        </label>
      )}
      <Campo etiqueta="📝 Observaciones">
        <AreaTexto value={comentario} onChange={(e) => setComentario(e.target.value)} rows={1} placeholder="Ej.: llegó con la pipa del proveedor (opcional)" data-comentario />
      </Campo>
      </div>
    </MarcoRegistro>
  )
}
