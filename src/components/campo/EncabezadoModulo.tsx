'use client'

import Link from 'next/link'
import { IconoMenu } from '@/components/ui/iconosMenu'
import type { ModuloCampo } from '@/lib/campo/fichas'
import { ROTULO_LETRA, useLetraGrande } from '@/lib/campo/letraGrande'

/**
 * Franja de arriba de cada módulo de Campo: el nombre del módulo centrado y grande (que se vea a simple vista dónde está
 * la persona), la estación debajo y el botón «Ver mejor» (letra grande + alto contraste, guardado en el teléfono).
 * Envuelve también la clase `campo-legible` (contraste base para todos) a través de `ContenedorCampo`.
 */
export function EncabezadoModulo({ titulo, icono, subtitulo, compacto = false, modulos, actual }: { titulo: string; icono: string; subtitulo?: string | null; compacto?: boolean; /** Los módulos de Campo que la persona puede abrir: con 2 o más, la franja pasa a ser pestañas para cambiar de uno a otro sin salir. */ modulos?: ModuloCampo[]; actual?: string }) {
  const { nivel, activa, alternar } = useLetraGrande()
  if (modulos && modulos.length > 1) {
    return (
      <header data-encabezado-modulo={titulo} className="flex items-center gap-2 rounded-2xl bg-brand-700 p-1.5 text-white shadow-sm">
        <nav className="flex min-w-0 flex-1 gap-1" aria-label="Módulos de Campo" data-modulos-campo>
          {modulos.map((m) => {
            const es = m.codigo === actual
            return (
              <Link
                key={m.codigo}
                href={m.ruta}
                aria-current={es ? 'page' : undefined}
                data-modulo-campo={m.codigo}
                className={`flex min-h-12 min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-xl px-1 text-center text-[13px] font-bold leading-tight min-[380px]:text-sm ${es ? 'bg-white text-brand-800 shadow-sm' : 'text-white/90 active:bg-white/15'}`}
              >
                <IconoMenu nombre={m.icono} className="h-5 w-5 shrink-0" />
                <span className="max-w-full truncate">{m.nombre}</span>
              </Link>
            )
          })}
        </nav>
        <button
          type="button"
          aria-pressed={activa}
          aria-label={`Tamaño de letra: ${ROTULO_LETRA[nivel]}. Toca para cambiarlo`}
          onClick={alternar}
          data-ver-mejor={activa ? 'si' : 'no'}
          data-nivel-letra={nivel}
          className={`flex min-h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl leading-none ring-2 ring-inset ring-white focus:outline-none focus-visible:ring-4 ${activa ? 'bg-white text-brand-800' : 'bg-transparent text-white'}`}
        >
          <span className="text-lg font-extrabold" aria-hidden="true">Aa</span>
          <span className="sr-only">Tamaño de letra: {ROTULO_LETRA[nivel]}</span>
        </button>
      </header>
    )
  }
  // Compacto: UNA franja baja (nombre + estación + «Aa»), para no gastar la pantalla del teléfono antes del contenido
  if (compacto) {
    return (
      <header data-encabezado-modulo={titulo} className="flex items-center justify-between gap-2 rounded-2xl bg-brand-700 px-3 py-2 text-white shadow-sm">
        <div className="flex min-w-0 items-center gap-2">
          <IconoMenu nombre={icono} className="h-7 w-7 shrink-0" />
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold leading-tight tracking-tight text-white">{titulo}</h1>
            {subtitulo && <p className="line-clamp-2 break-words text-sm font-semibold leading-tight text-white" data-subtitulo-modulo>{subtitulo}</p>}
          </div>
        </div>
        <button
          type="button"
          aria-pressed={activa}
          aria-label={`Tamaño de letra: ${ROTULO_LETRA[nivel]}. Toca para cambiarlo`}
          onClick={alternar}
          data-ver-mejor={activa ? 'si' : 'no'}
          data-nivel-letra={nivel}
          className={`flex min-h-12 shrink-0 flex-col items-center justify-center rounded-xl px-3 leading-none ring-2 ring-inset ring-white focus:outline-none focus-visible:ring-4 ${activa ? 'bg-white text-brand-800' : 'bg-transparent text-white'}`}
        >
          <span className="text-xl font-extrabold" aria-hidden="true">Aa</span>
          <span className="mt-0.5 text-xs font-bold">{ROTULO_LETRA[nivel]}</span>
        </button>
      </header>
    )
  }
  return (
    <header data-encabezado-modulo={titulo} className="rounded-2xl bg-brand-700 px-3 py-3 text-white shadow-sm">
      <div className="flex items-center justify-center gap-2">
        <IconoMenu nombre={icono} className="h-7 w-7 shrink-0" />
        <h1 className="text-center text-2xl font-extrabold tracking-tight text-white">{titulo}</h1>
      </div>
      {subtitulo && <p className="mt-0.5 text-center text-base font-semibold text-white" data-subtitulo-modulo>{subtitulo}</p>}
      <div className="mt-2 flex justify-center">
        <button
          type="button"
          aria-pressed={activa}
          onClick={alternar}
          data-ver-mejor={activa ? 'si' : 'no'}
          data-nivel-letra={nivel}
          className={`min-h-11 rounded-full px-4 text-sm font-bold ring-2 ring-inset ring-white focus:outline-none focus-visible:ring-4 ${activa ? 'bg-white text-brand-800' : 'bg-brand-800 text-white'}`}
        >
          Aa  Letra: {ROTULO_LETRA[nivel]}
        </button>
      </div>
    </header>
  )
}

/** Contenedor de un módulo de Campo: aplica el contraste base para todos (grises más oscuros, casillas con borde marcado). */
export function ContenedorCampo({ children }: { children: React.ReactNode }) {
  return <div className="campo-legible flex flex-col gap-3">{children}</div>
}
