'use client'

/**
 * Nuevo traslado a otra estación: destino (primero las de la misma zona), motivo, quién lo autoriza y productos.
 * No mueve la bodega hasta que lo autoricen; autorizado, sale de aquí y queda «en camino» hasta que el destino lo
 * acepte (con lo que de verdad llegó) o lo rechace (vuelve).
 */

import { useState } from 'react'
import { Alerta, AreaTexto, Campo } from '@/components/ui/Primitivos'
import { SelectorBuscable } from '@/components/ui/SelectorBuscable'
import { crearOperacion, nuevoId } from '@/lib/fertirriego/operaciones'
import { claveBorrador, useAutoguardado, useBorrador } from '@/lib/fertirriego/borrador'
import type { EstadoCampo, Estacion, Operacion, Persona } from '@/lib/fertirriego/tipos'
import { EditorLineas, leerLineas, type LineaEditable } from './EditorLineas'
import { Ticket } from '@/components/campo/kit'
import { cantidad } from '@/lib/fertirriego/calculos'
import { MarcoRegistro } from './MarcoRegistro'

export function FormTraslado({
  estado,
  estacion,
  yo,
  saldos,
  registrar,
  onCerrar,
  onGuardado,
}: {
  estado: EstadoCampo
  estacion: Estacion
  yo: Persona
  saldos: Map<string, number>
  registrar: (...ops: Operacion[]) => Promise<void>
  onCerrar: () => void
  onGuardado: (m: string) => void
}) {
  const destinos = (estado.destinos ?? []).filter((d) => d.id !== estacion.id)
  // Uno mismo solo si el rol tiene «Autorizar sus propios traslados» (sql/228)
  const autorizadores = (estacion.autorizadores ?? []).filter((a) => a.id !== yo.id || estacion.permisos.autorizar_propio)
  const borrador = useBorrador<{ destino: string; autorizador: string; motivo: string; lineas: LineaEditable[] }>(
    claveBorrador('traslado', yo.id, estacion.id)
  )
  const b = borrador.inicial
  const [destino, setDestino] = useState(b?.destino ?? '')
  const [autorizador, setAutorizador] = useState(b?.autorizador ?? (autorizadores.length === 1 ? autorizadores[0].id : ''))
  const [motivo, setMotivo] = useState(b?.motivo ?? '')
  const [lineas, setLineas] = useState<LineaEditable[]>(b?.lineas ?? [{ clave: nuevoId(), material_id: '', cantidad: '' }])
  useAutoguardado(borrador, { destino, autorizador, motivo, lineas })
  const conSaldo = estado.materiales.filter((m) => (saldos.get(m.id) ?? 0) > 0)

  // ---- Asistente: a dónde → qué se manda → quién autoriza y por qué → recibo ----
  const [pasoN, setPasoN] = useState(1)
  const lectura = leerLineas(lineas)
  const falta = 'lineas' in lectura ? lectura.lineas.find((l) => l.cantidad > (saldos.get(l.material_id) ?? 0)) : null
  const nombreProd = (id: string) => estado.materiales.find((m) => m.id === id)?.descripcion ?? 'Producto'
  const seguir: Record<1 | 2 | 3 | 4, { ok: boolean; motivo: string }> = {
    1: { ok: Boolean(destino), motivo: 'Elige a qué estación va' },
    2: { ok: 'lineas' in lectura && !falta, motivo: falta ? `No alcanza ${nombreProd(falta.material_id)} en bodega` : 'Escribe la cantidad de al menos un producto' },
    3: { ok: Boolean(autorizador) && motivo.trim().length > 0, motivo: !autorizador ? 'Elige quién autoriza' : 'Escribe el motivo' },
    4: { ok: true, motivo: '' },
  }
  const PREGUNTA = { 1: '¿A dónde va?', 2: '¿Qué se manda?', 3: '¿Quién autoriza y por qué?', 4: 'Revisa y envía' } as const

  return (
    <MarcoRegistro
      titulo="Trasladar a otra estación"
      estacion={estacion}
      yo={yo}
      registrar={registrar}
      onCerrar={onCerrar}
      onGuardado={onGuardado}
      borrador={borrador}
      rapido
      textoGuardar="Enviar a autorizar"
      asistente={{
        actual: pasoN,
        total: 4,
        pregunta: PREGUNTA[pasoN as 1 | 2 | 3 | 4],
        guia: { id: 'traslado', paso: String(pasoN) },
        puedeSeguir: seguir[pasoN as 1 | 2 | 3 | 4].ok,
        motivo: seguir[pasoN as 1 | 2 | 3 | 4].motivo,
        onAtras: () => setPasoN((n) => Math.max(1, n - 1)),
        onSiguiente: () => setPasoN((n) => Math.min(4, n + 1)),
      }}
      construir={({ ubicacion, enNombreDe }) => {
        if (!destino) return 'Elige la estación de destino.'
        if (!autorizador) return 'Elige quién autoriza el traslado.'
        if (!motivo.trim()) return 'Escribe el motivo del traslado.'
        const r = leerLineas(lineas)
        if ('error' in r) return r.error
        const falta = r.lineas.find((l) => l.cantidad > (saldos.get(l.material_id) ?? 0))
        if (falta) return `No alcanza ${estado.materiales.find((m) => m.id === falta.material_id)?.descripcion ?? 'un producto'} en bodega para trasladar.`
        return [
          crearOperacion(
            'traslado_crear',
            { origen_id: estacion.id, destino_id: destino, autorizador_id: autorizador, motivo: motivo.trim(), lineas: r.lineas },
            { ubicacion, enNombreDe, resumen: `Traslado a ${destinos.find((d) => d.id === destino)?.nombre ?? 'otra estación'} · ${r.lineas.length} producto(s)` }
          ),
        ]
      }}
    >
      {pasoN === 1 && (
        <>
      {autorizadores.length === 0 && (
        <Alerta tono="ambar">Nadie tiene «Autorizar traslado» para esta estación. Pide al administrador que lo configure en Permisos.</Alerta>
      )}
      <Campo etiqueta="Estación de destino" requerido>
        <div data-selector-destino>
          <SelectorBuscable
            valor={destino}
            opciones={destinos.map((d) => ({ id: d.id, titulo: d.nombre, subtitulo: `${d.zona ?? ''}${d.misma_zona ? '' : ' · otra zona'}` }))}
            onCambiar={setDestino}
            placeholder="Elegir estación…"
            etiquetaBusqueda="Buscar estación"
            permitirVacio={false}
          />
        </div>
      </Campo>
        </>
      )}

      {pasoN === 2 && (
        <>
      <Campo etiqueta="Productos" requerido como="div">
        <EditorLineas materiales={conSaldo} lineas={lineas} onCambiar={setLineas} saldos={saldos} marcarExceso etiquetaCantidad="Enviar" estilo="asistente" />
      </Campo>
        </>
      )}

      {pasoN === 3 && (
        <>
      <Campo etiqueta="¿Quién lo autoriza?" requerido>
        <div data-selector-autorizador>
          <SelectorBuscable
            valor={autorizador}
            opciones={autorizadores.map((a) => ({ id: a.id, titulo: a.nombre }))}
            onCambiar={setAutorizador}
            placeholder="Elegir persona…"
            etiquetaBusqueda="Buscar persona"
            permitirVacio={false}
          />
        </div>
      </Campo>
      <Campo etiqueta="Motivo" requerido>
        <div className="mb-2 flex flex-wrap gap-2" data-motivos-rapidos>
          {['Se acabó el producto', 'Sobra aquí', 'Cambio de plan'].map((m) => (
            <button key={m} type="button" aria-pressed={motivo === m} onClick={() => setMotivo(m)} className={`min-h-12 rounded-xl px-3.5 text-base font-semibold ring-2 ring-inset ${motivo === m ? 'bg-brand-700 text-white ring-brand-700' : 'bg-white text-slate-800 ring-slate-300'}`}>
              {m}
            </button>
          ))}
        </div>
        <AreaTexto value={motivo} onChange={(e) => setMotivo(e.target.value)} rows={2} placeholder="Ej. a Zamora se le acabó el calcio" data-motivo-traslado />
      </Campo>
        </>
      )}

      {pasoN === 4 && (
        <>
      <Ticket
        titulo="Traslado de productos"
        filas={[
          { etiqueta: 'De', valor: estacion.nombre },
          { etiqueta: 'A', valor: destinos.find((d) => d.id === destino)?.nombre ?? '—' },
          { etiqueta: 'Autoriza', valor: autorizadores.find((a) => a.id === autorizador)?.nombre ?? '—' },
          { etiqueta: 'Motivo', valor: motivo.trim() || '—' },
        ]}
        encabezadoLineas="Producto · cantidad"
        lineas={'lineas' in lectura ? lectura.lineas.map((l) => ({ nombre: nombreProd(l.material_id), cantidad: `${cantidad(l.cantidad)} ${estado.materiales.find((m) => m.id === l.material_id)?.unidad ?? ''}`.trim() })) : []}
        total={{ etiqueta: 'Productos', valor: String('lineas' in lectura ? lectura.lineas.length : 0) }}
      />
        </>
      )}
    </MarcoRegistro>
  )
}
