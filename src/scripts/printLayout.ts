import workerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'
import type { PDFDocumentLoadingTask, PDFDocumentProxy } from 'pdfjs-dist'
import type { PDFDocument as PdfLibDocument, PDFEmbeddedPage } from 'pdf-lib'
import { sheetLabel } from './codes'
import { selectedPages, sheetCells } from './pages'

export const paperSizes = ['A4', 'Letter', 'A5', 'Legal'] as const
export type PaperSize = typeof paperSizes[number]

export interface PrintSettings {
  paper: PaperSize
  orientation: 'portrait' | 'landscape'
  margin: number
  fit: 'contain' | 'cover'
  color: 'color' | 'gray'
  pages: string
  pagesPerSheet: 1 | 2 | 4
  sides: 'simplex' | 'long-edge' | 'short-edge'
  copies: number
}

export const defaultPrintSettings: PrintSettings = {
  paper: 'A4',
  orientation: 'portrait',
  margin: 10,
  fit: 'contain',
  color: 'color',
  pages: '',
  pagesPerSheet: 1,
  sides: 'simplex',
  copies: 1,
}

export interface PreparedPrint { file: File; pages: number; sheets: number }

type Source = { pdf: PDFDocumentProxy; page: number; original?: PdfLibDocument } | { photo: File }

const PIXELS_PER_POINT = 200 / 72

// Above this average, pages are mostly scans, which shrink when redrawn at 200 dpi.
const LARGE_PAGE = 500 * 1024

// Most printers can't reach the outer 4 to 5 mm of the paper.
const LABEL_INSET = 15
const LABEL_SIZE = 7

export const isPdf = (file: File) => /\.pdf$/i.test(file.name) || file.type === 'application/pdf'

export async function openPdf(file: File) {
  const { getDocument, GlobalWorkerOptions } = await import('pdfjs-dist/legacy/build/pdf.mjs')
  GlobalWorkerOptions.workerSrc = workerUrl
  const loading = getDocument({ data: await file.arrayBuffer() })
  loading.onPassword = () => { void loading.destroy().catch(() => {}) }
  return loading
}

async function loadPhoto(file: File) {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image
  } catch {
    throw new Error(`Could not read ${file.name}. Try a JPEG or PNG copy.`)
  } finally {
    URL.revokeObjectURL(url)
  }
}

function toGray(context: CanvasRenderingContext2D, width: number, height: number) {
  const image = context.getImageData(0, 0, width, height)
  const data = image.data
  for (let i = 0; i < data.length; i += 4) {
    data[i] = data[i + 1] = data[i + 2] = data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114
  }
  context.putImageData(image, 0, 0)
}

/**
 * Reuses the original page, which keeps text sharp and the file small.
 * Returns undefined for pages this can't reproduce, which are redrawn as images.
 */
async function reusePage(output: PdfLibDocument, original: PdfLibDocument, index: number): Promise<PDFEmbeddedPage | undefined> {
  const { PDFDict, PDFName } = await import('pdf-lib')
  try {
    const page = original.getPage(index)
    if (page.getRotation().angle % 360 !== 0) return
    // Form fields, stamps and comments aren't part of the page content. Links are safe to drop.
    const notes = page.node.Annots()
    for (let i = 0; i < (notes?.size() ?? 0); i++) {
      if (notes?.lookup(i, PDFDict).lookup(PDFName.of('Subtype')) !== PDFName.of('Link')) return
    }
    const media = page.getMediaBox()
    const crop = page.getCropBox()
    const left = Math.max(media.x, crop.x)
    const bottom = Math.max(media.y, crop.y)
    const embedded = await output.embedPage(page, {
      left,
      bottom,
      right: Math.min(media.x + media.width, crop.x + crop.width),
      top: Math.min(media.y + media.height, crop.y + crop.height),
    })
    await embedded.embed()
    return embedded
  } catch {
    return
  }
}

/** Draws one page or photo on the canvas and returns its size in points. */
async function drawSource(source: Source, canvas: HTMLCanvasElement, maxWidth: number, maxHeight: number, settings: PrintSettings) {
  const context = canvas.getContext('2d', { willReadFrequently: settings.color === 'gray' })
  if (!context) throw new Error('Could not prepare the preview on this device.')
  const resize = (width: number, height: number) => {
    canvas.width = Math.max(1, Math.round(width * PIXELS_PER_POINT))
    canvas.height = Math.max(1, Math.round(height * PIXELS_PER_POINT))
  }
  let width: number
  let height: number

  if ('photo' in source) {
    const image = await loadPhoto(source.photo)
    const cover = settings.fit === 'cover'
    const scale = (cover ? Math.max : Math.min)(maxWidth / image.naturalWidth, maxHeight / image.naturalHeight)
    const imageWidth = image.naturalWidth * scale
    const imageHeight = image.naturalHeight * scale
    width = cover ? maxWidth : imageWidth
    height = cover ? maxHeight : imageHeight
    resize(width, height)
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.imageSmoothingQuality = 'high'
    context.drawImage(image,
      (width - imageWidth) / 2 * PIXELS_PER_POINT, (height - imageHeight) / 2 * PIXELS_PER_POINT,
      imageWidth * PIXELS_PER_POINT, imageHeight * PIXELS_PER_POINT)
  } else {
    const page = await source.pdf.getPage(source.page)
    try {
      const natural = page.getViewport({ scale: 1 })
      const scale = Math.min(maxWidth / natural.width, maxHeight / natural.height)
      width = natural.width * scale
      height = natural.height * scale
      resize(width, height)
      await page.render({
        canvas, viewport: page.getViewport({ scale: scale * PIXELS_PER_POINT }), intent: 'print', background: '#fff',
      }).promise
    } finally {
      page.cleanup()
    }
  }
  if (settings.color === 'gray') toGray(context, canvas.width, canvas.height)
  return { width, height }
}

function toJpeg(canvas: HTMLCanvasElement) {
  return new Promise<ArrayBuffer>((resolve, reject) => {
    canvas.toBlob(blob => {
      if (blob) resolve(blob.arrayBuffer())
      else reject(new Error('Could not prepare a page on this device.'))
    }, 'image/jpeg', 0.87)
  })
}

/** Combines PDFs and photos, in order, into the exact PDF that will be printed. */
export async function preparePrint(
  files: File[], settings: PrintSettings, owner: { shop: string; customer: string } | null, signal: AbortSignal, onProgress: (done: number, total: number) => void,
): Promise<PreparedPrint> {
  const { PDFDocument, Duplex, PageSizes, PrintScaling, StandardFonts, rgb } = await import('pdf-lib')
  const loadings: PDFDocumentLoadingTask[] = []

  try {
    const sources: Source[] = []
    for (const file of files) {
      signal.throwIfAborted()
      if (!isPdf(file)) {
        sources.push({ photo: file })
        continue
      }
      const loading = await openPdf(file)
      loadings.push(loading)
      const pdf = await loading.promise.catch(() => {
        throw new Error(`Could not read ${file.name}. Choose a valid PDF without a password.`)
      })
      const reusable = settings.color === 'color' && file.size / pdf.numPages <= LARGE_PAGE
      const original = reusable
        ? await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false }).catch(() => undefined)
        : undefined
      for (let page = 1; page <= pdf.numPages; page++) sources.push({ pdf, page, original })
    }

    const chosen = selectedPages(settings.pages, sources.length).map(page => sources[page - 1])
    const output = await PDFDocument.create()
    const [short, long] = PageSizes[settings.paper]
    const size: [number, number] = settings.orientation === 'landscape' ? [long, short] : [short, long]
    const cells = sheetCells(...size, settings.pagesPerSheet, settings.margin)
    const canvas = document.createElement('canvas')
    let sheet = output.addPage(size)

    for (const [index, source] of chosen.entries()) {
      signal.throwIfAborted()
      onProgress(index + 1, chosen.length)
      if (index && index % cells.length === 0) sheet = output.addPage(size)
      const cell = cells[index % cells.length]
      const reused = 'pdf' in source && source.original && await reusePage(output, source.original, source.page - 1)
      if (reused) {
        const scale = Math.min(cell.width / reused.width, cell.height / reused.height)
        const width = reused.width * scale
        const height = reused.height * scale
        sheet.drawPage(reused, {
          x: cell.x + (cell.width - width) / 2,
          y: cell.y + (cell.height - height) / 2,
          width,
          height,
        })
        continue
      }
      const drawn = await drawSource(source, canvas, cell.width, cell.height, settings)
      const image = await output.embedJpg(await toJpeg(canvas))
      sheet.drawImage(image, {
        x: cell.x + (cell.width - drawn.width) / 2,
        y: cell.y + (cell.height - drawn.height) / 2,
        ...drawn,
      })
    }

    // Small print in the top left corner, so mixed-up pages can be sorted by customer.
    if (owner) {
      const font = await output.embedFont(StandardFonts.Helvetica)
      const pages = output.getPages()
      for (const [index, page] of pages.entries()) {
        const text = sheetLabel(owner.shop, owner.customer, index + 1, pages.length)
        const x = LABEL_INSET
        const y = page.getHeight() - LABEL_INSET - LABEL_SIZE
        page.drawRectangle({ x: x - 2, y: y - 2, width: font.widthOfTextAtSize(text, LABEL_SIZE) + 4, height: LABEL_SIZE + 3, color: rgb(1, 1, 1) })
        page.drawText(text, { x, y, size: LABEL_SIZE, font, color: rgb(0, 0, 0) })
      }
    }

    const preferences = output.catalog.getOrCreateViewerPreferences()
    preferences.setPrintScaling(PrintScaling.None)
    preferences.setPickTrayByPDFSize(true)
    if (settings.copies > 1) preferences.setNumCopies(settings.copies)
    preferences.setDuplex({
      simplex: Duplex.Simplex,
      'long-edge': Duplex.DuplexFlipLongEdge,
      'short-edge': Duplex.DuplexFlipShortEdge,
    }[settings.sides])

    const stem = files[0].name.replace(/\.[^.]+$/, '') || 'document'
    const name = files.length > 1 ? `${stem} and ${files.length - 1} more` : stem
    const bytes = new Uint8Array(await output.save())
    signal.throwIfAborted()
    return {
      file: new File([bytes], `${name}.pdf`, { type: 'application/pdf' }),
      pages: chosen.length,
      sheets: output.getPageCount(),
    }
  } finally {
    for (const loading of loadings) if (!loading.destroyed) await loading.destroy().catch(() => {})
  }
}
