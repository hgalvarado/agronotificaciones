import type { Metadata, Viewport } from 'next'
import './globals.css'
import { cookies } from 'next/headers'
import { CLAVE_TEMA, GUION_TEMA, temaDeCookies } from '@/lib/tema/tema'

// Nota: se usa la pila de fuentes del sistema en vez de next/font/google
// a propósito. Descargar Inter desde Google Fonts hace que el `build`
// falle en cualquier red que bloquee fonts.googleapis.com (típico en red
// corporativa), y las fuentes nativas de Windows 11 / macOS / Android se
// ven igual de bien y cargan al instante. La pila está en globals.css.

export const metadata: Metadata = {
  title: 'AgroNotificaciones',
  description: 'Monitoreo agrícola integral',
  // La misma ruta que usa el componente `Logo`: un solo archivo para la
  // pestaña del navegador, el icono de la pantalla de inicio y la
  // cabecera. Si todavía no está, el navegador cae a /favicon.ico.
  icons: {
    icon: [
      { url: '/marca/icono-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/marca/logo.svg', type: 'image/svg+xml' },
    ],
    shortcut: '/marca/icono-192.png',
    // iPhone ignora el manifiesto y el SVG: sin este PNG el acceso directo sale sin logo
    apple: [{ url: '/marca/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  themeColor: '#165C27', // Verde Agrícola (guía de identidad)
}

/**
 * Tamaño FIJO en cualquier teléfono (decisión del usuario 2026-12-21): la plataforma se ve igual aunque la persona cambie el
 * «Tamaño de pantalla» de Android (pequeño, normal o grande). Con «grande» la pantalla útil se encoge (369, 340 px…) y todo se
 * veía enorme; ahora la página se diseña SIEMPRE a 434 px (el ancho con que se ve en el teléfono del usuario, ajustado a «pequeño»)
 * y el navegador la reduce para que quepa. Quien necesite ver más grande usa el botón «Aa» (Ver mejor), que está para eso.
 * En horizontal, en tabletas o computadora y en pantallas de 431 px o más, no toca nada. Corre ANTES de pintar para que no haya salto.
 * La página trae DOS etiquetas de viewport (la de Next y la propia): Chrome toma la ÚLTIMA, así que se cambian TODAS (con una sola, no se aplicaba).
 * El ancho de diseño vive en UNA constante (`DISENO`): para cambiar el tamaño de toda la plataforma se cambia solo ese número.
 */
const GUION_VISTA = `(function(){try{
var DISENO=434,MIN=DISENO-3,NORMAL='width=device-width,initial-scale=1,maximum-scale=1';
function ajustar(){
var ms=document.querySelectorAll('meta[name=viewport]');if(!ms.length)return;
var tactil=('ontouchstart' in window)||(navigator.maxTouchPoints>0);
var w=Math.min(screen.width,screen.height),vertical=screen.height>=screen.width||window.innerHeight>=window.innerWidth;
var e=w/DISENO,c=(tactil&&vertical&&w>0&&w<MIN)?'width='+DISENO+',initial-scale='+e.toFixed(4)+',minimum-scale='+e.toFixed(4)+',maximum-scale='+e.toFixed(4)+',user-scalable=no':NORMAL;
for(var i=0;i<ms.length;i++){if(ms[i].getAttribute('content')!==c)ms[i].setAttribute('content',c);}
}
ajustar();
window.addEventListener('resize',ajustar);window.addEventListener('orientationchange',ajustar);window.addEventListener('pageshow',ajustar);
}catch(e){}})();`

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // La cookie llega con la petición, así que el servidor ya puede pintar
  // el tema. El guion del `<head>` sigue ahí para el caso «Automático»,
  // que depende del sistema operativo y eso el servidor no lo sabe.
  const guardado = temaDeCookies((await cookies()).get(CLAVE_TEMA)?.value)
  const temaInicial = guardado === 'oscuro' ? 'oscuro' : guardado === 'claro' ? 'claro' : undefined

  return (
    // `suppressHydrationWarning` porque el guion de abajo escribe
    // `data-tema` antes de que React llegue: el servidor no puede saber
    // qué tema tiene guardado este navegador, y sin esto React avisaría
    // de una diferencia que es justamente la que queremos.
    <html
      lang="es"
      data-tema={temaInicial}
      style={temaInicial ? { colorScheme: temaInicial === 'oscuro' ? 'dark' : 'light' } : undefined}
      suppressHydrationWarning
    >
      <head>
        {/* Corre ANTES de pintar: sin él, el primer cuadro sale en blanco
            y después salta a oscuro. Un fogonazo blanco a las cinco de la
            mañana en el campo deslumbra de verdad. */}
        <script dangerouslySetInnerHTML={{ __html: GUION_TEMA }} />
        <script dangerouslySetInnerHTML={{ __html: GUION_VISTA }} />
      </head>
      <body className="antialiased">{children}</body>
    </html>
  )
}
