'use client'

/**
 * Inyección / Drench / Aseguramiento de calidad por lote (Campo), POR ZONA (sql/166): se elige la ZONA y todo (lotes, plan,
 * historial) es de esa zona. La estación solo se elige en cada producto cuando salió de una bodega (descuenta de esa).
 * Funciona sin señal igual que Fertirriego (misma cola, misma bodega). Arriba, grande, «Aplicar por lote»; debajo, cuatro
 * pestañas: «Historial» (la que abre), «Plan» (por DDT, con filtros rápidos), «Por lote» y «Bodega» (saldo de una estación
 * de la zona). Solo se ve lo de las zonas de la persona. El cumplimiento y la tendencia son de AGL.
 * El estado de la conexión y los envíos están en el encabezado de toda la app.
 */

import { ProveedorReenvio, useCorregirPedido } from '@/lib/fertirriego/reenvio'
import { AvisoRechazos } from '@/components/campo/AvisoRechazos'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { AvisoDestinoPerdido, useAplicarDestino, useDestinoAlerta, useResaltarDestino } from '@/lib/alertas/useDestinoAlerta'
import { Alerta, Boton, ListaEsqueleto } from '@/components/ui/Primitivos'
import { EncabezadoModulo } from '@/components/campo/EncabezadoModulo'
import { PestanasCarpeta } from '@/components/campo/kit'
import type { ModuloCampo } from '@/lib/campo/fichas'
import { useEstacionElegida } from '@/lib/campo/estacionElegida'
import { RegistroServiceWorker } from '@/components/fertirriego/RegistroServiceWorker'
import { CLAVE_BODEGA_GENERAL, type BodegaGeneral } from '@/lib/fertirriego/bodegaGeneral'
import { saldosLocales } from '@/lib/fertirriego/calculos'
import { nombrePersona } from '@/lib/fertirriego/bitacora'
import { EVENTO_GUARDADO_FALLIDO, type GuardadoFallido } from '@/lib/fertirriego/guardadoFondo'
import { useCampo } from '@/lib/fertirriego/useCampo'
import { FormObjetivosRegistro } from './FormObjetivosRegistro'
import type { AplicacionInyeccion } from '@/lib/inyeccion/estado'
import type { LlamadaCorregir } from '@/lib/fertirriego/corregir'
import { rotuloLote } from '@/lib/inyeccion/lotes'
import { EncabezadoEnvios } from '@/components/fertirriego/EncabezadoEnvios'
import type { Operacion } from '@/lib/fertirriego/tipos'
import { useInyeccion } from '@/lib/inyeccion/useInyeccion'
import { estacionPorDefecto, estacionesDeZona, marcoDeZona, planDeZona, zonaInicial, zonasDisponibles, type EstacionInyeccion } from '@/lib/inyeccion/zona'
import { useZonaInyeccion } from '@/lib/inyeccion/zonaElegida'
import { permisoHistoricoDe, useCampoExtras } from '@/lib/campo/useCampoExtras'
import { AvisoModoPruebas, esEstacionPrueba } from '@/components/campo/AvisoModoPruebas'
import { FichaProducto } from './FichaProducto'
import { FormAplicacionLote } from './FormAplicacionLote'
import { VistaHistorialInyeccion } from './VistaHistorialInyeccion'
import { VistaPlanGeneral } from './VistaPlanGeneral'
import { VistaPorLote } from './VistaPorLote'
import { VistaBodegaInyeccion } from './VistaBodegaInyeccion'
import { pestanaPermitida, pestanaValida, type AccesoCampo } from '@/lib/campo/pestanas'

const RUTAS_SW = ['/inyeccion']

type Pestana = 'historial' | 'plan' | 'lote' | 'bodega'
/** Enlace profundo de una alerta: sin pestana, un registro o un día llevan al Historial. */
const pestanaPorDefectoIny = (d: { registro?: string; fecha?: string }) => (d.registro || d.fecha ? 'historial' : null)

const PESTANAS: [Pestana, string][] = [
  ['historial', 'Historial'],
  ['plan', 'Plan'],
  ['lote', 'Por lote'],
  ['bodega', 'Bodega'],
]

const chip = (activo: boolean) =>
  `min-h-11 shrink-0 rounded-full px-4 text-sm font-bold ring-1 ring-inset transition-colors ${activo ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-700 ring-slate-300'}`

export function CampoInyeccion({ usuarioId, acceso, modulos }: { usuarioId: string; acceso?: AccesoCampo; modulos?: ModuloCampo[] }) {
  // sql/169: pestañas con permiso
  const visibles = useMemo(() => PESTANAS.filter(([id]) => pestanaPermitida('inyeccion', id, acceso)), [acceso])
  const clavesVisibles = useMemo(() => visibles.map(([id]) => id), [visibles])
  const campo = useCampo(usuarioId, 'inyeccion')
  const iny = useInyeccion(usuarioId)
  // sql/140: permiso temporal de «Registro histórico» y «Eliminar por completo» (de Inyección)
  const extras = useCampoExtras(usuarioId, 'inyeccion')
  const { estado, cola } = campo
  // La estación que usa en Campo: solo para proponer la zona al entrar y la estación de cada producto
  const { estacionId, elegirEstacion } = useEstacionElegida(usuarioId)
  const [zonaGuardada, elegirZona] = useZonaInyeccion(usuarioId)
  const [pestanaElegida, setPestana] = useState<Pestana>('historial')
  const pestana = pestanaValida(pestanaElegida, clavesVisibles)
  const [ventana, setVentana] = useState<{ lote?: string; categoria?: string } | null>(null)
  // «Corregir» un rechazado: mientras su formulario está abierto
  const [reenvio, setReenvio] = useState<Operacion | null>(null)
  if (reenvio && !ventana) setReenvio(null)
  const [ficha, setFicha] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [fallo, setFallo] = useState<GuardadoFallido | null>(null)
  const [bodegaElegida, setBodegaElegida] = useState('')

  // Estaciones (bodegas) de las zonas de la persona: las que bajó Inyección (166); si aún no, las de Fertirriego
  const estacionesFert = useMemo(() => estado?.estaciones ?? [], [estado?.estaciones])
  const estacionesIny = useMemo<EstacionInyeccion[]>(
    () => iny.estado?.estaciones ?? estacionesFert.map((e) => ({ id: e.id, nombre: e.nombre, zona_id: e.zona_id, zona: e.zona })),
    [iny.estado?.estaciones, estacionesFert]
  )
  const zonas = useMemo(() => zonasDisponibles(iny.estado?.lotes ?? [], estacionesIny), [iny.estado?.lotes, estacionesIny])
  const zonaEstacion = estacionesIny.find((e) => e.id === estacionId)?.zona_id
  const zona = zonaInicial(zonas, zonaGuardada, estacionId ? zonaEstacion : undefined)
  const estacionesZona = useMemo(() => (zona ? estacionesDeZona(estacionesIny, zona.id) : []), [estacionesIny, zona])

  // Enlace profundo de una alerta (?pestana=&estacion=&registro=&fecha=): la estación lleva a SU zona
  const alerta = useDestinoAlerta()
  const [preparado, setPreparado] = useState(false)
  const alListo = useCallback(() => setPreparado(true), [])
  const ponerPestana = useCallback((p: string) => setPestana(p as Pestana), [])
  const irAEstacion = useCallback(
    (id: string) => {
      elegirEstacion(id)
      const z = estacionesIny.find((e) => e.id === id)
      if (z) elegirZona(z.zona_id ?? '')
    },
    [elegirEstacion, elegirZona, estacionesIny]
  )
  const { actualizar: actualizarIny } = iny
  const { sincronizarAhora } = campo
  const refrescarDestino = useCallback(() => {
    actualizarIny()
    void sincronizarAhora()
  }, [actualizarIny, sincronizarAhora])
  useAplicarDestino({ alerta, hayEstado: Boolean(estado), estaciones: estacionesFert, pestanasValidas: clavesVisibles, pestanaPorDefecto: pestanaPorDefectoIny, setEstacionId: irAEstacion, setPestana: ponerPestana, alListo, refrescar: refrescarDestino })
  useResaltarDestino(alerta, { listo: preparado, ids: [alerta.destino.registro, alerta.destino.fecha] })

  // Saldo por estación: si el teléfono tiene la estación en Fertirriego, con lo pendiente de enviar; si no, el del servidor
  const saldoDe = useMemo(() => {
    const cache = new Map<string, Map<string, number>>()
    return (id: string): Map<string, number> => {
      if (!id) return new Map()
      const hit = cache.get(id)
      if (hit) return hit
      const m =
        estado && estacionesFert.some((e) => e.id === id)
          ? saldosLocales(estado, cola, id)
          : new Map(Object.entries(estacionesIny.find((e) => e.id === id)?.saldos ?? {}).map(([k, v]) => [k, Number(v) || 0]))
      cache.set(id, m)
      return m
    }
  }, [estado, cola, estacionesFert, estacionesIny])

  // Bodega general: lo último que bajó la sincronización (solo se relee al terminar una sincronización)
  const [bodegaServidor, setBodegaServidor] = useState<BodegaGeneral | null>(null)
  const { preferencia: leerPreferencia, sincronizadoEn } = campo
  useEffect(() => {
    let vivo = true
    void leerPreferencia<BodegaGeneral>(CLAVE_BODEGA_GENERAL).then((b) => vivo && setBodegaServidor(b))
    return () => {
      vivo = false
    }
  }, [leerPreferencia, sincronizadoEn])

  const pendientes = cola.filter((o) => o.estado_local === 'PENDIENTE').length

  // Al terminar de enviar lo pendiente se trae lo nuevo de Inyección (una sola vez por transición)
  const antes = useRef(pendientes)
  const { actualizar } = iny
  // bucle-ok: «actualizar» es estable (useCallback sobre un cliente memorizado), solo corre al pasar de pendientes a 0 y la bajada pasa por el freno de useInyeccion
  useEffect(() => {
    if (antes.current > 0 && pendientes === 0) actualizar()
    antes.current = pendientes
  }, [pendientes, actualizar])

  // Guardado en segundo plano que falló: el borrador sigue ahí
  useEffect(() => {
    const fallido = (e: Event) => setFallo((e as CustomEvent<GuardadoFallido>).detail)
    window.addEventListener(EVENTO_GUARDADO_FALLIDO, fallido)
    return () => window.removeEventListener(EVENTO_GUARDADO_FALLIDO, fallido)
  }, [])

  const guardado = (m: string) => {
    setAviso(m)
    setTimeout(() => setAviso((a) => (a === m ? null : a)), 6000)
  }

  // Los productos de Inyección y, si no están ahí, los demás publicados a las estaciones (mismo catálogo `materiales`)
  const nombreProducto = (id: string) => iny.estado?.materiales.find((m) => m.id === id)?.descripcion ?? estado?.materiales.find((m) => m.id === id)?.descripcion ?? 'un producto'
  const unidadProducto = (id: string) => iny.estado?.materiales.find((m) => m.id === id)?.unidad ?? estado?.materiales.find((m) => m.id === id)?.unidad ?? ''
  const puedeRegistrar = iny.estado?.permisos?.registrar ?? false
  const puedeAnular = iny.estado?.permisos?.anular ?? false
  const puedeCorregir = iny.estado?.permisos?.corregir ?? false
  const puedeObjetivo = iny.estado?.permisos?.editar_objetivo ?? false
  // sql/177: corregir un registro (mismo formulario, con motivo) y agregar/cambiar el objetivo de uno ya guardado
  const [corrigiendo, setCorrigiendo] = useState<AplicacionInyeccion | null>(null)
  const [objetivando, setObjetivando] = useState<AplicacionInyeccion | null>(null)
  const enviarCorreccion = async (a: AplicacionInyeccion, l: LlamadaCorregir) => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) throw new Error('Necesitas señal para corregir.')
    const { error: e } = await campo.supabase.rpc('fn_iny_corregir', { p_documento: a.id, p_datos: l.p_datos, p_motivo: l.p_motivo, p_id: l.p_id })
    if (e) throw new Error(/fetch|network|Failed/i.test(e.message) ? 'Necesitas señal para corregir.' : e.message)
    // Bitácora y Bodega salen del estado de Fertirriego: se traen ya (si no, el original se vería hasta la próxima sincronización)
    await Promise.all([iny.actualizar(), campo.sincronizarAhora()])
  }
  const guardarObjetivos = async (a: AplicacionInyeccion, lineas: { material_id: string; objetivos: { id: string; nombre: string; tipo?: string }[] }[]) => {
    const { error: e } = await campo.supabase.rpc('fn_iny_objetivos_asignar', { p_aplicacion: a.id, p_lineas: lineas })
    if (e) throw new Error(/fetch|network|Failed/i.test(e.message) ? 'Necesitas señal para guardar el objetivo.' : e.message)
    await iny.actualizar()
  }

  // El plan de la zona (categorías activas): lo usan Plan y Por lote
  const planZona = useMemo(
    () =>
      iny.estado && zona
        ? planDeZona(iny.estado.plan, iny.estado.lotes ?? [], estacionesIny, zona.id, new Set(iny.estado.categorias.map((c) => c.clave)))
        : [],
    [iny.estado, zona, estacionesIny]
  )

  /** «Corregir y reenviar» (Envíos): abre «Aplicar por lote» con el lote de ese envío. */
  function corregirEnvio(o: Operacion) {
    const lote = typeof o.datos.lote === 'string' ? o.datos.lote : undefined
    const categoria = typeof o.datos.categoria_clave === 'string' ? o.datos.categoria_clave : undefined
    if (typeof o.datos.zona_id === 'string') elegirZona(o.datos.zona_id)
    setReenvio(o)
    setVentana({ lote, categoria })
  }
  useCorregirPedido(campo.cola, Boolean(estado && iny.estado), corregirEnvio)

  if (campo.cargando && !estado) return <ListaEsqueleto filas={4} />

  // sql/169: modo «estacionero» = hay que tener a cargo una estación de la zona (la base exige lo mismo)
  const porEstacionero = acceso?.modo === 'estacionero'
  const aCargoEnZona = Boolean(
    zona && estado && estacionesFert.some((e) => (e.zona_id ?? '') === zona.id && e.custodio_id === estado.yo.id && e.custodia_estado === 'ACTIVA')
  )
  const registraAqui = puedeRegistrar && (!porEstacionero || aCargoEnZona)
  const marco = zona && estado ? marcoDeZona(zona, estado.yo, { registrar: registraAqui, anular: puedeAnular, corregir: puedeCorregir }) : null
  // Registro histórico: el permiso temporal de alguna estación de la zona (se registra con esa estación)
  const historico = estacionesZona.map((e) => permisoHistoricoDe(extras, e.id)).find((p) => p !== null) ?? null
  const bodega = estacionesZona.find((e) => e.id === bodegaElegida)?.id || estacionPorDefecto(estacionesZona, estacionId) || estacionesZona[0]?.id || ''
  const estacionPrueba = estacionesZona.find((e) => esEstacionPrueba(e)) ?? null

  return (
    <ProveedorReenvio value={reenvio ? { op: reenvio, listo: () => campo.descartar(reenvio.id) } : null}>
    <div className="campo-legible flex flex-col gap-3 pb-6">
      <EncabezadoModulo modulos={modulos} actual="inyeccion" titulo="Inyección" icono="gota" subtitulo={zona ? zona.nombre : null} />
      <RegistroServiceWorker rutas={RUTAS_SW} />

      <EncabezadoEnvios campo={campo} onActualizar={iny.actualizar} actualizando={iny.cargando} onCorregir={corregirEnvio} sinVolver={Boolean(modulos && modulos.length > 1)} />

      {campo.error && <Alerta>{campo.error}</Alerta>}
      {iny.error && <Alerta tono="ambar">{iny.error}</Alerta>}
      {aviso && (
        <div role="status" data-aviso className="rounded-xl bg-brand-700 px-3 py-2 text-sm font-semibold text-white">
          {aviso}
        </div>
      )}
      <AvisoRechazos cola={campo.cola} estado={estado} rechazos={campo.rechazos} onCerrar={campo.cerrarRechazo} avisos={campo.avisos} onCerrarAviso={campo.cerrarAviso} />
      {fallo && (
        <div role="alert" data-guardado-fallido className="rounded-xl bg-red-50 p-3 text-sm text-red-900 ring-1 ring-inset ring-red-100">
          <p className="font-bold">No se pudo guardar «{fallo.formulario}» ({fallo.estacion}, {fallo.hora}).</p>
          <p className="mt-0.5 text-xs">Lo que escribiste quedó como borrador. Abre «Aplicar por lote» para continuarlo. Error: {fallo.error}</p>
          <button type="button" className="mt-2 min-h-11 text-xs font-semibold text-red-800 underline" onClick={() => setFallo(null)}>
            Cerrar
          </button>
        </div>
      )}

      {!estado || !iny.estado ? (
        <Alerta tono="ambar">Abre esta pantalla una vez con señal para descargar tus zonas y el plan. Después funciona sin señal.</Alerta>
      ) : !zona || !marco ? (
        <Alerta tono="ambar">No tienes zonas asignadas. Pide a tu jefe que te asigne una zona en Usuarios.</Alerta>
      ) : (
        <>
          {zonas.length > 1 && (
            <div className="flex items-center gap-2" data-selector-zona>
              <span className="w-12 shrink-0 text-xs font-bold uppercase tracking-wide text-slate-500">Zona</span>
              <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto pb-1">
                {zonas.map((z) => (
                  <button key={z.id || 'sin'} type="button" aria-pressed={z.id === zona.id} onClick={() => elegirZona(z.id)} className={chip(z.id === zona.id)} data-zona-iny={z.nombre}>
                    {z.id === zona.id ? '✓ ' : ''}
                    {z.nombre}
                  </button>
                ))}
              </div>
            </div>
          )}
          <AvisoDestinoPerdido alerta={alerta} />
          <AvisoModoPruebas estacion={estacionPrueba} />
          <span hidden data-zona={zona.nombre} />

          {puedeRegistrar && !registraAqui ? (
            <Alerta tono="ambar">Inyección se registra por estacionero: recibe una estación de esta zona.</Alerta>
          ) : registraAqui ? (
            <Boton className="min-h-14 w-full text-lg" onClick={() => setVentana({})} data-aplicar-por-lote>
              Aplicar por lote
            </Boton>
          ) : (
            <Alerta tono="ambar">Tu rol puede ver Inyección pero no registrar. Pídelo a tu supervisor.</Alerta>
          )}

          {visibles.length === 0 && <Alerta tono="ambar">Tu rol no tiene pestañas en Inyección. Pídelo a tu supervisor.</Alerta>}
          <PestanasCarpeta
            etiqueta="Secciones de Inyección"
            datos="inyeccion"
            opciones={visibles.map(([id, texto]) => ({ clave: id, nombre: texto }))}
            activa={pestana}
            onElegir={(id) => setPestana(id as typeof pestana)}
          >
          {pestana === 'historial' && (
            <VistaHistorialInyeccion
              estado={iny.estado}
              cola={cola}
              estacion={marco}
              zonaId={zona.id}
              estacionesZona={estacionesZona}
              yo={estado.yo}
              puedeAnular={puedeAnular}
              puedeCorregir={puedeCorregir}
              puedeObjetivo={puedeObjetivo}
              onCorregir={setCorrigiendo}
              onObjetivos={setObjetivando}
              puedeEliminar={extras.eliminar_definitivo}
              nombreProducto={nombreProducto}
              unidadProducto={unidadProducto}
              nombreQuien={(id) => nombrePersona(estado, id)}
              registrar={campo.registrar}
              onGuardado={guardado}
              onEliminado={(m) => {
                guardado(m)
                iny.actualizar()
              }}
            />
          )}
          {pestana === 'plan' && <VistaPlanGeneral estado={iny.estado} cola={cola} lineas={planZona} onFicha={setFicha} />}
          {pestana === 'lote' && (
            <VistaPorLote
              estado={iny.estado}
              cola={cola}
              lineas={planZona}
              puedeRegistrar={registraAqui}
              onAplicar={(lote, categoria) => setVentana({ lote, categoria })}
            />
          )}

          {pestana === 'bodega' &&
            (estacionesZona.length === 0 ? (
              <p className="rounded-xl bg-slate-50 p-4 text-center text-sm text-slate-600 ring-1 ring-inset ring-slate-200" data-bodega-sin-estaciones>
                Esta zona no tiene estaciones.
              </p>
            ) : (
              <div className="flex flex-col gap-2">
                {estacionesZona.length > 1 && (
                  <div className="flex gap-1.5 overflow-x-auto pb-1" data-bodega-estaciones>
                    {estacionesZona.map((e) => (
                      <button key={e.id} type="button" aria-pressed={e.id === bodega} onClick={() => setBodegaElegida(e.id)} className={chip(e.id === bodega)} data-bodega-estacion={e.nombre}>
                        {e.id === bodega ? '✓ ' : ''}
                        {e.nombre}
                      </button>
                    ))}
                  </div>
                )}
                <VistaBodegaInyeccion estacionId={bodega} campoEstado={estado} inyeccion={iny.estado} saldos={saldoDe(bodega)} servidor={bodegaServidor} />
              </div>
            ))}

          {ficha && iny.estado.materiales.find((m) => m.id === ficha) && (
            <FichaProducto producto={iny.estado.materiales.find((m) => m.id === ficha)!} onCerrar={() => setFicha(null)} />
          )}

          {corrigiendo && zona && marco && (
            <FormAplicacionLote
              inyeccion={iny.estado}
              zona={zona}
              marco={marco}
              estacionesZona={estacionesZona}
              estacionPreferida={estacionId}
              yo={estado.yo}
              saldoDe={saldoDe}
              materialesCampo={estado.materiales}
              registrar={campo.registrar}
              corregir={{
                aplicacion: corrigiendo,
                contexto: {
                  tipo: 'aplicacion_lote',
                  documentoId: corrigiendo.id,
                  ejecutor: corrigiendo.registrado_por,
                  motivoOpcional: iny.estado.permisos?.es_admin === true,
                  enviar: (l) => enviarCorreccion(corrigiendo, l),
                },
              }}
              onCerrar={() => setCorrigiendo(null)}
              onGuardado={guardado}
            />
          )}

          {objetivando && (
            <FormObjetivosRegistro
              aplicacion={objetivando}
              rotulo={rotuloLote(iny.estado.lotes, objetivando.lote)}
              nombreProducto={nombreProducto}
              catalogo={iny.estado.objetivos ?? []}
              guardar={(lineas) => guardarObjetivos(objetivando, lineas)}
              onCerrar={() => setObjetivando(null)}
              onGuardado={guardado}
            />
          )}

          </PestanasCarpeta>

          {ventana && (
            <FormAplicacionLote
              inyeccion={iny.estado}
              zona={zona}
              marco={marco}
              estacionesZona={estacionesZona}
              estacionPreferida={estacionId}
              yo={estado.yo}
              saldoDe={saldoDe}
              loteInicial={ventana.lote}
              categoriaInicial={ventana.categoria}
              historico={historico}
              materialesCampo={estado.materiales}
              registrar={campo.registrar}
              onCerrar={() => setVentana(null)}
              onGuardado={guardado}
            />
          )}
        </>
      )}
    </div>
    </ProveedorReenvio>
  )
}
