/**
 * Freno básico contra intentos repetidos de entrar con usuario (ruta /login/ingresar).
 *
 * Sin importaciones: se prueba con `node --test` (pruebas/unit/usuario_alias.test.mjs).
 * Vive en la memoria de cada instancia del servidor (en Vercel puede haber varias): es un freno, no un candado.
 * El candado de verdad sigue siendo el límite de Supabase Auth.
 */

export type ReglaFreno = { maxFallas: number; ventanaMs: number }

export class FrenoIntentos {
  private fallas = new Map<string, number[]>()
  private regla: ReglaFreno
  private tope: number

  // Sin «parameter properties» (constructor(private …)): node --test solo quita tipos, no los transforma.
  constructor(regla: ReglaFreno, tope = 5000) {
    this.regla = regla
    this.tope = tope
  }

  private vivas(clave: string, ahora: number): number[] {
    const desde = ahora - this.regla.ventanaMs
    const lista = (this.fallas.get(clave) ?? []).filter((t) => t > desde)
    if (lista.length) this.fallas.set(clave, lista)
    else this.fallas.delete(clave)
    return lista
  }

  /** ¿Ya pasó el máximo de fallas en la ventana? */
  bloqueado(clave: string, ahora: number = Date.now()): boolean {
    return this.vivas(clave, ahora).length >= this.regla.maxFallas
  }

  registrarFalla(clave: string, ahora: number = Date.now()): void {
    // Que la memoria no crezca sin fin: si hay demasiadas claves, se olvidan las más viejas.
    if (!this.fallas.has(clave) && this.fallas.size >= this.tope) {
      const primera = this.fallas.keys().next().value
      if (primera !== undefined) this.fallas.delete(primera)
    }
    this.fallas.set(clave, [...this.vivas(clave, ahora), ahora])
  }

  limpiar(clave: string): void {
    this.fallas.delete(clave)
  }
}
