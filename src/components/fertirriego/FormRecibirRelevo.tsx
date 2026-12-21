'use client'

/**
 * Recibir la estación en 3 pasos: (1) el código ÚNICO de 6 dígitos (vale 24 h) que le pasó quien entrega; SU teléfono
 * lo verifica sin internet con la llave del compañero (5 intentos fallidos bloquean 5 minutos; la base lo vuelve a
 * verificar); (2) la bodega producto por producto, con la cantidad GRANDE y «Cuadra» / «No cuadra»; (3) el recibo.
 *
 * Con señal, si quien entrega ya registró la entrega, también se puede recibir sin código iniciando sesión en el
 * teléfono de quien entrega (método «sesión»).
 */

import { useEffect, useState } from 'react'
import { Alerta, AreaTexto, Campo } from '@/components/ui/Primitivos'
import { ahoraIso } from '@/lib/fechas/zona'
import { cantidad } from '@/lib/fertirriego/calculos'
import { verificarCodigoEntrega, type LlavePersona } from '@/lib/fertirriego/codigo'
import { crearOperacion } from '@/lib/fertirriego/operaciones'
import type { EstadoCampo, Estacion, Operacion, Persona, Relevo } from '@/lib/fertirriego/tipos'
import { ESTADOS_NOVEDAD } from './FormEntregarRelevo'
import { BotonCalculadora } from './Calculadora'
import { MarcoRegistro } from './MarcoRegistro'
import { Ticket } from '@/components/campo/kit'

const MAX_INTENTOS = 5
const BLOQUEO_MS = 5 * 60_000

export function FormRecibirRelevo({
  estado,
  estacion,
  yo,
  llaves,
  saldos,
  enLinea,
  pendiente,
  leerBloqueo,
  guardarBloqueo,
  registrar,
  onCerrar,
  onGuardado,
}: {
  estado: EstadoCampo
  estacion: Estacion
  yo: Persona
  llaves: LlavePersona[]
  saldos: Map<string, number>
  enLinea: boolean
  /** La entrega ya registrada en la base (si llegó): muestra sus novedades y permite el método «sesión». */
  pendiente: Relevo | null
  leerBloqueo: () => Promise<{ intentos: number; hasta: number } | null>
  guardarBloqueo: (b: { intentos: number; hasta: number }) => Promise<void>
  registrar: (...ops: Operacion[]) => Promise<void>
  onCerrar: () => void
  onGuardado: (m: string) => void
}) {
  const [sinCodigo, setSinCodigo] = useState(false)
  const metodo: 'CODIGO_LARGO' | 'SESION' = sinCodigo ? 'SESION' : 'CODIGO_LARGO'
  const digitos = 6
  const [codigo, setCodigo] = useState('')
  const [quien, setQuien] = useState<LlavePersona | null>(null)
  const [momento, setMomento] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [bloqueo, setBloqueo] = useState<{ intentos: number; hasta: number }>({ intentos: 0, hasta: 0 })
  const [diferencias, setDiferencias] = useState<Record<string, string>>({})
  const [nota, setNota] = useState('')
  const [pasoN, setPasoN] = useState(1)

  useEffect(() => {
    void leerBloqueo().then((b) => b && setBloqueo(b))
  }, [leerBloqueo])

  // El reloj avanza en un estado (el bloqueo de 5 min se libera solo)
  const [ahora, setAhora] = useState(() => Date.now())
  useEffect(() => {
    const r = setInterval(() => setAhora(Date.now()), 5000)
    return () => clearInterval(r)
  }, [])
  const bloqueado = bloqueo.hasta > ahora
  const material = (id: string) => estado.materiales.find((m) => m.id === id)
  const productos = [...saldos.entries()].filter(([, v]) => v !== 0).sort((a, b) => (material(a[0])?.descripcion ?? '').localeCompare(material(b[0])?.descripcion ?? ''))
  const companeros = llaves.filter((l) => l.perfil_id !== yo.id)

  async function probar(valor: string) {
    setCodigo(valor)
    setQuien(null)
    setAviso(null)
    if (valor.length < digitos) return
    if (bloqueado) return setAviso('Demasiados intentos. Espera unos minutos.')
    const persona = await verificarCodigoEntrega(valor, llaves, yo.id)
    if (persona) {
      setQuien(persona)
      setMomento(ahoraIso())
      const limpio = { intentos: 0, hasta: 0 }
      setBloqueo(limpio)
      void guardarBloqueo(limpio)
      return
    }
    const intentos = bloqueo.intentos + 1
    const nuevo = { intentos: intentos >= MAX_INTENTOS ? 0 : intentos, hasta: intentos >= MAX_INTENTOS ? Date.now() + BLOQUEO_MS : 0 }
    setBloqueo(nuevo)
    void guardarBloqueo(nuevo)
    setAviso(
      intentos >= MAX_INTENTOS
        ? 'Código equivocado 5 veces: bloqueado 5 minutos.'
        : `El código no corresponde a nadie de la estación o ya pasaron más de 24 horas. Intento ${intentos} de ${MAX_INTENTOS}.`
    )
  }

  const quienEntrega = sinCodigo ? pendiente?.entrega : quien?.nombre
  const hayDiferencia = (id: string) => id in diferencias
  const faltaNumero = productos.find(([id]) => hayDiferencia(id) && !diferencias[id].trim())
  const seguir: Record<1 | 2 | 3, { ok: boolean; motivo: string }> = {
    1: { ok: Boolean(quienEntrega), motivo: sinCodigo ? 'No hay una entrega registrada' : 'Escribe el código de 6 dígitos' },
    2: { ok: !faltaNumero, motivo: `Escribe cuánto hay de ${faltaNumero ? (material(faltaNumero[0])?.descripcion ?? 'un producto') : ''}` },
    3: { ok: true, motivo: '' },
  }
  const PREGUNTA = { 1: '¿Quién te entrega?', 2: '¿Cuadra la bodega?', 3: 'Revisa y recibe' } as const
  const difs = productos.filter(([id]) => hayDiferencia(id) && diferencias[id].trim())

  return (
    <MarcoRegistro
      titulo="Recibir estación"
      estacion={estacion}
      yo={yo}
      sinCustodia
      permiso="relevo"
      registrar={registrar}
      onCerrar={onCerrar}
      onGuardado={onGuardado}
      textoGuardar="Recibir la estación"
      asistente={{
        actual: pasoN,
        total: 3,
        pregunta: PREGUNTA[pasoN as 1 | 2 | 3],
        guia: { id: 'recibir_estacion', paso: String(pasoN) },
        nota: pasoN === 2 ? 'Mira cada producto. Si la cantidad no es la que hay, toca «No cuadra».' : undefined,
        puedeSeguir: seguir[pasoN as 1 | 2 | 3].ok,
        motivo: seguir[pasoN as 1 | 2 | 3].motivo,
        onAtras: () => setPasoN((n) => Math.max(1, n - 1)),
        onSiguiente: () => setPasoN((n) => Math.min(3, n + 1)),
      }}
      construir={({ ubicacion }) => {
        const entrega = metodo === 'SESION' ? pendiente?.entrega_id : quien?.perfil_id
        if (!entrega) return metodo === 'SESION' ? 'No hay una entrega registrada para recibir sin código.' : 'Escribe el código que te pasó quien entrega.'
        const lista: { material_id: string; cantidad_real: number }[] = []
        for (const [id, v] of Object.entries(diferencias)) {
          if (!v.trim()) continue
          const n = Number(v.replace(',', '.'))
          if (!Number.isFinite(n) || n < 0) return `La cantidad real de ${material(id)?.descripcion ?? 'un producto'} no es válida.`
          lista.push({ material_id: id, cantidad_real: Math.round(n * 10000) / 10000 })
        }
        return [
          crearOperacion(
            'relevo_recibir',
            {
              estacion_id: estacion.id,
              entrega_id: entrega,
              metodo,
              codigo: metodo !== 'SESION' ? codigo : null,
              momento_codigo: metodo !== 'SESION' ? momento : null,
              diferencias: lista,
              nota: nota.trim() || null,
            },
            { ubicacion, resumen: `Recepción de estación · ${estacion.nombre}${lista.length ? ` · ${lista.length} diferencia(s)` : ''}` }
          ),
        ]
      }}
    >
      {pasoN === 1 && (
        <>
          {sinCodigo ? (
            <Alerta tono="azul">
              Recibes sin código: {pendiente?.entrega ?? 'tu compañero'} ya registró la entrega y se confirma con tu sesión.
            </Alerta>
          ) : companeros.length === 0 ? (
            <Alerta tono="ambar">Este teléfono todavía no tiene las llaves de tus compañeros. Ábrelo una vez con señal (después funciona sin señal).</Alerta>
          ) : (
            <div className="flex flex-col items-center gap-3 rounded-xl bg-white px-4 py-5 text-center shadow-sm ring-1 ring-inset ring-slate-300">
              <p className="text-base font-bold text-slate-900">Escribe el código de 6 dígitos que te pasó quien entrega</p>
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={digitos}
                value={codigo}
                disabled={bloqueado}
                onChange={(e) => void probar(e.target.value.replace(/\D/g, '').slice(0, digitos))}
                placeholder="000000"
                data-codigo-recibir
                className="w-64 rounded-xl border-2 border-slate-400 bg-white px-4 py-3 text-center font-mono text-4xl tracking-[0.3em] focus:border-brand-600 focus:outline-none"
              />
              {quien && (
                <p className="w-full rounded-xl bg-brand-100 px-3 py-3 text-lg font-bold text-slate-900" data-codigo-ok>
                  ✔ Código correcto · te entrega {quien.nombre}
                </p>
              )}
              {aviso && <p className="text-base font-semibold text-red-700" data-codigo-error>{aviso}</p>}
            </div>
          )}
          {pendiente && enLinea && (
            <button
              type="button"
              aria-pressed={sinCodigo}
              onClick={() => {
                setSinCodigo((v) => !v)
                setCodigo('')
                setQuien(null)
                setAviso(null)
              }}
              data-metodo="SESION"
              className={`min-h-14 rounded-xl px-4 text-base font-bold ring-2 ring-inset ${sinCodigo ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-brand-800 ring-brand-600/50'}`}
            >
              {sinCodigo ? '✓ Recibo sin código' : 'No tengo el código: recibir sin código'}
            </button>
          )}
        </>
      )}

      {pasoN === 2 && (
        <>
          {pendiente && (
            <div className="rounded-xl bg-white p-3 shadow-sm ring-1 ring-inset ring-slate-300" data-novedades-recibidas>
              <p className="text-base font-bold text-slate-900">{pendiente.entrega} te deja:</p>
              <ul className="mt-1 flex flex-col gap-1 text-base text-slate-800">
                {pendiente.novedades.map((n, i) => (
                  <li key={i}>
                    <strong>{estado.turnos.find((t) => t.id === n.turno_ciclo_id)?.turno ?? 'Estación'}</strong>: {ESTADOS_NOVEDAD.find((e) => e.valor === n.estado)?.corto}
                    {n.nota ? ` — ${n.nota}` : ''}
                  </li>
                ))}
                {pendiente.nota_entrega && <li>{pendiente.nota_entrega}</li>}
              </ul>
            </div>
          )}
          {productos.length === 0 ? (
            <p className="rounded-xl bg-white px-3.5 py-3 text-base text-slate-700 ring-1 ring-inset ring-slate-300">La bodega no tiene saldo registrado.</p>
          ) : (
            <div className="flex flex-col gap-3" data-cuadre-relevo>
              {productos.map(([id, v]) => {
                const hay = hayDiferencia(id)
                return (
                  <div key={id} className={`flex flex-col gap-2 rounded-xl bg-white p-3 shadow-sm ring-2 ring-inset ${hay ? 'ring-red-400' : 'ring-slate-300'}`} data-cuadre-material={material(id)?.codigo}>
                    <p className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block break-words text-lg font-bold leading-snug text-slate-900">{material(id)?.descripcion}</span>
                        <span className="block text-sm text-slate-600">{material(id)?.codigo}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-sm font-semibold text-slate-700">El sistema dice</span>
                        <span className="block text-2xl font-extrabold tabular-nums text-slate-900">
                          {cantidad(v)} <span className="text-base font-bold text-slate-700">{material(id)?.unidad}</span>
                        </span>
                      </span>
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        aria-pressed={!hay}
                        onClick={() =>
                          setDiferencias((d) => {
                            const n = { ...d }
                            delete n[id]
                            return n
                          })
                        }
                        className={`min-h-14 rounded-xl text-base font-bold ring-2 ring-inset ${!hay ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-800 ring-slate-300'}`}
                      >
                        ✔ Cuadra
                      </button>
                      <button
                        type="button"
                        aria-pressed={hay}
                        onClick={() => setDiferencias({ ...diferencias, [id]: diferencias[id] ?? '' })}
                        data-hay-diferencia
                        className={`min-h-14 rounded-xl text-base font-bold ring-2 ring-inset ${hay ? 'bg-red-700 text-white ring-red-700' : 'bg-white text-red-800 ring-red-300'}`}
                      >
                        ✖ No cuadra
                      </button>
                    </div>
                    {hay && (
                      <div className="flex items-center gap-2">
                        <span className="text-base font-bold text-slate-900">Hay en realidad</span>
                        <input
                          inputMode="decimal"
                          value={diferencias[id]}
                          onChange={(e) => setDiferencias({ ...diferencias, [id]: e.target.value.replace(/[^\d.,]/g, '') })}
                          placeholder="0"
                          autoFocus
                          className="min-h-12 w-28 rounded-xl border-2 border-red-300 bg-white px-3 text-right text-xl font-bold tabular-nums"
                        />
                        <BotonCalculadora unidad={material(id)?.unidad} onUsar={(valor) => setDiferencias((d) => ({ ...d, [id]: valor }))} />
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {pasoN === 3 && (
        <>
          <Ticket
            titulo="Recibo de estación"
            subtitulo={estacion.nombre}
            filas={[
              { etiqueta: 'Te entrega', valor: quienEntrega ?? '—' },
              { etiqueta: 'Recibe', valor: yo.nombre },
              { etiqueta: 'Método', valor: sinCodigo ? 'Sin código (sesión)' : 'Código de 6 dígitos' },
            ]}
            encabezadoLineas="Producto · cantidad"
            lineas={productos.map(([id, v]) => {
              const real = hayDiferencia(id) && diferencias[id].trim() ? Number(diferencias[id].replace(',', '.')) : null
              const unidad = material(id)?.unidad ?? ''
              return real !== null && Number.isFinite(real)
                ? { nombre: material(id)?.descripcion ?? 'Producto', detalle: `Sistema ${cantidad(v)} · NO cuadra`, cantidad: `${cantidad(real)} ${unidad}`.trim(), resalte: 'rojo' as const }
                : { nombre: material(id)?.descripcion ?? 'Producto', detalle: 'Cuadra', cantidad: `${cantidad(v)} ${unidad}`.trim() }
            })}
            total={{ etiqueta: difs.length ? 'No cuadran' : 'Todo cuadra', valor: difs.length ? String(difs.length) : '✔' }}
          />
          <Campo etiqueta="Nota (opcional)">
            <AreaTexto value={nota} onChange={(e) => setNota(e.target.value)} rows={2} />
          </Campo>
        </>
      )}
    </MarcoRegistro>
  )
}
