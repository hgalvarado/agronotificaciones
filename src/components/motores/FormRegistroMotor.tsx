'use client'

/**
 * Registro diario del motor = la hoja física FTR_F-MA-103, con sus mismos campos y su mismo orden: fecha, control de horas del motor
 * (horómetro inicial, final, horas), lectura del visor del tanque (galones iniciales, finales, gastados), rendimiento, revoluciones,
 * lectura de caudal (inicial y final). La firma es de quien ENTREGA el combustible y se anota al recibirlo. El suministro de combustible NO se escribe aquí: se recibe con «Recibir
 * combustible» y la base lo toma de las recepciones del día. El gastado (inicial − final) y el rendimiento
 * se calculan en vivo y las alertas salen al instante, con texto claro. Sin señal: se guarda en el teléfono y se envía solo
 * (operación `motor_registro_diario`). Se registran jornadas de ayer o anteriores: nunca se asume «hoy».
 */

import { useReenvio } from '@/lib/fertirriego/reenvio'
import { useEffect, useMemo, useState } from 'react'
import { AreaTexto, Campo, Insignia } from '@/components/ui/Primitivos'
import { ayerIso, deEntradaLocal, ahoraIso, hoyIso } from '@/lib/fechas/zona'
import { claveBorrador, useAutoguardado, useBorrador } from '@/lib/fertirriego/borrador'
import { crearOperacion } from '@/lib/fertirriego/operaciones'
import { contarLetras } from '@/lib/fertirriego/corregir'
import type { Estacion, Operacion, Persona, PermisoHistorico } from '@/lib/fertirriego/tipos'
import { avisoTanqueRegistro, entradasTras, exentoDeAlertasCuadre, fechaPropuesta, fechasRegistradas, libroConCola, predecir, resumenRegistro, saldoLibro, textoGalones, visorIniEsperado, visorInicialPropuesto } from '@/lib/motores/cuadre'
import { useConfirmarSuma } from './ConfirmarSuma'
import { FotoEnRegistro } from './FotoHoja'
import { enviarHojas, guardarHoja } from '@/lib/motores/fotoHoja'
import { recibidoEnDia, type EstadoMotores, type MotorEstacion, type OperacionPendienteMotor, type RegistroMotor } from '@/lib/motores/estado'
import { armarRegistroDiario, calcularRegistro, proponerInicial } from '@/lib/motores/registroDiario'
import { sumarDias } from '@/lib/motores/historial'
import { alertasRegistro, fechaUltimaLocal, horasEstimadas, rendimientoReferencia } from '@/lib/motores/senales'
import { MarcoRegistro } from '@/components/fertirriego/MarcoRegistro'
import { TONO_DE_NIVEL } from './ElementosMotor'

type Datos = {
  fecha: string
  horoIni: string | null
  horoFin: string
  visorIni: string | null
  visorFin: string
  rpm: string
  horoCambiado: boolean
  visorCambiado: boolean
  horoMalo?: boolean
  comentario: string
  caudalIni?: string
  caudalFin?: string
}

const num = (t: string): number | null => {
  const s = t.trim().replace(',', '.')
  if (!s) return null
  const n = Number(s)
  return Number.isFinite(n) ? n : null
}
const fmtFecha = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`
const ORIGEN: Record<string, string> = { cola: 'en cola', registro: 'registro', motor: 'último guardado' }

function CajaNumero({ valor, onCambiar, dato, etiqueta, deshabilitado = false }: { valor: string; onCambiar: (v: string) => void; dato: string; etiqueta: string; deshabilitado?: boolean }) {
  return (
    <input
      inputMode="decimal"
      onFocus={(e) => e.currentTarget.select()}
      aria-label={etiqueta}
      value={valor}
      disabled={deshabilitado}
      onChange={(e) => onCambiar(e.target.value.replace(/[^\d.,]/g, ''))}
      placeholder="0"
      {...{ [dato]: true }}
      className="min-h-11 w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-right text-base font-semibold tabular-nums focus:border-brand-600 focus:outline-none disabled:bg-slate-50"
    />
  )
}

function Calculado({ etiqueta, valor, dato }: { etiqueta: string; valor: string; dato: string }) {
  return (
    <Campo etiqueta={etiqueta}>
      <p className="flex min-h-11 items-center justify-end rounded-lg bg-slate-50 px-3 text-base font-bold tabular-nums text-slate-800" {...{ [dato]: true }}>
        {valor}
      </p>
    </Campo>
  )
}

const Seccion = ({ children }: { children: string }) => <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{children}</p>

export function FormRegistroMotor({
  motor,
  estado,
  pendientes,
  estacion,
  yo,
  usuarioId,
  historico,
  corregir,
  motivoOpcional = false,
  registrar,
  onAbrirRecibir,
  onCerrar,
  onGuardado,
  cargarHasta,
}: {
  motor: MotorEstacion
  estado: EstadoMotores
  pendientes: OperacionPendienteMotor[]
  estacion: Estacion
  yo: Persona
  /** Dueño de la cola de fotos de la hoja. */
  usuarioId: string
  /** sql/140: permiso temporal «Registro histórico» de esta estación (si lo tiene, se ofrece la casilla). */
  historico?: PermisoHistorico | null
  /** Solo administrador: corrige un registro ya guardado (se anula el viejo y se guarda el corregido, con motivo). */
  corregir?: RegistroMotor
  /** Administrador: corregir sin motivo y sin huella (sql/178). */
  motivoOpcional?: boolean
  registrar: (...ops: Operacion[]) => Promise<void>
  /** «Recibir combustible»: abre la recepción al tanque, con la fecha de este registro. */
  onAbrirRecibir: (fecha: string) => void
  onCerrar: () => void
  onGuardado: (m: string) => void
  /** 231: el teléfono solo baja los últimos 21 días; al registrar un día más viejo se piden los anteriores (para validar el horómetro y el visor). */
  cargarHasta?: (fecha: string) => Promise<void>
}) {
  const borrador = useBorrador<Datos>(claveBorrador('motor_registro', yo.id, estacion.id, corregir ? `corregir-${corregir.id}` : motor.equipo_id))
  const c0 = corregir
  const t0 = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v))
  const b = borrador.inicial
  const [motivo, setMotivo] = useState('')
  const [fotoHoja, setFotoHoja] = useState<string | null>(null)
  // 194: «Registrar día» nunca propone un día que ya tiene registro (ayer si está libre; si no, hoy)
  const [fecha, setFecha] = useState(() => b?.fecha ?? c0?.fecha ?? fechaPropuesta(fechasRegistradas(estado, motor.equipo_id, pendientes), hoyIso(), ayerIso()) ?? hoyIso())
  const [horoIni, setHoroIni] = useState<string | null>(b?.horoIni ?? (c0 ? t0(c0.horo_ini) : null))
  const [horoFin, setHoroFin] = useState(b?.horoFin ?? (c0 ? t0(c0.horo_fin) : ''))
  const [visorIni, setVisorIni] = useState<string | null>(b?.visorIni ?? (c0 ? t0(c0.visor_ini) : null))
  const [visorFin, setVisorFin] = useState(b?.visorFin ?? (c0 ? t0(c0.visor_fin) : ''))
  const [rpm, setRpm] = useState(b?.rpm ?? (c0 ? t0(c0.rpm) : ''))
  const [horoCambiado, setHoroCambiado] = useState(b?.horoCambiado ?? c0?.horo_cambiado ?? false)
  const [visorCambiado, setVisorCambiado] = useState(b?.visorCambiado ?? c0?.visor_cambiado ?? false)
  // Horómetro dañado: no hay lectura; las horas quedan en 0, el diésel sí se registra y las horas se estiman solo para el mantenimiento
  const [horoMalo, setHoroMalo] = useState(b?.horoMalo ?? false)
  const algunProblema = horoMalo || horoCambiado || visorCambiado
  const [medidoresPedido, setMedidores] = useState(false)
  const medidoresAbierto = medidoresPedido || algunProblema
  const [comentario, setComentario] = useState(b?.comentario ?? c0?.comentario ?? '')
  const [caudalIni, setCaudalIni] = useState(b?.caudalIni ?? (c0 ? t0(c0.caudal_ini) : ''))
  const [caudalFin, setCaudalFin] = useState(b?.caudalFin ?? (c0 ? t0(c0.caudal_fin) : ''))
  // sql/140 · Registro histórico: día pasado, sin custodia y SIN mover el diésel del tanque (la base lo vuelve a validar)
  const rechazado = useReenvio()
  const [esHistorico, setEsHistorico] = useState(rechazado?.op.datos.historica === true)
  useAutoguardado(borrador, { fecha, horoIni, horoFin, visorIni, visorFin, rpm, horoCambiado, visorCambiado, horoMalo, comentario, caudalIni, caudalFin })

  // 231: un día cerca del borde de lo bajado (o más viejo) necesita lo anterior para validar. Una sola vez por fecha: si no avanza, no se insiste.
  const cubierto = estado.cubierto_desde ?? estado.desde
  const hayMas = estado.hay_mas ?? true
  useEffect(() => {
    if (!cargarHasta || !cubierto || !hayMas || fecha.length !== 10) return
    if (fecha < sumarDias(cubierto, 7)) void cargarHasta(sumarDias(fecha, -21))
    // bucle-ok: al cubrir la fecha (cubierto retrocede) la condición deja de cumplirse; si falla no cambia cubierto y no se repite
  }, [fecha, cubierto, hayMas, cargarHasta])

  // El inicial propuesto es la lectura final del último registro ANTERIOR a esta fecha (cola incluida)
  const propuesta = useMemo(() => proponerInicial({ equipoId: motor.equipo_id, fecha, estado, pendientes }), [motor.equipo_id, fecha, estado, pendientes])
  // Horómetro dañado: no se escribe ninguna lectura; se usa donde terminó el motor la última vez
  const siguiente = estado.registros.filter((r) => r.equipo_id === motor.equipo_id && !r.anulado_at && r.fecha > fecha).sort((a, b) => a.fecha.localeCompare(b.fecha))[0]
  const horoBase = propuesta.horoIni ?? siguiente?.horo_ini ?? motor.horo_ultimo ?? 0
  const horoIniTxt = horoMalo ? String(horoBase) : horoIni ?? (propuesta.horoIni !== null ? String(propuesta.horoIni) : '')
  // sql/194: el visor inicial sale de UNA regla (la de la base, con el orden que guarda): el final del registro anterior del tanque
  // + lo que entró después de aquel visor (recepciones del día incluidas, devoluciones restadas). Corregir: el que DEBÍA tener ese
  // registro (lo recibido después del original NO cuenta: F1). En un registro histórico no se compara contra el tanque.
  const tanqueId = motor.tanque?.id ?? corregir?.tanque_id ?? ''
  const libro = useMemo(() => libroConCola(estado, pendientes), [estado, pendientes])
  const recibidoHoy = tanqueId ? recibidoEnDia(tanqueId, fecha, estado, pendientes) : 0
  const visorPrevio = !tanqueId ? null : corregir ? visorIniEsperado(libro.estado, corregir) : (visorInicialPropuesto(libro.estado, tanqueId, fecha)?.visor ?? null)
  const visorIniTxt = visorIni ?? (visorPrevio !== null ? String(visorPrevio) : '')
  const yaRegistrado = !corregir && fechasRegistradas(estado, motor.equipo_id, pendientes).has(fecha)
  const horoFinEf = horoMalo ? horoIniTxt : horoFin
  const visorFinEf = visorFin

  const hoy = hoyIso()
  // sql/147: el suministro del día = lo recibido ese día en el tanque (recepciones, también las pendientes de enviar)
  const recibido = recibidoHoy
  const { pedir, dialogo } = useConfirmarSuma(tanqueId ? String(saldoLibro(libro, tanqueId)) : undefined)
  const calc = calcularRegistro(
    { horoIni: num(horoIniTxt), horoFin: num(horoFinEf), visorIni: num(visorIniTxt), visorFin: num(visorFinEf), recibido },
    { horoCambiado }
  )
  // Las horas salen en cuanto se escribe el horómetro final (sin esperar los galones)
  const hi = num(horoIniTxt), hf = num(horoFinEf)
  const horasVivo = hi !== null && hf !== null ? (hf >= hi ? Math.round((hf - hi) * 100) / 100 : horoCambiado ? 0 : null) : null
  const completo = num(horoIniTxt) !== null && num(horoFinEf) !== null && num(visorIniTxt) !== null && num(visorFinEf) !== null
  const visorSube = completo && (num(visorFinEf) as number) > (num(visorIniTxt) as number) && recibidoHoy === 0
  // lo que el sistema tenía al empezar ese día (sin lo que entra después del visor): contra eso se compara el visor inicial
  const sistemaIni = tanqueId ? Math.round((saldoLibro(libro, tanqueId) - entradasTras(libro.estado, tanqueId, fecha, Infinity)) * 100) / 100 : null
  const ultima = fechaUltimaLocal(motor, pendientes)
  // el libro solo se compara con el registro más reciente del motor (igual que la base)
  const compararLibro = !esHistorico && (ultima === null || fecha > ultima)
  // cálculo barato y puro: sin useMemo (el compilador de React memoriza solo)
  const alertas = alertasRegistro({
    fecha,
    horoIni: num(horoIniTxt),
    horoFin: num(horoFinEf),
    visorIni: num(visorIniTxt),
    visorFin: num(visorFinEf),
    suministro: recibido,
    horoCambiado,
    visorCambiado,
    previo: { horoIni: propuesta.horoIni, visorEsperado: visorPrevio, fechaBase: propuesta.fechaBase },
    sistemaIni: compararLibro ? sistemaIni : null,
    registros: estado.registros,
    equipoId: motor.equipo_id,
    historico: esHistorico,
  })
  const estimadas = completo && calc.horas === 0 && calc.gastado !== null ? horasEstimadas(0, calc.gastado, rendimientoReferencia(estado.registros, motor.equipo_id, fecha)) : null

  const avisoPie = (
    <div className="flex flex-col gap-1.5" data-avisos-registro>
      {yaRegistrado && (
        <p className="rounded-lg bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 ring-1 ring-inset ring-red-600/20" role="alert" data-ya-registrado>
          Ya hay un registro del {fmtFecha(fecha)}. Elige otra fecha o usa «Corregir» en el Historial.
        </p>
      )}
      {propuesta.origen && propuesta.fechaBase && (
        <p className="text-xs text-slate-600">
          Sigue del {fmtFecha(propuesta.fechaBase)} ({ORIGEN[propuesta.origen]}).
        </p>
      )}
      {completo &&
        !visorSube &&
        calc.errores.map((e) => (
          <p key={e} className="rounded-lg bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-800 ring-1 ring-inset ring-red-600/20" role="alert" data-error-registro>
            {e}
          </p>
        ))}
      {alertas.map((a) => (
        <p
          key={a.codigo}
          className="flex items-start gap-2 rounded-lg bg-slate-50 px-3 py-1.5 text-xs text-slate-800 ring-1 ring-inset ring-slate-200"
          role={a.nivel === 'rojo' ? 'alert' : 'status'}
          data-aviso-continuidad={a.codigo}
        >
          <Insignia tono={TONO_DE_NIVEL[a.nivel]}>{a.nivel === 'rojo' ? 'Urgente' : 'Atención'}</Insignia>
          <span className="min-w-0 flex-1 break-words pt-0.5">{a.texto}</span>
        </p>
      ))}
      {completo && calc.duranteDia && (
        <p className="text-xs text-slate-600" data-aviso-registro>
          Entró combustible ese día.
        </p>
      )}
    </div>
  )

  return (
    <MarcoRegistro
      titulo={`${corregir ? 'Corregir registro' : 'Registrar el día de trabajo'} · ${motor.codigo}`}
      guia={{ id: 'motor_dia', paso: '1' }}
      {...(corregir ? { permiso: 'anular' as const, sinCustodia: true, textoGuardar: 'Guardar corrección' } : {})}
      estacion={estacion}
      yo={yo}
      registrar={registrar}
      onCerrar={onCerrar}
      onGuardado={onGuardado}
      borrador={borrador}
      rapido
      avisoPie={avisoPie}
      permisoHistorico={esHistorico}
      construir={async ({ ubicacion, enNombreDe, pausa }) => {
        if (!fecha) return 'Falta la fecha.'
        if (yaRegistrado) return `Ya hay un registro del ${fmtFecha(fecha)}. Para cambiarlo usa «Corregir» en el Historial.`
        if (corregir && !motivoOpcional && contarLetras(motivo) < 10) return 'Escribe por qué se corrige (mínimo 10 letras).'
        if (esHistorico && fecha >= hoy) return 'Histórico: elige un día anterior a hoy.'
        if (!completo) return 'Escribe un número válido.'
        // El tacómetro marca en miles: «1.2» son 1200 RPM
        const rpmNum = !rpm.trim() ? null : /^[0-9][.,][0-9]{1,3}$/.test(rpm.trim()) ? Math.round(Number(rpm.trim().replace(',', '.')) * 1000) : num(rpm)
        // Las revoluciones se anotan SIEMPRE (pedido 2026-12-20): sin ellas no se guarda el día
        if (!rpm.trim() && !corregir) return 'Anota las revoluciones del motor (RPM).'
        if (rpm.trim() && rpmNum === null) return 'Revoluciones entre 0 y 6000.'
        const ci = caudalIni.trim() ? num(caudalIni) : null
        const cf = caudalFin.trim() ? num(caudalFin) : null
        if ((caudalIni.trim() && ci === null) || (caudalFin.trim() && cf === null)) return 'Caudal: escribe un número.'
        const a = armarRegistroDiario({
          equipoId: motor.equipo_id,
          fecha,
          // 194: hoy = la hora real de captura; un día pasado = mediodía de ese día (nunca una hora futura)
          fechaHora: fecha === hoy ? ahoraIso() : (deEntradaLocal(`${fecha}T12:00`) ?? ahoraIso()),
          horoIni: num(horoIniTxt) as number,
          horoFin: num(horoFinEf) as number,
          visorIni: num(visorIniTxt) as number,
          visorFin: num(visorFinEf) as number,
          rpm: rpmNum,
          horoCambiado,
          visorCambiado,
          comentario: horoMalo && !/horómetro (malo|dañado)/i.test(comentario) ? `[Horómetro dañado] ${comentario}`.trim() : comentario,
          estacionId: estacion.id,
          tanqueId: tanqueId || undefined,
          caudalIni: ci,
          caudalFin: cf,
          hoy,
        })
        if ('error' in a) return a.error
        // diseño 2026-12-04: la suma antes de guardar (no para el administrador ni para quien tenga «Registrar sin alertas de cuadre»)
        if (!corregir && !esHistorico && !exentoDeAlertasCuadre(estado)) {
          const r = resumenRegistro({ visorIni: num(visorIniTxt) as number, recibido: 0, visorFin: num(visorFinEf) as number, visorEsperado: visorPrevio })
          const gastado = calc.gastado ?? r.gastado
          // F6: la ventana dice también lo que la base hará con el TANQUE (la misma cuenta que la alerta y el aviso)
          const p = tanqueId ? predecir(libro, { id: 'previo', tipo: 'motor_registro_diario', datos: { ...a.datos, tanque_id: tanqueId } }).explicacion : null
          const tanqueAviso = p ? avisoTanqueRegistro(p, gastado) : null
          const ok = await pedir({
            titulo: `Gastaste ${textoGalones(gastado)} de ${motor.codigo}`,
            lineas: [
              { texto: 'Visor inicial', valor: textoGalones(num(visorIniTxt) as number) },
              { texto: 'Visor final', valor: `− ${textoGalones(num(visorFinEf) as number)}` },
              { texto: 'Gastado', valor: textoGalones(gastado) },
            ],
            avisos: [...r.avisos, ...(tanqueAviso ? [tanqueAviso] : [])],
            clave: tanqueId ? String(saldoLibro(libro, tanqueId)) : undefined,
          }, pausa)
          if (!ok) return 'Revisa los datos y guarda cuando estén bien.'
        }
        // Corregir: el registro corregido se asienta a nombre de quien lo hizo originalmente (así no exige tener la estación a cargo)
        const silencio = Boolean(corregir) && motivoOpcional && !motivo.trim()   // admin sin motivo: sin huella, ni en la cola
        const nombreDe = corregir ? (corregir.registrado_por && corregir.registrado_por !== yo.id ? corregir.registrado_por : enNombreDe) : enNombreDe
        // sql/189: corregir = UNA sola operación que anula el viejo y guarda el nuevo en la misma transacción (todo o nada)
        const datosCorreccion = corregir ? { corrige_id: corregir.id, ...(motivo.trim() ? { motivo: `Corrección: ${motivo.trim()}` } : { silencioso: true }) } : {}
        const nuevo = crearOperacion('motor_registro_diario', { ...a.datos, ...(esHistorico ? { historica: true } : {}), ...datosCorreccion }, {
          ubicacion,
          enNombreDe: nombreDe,
          resumen: `${corregir && !silencio ? 'Registro CORREGIDO' : esHistorico ? 'Registro HISTÓRICO' : 'Registrar el día de trabajo'} · ${motor.codigo} · ${fmtFecha(fecha).slice(0, 5)}${calc.horas !== null ? ` · ${calc.horas} h` : ''}`,
        })
        // La foto queda en la cola del teléfono junto con el día; si no hay señal sale después
        if (fotoHoja) {
          if (!(await guardarHoja(usuarioId, motor.equipo_id, estacion.id, fotoHoja))) return 'No se pudo guardar la foto en el teléfono. Libera espacio o quítala para guardar el día.'
          void enviarHojas(usuarioId)
        }
        return [nuevo]
      }}
    >
      {dialogo}
      {/* arriba del todo: la foto es nueva para ellos y abajo no la veían */}
      <FotoEnRegistro foto={fotoHoja} onFoto={setFotoHoja} />
      {!motor.tanque && !corregir && (
        <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 ring-1 ring-inset ring-amber-600/20" data-aviso-sin-tanque>
          Este motor no tiene tanque ahora. El consumo del día se asienta en el tanque que tenía en esa fecha; si no tenía, no se podrá guardar.
        </p>
      )}
      {historico && !corregir && (
        <label className="flex items-start gap-2 rounded-xl bg-sky-50 p-3 text-xs leading-snug text-slate-700 ring-1 ring-inset ring-sky-600/20" data-registro-historico-motor>
          <input
            type="checkbox"
            className="mt-0.5 h-6 w-6 shrink-0"
            checked={esHistorico}
            onChange={(e) => {
              setEsHistorico(e.target.checked)
              if (e.target.checked && fecha >= hoy) {
                setFecha(ayerIso())
                setHoroIni(null)
                setVisorIni(null)
              }
            }}
            data-casilla-historico
          />
          <span className="min-w-0 flex-1">
            <strong>Registro histórico</strong>: día pasado, no mueve el tanque. Hasta el {historico.hasta}
            {historico.dias_restantes <= 0 ? ' (vence hoy)' : ` · ${historico.dias_restantes} día(s)`}.
          </span>
        </label>
      )}
      <Campo etiqueta="Fecha" requerido>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            value={fecha}
            max={hoy}
            disabled={Boolean(corregir)}
            onChange={(e) => {
              setFecha(e.target.value)
              setHoroIni(null)
              setVisorIni(null)
            }}
            className="min-h-11 w-44 rounded-lg border border-slate-200 bg-white px-3 py-2 text-base focus:border-brand-600 focus:outline-none"
            data-fecha-registro
          />
          {(corregir ? [] : [['Hoy', hoy], ['Ayer', ayerIso()]]).map(([txt, v]) => (
            <button
              key={txt}
              type="button"
              onClick={() => {
                setFecha(v)
                setHoroIni(null)
                setVisorIni(null)
              }}
              className={`min-h-11 rounded-full px-4 text-sm font-semibold ring-1 ring-inset ${fecha === v ? 'bg-slate-900 text-white ring-slate-900' : 'bg-white text-slate-700 ring-slate-300'}`}
            >
              {txt}
            </button>
          ))}
        </div>
      </Campo>

      <Seccion>Control de horas del motor</Seccion>
      <div className="grid grid-cols-2 gap-3">
        <Campo etiqueta="Horómetro al empezar" requerido>
          <CajaNumero valor={horoIniTxt} onCambiar={setHoroIni} dato="data-horo-ini" etiqueta="Horómetro inicial" deshabilitado={horoMalo} />
        </Campo>
        <Campo etiqueta="Horómetro al terminar" requerido>
          <CajaNumero valor={horoFinEf} onCambiar={setHoroFin} dato="data-horo-fin" etiqueta="Horómetro final" deshabilitado={horoMalo} />
        </Campo>
        <Calculado etiqueta="Horas" valor={horasVivo === null ? '—' : String(horasVivo)} dato="data-horas" />
        <Campo etiqueta="Revoluciones por minuto (RPM)" requerido={!corregir}>
          <CajaNumero valor={rpm} onCambiar={setRpm} dato="data-rpm" etiqueta="Revoluciones del motor" />
        </Campo>
      </div>
      {estimadas !== null && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900 ring-1 ring-inset ring-amber-600/20" data-horas-estimadas>
          Se estiman {estimadas} h para el mantenimiento.
        </p>
      )}

      <Seccion>Lectura de visor del tanque</Seccion>
      <div className="grid grid-cols-2 gap-3">
        <Campo etiqueta="Visor al empezar (galones)" requerido>
          <CajaNumero valor={visorIniTxt} onCambiar={setVisorIni} dato="data-visor-ini" etiqueta="Galones iniciales del visor" />
        </Campo>
        <Campo etiqueta="Visor al terminar (galones)" requerido>
          <CajaNumero valor={visorFinEf} onCambiar={setVisorFin} dato="data-visor-fin" etiqueta="Galones finales del visor" />
        </Campo>
        <Calculado etiqueta="Galones gastados" valor={calc.gastado === null ? '—' : String(calc.gastado)} dato="data-gastado" />
        <Calculado etiqueta="Rendimiento gal/h" valor={calc.rendimiento === null ? '—' : String(calc.rendimiento)} dato="data-rendimiento" />
      </div>

      {visorSube && (
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-red-800" role="alert" data-visor-sube>
          <span className="font-medium">Subió el visor: recibe combustible primero.</span>
          <button type="button" onClick={() => onAbrirRecibir(fecha)} className="min-h-11 rounded-lg px-3 text-sm font-medium text-brand-700 underline" data-recibi-diesel>
            Recibir combustible
          </button>
        </p>
      )}
      {recibidoHoy > 0 && !esHistorico && (
        <p className="text-xs text-slate-600" data-tanque-libro>
          Recibido ese día: {recibidoHoy} gal.
        </p>
      )}

      <div className="flex flex-col gap-2" data-medidores>
        <button
          type="button"
          onClick={() => setMedidores((v) => !v)}
          aria-expanded={medidoresAbierto}
          className={`flex min-h-12 w-full items-center justify-between gap-2 rounded-xl border-2 px-3.5 py-2 text-left text-[15px] font-bold ${algunProblema ? 'border-amber-500 bg-amber-50 text-amber-950' : 'border-slate-300 bg-white text-slate-800'}`}
          data-medidores-abrir
        >
          <span>⚠ ¿Se dañó o se cambió el horómetro o el visor?</span>
          <span className="text-sm font-extrabold underline">{medidoresAbierto ? (algunProblema ? '' : 'Cerrar') : 'Abrir'}</span>
        </button>
        {medidoresAbierto && (
          <div className="flex flex-col gap-2">
            {([
              ['horo-malo', horoMalo, setHoroMalo, 'Horómetro dañado', 'No marca nada. Las horas de hoy quedan en 0.'],
              ['horo-cambiado', horoCambiado, setHoroCambiado, 'Puse un horómetro nuevo', 'El nuevo empieza en otro número. Escribe las lecturas del nuevo.'],
              ['visor-cambiado', visorCambiado, setVisorCambiado, 'Puse un visor nuevo', 'El nuevo visor empieza en otro número. Escribe las lecturas del nuevo.'],
            ] as const).map(([clave, on, poner, titulo, texto]) => (
              <label key={clave} className={`flex min-h-14 items-start gap-3 rounded-xl border-2 px-3 py-2.5 ${on ? 'border-amber-500 bg-amber-50' : 'border-slate-300 bg-white'}`}>
                <input type="checkbox" checked={on} onChange={(e) => poner(e.target.checked)} className="mt-0.5 h-6 w-6 shrink-0" {...{ [`data-${clave}`]: '' }} />
                <span>
                  <span className="block text-base font-bold text-slate-900">{titulo}</span>
                  <span className="block text-sm leading-snug text-slate-700">{texto}</span>
                </span>
              </label>
            ))}
            {algunProblema && <p className="text-sm font-semibold text-amber-900">Cuenta qué pasó en «Observaciones» (abajo).</p>}
          </div>
        )}
      </div>

      {corregir && (
        <Campo etiqueta="Motivo de la corrección" requerido={!motivoOpcional}>
          <AreaTexto value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} placeholder="Qué estaba mal" data-motivo-correccion />
        </Campo>
      )}
      <Campo etiqueta={horoCambiado || visorCambiado ? 'Observaciones (obligatorias con el cambio)' : 'Observaciones'} requerido={horoCambiado || visorCambiado}>
        <AreaTexto value={comentario} onChange={(e) => setComentario(e.target.value)} rows={2} placeholder="Ej.: se paró por lluvia (opcional)" data-comentario />
      </Campo>
    </MarcoRegistro>
  )
}
