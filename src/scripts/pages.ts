/** Page selection and sheet layout. No browser APIs, so `npm test` can cover it. */

export function selectedPages(range: string, count: number): number[] {
  if (!range.trim()) return Array.from({ length: count }, (_, index) => index + 1)

  const pages = new Set<number>()
  for (const part of range.split(',')) {
    const match = /^(\d+)\s*(?:-\s*(\d+))?$/.exec(part.trim())
    const first = Number(match?.[1])
    const last = Number(match?.[2] ?? first)
    if (!match || first < 1 || last < first || last > count) {
      throw new Error(`Enter page numbers or ranges between 1 and ${count}, for example 1-3, 5.`)
    }
    for (let page = first; page <= last; page++) pages.add(page)
  }
  return [...pages]
}

export interface Cell { x: number; y: number; width: number; height: number }

/** Cells on one sheet in reading order. Sizes in points, origin at the bottom left as in PDF. */
export function sheetCells(width: number, height: number, perSheet: 1 | 2 | 4, marginMm: number): Cell[] {
  const columns = perSheet === 1 || (perSheet === 2 && width < height) ? 1 : 2
  const rows = perSheet / columns
  const margin = marginMm * 72 / 25.4
  const gap = perSheet === 1 ? 0 : 6
  const cellWidth = (width - 2 * margin - (columns - 1) * gap) / columns
  const cellHeight = (height - 2 * margin - (rows - 1) * gap) / rows
  return Array.from({ length: perSheet }, (_, index) => ({
    x: margin + index % columns * (cellWidth + gap),
    y: height - margin - cellHeight - Math.floor(index / columns) * (cellHeight + gap),
    width: cellWidth,
    height: cellHeight,
  }))
}
