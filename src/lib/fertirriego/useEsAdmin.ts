import { useEffect, useState } from 'react'
import { createClient } from '@/lib/supabase/client'

let cache: boolean | null = null

/** ¿La persona es administrador? (la base decide con fn_es_admin). null mientras se consulta; sin señal queda false. */
export function useEsAdmin(): boolean {
  const [admin, setAdmin] = useState<boolean>(cache ?? false)
  useEffect(() => {
    if (cache !== null) return
    let vivo = true
    // bucle-ok: una sola consulta por sesión (se guarda en memoria)
    void createClient()
      .rpc('fn_es_admin')
      .then(({ data, error }) => {
        if (error) return
        cache = data === true
        if (vivo) setAdmin(cache)
      })
    return () => {
      vivo = false
    }
  }, [])
  return admin
}
