import Link from 'next/link'
import { Tarjeta } from '@/components/ui/Primitivos'
import { IconoMenu } from '@/components/ui/iconosMenu'
import type { FichaCampo } from '@/lib/campo/fichas'
import { PanelEnviosCampo } from './PanelEnviosCampo'

/** Una tarjeta por ficha de Campo; cada una es un enlace de al menos 44 px de alto. */
export function PanelCampo({ fichas, usuarioId }: { fichas: FichaCampo[]; usuarioId: string }) {
  return (
    <div className="flex flex-col gap-3" data-panel-campo>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-bold text-slate-900">Campo</h1>
        <PanelEnviosCampo usuarioId={usuarioId} />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {fichas.map((f) => f.proximamente ? (
          <div key={f.codigo} data-ficha-campo={f.codigo} aria-disabled="true" className="opacity-70">
            <Tarjeta className="h-full p-4">
              <div className="flex items-start gap-3">
                <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-700 text-white opacity-70"><IconoMenu nombre={f.icono} className="h-7 w-7" /></span>
                <span className="min-w-0">
                  <span className="block text-base font-bold text-slate-900">{f.nombre}</span>
                  <span className="mt-0.5 block text-sm text-slate-600">{f.descripcion}</span>
                </span>
              </div>
            </Tarjeta>
          </div>
        ) : (
          <Link
            key={f.codigo}
            href={f.ruta}
            data-ficha-campo={f.codigo}
            className="block min-h-11 rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600"
          >
            <Tarjeta className="h-full p-4 transition-colors hover:border-brand-300">
              <div className="flex items-start gap-3">
                <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-700 text-white"><IconoMenu nombre={f.icono} className="h-7 w-7" /></span>
                <span className="min-w-0">
                  <span className="block text-base font-bold text-slate-900">{f.nombre}</span>
                  <span className="mt-0.5 block text-sm text-slate-600">{f.descripcion}</span>
                </span>
              </div>
            </Tarjeta>
          </Link>
        ))}
      </div>
    </div>
  )
}
