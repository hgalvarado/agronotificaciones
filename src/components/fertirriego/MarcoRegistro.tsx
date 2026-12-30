'use client'

/**
 * El marco común de todo registro del campo: título, quién registra (custodia / «registrar por otro»), la
 * ubicación obligatoria y el botón Guardar. Cada formulario solo arma sus datos (`construir`).
 *
 * Reglas (las mismas de la base, para que la pantalla no prometa lo que la base rechaza):
 *   - Registra quien tiene la estación a cargo.
 *   - Quien tiene «Registrar por otro» (jefe, parametrista) registra a nombre de un estacionero de la estación.
 *   - Sin una de las dos, no se registra (se explica por qué).
 */

import { OrigenEnvio } from '@/components/campo/OrigenEnvio'
import { GuiaPaso } from '@/components/ayuda/GuiaPaso'
import { crearAccionUnica } from '@/lib/ui/accionUnica'
import { useEffect, useRef, useState } from 'react'
import { Modal } from '@/components/ui/Modal'
import { Alerta, AreaTexto, Boton, Campo } from '@/components/ui/Primitivos'
import { armarCorreccion, MOTIVO_MINIMO_ADMIN, validarMotivo } from '@/lib/fertirriego/corregir'
import { useCorreccion, type ContextoCorreccion } from './Correccion'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { obtenerUbicacion, type ResultadoUbicacion } from '@/lib/fertirriego/ubicacion'
import type { Estacion, Operacion, Persona, Ubicacion } from '@/lib/fertirriego/tipos'
import { copiaBorrador, restaurarBorrador, type Borrador } from '@/lib/fertirriego/borrador'
import { fraseCorta } from '@/lib/fertirriego/errorEnvio'
import { moduloDe, useReenvio } from '@/lib/fertirriego/reenvio'
import { avisarFallido, avisarIniciado } from '@/lib/fertirriego/guardadoFondo'
import { nuevoId } from '@/lib/fertirriego/operaciones'
import { aEntradaLocal, hoyIso } from '@/lib/fechas/zona'
import { useModoAcceso, type ModoRegistro } from '@/lib/campo/modoAcceso'
import { EncabezadoPaso } from '@/components/campo/kit'

/** Modo «asistente» (un paso por pantalla): el formulario decide qué paso se ve; el marco pone el encabezado y el pie. */
export type Asistente = {
  actual: number
  total: number
  pregunta: string
  nota?: string
  /** Puede pasar al siguiente paso (si no, el botón queda apagado y se dice por qué). */
  puedeSeguir: boolean
  motivo?: string
  onAtras: () => void
  onSiguiente: () => void
  /** Aviso fijo solo en el último paso (además de `avisoPie`, que sale siempre). */
  avisoUltimo?: React.ReactNode
  /** Ayuda corta de este paso (lib/ayuda/guias.ts). */
  guia?: { id: string; paso: string }
}

/** «hoy a las 10:32» o «el 11/11 a las 18:05» (hora de Honduras). */
function horaBorrador(iso: string): string {
  const local = aEntradaLocal(iso) // AAAA-MM-DDTHH:mm en UTC-6
  const [fecha, hora] = local.split('T')
  if (!fecha || !hora) return 'antes'
  return fecha === hoyIso() ? `hoy a las ${hora}` : `el ${fecha.slice(8, 10)}/${fecha.slice(5, 7)} a las ${hora}`
}

const NOMBRE_PERMISO: Record<string, string> = {
  aplicar: 'Aplicar',
  anular: 'Anular',
  relevo: 'Relevo',
  trasladar: 'Trasladar',
  autorizar_traslado: 'Autorizar traslado',
}

/** `pausa(true)`: el formulario espera una respuesta de la persona (ventana «Revisa antes de guardar»): el botón no dice «Guardando…». */
export type ContextoRegistro = { ubicacion: Ubicacion | null; enNombreDe: string | null; ejecutor: string; pausa?: (enPausa: boolean) => void }

export function puedeRegistrar(
  estacion: Estacion,
  yo: Persona,
  modo?: ModoRegistro
): { si: boolean; porOtro: boolean; motivo: string | null } {
  // sql/169: módulo «por zona del rol»: basta el permiso (la base pide el mismo y el alcance), sin custodia
  if (modo?.porZona) {
    return (modo.permitido ?? estacion.permisos.aplicar)
      ? { si: true, porOtro: false, motivo: null }
      : { si: false, porOtro: false, motivo: 'Tu rol no tiene permiso para registrar aquí. Pídelo a tu supervisor.' }
  }
  if (estacion.custodio_id === yo.id && estacion.custodia_estado !== 'EN_ENTREGA') return { si: true, porOtro: false, motivo: null }
  // sql/235: el titular lo sumó a su equipo de apoyo: puede registrar mientras la estación no esté en entrega
  if (estacion.custodia_estado !== 'EN_ENTREGA' && (estacion.apoyos ?? []).some((a) => a.id === yo.id)) return { si: true, porOtro: false, motivo: null }
  if (estacion.permisos.en_nombre_de) return { si: true, porOtro: true, motivo: null }
  if (!estacion.custodio_id) {
    return { si: false, porOtro: false, motivo: 'La estación todavía no está a cargo de nadie. Pide a tu jefe que te la asigne.' }
  }
  return {
    si: false,
    porOtro: false,
    motivo: `La estación está a cargo de ${estacion.custodio ?? 'otra persona'}. Pídele que te sume a su equipo, o recíbela en el relevo.`,
  }
}

/** Campo que explica cada rechazo (por las palabras del mensaje de la base). */
const CAMPO_DEL_ERROR: [RegExp, string][] = [
  [/área|area cubierta/i, '[data-area-cubierta]'],
  [/rpm|revoluciones/i, '[data-rpm]'],
  [/hor[oó]metro/i, '[data-horo-fin]'],
  [/visor/i, '[data-visor-fin]'],
  [/saldo|alcanza|inventario|bodega/i, '[data-cantidad]'],
]

function marcarLoQueFallo(mensaje: string | null | undefined, alMarcar: (si: boolean) => void) {
  const selector = CAMPO_DEL_ERROR.find(([r]) => r.test(mensaje ?? ''))?.[1]
  if (!selector) return
  // El formulario termina de pintarse (y el modal de acomodar el foco) antes de desplazar
  const t = window.setTimeout(() => {
    const campos = document.querySelectorAll<HTMLElement>(selector)
    // Con varios productos no se sabe cuál fue: no se marca ninguno
    if (campos.length !== 1) return
    campos[0].classList.add('!ring-4', '!ring-red-500', '!bg-red-50')
    campos[0].scrollIntoView({ block: 'center' })
    alMarcar(true)
  }, 600)
  return () => window.clearTimeout(t)
}

export function MarcoRegistro({
  titulo,
  estacion,
  yo,
  onCerrar,
  onGuardado,
  registrar,
  construir,
  children,
  textoGuardar = 'Guardar',
  sinCustodia = false,
  permiso = 'aplicar',
  borrador,
  rapido = false,
  soloLectura = false,
  textoCancelar = 'Regresar',
  onCancelar,
  permisoHistorico = false,
  avisoPie,
  asistente,
  guia,
  fondoSuave = false,
  sinEstacionEnTitulo = false,
}: {
  /** Lo registrado no es de una estación (motor en el taller): el título no la nombra. */
  sinEstacionEnTitulo?: boolean
  /** Fondo gris suave aunque no sea un asistente (las tarjetas blancas resaltan). */
  fondoSuave?: boolean
  /** Un paso por pantalla (Atrás / Siguiente; Guardar solo en el último). Sin esto, el marco es el de siempre. */
  asistente?: Asistente
  /** Ayuda con globitos en formularios de una sola pantalla (en los asistentes va dentro de `asistente.guia`). */
  guia?: { id: string; paso: string }
  /** Aviso compacto fijo sobre los botones del pie (no tapa el formulario). */
  avisoPie?: React.ReactNode
  /**
   * Solo ver (piloto 2, punto 2: el detalle de un registro): el pie dice solo «Listo», sin avisos de custodia y sin
   * pedir la ubicación hasta que se elija una acción.
   */
  soloLectura?: boolean
  /**
   * sql/116 · Registro histórico: basta el permiso temporal que dio el administrador (la base lo exige y NO pide la
   * custodia: no mueve inventario). Siempre se registra a nombre de quien lo hace.
   */
  permisoHistorico?: boolean
  textoCancelar?: string
  /** El botón secundario del pie (por omisión cierra). */
  onCancelar?: () => void
  /** Borrador del formulario (lib/fertirriego/borrador): se avisa si se recuperó y se borra al guardar. */
  borrador?: Pick<Borrador<unknown>, 'clave' | 'recuperado' | 'terminar' | 'descartar' | 'foto'>
  /**
   * Guardado rápido (piloto 1): valida, cierra y termina en segundo plano. `construir` recibe `ubicacion: null`;
   * la ubicación se pone después en TODAS las operaciones que devuelva. Si falla, vuelve el borrador y la pantalla
   * avisa (guardadoFondo). Los relevos no lo usan (necesitan el resultado antes de seguir).
   */
  rapido?: boolean
  /**
   * Sin exigir la custodia, solo el permiso: la bitácora de horas (no toca la bodega) y anular con «Anular».
   * Es la misma regla que aplica la base para esos registros.
   */
  sinCustodia?: boolean
  permiso?: 'aplicar' | 'anular' | 'relevo' | 'trasladar' | 'autorizar_traslado'
  titulo: string
  estacion: Estacion
  yo: Persona
  onCerrar: () => void
  onGuardado: (mensaje: string) => void
  registrar: (...ops: Operacion[]) => Promise<void>
  /** Arma los registros, o devuelve el error a mostrar. Puede pedir confirmación con `confirmar`. */
  construir: (ctx: ContextoRegistro) => Operacion[] | string | Promise<Operacion[] | string>
  children: React.ReactNode
  textoGuardar?: string
}) {
  const modoAcceso = useModoAcceso()
  // sql/170 · «Corregir»: el mismo formulario, con motivo y permiso «Corregir» (sin custodia), guardado en línea
  const correccion = useCorreccion()
  const [motivoCorreccion, setMotivoCorreccion] = useState('')
  const regla = correccion
    ? estacion.permisos.corregir
      ? { si: true, porOtro: false, motivo: null }
      : { si: false, porOtro: false, motivo: 'Tu rol no tiene «Corregir» en esta estación.' }
    : permisoHistorico
    ? { si: true, porOtro: false, motivo: null }
    : sinCustodia
    ? (modoAcceso.permisos?.[permiso] ?? estacion.permisos[permiso])
      ? { si: true, porOtro: false, motivo: null }
      : { si: false, porOtro: false, motivo: `Tu rol no tiene «${NOMBRE_PERMISO[permiso]}» en esta estación.` }
    : puedeRegistrar(estacion, yo, modoAcceso)
  const pedido = useReenvio()
  const reenvio = borrador?.clave.includes(':reenvio@') ? pedido : null
  // Al corregir, a nombre de quién se había registrado
  const [porQuien, setPorQuien] = useState<string>(reenvio?.op.en_nombre_de ?? (regla.porOtro ? (estacion.custodio_id ?? '') : yo.id))
  const [guardando, setGuardando] = useState(false)
  // Corrigiendo: se lleva a la persona al campo que falló y se marca en rojo
  const mensajeRechazo = reenvio?.op.mensaje
  const [marcado, setMarcado] = useState(false)
  useEffect(() => marcarLoQueFallo(mensajeRechazo, setMarcado), [mensajeRechazo])
  const [error, setError] = useState<string | null>(null)
  // El aviso sale ARRIBA y fijo, y la pantalla sube hasta él (antes quedaba al final y nadie lo veía)
  const refError = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (error) refError.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [error])

  // La ubicación se empieza a pedir al ABRIR el formulario (piloto 1, punto 2): al tocar Guardar ya suele estar
  const ubicacionPedida = useRef<Promise<ResultadoUbicacion> | null>(null)
  const ubicacionLista = useRef<ResultadoUbicacion | null>(null)
  useEffect(() => {
    if (soloLectura || ubicacionPedida.current) return
    const p = obtenerUbicacion()
    ubicacionPedida.current = p
    void p.then((r) => {
      ubicacionLista.current = r
    })
  }, [soloLectura])

  /** La ubicación para el registro: la ya obtenida, la que se está pidiendo, o (si el GPS no respondió) otra vez. */
  function ubicacionAhora(): Promise<ResultadoUbicacion> {
    const lista = ubicacionLista.current
    if (lista && lista.tipo !== 'sin_ubicacion') return Promise.resolve(lista)
    if (!lista && ubicacionPedida.current) return ubicacionPedida.current
    return obtenerUbicacion()
  }

  // con señal se envía ya; sin señal queda en el teléfono (antes decía siempre «Se envía solo cuando haya señal»)
  const mensajeGuardado = () => (typeof navigator !== 'undefined' && navigator.onLine === false ? 'Sin señal: TODAVÍA NO está registrado. Se envía solo cuando haya señal.' : 'Enviando… Si no entra, te sale un aviso rojo.')

  // 194: un clic = un registro. La guarda es síncrona: un doble clic ya no arma dos operaciones con UUID distintos (F10)
  const [accion] = useState(() => crearAccionUnica())
  function guardar() {
    return accion.ejecutar(guardarUnaVez)
  }

  async function guardarUnaVez() {
    setError(null)
    if (!regla.si) return setError(regla.motivo)
    if (regla.porOtro && !porQuien) return setError('Elige a nombre de quién registras.')
    if (correccion) return await corregir(correccion)
    setGuardando(true)
    try {
      // La ubicación es OPCIONAL: sin permiso o sin GPS se guarda igual (la base lo anota «sin ubicación»)
      // Sin la estación a cargo, el registro va SIEMPRE «por otro» (aunque elija su propio nombre): así la base
      // aplica la regla de «Registrar por otro» y no la de custodia
      const enNombreDe = regla.porOtro ? porQuien : null
      const contexto = { enNombreDe, ejecutor: enNombreDe ?? yo.id, pausa: (v: boolean) => setGuardando(!v) }

      // Cada registro lleva lo que se llenó (para «Corregir»); el que corrige dice a cuál rechazado reemplaza
      const foto = borrador?.foto()
      const marcar = (ops: Operacion[]) =>
        ops.map((o) => ({
          ...o,
          lugar: estacion.nombre,
          ...(moduloDe(o.tipo) ? { formulario: foto } : {}),
          ...(reenvio && o.tipo === reenvio.op.tipo ? { datos: { ...o.datos, reemplaza: reenvio.op.id } } : {}),
        }))

      if (!rapido) {
        const u = await ubicacionAhora()
        const r = await construir({ ...contexto, ubicacion: u.tipo === 'ok' ? u.ubicacion : null })
        if (typeof r === 'string') return setError(r)
        if (r.length === 0) return
        await registrar(...marcar(r))
        if (reenvio && r.some((o) => o.tipo === reenvio.op.tipo)) await reenvio.listo()
        borrador?.terminar()
        onGuardado(mensajeGuardado())
        onCerrar()
        return
      }

      // Rápido: se valida aquí; la ubicación y el almacén terminan en segundo plano con el formulario ya cerrado
      const r = await construir({ ...contexto, ubicacion: null })
      if (typeof r === 'string') return setError(r)
      if (r.length === 0) return
      const id = nuevoId()
      avisarIniciado({ id })
      const copia = borrador ? copiaBorrador(borrador.clave) : null
      // El borrador se quita ya (si se vuelve a abrir el formulario mientras termina, no se registra dos veces)
      borrador?.terminar()
      onGuardado('Guardando…')
      onCerrar()
      void terminarEnFondo(id, marcar(r), copia)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo guardar.')
    } finally {
      setGuardando(false)
    }
  }

  /** sql/170: arma el registro corregido y lo manda EN LÍNEA (una sola transacción en la base). */
  async function corregir(c: ContextoCorreccion) {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return setError('Necesitas señal para corregir.')
    const sinMotivo = c.motivoOpcional ? (motivoCorreccion.trim() ? validarMotivo(motivoCorreccion, MOTIVO_MINIMO_ADMIN) : null) : validarMotivo(motivoCorreccion)
    if (sinMotivo) return setError(sinMotivo)
    setGuardando(true)
    try {
      const u = await ubicacionAhora()
      const ubicacion = u.tipo === 'ok' ? u.ubicacion : null
      const r = await construir({ ubicacion, enNombreDe: null, ejecutor: c.ejecutor ?? yo.id })
      if (typeof r === 'string') return setError(r)
      const llamada = armarCorreccion(r, { tipo: c.tipo, documentoId: c.documentoId, motivo: motivoCorreccion, fijos: c.fijos, extra: c.extra, motivoOpcional: c.motivoOpcional })
      if (typeof llamada === 'string') return setError(llamada)
      await c.enviar(llamada)
      borrador?.terminar()
      onGuardado('Corregido.')
      onCerrar()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo corregir.')
    } finally {
      setGuardando(false)
    }
  }

  async function terminarEnFondo(id: string, ops: Operacion[], copia: string | null) {
    try {
      const u = await ubicacionAhora()
      const ubicacion = u.tipo === 'ok' ? u.ubicacion : null
      await registrar(...ops.map((o) => ({ ...o, ubicacion })))
      if (reenvio && ops.some((o) => o.tipo === reenvio.op.tipo)) await reenvio.listo()
      onGuardado(mensajeGuardado())
    } catch (e) {
      if (borrador) restaurarBorrador(borrador.clave, copia)
      avisarFallido({
        id,
        formulario: titulo,
        estacion: estacion.nombre,
        error: e instanceof Error ? e.message : String(e),
        hora: aEntradaLocal(new Date().toISOString()).replace('T', ' '),
      })
    }
  }

  return (
    <Modal
      abierto
      fondoSuave={Boolean(asistente) || fondoSuave}
      acciones={!asistente && guia ? <GuiaPaso key={`${guia.id}.${guia.paso}`} id={guia.id} paso={guia.paso} /> : undefined}
      ancho={asistente || fondoSuave ? 'medio' : 'normal'}
      onCerrar={onCerrar}
      titulo={`${correccion ? 'Corregir · ' : ''}${titulo}${sinEstacionEnTitulo || titulo.includes(estacion.nombre) ? '' : ` · ${estacion.nombre}`}`}
      pie={
        soloLectura ? (
          <Boton className="w-full" onClick={onCerrar} data-listo-detalle>
            Listo
          </Boton>
        ) : (
        <div className="flex flex-col gap-2">
        {avisoPie}
        {asistente && asistente.actual >= asistente.total ? asistente.avisoUltimo : null}
        {asistente && asistente.actual < asistente.total && !asistente.puedeSeguir && asistente.motivo ? (
          <p className="text-center text-sm font-semibold text-amber-800" data-motivo-paso>
            {asistente.motivo}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <Boton
            variante="secundario"
            className={asistente ? 'min-h-14 flex-none basis-24' : 'flex-1 basis-32'}
            onClick={asistente && asistente.actual > 1 ? asistente.onAtras : (onCancelar ?? onCerrar)}
            disabled={guardando}
            data-cancelar-registro
            {...(asistente && asistente.actual > 1 ? { 'data-atras': '' } : {})}
          >
            {asistente && asistente.actual > 1 ? '‹ Atrás' : textoCancelar}
          </Boton>
          {asistente && asistente.actual < asistente.total ? (
            <Boton className="min-h-14 flex-1 basis-20 text-lg" onClick={asistente.onSiguiente} disabled={!asistente.puedeSeguir} data-siguiente>
              Siguiente ›
            </Boton>
          ) : (
            <Boton className={`flex-1 basis-20 ${asistente ? 'min-h-14 text-lg' : ''}`} onClick={() => void guardar()} disabled={guardando || !regla.si} data-guardar-registro>
              {guardando ? 'Guardando…' : textoGuardar}
            </Boton>
          )}
        </div>
        </div>
        )
      }
    >
      <div className="flex flex-col gap-4">
        {reenvio && (
          <div className="sticky top-0 z-20 rounded-xl bg-red-50 px-3 py-3 shadow-md ring-2 ring-inset ring-red-400" role="alert" data-arregla>
            <p className="break-words text-base font-bold text-red-800">{fraseCorta(reenvio.op.mensaje)}</p>
            <OrigenEnvio op={reenvio.op} estado={{ yo, estaciones: [estacion], materiales: [] }} sinQue />
            <p className="mt-0.5 text-sm text-red-900">{marcado ? 'Arregla lo que está en rojo y guarda.' : 'Revisa, arregla y guarda.'}</p>
          </div>
        )}
        {borrador?.recuperado && (
          <div className="flex flex-wrap items-center gap-2 rounded-xl bg-sky-50 px-3 py-2 text-sm text-sky-900 ring-1 ring-inset ring-sky-200" data-borrador-recuperado>
            <span className="min-w-0 flex-1 basis-48 break-words">
              Continuando tu borrador de {horaBorrador(borrador.recuperado)}. Nada se ha registrado todavía.
            </span>
            <button
              type="button"
              className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-bold text-sky-800 underline hover:bg-sky-100"
              data-descartar-borrador
              onClick={() => {
                borrador.descartar()
                onGuardado('Borrador descartado.')
                onCerrar()
              }}
            >
              Descartar
            </button>
          </div>
        )}
        {!soloLectura && !regla.si && <Alerta tono="ambar">{regla.motivo}</Alerta>}
        {correccion && (
          <div className="flex flex-col gap-2" data-correccion>
            <Alerta tono="azul">Se anula el original y se guarda este. Necesita señal.</Alerta>
            <Campo etiqueta={correccion?.motivoOpcional ? "Motivo de la corrección (opcional)" : "Motivo de la corrección"} requerido={!correccion?.motivoOpcional}>
              <AreaTexto
                value={motivoCorreccion}
                onChange={(e) => setMotivoCorreccion(e.target.value)}
                rows={2}
                maxLength={500}
                placeholder="Ej. la dosis era 12, no 10"
                data-motivo-correccion
              />
            </Campo>
          </div>
        )}
        {!soloLectura && regla.si && regla.porOtro && !correccion && (
          <div className="rounded-xl bg-amber-50 p-3 ring-1 ring-inset ring-amber-200">
            <p className="mb-1.5 text-xs font-semibold text-amber-800">
              Registras por otra persona (queda anotado que lo hiciste tú)
            </p>
            <SelectorBuscable
              valor={porQuien}
              opciones={[{ id: yo.id, titulo: `${yo.nombre} (yo)` }, ...estacion.personas.filter((p) => p.id !== yo.id).map((p) => ({ id: p.id, titulo: p.nombre }))]}
              onCambiar={setPorQuien}
              placeholder="¿A nombre de quién?"
              etiquetaBusqueda="Buscar persona"
            />
          </div>
        )}
        {error && (
          <div ref={refError} className="sticky top-0 z-20" role="alert" data-error-registro>
            <Alerta>{error}</Alerta>
          </div>
        )}
        {asistente && <EncabezadoPaso actual={asistente.actual} total={asistente.total} pregunta={asistente.pregunta} nota={asistente.nota} derecha={asistente.guia ? <GuiaPaso key={`${asistente.guia.id}.${asistente.guia.paso}`} id={asistente.guia.id} paso={asistente.guia.paso} /> : undefined} />}
        {children}
      </div>
    </Modal>
  )
}
