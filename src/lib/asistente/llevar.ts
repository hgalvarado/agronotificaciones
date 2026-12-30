/** «Llévame ahí»: abre la pantalla, elige la pestaña y señala el botón. NUNCA toca un botón que guarde, anule o envíe. */

const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function buscar(selector: string, intentos = 40): Promise<HTMLElement | null> {
  for (let i = 0; i < intentos; i++) {
    const el = [...document.querySelectorAll<HTMLElement>(selector)].find((x) => x.offsetParent !== null)
    if (el) return el
    await esperar(200)
  }
  return null
}

function senalarElemento(el: HTMLElement, texto: string) {
  el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  const antes = { outline: el.style.outline, offset: el.style.outlineOffset }
  el.style.outline = '4px solid #f59e0b'
  el.style.outlineOffset = '3px'
  const globo = document.createElement('div')
  globo.textContent = texto
  globo.setAttribute('role', 'status')
  globo.dataset.globoAsistente = '1'
  globo.style.cssText =
    'position:fixed;left:50%;transform:translateX(-50%);bottom:5.5rem;z-index:60;max-width:90vw;background:#111827;color:#fff;padding:10px 16px;border-radius:14px;font-weight:700;font-size:15px;text-align:center;box-shadow:0 6px 20px rgba(0,0,0,.35)'
  document.body.appendChild(globo)
  const quitar = () => {
    el.style.outline = antes.outline
    el.style.outlineOffset = antes.offset
    globo.remove()
    document.removeEventListener('pointerdown', quitar, true)
  }
  setTimeout(() => document.addEventListener('pointerdown', quitar, true), 800)
  setTimeout(quitar, 9000)
}

export async function llevarA(opciones: { ir?: string; abrir?: string[]; senalar?: string }) {
  // Primero llegar: si no, se tocaría una pestaña del mismo nombre en la pantalla anterior.
  if (opciones.ir) {
    for (let i = 0; i < 75 && window.location.pathname !== opciones.ir; i++) await esperar(200)
    if (window.location.pathname !== opciones.ir) return
    await esperar(600)
  }
  for (const s of opciones.abrir ?? []) {
    const el = await buscar(s)
    if (!el) return
    el.click()
    await esperar(350)
  }
  if (!opciones.senalar) return
  const el = await buscar(opciones.senalar, 15)
  if (el) senalarElemento(el, '👆 Es aquí')
}
