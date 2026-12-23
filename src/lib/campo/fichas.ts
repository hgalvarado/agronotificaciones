/**
 * Fichas del menú «Campo»: cada una apunta a una ruta que ya existe y se muestra por el permiso propio de su
 * pantalla (el menú nunca da permisos). Puro: ni React ni red.
 */

export type FichaCampo = { codigo: string; nombre: string; descripcion: string; ruta: string; icono: string; proximamente?: boolean }

/** `tambien`: otras acciones de la misma pantalla que bastan para abrir la ficha (p. ej. «Vista general» de solo lectura). */
type FichaConPantalla = FichaCampo & { pantalla: string; /** Acción que abre la ficha (por defecto «ver»). */ accion?: string; tambien?: string[] }

/** En orden de aparición (por frecuencia de uso). */
const FICHAS: FichaConPantalla[] = [
  {
    codigo: 'fertirriego',
    pantalla: 'fertirriego',
    nombre: 'Fertirriego',
    descripcion: 'Bodega de la estación: recibir, aplicar, contar, relevos y traslados.',
    ruta: '/fertirriego',
    icono: 'gota',
  },
  {
    codigo: 'inyeccion',
    pantalla: 'inyeccion',
    nombre: 'Inyección',
    descripcion: 'Inyección, drench y aseguramiento de calidad por lote.',
    ruta: '/inyeccion',
    icono: 'inyeccion',
  },
  {
    codigo: 'motores',
    pantalla: 'motores',
    nombre: 'Motores y combustible',
    descripcion: 'Horas, diésel y mantenimiento de los motores de riego.',
    ruta: '/motores',
    icono: 'tractor',
    tambien: ['ver_general', 'auditar'],
  },
  {
    codigo: 'agrometricas',
    pantalla: 'agrometricas',
    nombre: 'Parámetros de riego',
    descripcion: 'Registrar tensiómetros, agua, suelo, clima e índice de crecimiento por turno.',
    ruta: '/agrometricas/parametros',
    icono: 'gota',
  },
  {
    codigo: 'agrometricas_registros',
    pantalla: 'agrometricas',
    // sql/158: permiso propio, para dar SOLO los registros (sin la captura de Parámetros de riego)
    accion: 'ver_registros',
    nombre: 'Registros de parámetros',
    descripcion: 'Ver lo registrado en la temporada en tus zonas, por turno y lote.',
    ruta: '/agrometricas/registros',
    icono: 'chart',
  },
  {
    codigo: 'analisis_savia',
    // sql/171: pantalla propia; quien solo ve resultados, registra o configura también entra
    pantalla: 'agrometricas_analisis',
    nombre: 'Análisis de extractor y savia',
    descripcion: 'Ca, K, Na, NO3, pH, CE y P por turno: seguimiento, muestras y resultados.',
    ruta: '/agrometricas/analisis',
    icono: 'gauge',
    tambien: ['ver_resultados', 'registrar', 'configurar'],
  },
  {
    codigo: 'agenda_analisis',
    // sql/251: la bitácora personal de la laboratorista, con su propio permiso
    pantalla: 'agrometricas_analisis',
    accion: 'mi_agenda',
    nombre: 'Mi agenda de análisis',
    descripcion: 'Qué turnos toca analizar cada día, marcar lo hecho y recibir el aviso.',
    ruta: '/agrometricas/agenda',
    icono: 'gauge',
  },
  {
    codigo: 'labores_culturales',
    // sql/199: pantalla propia, alcance por zona
    pantalla: 'labores_culturales',
    nombre: 'Labores culturales',
    descripcion: 'Qué toca hacer en cada lote y anotar lo hecho.',
    ruta: '/labores-culturales',
    icono: 'tractor',
    tambien: ['registrar', 'anular', 'corregir', 'eliminar_completo'],
  },
]

/** Las fichas que la persona puede abrir: `ve(pantalla, 'ver')` verdadero. */
export function fichasCampo(ve: (pantalla: string, accion: string) => boolean): FichaCampo[] {
  return FICHAS.filter((f) => ve(f.pantalla, f.accion ?? 'ver') || (f.tambien ?? []).some((a) => ve(f.pantalla, a))).map(({ pantalla: _p, accion: _a, tambien: _t, ...ficha }) => ficha)
}

export type ModuloCampo = { codigo: string; nombre: string; ruta: string; icono: string }

/** Los tres módulos de trabajo diario del estacionero, en este orden, los que la persona puede abrir (nombres cortos para las pestañas). */
export function modulosCampo(ve: (pantalla: string, accion: string) => boolean): ModuloCampo[] {
  const corto: Record<string, string> = { fertirriego: 'Fertirriego', motores: 'Motores', inyeccion: 'Inyección' }
  const abiertas = new Map(fichasCampo(ve).map((f) => [f.codigo, f]))
  return ['fertirriego', 'motores', 'inyeccion'].flatMap((c) => {
    const f = abiertas.get(c)
    return f ? [{ codigo: c, nombre: corto[c], ruta: f.ruta, icono: f.icono }] : []
  })
}
