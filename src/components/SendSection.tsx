import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { defaultPrintSettings, isPdf, paperSizes, preparePrint } from '../scripts/printLayout'
import type { PaperSize, PreparedPrint, PrintSettings } from '../scripts/printLayout'
import PdfPreview from './PdfPreview'
import { UploadIcon } from './TicketParts'

interface Props {
  connect: ComponentChildren
  isConnected: boolean
  /** "shop id/customer code", or empty before connecting. */
  owner: string
  isSending: boolean
  sendProgress: number
  fileName: string
  sendStatus: string
  onSendFile: (file: File, paper: PaperSize, copies: number, sheets: number, gray: boolean, duplex: boolean) => void
  onCancelSend: () => void
}

const MB = 1024 * 1024
const MAX_OUTPUT = 25 * MB
const MAX_INPUT = 100 * MB
const SETTINGS_KEY = 'cloud-printing-settings'

// Paper, margins and colour rarely change between jobs. The rest starts fresh each time.
function loadSettings(): PrintSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')
    return {
      ...defaultPrintSettings,
      ...(paperSizes.includes(saved.paper) && { paper: saved.paper }),
      ...([0, 5, 10, 15, 20, 25].includes(saved.margin) && { margin: saved.margin }),
      ...(['color', 'gray'].includes(saved.color) && { color: saved.color }),
    }
  } catch {
    return defaultPrintSettings
  }
}

function saveSettings({ paper, margin, color }: PrintSettings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ paper, margin, color }))
  } catch {
    // Private browsing can block storage; the settings still apply to this job.
  }
}

const count = (value: number, unit: string) => `${value} ${unit}${value === 1 ? '' : 's'}`

export default function SendSection({ connect, isConnected, owner, isSending, sendProgress, fileName, sendStatus, onSendFile, onCancelSend }: Props) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [files, setFiles] = useState<File[]>([])
  const [settings, setSettings] = useState(loadSettings)
  const [prepared, setPrepared] = useState<PreparedPrint | null>(null)
  const [ready, setReady] = useState(false)
  const [progress, setProgress] = useState('')
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)

  useEffect(() => setSent(false), [files, settings])

  // The preview follows every change. A newer change cancels the older preview.
  useEffect(() => {
    setReady(false)
    setError('')
    if (!files.length) {
      setPrepared(null)
      setProgress('')
      return
    }
    if (files.reduce((total, file) => total + file.size, 0) > MAX_INPUT) {
      setPrepared(null)
      setProgress('')
      setError('These files are over 100 MB together. Remove some and send them separately.')
      return
    }
    const [shop, customer] = owner.split('/')
    const label = customer ? { shop, customer } : null
    const controller = new AbortController()
    setProgress('Updating preview…')
    const timer = setTimeout(async () => {
      try {
        const result = await preparePrint(files, settings, label, controller.signal, (done, total) => {
          if (total > 3 && !controller.signal.aborted) setProgress(`Preparing page ${done} of ${total}…`)
        })
        if (controller.signal.aborted) return
        setPrepared(result)
        if (result.file.size > MAX_OUTPUT) {
          setError('The finished PDF is over 25 MB. Choose fewer pages or put more on each sheet.')
        } else {
          setReady(true)
        }
      } catch (error) {
        if (controller.signal.aborted) return
        setPrepared(null)
        setError(error instanceof Error && error.message ? error.message : 'Could not prepare these files.')
      }
      setProgress('')
    }, 300)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [files, settings, owner])

  function update(changes: Partial<PrintSettings>) {
    const next = { ...settings, ...changes }
    setSettings(next)
    saveSettings(next)
  }

  function addFiles(list: FileList | null) {
    if (!list?.length) return
    setFiles(current => [...current, ...Array.from(list)])
    if (settings.pages) update({ pages: '' })
  }

  function changeFiles(next: File[]) {
    setFiles(next)
    if (settings.pages) update({ pages: '' })
  }

  function moveUp(index: number) {
    const next = [...files]
    ;[next[index - 1], next[index]] = [next[index], next[index - 1]]
    changeFiles(next)
  }

  const delivered = sent && !isSending && sendStatus.includes('has your file')
  const hasPhoto = files.some(file => !isPdf(file))

  return (
    <>
    <div class="controls send-section">
      <h2 class="visually-hidden">Send files</h2>
      {connect}
      <button type="button" class={`big-button${files.length || !isConnected ? ' secondary' : ''}`} disabled={isSending} onClick={() => fileInputRef.current?.click()}>
        <UploadIcon />
        {files.length ? 'Add more files' : 'Choose file & send'}
      </button>
      <p class="formats">PDF · JPG · PNG</p>
      {files.length > 0 && (
        <div class="card">
        <div class="card-head"><h3 class="step-label">Your files</h3><span>{String(files.length).padStart(2, '0')}</span></div>
        <ul class="file-list">
          {files.map((file, index) => (
            <li key={`${file.name}-${file.lastModified}-${index}`}>
              <div class="file-name">
                <span>{file.name}</span>
                <small>{isPdf(file) ? 'PDF' : 'PHOTO'} · {Math.max(0.1, file.size / 1e6).toFixed(1)} MB</small>
              </div>
              {delivered && <span class="stamp">Sent</span>}
              {!delivered && index > 0 && (
                <button type="button" class="muted-btn" disabled={isSending} aria-label={`Move ${file.name} up`} onClick={() => moveUp(index)}>
                  Move up
                </button>
              )}
              {!delivered && <button type="button" class="muted-btn" disabled={isSending} aria-label={`Remove ${file.name}`}
                onClick={() => changeFiles(files.filter((_, other) => other !== index))}>
                Remove
              </button>}
            </li>
          ))}
        </ul>
        </div>
      )}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".pdf,.jpg,.jpeg,.png,.webp,.gif,.bmp,.avif,image/*,application/pdf"
        hidden
        onChange={(event) => {
          addFiles(event.currentTarget.files)
          event.currentTarget.value = ''
        }}
      />

      {files.length > 0 && (
        <div class="card">
          <h3 class="step-label">Print settings</h3>
          <fieldset class="print-settings" disabled={isSending}>
            <legend class="visually-hidden">Print settings</legend>
            <label>Copies
              <input type="number" inputMode="numeric" min="1" max="20" value={settings.copies}
                onChange={event => {
                  const copies = Math.min(20, Math.max(1, Math.round(Number(event.currentTarget.value)) || 1))
                  event.currentTarget.value = String(copies)
                  update({ copies })
                }} />
            </label>
            <label>Colour
              <select value={settings.color} onChange={event => update({ color: event.currentTarget.value as PrintSettings['color'] })}>
                <option value="color">Colour</option>
                <option value="gray">Greyscale</option>
              </select>
            </label>
            <label>Pages per sheet
              <select value={settings.pagesPerSheet}
                onChange={event => update({ pagesPerSheet: Number(event.currentTarget.value) as PrintSettings['pagesPerSheet'] })}>
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="4">4</option>
              </select>
            </label>
            <label>Orientation
              <select value={settings.orientation} onChange={event => update({ orientation: event.currentTarget.value as PrintSettings['orientation'] })}>
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </label>
          </fieldset>
          <details class="more-settings">
            <summary>More options</summary>
            <fieldset class="print-settings" disabled={isSending}>
              <legend class="visually-hidden">More print settings</legend>
              <label>Paper size
                <select value={settings.paper} onChange={event => update({ paper: event.currentTarget.value as PaperSize })}>
                  {paperSizes.map(size => <option key={size}>{size}</option>)}
                </select>
              </label>
              <label>Margins
                <select value={settings.margin} onChange={event => update({ margin: Number(event.currentTarget.value) })}>
                  {[0, 5, 10, 15, 20, 25].map(margin => <option key={margin} value={margin}>{margin} mm</option>)}
                </select>
              </label>
              <label>Print only pages
                <input type="text" value={settings.pages} placeholder="All (or 1-3, 5)"
                  onInput={event => update({ pages: event.currentTarget.value })} />
              </label>
              <label>Print sides
                <select value={settings.sides} onChange={event => update({ sides: event.currentTarget.value as PrintSettings['sides'] })}>
                  <option value="simplex">One side</option>
                  <option value="long-edge">Both, flip long edge</option>
                  <option value="short-edge">Both, flip short edge</option>
                </select>
              </label>
              {hasPhoto && (
                <label>Photos
                  <select value={settings.fit} onChange={event => update({ fit: event.currentTarget.value as PrintSettings['fit'] })}>
                    <option value="contain">Show whole photo</option>
                    <option value="cover">Fill the space</option>
                  </select>
                </label>
              )}
            </fieldset>
          </details>
        </div>
      )}
    </div>

    <div class="sheet-column">
      {prepared ? (
        <div class={`preview-tray${ready ? '' : ' stale'}`}>
          <PdfPreview file={prepared.file} />
          <p class="preview-summary" role="status">
            {progress || `${count(prepared.pages, 'page')} on ${count(prepared.sheets, 'sheet')}${settings.copies > 1 ? `, ${settings.copies} copies` : ''} (${Math.max(0.1, prepared.file.size / 1e6).toFixed(1)} MB)`}
          </p>
        </div>
      ) : (
        <div class="sheet empty"><p>{progress || 'The page you’ll print appears here.'}</p></div>
      )}
    </div>

    <div class="actions">
      {error && <p role="alert">{error}</p>}
      {files.length > 0 && (
        <>
          {!isSending && (
            <button type="button" class="send-button big-button" disabled={!isConnected || !ready || !prepared}
              onClick={() => {
                if (!prepared) return
                setSent(true)
                onSendFile(prepared.file, settings.paper, settings.copies, prepared.sheets, settings.color === 'gray', settings.sides !== 'simplex')
              }}>
              {isConnected ? sent ? 'Send again' : 'Send to the shop' : 'Connect to a shop to send'}
            </button>
          )}
        </>
      )}

      {isSending && (
        <div id="send-progress">
          <div class="progress-row">
            <progress aria-label="File transfer progress" value={sendProgress} max={1} />
            {sendProgress < 1 && <button type="button" class="secondary" onClick={onCancelSend}>Cancel</button>}
          </div>
          <span id="send-progress-text">
            {sendProgress === 1 ? 'Waiting for the shop…' : `Sending ${fileName}… ${Math.round(sendProgress * 100)}%`}
          </span>
        </div>
      )}
      {sent && !isSending && sendStatus && (
        <div class="send-status">
          <p role="status">{sendStatus}</p>
          <button type="button" class="muted-btn" onClick={() => changeFiles([])}>Print something else</button>
        </div>
      )}
    </div>
    </>
  )
}
