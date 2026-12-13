'use client'

/**
 * Bitácora de relevos de la estación: quién entregó a quién y cuándo, con sus novedades y las diferencias
 * (marcadas para revisar). Así nadie se perjudica entre turnos: queda escrito cómo se recibió la estación.
 */

import { Boton, Insignia } from '@/components/ui/Primitivos'
import { formatearFechaHoraCorta } from '@/lib/estados'
import { cantidad } from '@/lib/fertirriego/calculos'
import type { EstadoCampo, Estacion, Operacion, Persona, Relevo } from '@/lib/fertirriego/tipos'
import { ESTADOS_NOVEDAD } from './FormEntregarRelevo'

const NOMBRE_ESTADO: Record<Relevo['estado'], string> = {
  EN_ENTREGA: 'Esperando que la reciban',
  RECIBIDO: 'Recibida',
  RECHAZADO: 'No la recibieron',
  CANCELADO: 'Entrega cancelada',
  ASIGNADO: 'Asignada por el jefe',
}

export function VistaRelevos({
  estado,
  cola,
  estacion,
  yo,
  onRecibir,
  onRechazar,
  onMostrarCodigo,
  onAnularDiferencia,
}: {
  estado: EstadoCampo
  cola: Operacion[]
  estacion: Estacion
  yo: Persona
  onRecibir: (r: Relevo) => void
  onRechazar: (r: Relevo) => void
  onMostrarCodigo: () => void
  /** 115: anular la diferencia de un producto (solo con «Anular» en la estación) */
  onAnularDiferencia: (r: Relevo, materialId: string) => void
}) {
  const relevos = (estado.relevos ?? []).filter((r) => r.estacion_id === estacion.id)
  const pendientesLocales = cola.filter((o) => o.estado_local === 'PENDIENTE' && o.tipo.startsWith('relevo_') && o.datos.estacion_id === estacion.id)
  const material = (id: string) => estado.materiales.find((m) => m.id === id)
  const pendientesAnulacion = cola.filter(
    (o) => o.estado_local === 'PENDIENTE' && o.tipo === 'anulacion' && o.datos.documento_tipo === 'relevo' && o.datos.estacion_id === estacion.id
  )

  const ESTILO: Record<Relevo['estado'], { clase: string; icono: string; borde: string }> = {
    EN_ENTREGA: { clase: 'bg-amber-100 text-amber-900', icono: '⏳', borde: 'border-amber-500' },
    RECIBIDO: { clase: 'bg-brand-100 text-slate-900', icono: '✔', borde: 'border-brand-600' },
    RECHAZADO: { clase: 'bg-red-100 text-red-900', icono: '✖', borde: 'border-red-600' },
    CANCELADO: { clase: 'bg-slate-200 text-slate-800', icono: '—', borde: 'border-slate-400' },
    ASIGNADO: { clase: 'bg-sky-100 text-sky-900', icono: '★', borde: 'border-sky-500' },
  }
  const BTN = 'min-h-14 rounded-xl px-3 text-lg font-bold ring-2 ring-inset'
  return (
    <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2" data-vista-relevos>
      {pendientesLocales.map((o) => (
        <div key={o.id} className="rounded-xl bg-amber-50 p-3 ring-2 ring-inset ring-amber-400">
          <p className="text-base font-bold text-amber-900">{o.resumen}</p>
          <p className="text-sm text-slate-700">{formatearFechaHoraCorta(o.creado_en)} · guardado en el teléfono, por enviar</p>
          {o.tipo === 'relevo_entregar' && (
            <button type="button" onClick={onMostrarCodigo} className={`${BTN} mt-2 w-full bg-white text-brand-800 ring-brand-600/50`} data-mostrar-codigo>
              Mostrar mi código
            </button>
          )}
        </div>
      ))}
      {relevos.length === 0 && pendientesLocales.length === 0 && (
        <p className="rounded-xl bg-white px-4 py-6 text-center text-lg text-slate-700 ring-1 ring-inset ring-slate-300 lg:col-span-2">Todavía no hay relevos en esta estación.</p>
      )}
      {relevos.map((r) => {
        const e = ESTILO[r.estado]
        return (
          <article key={r.id} className={`rounded-md border-2 border-dashed bg-white px-3.5 py-3 shadow-sm ${r.revisar ? 'border-amber-500' : e.borde}`} data-relevo={r.estado}>
            <header className="flex flex-wrap items-start justify-between gap-2">
              <h3 className="min-w-0 break-words text-lg font-extrabold leading-tight text-slate-900">
                {r.entrega ?? '—'} <span aria-hidden="true">→</span> {r.recibe ?? '…'}
              </h3>
              <span className="flex flex-wrap gap-1">
                <span className={`rounded-full px-2.5 py-1 text-sm font-bold ${e.clase}`}>{e.icono} {NOMBRE_ESTADO[r.estado]}</span>
                {r.revisar && <span className="rounded-full bg-amber-100 px-2.5 py-1 text-sm font-bold text-amber-900">⚠ Revisar</span>}
              </span>
            </header>
            <dl className="mt-2 grid grid-cols-[5.5rem_1fr] gap-x-2 gap-y-0.5 border-t-2 border-dashed border-slate-300 pt-2">
              {r.entregado_at && (<><dt className="text-sm font-bold text-slate-600">Entregó</dt><dd className="text-base font-semibold text-slate-900">{formatearFechaHoraCorta(r.entregado_at)}</dd></>)}
              {r.recibido_at && (<><dt className="text-sm font-bold text-slate-600">Recibió</dt><dd className="text-base font-semibold text-slate-900">{formatearFechaHoraCorta(r.recibido_at)}</dd></>)}
              {r.metodo && (<><dt className="text-sm font-bold text-slate-600">Cómo</dt><dd className="text-base font-semibold text-slate-900">{r.metodo === 'SESION' ? 'Con sesión' : r.metodo === 'ASIGNACION' ? 'Asignada por el jefe' : 'Con código'}</dd></>)}
            </dl>
            {r.novedades.length > 0 && (
              <div className="mt-2 border-t-2 border-dashed border-slate-300 pt-2">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Cómo quedó cada turno</p>
                <ul className="mt-1 flex flex-col gap-1">
                  {r.novedades.map((n, i) => (
                    <li key={i} className="flex items-baseline justify-between gap-2 text-base">
                      <span className="min-w-0 font-bold text-slate-900">{estado.turnos.find((t) => t.id === n.turno_ciclo_id)?.turno ?? 'Estación'}{n.nota ? <span className="block text-sm font-medium text-slate-700">{n.nota}</span> : null}</span>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2.5 py-0.5 text-sm font-bold text-slate-900">{ESTADOS_NOVEDAD.find((x) => x.valor === n.estado)?.corto}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {(r.nota_entrega || r.nota_recibe || r.motivo) && (
              <div className="mt-2 border-t-2 border-dashed border-slate-300 pt-2 text-base text-slate-800">
                {r.nota_entrega && <p><strong>Entrega:</strong> {r.nota_entrega}</p>}
                {r.nota_recibe && <p><strong>Recibe:</strong> {r.nota_recibe}</p>}
                {r.motivo && <p><strong>Motivo:</strong> {r.motivo}</p>}
              </div>
            )}
            {r.diferencias.length > 0 && (
              <div className="mt-2 border-t-2 border-dashed border-slate-300 pt-2" data-diferencias>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-600">Lo que no cuadró</p>
                <ul className="mt-1 flex flex-col gap-2">
                  {r.diferencias.map((d) => {
                    const anulada = Boolean(d.anulado_at)
                    const porEnviar = pendientesAnulacion.some((o) => o.datos.documento_id === r.id && o.datos.material_id === d.material_id)
                    return (
                      <li key={d.material_id} data-diferencia-material={d.material_id} data-diferencia-anulada={anulada ? 'si' : 'no'} className="rounded-lg bg-slate-50 p-2 ring-1 ring-inset ring-slate-300">
                        <p className={`flex items-baseline justify-between gap-2 ${anulada ? 'text-slate-500 line-through' : 'text-slate-900'}`}>
                          <span className="min-w-0 break-words text-base font-bold">{material(d.material_id)?.descripcion}</span>
                          <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-sm font-extrabold ${anulada ? 'bg-slate-200' : 'bg-red-100 text-red-900'}`}>{d.diferencia > 0 ? '+' : ''}{cantidad(d.diferencia)}</span>
                        </p>
                        <p className="text-sm text-slate-700">Sistema {cantidad(d.saldo_sistema)} · había {cantidad(d.cantidad_real)}</p>
                        {anulada && (
                          <p className="mt-0.5 text-sm text-slate-700" data-diferencia-motivo>
                            <Insignia tono="gris">Anulada</Insignia> {d.anulado_por_nombre ? `por ${d.anulado_por_nombre}` : ''}
                            {d.anulado_at ? ` · ${formatearFechaHoraCorta(d.anulado_at)}` : ''}
                            {d.motivo_anulacion ? ` — ${d.motivo_anulacion}` : ''}
                          </p>
                        )}
                        {!anulada && porEnviar && (
                          <p className="mt-0.5 text-sm font-bold text-amber-800" data-diferencia-por-enviar>
                            Anulación guardada en el teléfono, por enviar.
                          </p>
                        )}
                        {!anulada && !porEnviar && estacion.permisos.anular && r.estado === 'RECIBIDO' && d.diferencia !== 0 && (
                          <Boton variante="peligro" className="mt-1.5 min-h-12" onClick={() => onAnularDiferencia(r, d.material_id)} data-anular-diferencia>
                            Anular esta diferencia
                          </Boton>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}
            {r.estado === 'EN_ENTREGA' && r.entrega_id !== yo.id && estacion.permisos.relevo && (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button type="button" onClick={() => onRecibir(r)} className={`${BTN} bg-brand-700 text-white ring-brand-700`} data-recibir-relevo>
                  ✔ Recibir
                </button>
                <button type="button" onClick={() => onRechazar(r)} className={`${BTN} bg-white text-red-800 ring-red-400`} data-rechazar-relevo>
                  ✖ No la recibo
                </button>
              </div>
            )}
            {r.estado === 'EN_ENTREGA' && r.entrega_id === yo.id && (
              <button type="button" onClick={onMostrarCodigo} className={`${BTN} mt-3 w-full bg-white text-brand-800 ring-brand-600/50`} data-mostrar-codigo>
                Mostrar mi código
              </button>
            )}
          </article>
        )
      })}
    </div>
  )
}
