// Pruebas de «último menú bueno»: ante una falla del servidor se conserva el menú guardado. Correr: node --test pruebas/unit/ultimo_menu_bueno.test.mjs
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const { elegirMenu, leerMenuGuardado, guardarMenu } = await import(
  pathToFileURL(resolve('src/lib/navegacion/ultimoMenuBueno.ts')).href
)

const menu = (rol) => [{ rol_id: rol, principal: true, disenado: true, nodos: [], inicio: null, incluir_resto: true }]

test('sin falla se usa el menú del servidor', () => {
  assert.deepEqual(elegirMenu(menu(1), false, menu(2)), { menus: menu(1), origen: 'servidor', reintentar: false })
})

test('sin falla y sin menús diseñados (lista vacía) también es del servidor: no se confunde con una falla', () => {
  assert.deepEqual(elegirMenu([], false, menu(2)), { menus: [], origen: 'servidor', reintentar: false })
})

test('con falla y un menú guardado se conserva el guardado y se reintenta', () => {
  assert.deepEqual(elegirMenu([], true, menu(2)), { menus: menu(2), origen: 'guardado', reintentar: true })
})

test('con falla y sin menú guardado cae al menú de siempre (lista vacía) y se reintenta', () => {
  assert.deepEqual(elegirMenu([], true, null), { menus: [], origen: 'siempre', reintentar: true })
})

function conAlmacen(almacen, fn) {
  const antes = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { value: almacen, configurable: true, writable: true })
  try {
    return fn()
  } finally {
    if (antes) Object.defineProperty(globalThis, 'localStorage', antes)
    else delete globalThis.localStorage
  }
}

test('guardar y leer el menú por persona (clave menu-ok:<id>)', () => {
  const datos = new Map()
  const almacen = { getItem: (k) => datos.get(k) ?? null, setItem: (k, v) => datos.set(k, v) }
  conAlmacen(almacen, () => {
    guardarMenu('u1', menu(3))
    assert.deepEqual(leerMenuGuardado('u1'), menu(3))
    assert.equal(leerMenuGuardado('u2'), null)
    assert.ok(datos.has('menu-ok:v1:u1')) // la clave lleva versión: si cambia la forma del menú, lo viejo se ignora
  })
})

test('sin localStorage no lanza: leer da null y guardar no hace nada', () => {
  conAlmacen(undefined, () => {
    assert.equal(leerMenuGuardado('sin-almacen'), null)
    assert.doesNotThrow(() => guardarMenu('sin-almacen-2', menu(1)))
  })
})

test('si localStorage lanza (modo privado, cuota) no se rompe nada', () => {
  const almacen = {
    getItem: () => {
      throw new Error('bloqueado')
    },
    setItem: () => {
      throw new Error('cuota')
    },
  }
  conAlmacen(almacen, () => {
    assert.equal(leerMenuGuardado('lanza'), null)
    assert.doesNotThrow(() => guardarMenu('lanza-2', menu(1)))
  })
})

test('si lo guardado no es un arreglo (JSON roto o de otra versión) se ignora', () => {
  for (const crudo of ['{"a":1}', 'no es json', '"texto"', '12']) {
    const almacen = { getItem: () => crudo, setItem: () => {} }
    conAlmacen(almacen, () => assert.equal(leerMenuGuardado(`roto-${crudo}`), null, crudo))
  }
})

test('si localStorage no deja escribir (modo privado), el último menú bueno se recuerda en memoria', () => {
  const almacen = {
    getItem: () => null,
    setItem: () => {
      throw new Error('cuota')
    },
  }
  conAlmacen(almacen, () => {
    guardarMenu('u-mem', menu(9))
    assert.deepEqual(leerMenuGuardado('u-mem'), menu(9))
    assert.equal(leerMenuGuardado('otra-persona'), null)
  })
})
