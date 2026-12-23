/*
 * Service worker de AgroNotificaciones · pantallas de campo (Fertirriego y AgroMétricas).
 *
 * Alcance mínimo, a propósito (la plataforma está en producción):
 *   - Se instala SOLO cuando alguien abre /fertirriego o /agrometricas.
 *   - Guarda las pantallas de campo (/fertirriego, /agrometricas y /agrometricas/parametros) y los archivos estáticos de Next (/_next/static, con huella en el nombre:
 *     nunca cambian, guardarlos es seguro) para que la app de campo abra SIN SEÑAL.
 *   - AgroMétricas: la página que se abre le pide al service worker (mensaje `guardar-rutas`) guardar sus pantallas;
 *     el catálogo de turnos NO vive aquí: va en IndexedDB (lib/agrometricas/almacen.ts).
 *   - Cualquier otra página va a la red exactamente como siempre. Solo si NO hay red y se intenta abrir otra
 *     página, lleva a /fertirriego (si está guardada), que es la que funciona sin señal.
 *   - No toca peticiones a Supabase (otro dominio) ni nada que no sea GET.
 * Los datos de campo NO viven aquí: viven en IndexedDB (lib/fertirriego/almacenLocal.ts).
 */

const VERSION = 'v1'
const PAGINAS = `agn-fert-paginas-${VERSION}`
const ESTATICOS = `agn-fert-estaticos-${VERSION}`
const CAMPO = '/fertirriego'
/** Únicas pantallas que se guardan para abrir sin señal. Lo demás sigue igual que siempre. */
const RUTAS_CAMPO = [CAMPO, '/agrometricas', '/agrometricas/parametros', '/agrometricas/agenda', '/inyeccion', '/labores-culturales']
const ESPERA_RED_MS = 4000

/** Una pantalla de campo (por su ruta) y los archivos que ella pide (scripts y estilos). */
async function guardarCampo(respuesta, ruta = CAMPO) {
  const cache = await caches.open(PAGINAS)
  await cache.put(ruta, respuesta.clone())
  const html = await respuesta.text()
  const archivos = [...new Set([...html.matchAll(/(?:src|href)="(\/_next\/static\/[^"]+)"/g)].map((m) => m[1]))]
  const estaticos = await caches.open(ESTATICOS)
  await Promise.all(
    archivos.map(async (url) => {
      if (await estaticos.match(url)) return
      try {
        const r = await fetch(url)
        if (r.ok) await estaticos.put(url, r)
      } catch {
        /* sin red: se guardará la próxima vez */
      }
    })
  )
}

/** Respuesta buena de la pantalla de campo (no una redirección al login, no un error). */
function esCampoValido(r, ruta = CAMPO) {
  return r && r.ok && !r.redirected && new URL(r.url).pathname === ruta
}

/** La página abierta pide guardar sus pantallas (AgroMétricas). Solo rutas de la lista. */
self.addEventListener('message', (evento) => {
  const d = evento.data
  if (!d || d.tipo !== 'guardar-rutas' || !Array.isArray(d.rutas)) return
  evento.waitUntil(
    Promise.all(
      d.rutas.filter((r) => RUTAS_CAMPO.includes(r)).map(async (ruta) => {
        try {
          const r = await fetch(ruta, { credentials: 'include' })
          if (esCampoValido(r, ruta)) await guardarCampo(r, ruta)
        } catch {
          /* sin red: se guarda en la próxima visita */
        }
      })
    )
  )
})

self.addEventListener('install', (evento) => {
  evento.waitUntil(
    (async () => {
      try {
        const r = await fetch(CAMPO, { credentials: 'include' })
        if (esCampoValido(r)) await guardarCampo(r)
      } catch {
        /* sin red al instalar: se guarda en la próxima visita */
      }
      await self.skipWaiting()
    })()
  )
})

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    (async () => {
      const nombres = await caches.keys()
      await Promise.all(nombres.filter((n) => n.startsWith('agn-fert-') && n !== PAGINAS && n !== ESTATICOS).map((n) => caches.delete(n)))
      await self.clients.claim()
    })()
  )
})

function conLimite(promesa, ms) {
  return Promise.race([promesa, new Promise((_, rechazar) => setTimeout(() => rechazar(new Error('lento')), ms))])
}

self.addEventListener('fetch', (evento) => {
  const req = evento.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin) return

  // Estáticos de Next y la marca: primero lo guardado (llevan huella en el nombre, no cambian)
  if (url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/marca/')) {
    evento.respondWith(
      (async () => {
        const cache = await caches.open(ESTATICOS)
        const guardado = await cache.match(req, { ignoreVary: true })
        if (guardado) return guardado
        const r = await fetch(req)
        if (r.ok) cache.put(req, r.clone())
        return r
      })()
    )
    return
  }

  if (req.mode !== 'navigate') return

  // Una pantalla de campo: primero la red (con límite de espera); si no hay, la guardada
  if (RUTAS_CAMPO.includes(url.pathname)) {
    const ruta = url.pathname
    evento.respondWith(
      (async () => {
        const red = fetch(req)
        try {
          const r = await conLimite(red, ESPERA_RED_MS)
          if (esCampoValido(r, ruta)) evento.waitUntil(guardarCampo(r.clone(), ruta))
          return r
        } catch {
          const guardada = await caches.match(ruta, { cacheName: PAGINAS, ignoreVary: true, ignoreSearch: true })
          if (guardada) {
            // Si la red respondía tarde, se aprovecha para actualizar lo guardado
            evento.waitUntil(red.then((r) => (esCampoValido(r, ruta) ? guardarCampo(r, ruta) : null)).catch(() => null))
            return guardada
          }
          return red
        }
      })()
    )
    return
  }

  // Cualquier otra página: la red, igual que siempre. Solo si NO hay red, a la pantalla de campo guardada.
  evento.respondWith(
    fetch(req).catch(async () => {
      const guardada = await caches.match(CAMPO, { cacheName: PAGINAS, ignoreVary: true, ignoreSearch: true })
      if (guardada) return Response.redirect(CAMPO, 302)
      throw new Error('sin red')
    })
  )
})

/* ---------------------------------------------------------------- Avisos push (alertas de Campo)
 * Payload mínimo: {titulo, cuerpo, url, tag}. `tag` = clave de la alerta: una alerta repetida reemplaza a la anterior.
 * No toca el caché de campo. */
self.addEventListener('push', (evento) => {
  let d = {}
  try {
    d = evento.data ? evento.data.json() : {}
  } catch {
    d = { titulo: 'AgroNotificaciones', cuerpo: evento.data ? evento.data.text() : '' }
  }
  const url = typeof d.url === 'string' && d.url.startsWith('/') && !d.url.startsWith('//') && !d.url.includes('\\') ? d.url : '/alertas'
  evento.waitUntil(
    self.registration.showNotification(d.titulo || 'AgroNotificaciones', {
      body: d.cuerpo || '',
      icon: '/marca/icono-192.png',
      badge: '/marca/badge-96.png',
      tag: d.tag || undefined,
      renotify: Boolean(d.tag),
      data: { url },
    })
  )
})

/* Al tocar el aviso: si la app ya está abierta se enfoca y se lleva a la URL exacta; si no, se abre. */
self.addEventListener('notificationclick', (evento) => {
  evento.notification.close()
  const destino = new URL((evento.notification.data && evento.notification.data.url) || '/alertas', self.location.origin).href
  evento.waitUntil(
    (async () => {
      const ventanas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
      for (const v of ventanas) {
        if (new URL(v.url).origin === self.location.origin && 'focus' in v) {
          await v.focus()
          if ('navigate' in v) {
            try {
              await v.navigate(destino)
            } catch {
              // si no deja navegar (pestaña sin este service worker), se abre el destino aparte
              await self.clients.openWindow(destino)
            }
          }
          return
        }
      }
      await self.clients.openWindow(destino)
    })()
  )
})
