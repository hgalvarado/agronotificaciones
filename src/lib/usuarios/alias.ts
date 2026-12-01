/**
 * «Usuario (AGL)»: el usuario corto con el que también se puede entrar (sql/174, `perfiles.usuario`).
 *
 * Sin importaciones a propósito: se prueba con `node --test` (pruebas/unit/usuario_alias.test.mjs) y lo usan la
 * ficha de Usuarios (navegador), /api/usuarios y la ruta de ingreso (servidor). La base aplica la misma regla
 * (check `perfiles_usuario_formato`): si cambia aquí, cambia allá.
 */

export const USUARIO_MIN = 3
export const USUARIO_MAX = 40
export const PATRON_USUARIO = /^[a-z0-9._-]{3,40}$/

/** Recorta y pasa a minúsculas (así se guarda). null/undefined → ''. */
export function normalizarUsuario(texto: string | null | undefined): string {
  return String(texto ?? '').trim().toLowerCase()
}

/** ¿Lo escrito en «Correo o usuario» es un correo? Basta con la «@»: un usuario nunca la lleva. */
export function esCorreo(texto: string | null | undefined): boolean {
  return String(texto ?? '').includes('@')
}

/**
 * Qué está mal en el usuario, en palabras cortas; null si está bien.
 * Vacío está bien: el campo es opcional (se guarda null).
 */
export function problemaUsuario(texto: string | null | undefined): string | null {
  const u = normalizarUsuario(texto)
  if (!u) return null
  if (u.includes('@')) return 'Sin «@»: el correo va en su campo.'
  if (/\s/.test(u)) return 'Sin espacios.'
  if (u.length < USUARIO_MIN) return `Mínimo ${USUARIO_MIN} caracteres.`
  if (u.length > USUARIO_MAX) return `Máximo ${USUARIO_MAX} caracteres.`
  if (!PATRON_USUARIO.test(u)) return 'Solo letras, números, punto, guion y guion bajo (sin tildes ni ñ).'
  return null
}

/** El valor a guardar: minúsculas, o null si está vacío. Lanza si no cumple el formato. */
export function usuarioParaGuardar(texto: string | null | undefined): string | null {
  const u = normalizarUsuario(texto)
  if (!u) return null
  const p = problemaUsuario(u)
  if (p) throw new Error(p)
  return u
}

/**
 * Traduce el error de la base al guardar el usuario (índice único / check de la 174). null si no es de este campo.
 */
export function mensajeUsuarioDuplicado(error: { code?: string | null; message?: string | null } | null | undefined): string | null {
  if (!error) return null
  const texto = String(error.message ?? '')
  if (error.code === '23505' && texto.includes('perfiles_usuario_unico')) return 'Ese usuario ya lo usa otra persona.'
  if (error.code === '23514' && texto.includes('perfiles_usuario_formato')) return 'Usuario (AGL): formato no válido.'
  return null
}
