import assert from 'node:assert/strict'
import { test } from 'node:test'
import { selectedPages, sheetCells } from '../src/scripts/pages.ts'

test('an empty range selects every page', () => {
  assert.deepEqual(selectedPages(' ', 3), [1, 2, 3])
})

test('ranges and single pages combine without duplicates', () => {
  assert.deepEqual(selectedPages('1-3, 3, 5', 6), [1, 2, 3, 5])
})

test('bad ranges are rejected', () => {
  for (const range of ['0', '4-2', '1-9', 'abc', '1,,2']) {
    assert.throws(() => selectedPages(range, 5), /between 1 and 5/)
  }
})

test('cells stay inside the margins and never overlap', () => {
  for (const [width, height] of [[595, 842], [842, 595]]) {
    for (const perSheet of [1, 2, 4] as const) {
      const margin = 10 * 72 / 25.4
      const cells = sheetCells(width, height, perSheet, 10)
      assert.equal(cells.length, perSheet)
      for (const [index, a] of cells.entries()) {
        assert.ok(a.x >= margin - 0.01 && a.y >= margin - 0.01)
        assert.ok(a.x + a.width <= width - margin + 0.01 && a.y + a.height <= height - margin + 0.01)
        for (const b of cells.slice(index + 1)) {
          assert.ok(a.x + a.width <= b.x || a.y >= b.y + b.height)
        }
      }
    }
  }
})
