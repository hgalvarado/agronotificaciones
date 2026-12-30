/** De lo que la persona DICE a un registro de riego. Reglas puras (sin red ni IA): turnos, horas, motivo y día. */

export type Entendido = { turnos: string[]; horas: number | null; motivo: string | null; dia: number; fecha?: { dia: number; mes: number } }

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']

const UNIDADES = ['cero', 'uno', 'dos', 'tres', 'cuatro', 'cinco', 'seis', 'siete', 'ocho', 'nueve', 'diez', 'once', 'doce', 'trece', 'catorce', 'quince', 'dieciseis', 'diecisiete', 'dieciocho', 'diecinueve', 'veinte', 'veintiuno', 'veintidos', 'veintitres', 'veinticuatro', 'veinticinco', 'veintiseis', 'veintisiete', 'veintiocho', 'veintinueve', 'treinta']
const NUMERO: Record<string, number> = { un: 1, una: 1, cuarenta: 40, cincuenta: 50, sesenta: 60, setenta: 70, ochenta: 80, noventa: 90 }
UNIDADES.forEach((p, i) => (NUMERO[p] = i))

/** Minúsculas, sin acentos ni puntuación (menos el punto decimal) y con los números en cifras. */
function normalizar(frase: string): string {
  return frase
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/(\d),(\d)/g, '$1.$2')
    .replace(/[,;:!?¿¡]|\.(?!\d)/g, ' ')
    .replace(/\bt(\d+)\b/g, '$1')
    .split(/\s+/)
    .map((p) => (p !== 'un' && p !== 'una' && p in NUMERO ? String(NUMERO[p]) : p))
    .join(' ')
    .replace(/\b(30|40|50) y (\d)\b/g, (_m, d, u) => String(Number(d) + Number(u)))
    .trim()
}

const MOTIVOS: [RegExp, string][] = [
  [/sembr|siembra/, 'Humedecer antes de sembrar'],
  [/temperatura|calor/, 'Bajar temperatura'],
  [/refresc/, 'Refrescamiento'],
]

/** El motivo ya en la lista con ese mismo nombre (sin distinguir mayúsculas ni acentos), para no duplicarlo. */
export const mismoMotivo = (nombre: string, lista: string[]) => lista.find((m) => normalizar(m) === normalizar(nombre))

/** `agregados`: motivos que sumó la gente; se reconocen al decir su nombre. */
export function entenderRiego(frase: string, turnos: string[], agregados: string[] = []): Entendido {
  let t = normalizar(frase)
  const dia = /\b(anteayer|antier)\b/.test(t) ? 2 : /\bayer\b/.test(t) ? 1 : 0
  const dicho = agregados.find((m) => ` ${t} `.includes(` ${normalizar(m)} `))
  const motivo = dicho ?? MOTIVOS.find(([r]) => r.test(t))?.[1] ?? null

  // Una fecha dicha («27 de diciembre») se saca antes, para que el 27 no se tome como turno
  const f = t.match(new RegExp(`\\b(\\d{1,2}) de (${MESES.join('|')})\\b`))
  if (f) t = t.replace(f[0], ' ')

  // Las horas se sacan PRIMERO para que su número no se tome como turno
  let horas: number | null = null
  const sacar = (r: RegExp, valor: (m: RegExpMatchArray) => number) => {
    const m = horas === null ? t.match(r) : null
    if (!m) return
    horas = valor(m)
    t = t.replace(m[0], ' ')
  }
  const cuantas = (x: string) => (x === 'un' || x === 'una' ? 1 : Number(x))
  // «1 hora y 20 minutos», «hora y cuarto», «cuarto de hora»: van antes para que los minutos no se pierdan
  const horasDe = (min: number) => Math.round((min / 60) * 100) / 100
  // ante «hora» en singular solo cuenta «una» o «1»: en «14, hora y 15 minutos» el 14 es un turno
  sacar(/\b(?:(\d+) horas|(1|un|una) hora) (?:y |con )?(\d+) minutos?\b/, (m) => cuantas(m[1] ?? m[2]) + horasDe(Number(m[3])))
  sacar(/\bhora (?:y |con )(\d+) minutos?\b/, (m) => 1 + horasDe(Number(m[1])))
  sacar(/\b(1|un|una) hora y cuarto\b/, () => 1.25)
  sacar(/\b(\d+) horas y cuarto\b/, (m) => Number(m[1]) + 0.25)
  sacar(/\bhora y cuarto\b/, () => 1.25)
  sacar(/\b(?:un )?cuarto de hora\b/, () => 0.25)
  // «14, hora y media»: ante «hora» en singular solo cuenta «una» o «1»; el 14 es un turno
  sacar(/\b(1|un|una) hora y media\b/, () => 1.5)
  sacar(/\b(\d+) horas y media\b/, (m) => Number(m[1]) + 0.5)
  sacar(/\b(\d+) y media horas?\b/, (m) => Number(m[1]) + 0.5)
  sacar(/\bhora y media\b/, () => 1.5)
  sacar(/\bmedia hora\b/, () => 0.5)
  sacar(/\b(\d+(?:\.\d+)?|un|una) horas?\b/, (m) => cuantas(m[1]))
  sacar(/\b(\d+) minutos?\b/, (m) => horasDe(Number(m[1])))

  const dichos = new Set((t.match(/\b\d+\b/g) ?? []).map(Number))
  // Se riega UN turno a la vez: si salen dos, la pantalla pide tocar cuál
  const elegidos = turnos.filter((x) => dichos.has(Number(x.match(/(\d+)$/)?.[1])))
  return { turnos: elegidos, horas, motivo, dia, ...(f ? { fecha: { dia: Number(f[1]), mes: MESES.indexOf(f[2]) + 1 } } : {}) }
}
