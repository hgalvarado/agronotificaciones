/**
 * Operaciones puras del árbol del diseñador de menú (probadas en pruebas/unit/arbol_menu.test.mjs).
 * Un nodo es una pantalla (suelta o dentro de un grupo) o un grupo con sus pantallas. Los grupos no se anidan.
 * Solo reordena: no da ni quita acceso, eso lo decide siempre la matriz de permisos.
 */

export type PantallaNodo = { tipo: 'pantalla'; uid: string; destino: string }
export type GrupoNodo<P extends PantallaNodo = PantallaNodo> = { tipo: 'grupo'; uid: string; etiqueta: string; hijos: P[] }
export type Nodo<P extends PantallaNodo = PantallaNodo> = P | GrupoNodo<P>

/** Zona «al final del menú» y «al final del grupo»: ids de soltar que no son nodos. */
export const FIN_RAIZ = 'fin:raiz'
export const finDe = (grupoUid: string) => `fin:${grupoUid}`

/**
 * Suelta `activo` sobre `sobre`:
 *  - sobre una pantalla → queda justo antes de ella (en su grupo, o suelta);
 *  - sobre la cabecera de un grupo → una pantalla entra al final de ese grupo; un grupo se pone antes de él;
 *  - sobre una zona de fin → al final del grupo / del menú.
 * Un grupo nunca entra en otro grupo. Si nada cambia devuelve la MISMA lista.
 */
export function soltarNodo<P extends PantallaNodo>(nodos: Nodo<P>[], activo: string, sobre: string): Nodo<P>[] {
  if (activo === sobre) return nodos
  const grupos = nodos.filter((n): n is GrupoNodo<P> => n.tipo === 'grupo')
  const esGrupoActivo = grupos.some((g) => g.uid === activo)
  const pieza: Nodo<P> | undefined = esGrupoActivo
    ? grupos.find((g) => g.uid === activo)
    : (nodos.find((n) => n.uid === activo && n.tipo === 'pantalla') ?? grupos.flatMap((g) => g.hijos).find((h) => h.uid === activo))
  if (!pieza) return nodos

  // ¿dónde cae? contenedor (null = el menú) e índice dentro de él, ya sin la pieza
  const sin: Nodo<P>[] = nodos
    .filter((n) => n.uid !== activo)
    .map((n) => (n.tipo === 'grupo' ? { ...n, hijos: n.hijos.filter((h) => h.uid !== activo) } : n))
  const sinGrupos = sin.filter((n): n is GrupoNodo<P> => n.tipo === 'grupo')

  let destino: string | null | undefined // uid del grupo, null = raíz, undefined = no existe
  let indice = -1
  if (sobre === FIN_RAIZ) {
    destino = null
    indice = sin.length
  } else if (sobre.startsWith('fin:')) {
    const g = sinGrupos.find((x) => x.uid === sobre.slice(4))
    if (!g) return nodos
    destino = g.uid
    indice = g.hijos.length
  } else if (sinGrupos.some((g) => g.uid === sobre)) {
    if (esGrupoActivo) {
      destino = null
      indice = sin.findIndex((n) => n.uid === sobre)
    } else {
      const g = sinGrupos.find((x) => x.uid === sobre)!
      destino = g.uid
      indice = g.hijos.length
    }
  } else {
    const iRaiz = sin.findIndex((n) => n.uid === sobre)
    if (iRaiz >= 0) {
      destino = null
      indice = iRaiz
    } else {
      const g = sinGrupos.find((x) => x.hijos.some((h) => h.uid === sobre))
      if (!g) return nodos
      if (esGrupoActivo) {
        destino = null
        indice = sin.findIndex((n) => n.uid === g.uid)
      } else {
        destino = g.uid
        indice = g.hijos.findIndex((h) => h.uid === sobre)
      }
    }
  }
  if (destino === undefined) return nodos
  if (esGrupoActivo && destino !== null) return nodos

  const resultado: Nodo<P>[] =
    destino === null
      ? [...sin.slice(0, indice), pieza, ...sin.slice(indice)]
      : sin.map((n) =>
          n.tipo === 'grupo' && n.uid === destino
            ? { ...n, hijos: [...n.hijos.slice(0, indice), pieza as P, ...n.hijos.slice(indice)] }
            : n,
        )
  return JSON.stringify(resultado) === JSON.stringify(nodos) ? nodos : resultado
}

/** Agrega varias pantallas de una vez al final del grupo (o del menú si `grupoUid` es null o ya no existe). Salta las que ya están. */
export function agregarPantallas<P extends PantallaNodo>(
  nodos: Nodo<P>[],
  destinos: string[],
  grupoUid: string | null,
  nuevoUid: () => string,
  crear: (destino: string, uid: string) => P = (destino, uid) => ({ tipo: 'pantalla', uid, destino }) as P,
): Nodo<P>[] {
  const usados = new Set<string>()
  for (const n of nodos) {
    if (n.tipo === 'pantalla') usados.add(n.destino)
    else n.hijos.forEach((h) => usados.add(h.destino))
  }
  const nuevas: P[] = []
  for (const d of destinos) {
    if (usados.has(d)) continue
    usados.add(d)
    nuevas.push(crear(d, nuevoUid()))
  }
  if (nuevas.length === 0) return nodos
  const hayGrupo = grupoUid !== null && nodos.some((n) => n.tipo === 'grupo' && n.uid === grupoUid)
  return hayGrupo
    ? nodos.map((n) => (n.tipo === 'grupo' && n.uid === grupoUid ? { ...n, hijos: [...n.hijos, ...nuevas] } : n))
    : [...nodos, ...nuevas]
}
