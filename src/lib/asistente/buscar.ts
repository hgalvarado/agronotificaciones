/**
 * Buscador del asistente (puro): entiende cómo habla la gente (sin acentos, con errores, con conjugaciones y sinónimos),
 * puntúa cada tema y solo contesta seguro cuando hay diferencia clara. Si no, pregunta «¿es esto?» o dice que no sabe.
 */
import type { Modulo, Tema } from './temas.ts'

/** Raíces y sinónimos: cada grupo vale como la primera palabra. El `*` final = «empieza por». */
const GRUPOS: string[] = [
  'anular anul* borr* elimin* suprim* cancel* quit*',
  'corregir correg* corrig* cambi* editar edit* modific* arregl*',
  'recibir recib* recepcion* llego llegaron llega descargaron descargo trajo trajeron',
  'aplicar aplic* apliqu* fertiliz* eche echar echaron echo puse',
  'regar rega* regue riego* rieg* mojar mojad* moje',
  'devolver devuelv* devolv* devoluc* regres*',
  'registrar registr* anot* apunt* ingres* meto meter metio captur* llen*',
  'ver ve veo mirar miro consult* revis*',
  'crear cre* agreg* aniad* anad* sumar sumo nuevo nueva',
  'contar cont* cuent* conteo inventario',
  'entregar entreg* relevo relev* noche',
  'trasladar traslad* mando mandar envi* prest* paso pasar paso* pasa',
  'saldo saldos existencia* queda quedan',
  'estacion estacion*',
  'turno turno*',
  'producto producto* fertilizante* insumo*',
  'registro registro* dato datos movimiento*',
  'contrasena contrasen* clave claves password',
  'telefono telefono* celular cel movil',
  'senal senal internet conexion cobertura',
  'motor motor* bomba*',
  'diesel diesel combustible gasoil gas pipa*',
  'inyeccion inyecc* inyect* drench',
  'analisis analisi* muestra* savia extractor horiba laboratorio',
  'parametro parametr* tensiometr* calicata*',
  'permiso permiso* rol roles acceso*',
  'usuario usuario* persona* cuenta',
  'alerta alerta* notificacion* aviso* campana campanita',
  'agua metros cubicos m3 hidric*',
  'envase envase* tambo* bidon* barril* cubeta*',
  'ticket ticket* maquina* tractor*',
  'horometro horometro*',
  'aparecer aparec* sale salen sali* encuentr* encontr* hay',
  'equivocar equivoc* mal error*',
  'funcionar sirve funciona utiliza usa',
  'desinfeccion desinfec*',
  'labor labor*',
  'motivo motivo*',
  'fecha fecha* dia dias',
  'fertilizacion fertilisacion',
  'chofer chofer* vehiculo*',
  'encargado encargad* titular custodio',
  'hora hora*',
  'bodega bodega*',
  'codigo codigo*',
]

const VACIAS = new Set(
  'a al algo alguien algun alguna ahi aqui asi como con cual cuales cuando de del donde el ella ellos en es esa ese eso esta estan este esto estoy fue ha haber hace hacer hago he la las le les lo los me mi mis necesito no o para pero por porque pregunta puede pueden puedo que quien quiero se ser si sin sobre son su sus tambien te tengo tiene tu un una uno va van voy y ya yo favor ayuda ayudame hola buenas buenos dias tardes noches oye mira necesitamos quisiera deberia debo tengo hay otro otra otros otras mas muy nada todo toda poner pongo haga puso saber explica explicame enseña ensename pantalla boton sistema aplicacion app'.split(' ')
)
// «no», «sin», «mas», «otro» casi nunca distinguen; las que sí importan están en GRUPOS.

const RAICES = GRUPOS.map((g) => {
  const [canon, ...resto] = g.split(' ')
  return { canon, exactas: new Set([canon, ...resto.filter((x) => !x.endsWith('*'))]), prefijos: resto.filter((x) => x.endsWith('*')).map((x) => x.slice(0, -1)) }
})

export function limpiar(texto: string): string {
  return texto.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function canonica(p: string): string {
  for (const r of RAICES) if (r.exactas.has(p)) return r.canon
  for (const r of RAICES) if (r.prefijos.some((x) => p.startsWith(x))) return r.canon
  // plural sencillo
  return p.length > 4 && p.endsWith('s') ? p.slice(0, -1) : p
}

export function palabras(texto: string): string[] {
  const out: string[] = []
  for (const p of limpiar(texto).split(' ')) {
    if (p.length < 2) continue
    const c = canonica(p)
    if (VACIAS.has(p) && c === p) continue
    if (!out.includes(c)) out.push(c)
  }
  return out
}

/** Distancia de edición (con intercambio de letras), cortada en `tope`. */
export function distancia(a: string, b: string, tope: number): number {
  if (Math.abs(a.length - b.length) > tope) return tope + 1
  let ante: number[] = []
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j)
  for (let i = 1; i <= a.length; i++) {
    const fila = [i]
    for (let j = 1; j <= b.length; j++) {
      let v = Math.min(prev[j] + 1, fila[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, ante[j - 2] + 1)
      fila.push(v)
    }
    ante = prev
    prev = fila
  }
  return prev[b.length]
}

type Frase = { tema: Tema; ps: string[] }

export type Indice = { frases: Frase[]; peso: (p: string) => number; vocabulario: string[] }

export function armarIndice(temas: Tema[]): Indice {
  const frases: Frase[] = []
  const veces = new Map<string, number>()
  for (const tema of temas) {
    const delTema = new Set<string>()
    for (const t of [tema.pregunta, ...tema.otras]) {
      const ps = palabras(t)
      if (!ps.length) continue
      frases.push({ tema, ps })
      ps.forEach((p) => delTema.add(p))
    }
    delTema.forEach((p) => veces.set(p, (veces.get(p) ?? 0) + 1))
  }
  const n = temas.length
  // Palabra rara = pesa más. La desconocida pesa como una rara: baja la confianza.
  const peso = (p: string) => Math.log(1 + n / (veces.get(p) ?? 1))
  return { frases, peso, vocabulario: [...veces.keys()] }
}

/** Cambia una palabra mal escrita por la más parecida del vocabulario. */
function reparar(p: string, vocabulario: string[]): string {
  if (p.length < 4 || vocabulario.includes(p)) return p
  const tope = p.length >= 8 ? 2 : 1
  let mejor = p
  let d = tope + 1
  for (const v of vocabulario) {
    if (v.length < 4 || v[0] !== p[0]) continue
    const x = distancia(p, v, tope)
    if (x < d) [mejor, d] = [v, x]
  }
  return mejor
}

export type Resultado =
  | { tipo: 'seguro'; tema: Tema; puntos: number; parecidos: Tema[] }
  | { tipo: 'duda'; opciones: Tema[] }
  | { tipo: 'no_se' }

export const SEGURO = 0.66
export const DUDA = 0.38
export const MARGEN = 0.1

export function puntuar(indice: Indice, consulta: string, donde?: Modulo): { tema: Tema; puntos: number }[] {
  const q = [...new Set(palabras(consulta).map((p) => reparar(p, indice.vocabulario)))]
  if (!q.length) return []
  const total = q.reduce((s, p) => s + indice.peso(p), 0)
  const mejor = new Map<string, { tema: Tema; puntos: number }>()
  for (const f of indice.frases) {
    let comun = 0
    let n = 0
    for (const p of q) if (f.ps.includes(p)) { comun += indice.peso(p); n++ }
    if (!n) continue
    const deLaPregunta = comun / total
    const deLaFrase = comun / f.ps.reduce((s, p) => s + indice.peso(p), 0)
    let puntos = 0.65 * deLaPregunta + 0.35 * deLaFrase
    if (donde && f.tema.modulo === donde) puntos += 0.06
    const antes = mejor.get(f.tema.id)
    if (!antes || puntos > antes.puntos) mejor.set(f.tema.id, { tema: f.tema, puntos })
  }
  return [...mejor.values()].sort((a, b) => b.puntos - a.puntos)
}

/** «¿Para qué sirve esta pantalla?», «¿qué hago aquí?»: depende de dónde está la persona (pestaña abierta o módulo). */
const DE_AQUI = /^(y )?((para )?que (es|sirve|hace)( esto| esta pantalla| esta parte| aqui)?|(para )?que (sirve|es|hace) (esto|esta)( pantalla| parte| pestana)?|que (hago|se hace|puedo hacer) (aqui|en esta pantalla)|como (me meto|uso|funciona) (aqui|esto|esta pantalla)|explicame( esto| esta pantalla| aqui)?|ayuda)$/

const DE_PESTANA: Record<string, string> = {
  'fertirriego:estacion': 'fert-pantallas', 'fertirriego:turnos': 'plan', 'fertirriego:bitacora': 'bitacora', 'fertirriego:relevos': 'entregar',
  'fertirriego:traslados': 'traslado', 'fertirriego:general': 'capacidades', 'fertirriego:tablero': 'tablero',
  'motores:motores': 'mot-dia', 'motores:historial': 'mot-corregir', 'motores:tanques': 'mot-diesel',
  'inyeccion:hoy': 'iny-anotar', 'inyeccion:historial': 'iny-anular',
}
const DE_MODULO: Record<Modulo, string> = {
  general: 'que-es', fertirriego: 'fert-pantallas', motores: 'mot-pantallas', inyeccion: 'iny-donde', analisis: 'analisis',
  labores: 'labores-culturales', maquinaria: 'ticket', controles: 'que-es', admin: 'que-es',
}

export function responder(indice: Indice, consulta: string, donde?: Modulo, pestana?: string): Resultado {
  if (DE_AQUI.test(limpiar(consulta))) {
    const id = DE_PESTANA[`${donde}:${pestana}`] ?? DE_MODULO[donde ?? 'general']
    const tema = indice.frases.find((f) => f.tema.id === id)?.tema
    if (tema) return { tipo: 'seguro', tema, puntos: 1, parecidos: [] }
  }
  const r = puntuar(indice, consulta, donde)
  const [uno, dos] = r
  // Dicho tal como una de las formas de UN solo tema: no hay duda.
  const q = palabras(consulta).map((p) => reparar(p, indice.vocabulario)).sort().join(' ')
  const iguales = [...new Set(indice.frases.filter((f) => [...f.ps].sort().join(' ') === q).map((f) => f.tema))]
  // La respuesta del administrador (id «a:…») le gana a la fija dicha igual.
  const aprendida = iguales.find((t) => t.id.startsWith('a:'))
  if (aprendida) iguales.splice(0, iguales.length, aprendida)
  if (iguales.length === 1) return { tipo: 'seguro', tema: iguales[0], puntos: 1, parecidos: r.filter((x) => x.tema !== iguales[0] && x.puntos >= DUDA).slice(0, 2).map((x) => x.tema) }
  if (!uno || uno.puntos < DUDA) return { tipo: 'no_se' }
  // Una sola palabra suelta («turno») no basta para contestar seguro.
  const corta = palabras(consulta).length < 2
  // Con una sola palabra clave, solo si le saca mucha ventaja al segundo.
  if (uno.puntos >= SEGURO && (!dos || uno.puntos - dos.puntos >= (corta ? 0.18 : MARGEN)))
    return { tipo: 'seguro', tema: uno.tema, puntos: uno.puntos, parecidos: r.slice(1, 3).filter((x) => x.puntos >= DUDA).map((x) => x.tema) }
  return { tipo: 'duda', opciones: r.slice(0, 3).filter((x) => x.puntos >= DUDA - 0.04).map((x) => x.tema) }
}

export function moduloDeRuta(ruta: string): Modulo | undefined {
  if (ruta.startsWith('/fertirriego')) return 'fertirriego'
  if (ruta.startsWith('/motores')) return 'motores'
  if (ruta.startsWith('/inyeccion')) return 'inyeccion'
  if (ruta.startsWith('/agrometricas')) return 'analisis'
  if (ruta.startsWith('/labores-culturales')) return 'labores'
  if (ruta.startsWith('/tickets') || ruta.startsWith('/horometros') || ruta.startsWith('/labores')) return 'maquinaria'
  if (ruta.startsWith('/controles') || ruta.startsWith('/plan')) return 'controles'
  if (ruta.startsWith('/admin')) return 'admin'
  return undefined
}

/** Clave para agrupar preguntas iguales dichas distinto. */
export function claveDuda(texto: string): string {
  const ps = palabras(texto).sort()
  return (ps.length ? ps.join(' ') : limpiar(texto)).slice(0, 200)
}
