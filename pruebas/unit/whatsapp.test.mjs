// Pruebas del formato de WhatsApp de Honduras. Correr: node --test pruebas/unit/whatsapp.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { formatearWhatsapp, whatsappValido, enlaceWhatsapp } = await import(pathToFileURL(resolve('src/lib/whatsapp.ts')).href)

test('formatea mientras se escribe', () => {
  assert.equal(formatearWhatsapp(''), '')
  assert.equal(formatearWhatsapp('9'), '+504 9')
  assert.equal(formatearWhatsapp('9988'), '+504 9988')
  assert.equal(formatearWhatsapp('99887'), '+504 9988-7')
  assert.equal(formatearWhatsapp('99887766'), '+504 9988-7766')
})

test('acepta los formatos que ya existían y pegados con 504', () => {
  for (const x of ['9988-7766', '99887766', '+504 99887766', '+504 9988-7766', '504-9988-7766', '(504) 9988 7766']) {
    assert.equal(formatearWhatsapp(x), '+504 9988-7766', x)
  }
})

test('re-formatear lo ya formateado no cambia nada (escribir y borrar)', () => {
  assert.equal(formatearWhatsapp('+504 9988-7766'), '+504 9988-7766')
  assert.equal(formatearWhatsapp('+504 9988-'), '+504 9988')
  assert.equal(formatearWhatsapp('+504 '), '')
})

test('válido = vacío o 8 dígitos', () => {
  assert.ok(whatsappValido(''))
  assert.ok(whatsappValido('+504 9988-7766'))
  assert.ok(!whatsappValido('+504 9988-77'))
})

test('enlace de WhatsApp con el texto codificado', () => {
  assert.equal(enlaceWhatsapp('50499887766', 'Hola Ana, estación X.'), 'https://wa.me/50499887766?text=Hola%20Ana%2C%20estaci%C3%B3n%20X.')
})
