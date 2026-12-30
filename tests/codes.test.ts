import assert from 'node:assert/strict'
import { test } from 'node:test'
import { customerCode, encodeShopId, isCustomerCode, isShopAddress, readShopAddress, sheetLabel, shopCode } from '../src/scripts/codes.ts'

const id = encodeShopId(crypto.getRandomValues(new Uint8Array(32)))

test('shop ids are valid addresses, and so is their short code', () => {
  assert.equal(id.length, 20)
  assert.ok(isShopAddress(id) && isShopAddress(shopCode(id)))
})

test('shop addresses are read from links, capitals and plain text', () => {
  assert.equal(readShopAddress(`https://example.com/#${id}`), id)
  assert.equal(readShopAddress(` ${shopCode(id).toUpperCase()} `), shopCode(id))
  for (const bad of ['', 'abcd', 'https://example.com/', 'abc10l', `${id}a`]) assert.equal(readShopAddress(bad), null)
})

test('customer codes never repeat and stay valid', () => {
  assert.deepEqual([0, 998, 999, 999 * 23].map(customerCode), ['A001', 'A999', 'B001', 'AA001'])
  const codes = Array.from({ length: 60_000 }, (_, index) => customerCode(index))
  assert.equal(new Set(codes).size, codes.length)
  assert.ok(codes.every(isCustomerCode))
})

test('labels name the shop, customer and sheet', () => {
  assert.equal(sheetLabel('k7m2qxabcdefghjkmnpq', 'A014', 2, 5), 'K7M2QX/A014  2 of 5')
})
