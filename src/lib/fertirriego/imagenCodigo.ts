/**
 * La tarjeta (imagen PNG) que se manda por WhatsApp con el código de entrega: «<Nombre> te está entregando la estación
 * <Estación>», el código en grande y hasta cuándo vale. Se dibuja en el teléfono (canvas), sin internet.
 */

export type DatosTarjetaCodigo = { nombre: string; estacion: string; codigo: string; vence: string }

function partirLineas(ctx: CanvasRenderingContext2D, texto: string, ancho: number): string[] {
  const palabras = texto.split(/\s+/)
  const lineas: string[] = []
  let actual = ''
  for (const p of palabras) {
    const prueba = actual ? `${actual} ${p}` : p
    if (ctx.measureText(prueba).width > ancho && actual) {
      lineas.push(actual)
      actual = p
    } else actual = prueba
  }
  if (actual) lineas.push(actual)
  return lineas
}

export async function crearTarjetaCodigo(d: DatosTarjetaCodigo): Promise<Blob | null> {
  if (typeof document === 'undefined') return null
  const W = 1080
  const H = 1350
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const ctx = c.getContext('2d')
  if (!ctx) return null
  const fam = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif'

  // Fondo y franja superior
  ctx.fillStyle = '#f1f5f2'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#15803d'
  ctx.fillRect(0, 0, W, 230)
  ctx.fillStyle = '#ffffff'
  ctx.textAlign = 'center'
  ctx.font = `800 64px ${fam}`
  ctx.fillText('RELEVO DE ESTACIÓN', W / 2, 105)
  ctx.font = `600 40px ${fam}`
  ctx.fillText('Fertirriego', W / 2, 170)

  // Hoja tipo ticket
  const x = 70
  const y = 290
  const w = W - 140
  const h = 880
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(x, y, w, h)
  ctx.setLineDash([22, 14])
  ctx.lineWidth = 6
  ctx.strokeStyle = '#64748b'
  ctx.strokeRect(x, y, w, h)
  ctx.setLineDash([])

  // Quién entrega
  ctx.fillStyle = '#0f172a'
  ctx.font = `800 64px ${fam}`
  let yy = y + 120
  for (const l of partirLineas(ctx, d.nombre, w - 80)) {
    ctx.fillText(l, W / 2, yy)
    yy += 76
  }
  ctx.font = `600 52px ${fam}`
  ctx.fillStyle = '#334155'
  ctx.fillText('te está entregando la estación', W / 2, yy + 6)
  yy += 84
  ctx.font = `800 58px ${fam}`
  ctx.fillStyle = '#15803d'
  for (const l of partirLineas(ctx, d.estacion, w - 80)) {
    ctx.fillText(l, W / 2, yy)
    yy += 68
  }

  // Código
  yy += 40
  ctx.setLineDash([16, 12])
  ctx.lineWidth = 4
  ctx.strokeStyle = '#94a3b8'
  ctx.beginPath()
  ctx.moveTo(x + 40, yy - 36)
  ctx.lineTo(x + w - 40, yy - 36)
  ctx.stroke()
  ctx.setLineDash([])
  ctx.fillStyle = '#475569'
  ctx.font = `800 40px ${fam}`
  ctx.fillText('TU CÓDIGO', W / 2, yy + 20)
  ctx.fillStyle = '#0f172a'
  ctx.font = `800 190px ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace`
  ctx.fillText(`${d.codigo.slice(0, 3)} ${d.codigo.slice(3)}`, W / 2, yy + 215)
  ctx.font = `700 46px ${fam}`
  ctx.fillStyle = '#0f172a'
  ctx.fillText('Vale 24 horas', W / 2, yy + 300)
  ctx.font = `600 42px ${fam}`
  ctx.fillStyle = '#334155'
  ctx.fillText(`Hasta el ${d.vence}`, W / 2, yy + 360)

  // Pie
  ctx.fillStyle = '#475569'
  ctx.font = `600 38px ${fam}`
  ctx.fillText('Escríbelo en «Recibir estación». No lo compartas con nadie más.', W / 2, H - 100, W - 140)

  return new Promise((resolver) => c.toBlob((b) => resolver(b), 'image/png'))
}
