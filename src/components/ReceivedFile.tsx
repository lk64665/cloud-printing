import { useEffect, useRef, useState } from 'preact/hooks'
import { actor, printThroughReceiver } from '../scripts/actor'
import type { ReceivedPdf } from '../scripts/machine'

const count = (value: number, unit: string) => `${value} ${unit}${value === 1 ? '' : 's'}`

export default function ReceivedFile({ item, toPrinter }: { item: ReceivedPdf; toPrinter: boolean }) {
  const [url, setUrl] = useState('')
  const [dialog, setDialog] = useState(false)
  const [busy, setBusy] = useState(false)
  const frame = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    const next = URL.createObjectURL(item.file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [item.file])

  const update = (changes: { printed?: boolean; note?: string }) =>
    actor.send({ type: 'UPDATE_RECEIVED', id: item.id, changes })

  function openDialog() {
    try {
      frame.current?.contentWindow?.focus()
      frame.current?.contentWindow?.print()
    } catch {
      // Some browsers show PDFs in a protected viewer that can't be printed from here.
      window.open(url, '_blank', 'noopener')
    }
    update({ printed: true })
  }

  async function print() {
    if (!toPrinter) {
      if (dialog) openDialog()
      else setDialog(true)
      return
    }
    setBusy(true)
    try {
      const note = await printThroughReceiver(item)
      update({ note, printed: note.includes('sent to the printer') })
    } catch {
      update({ note: 'Printing failed. Check the receiver window, then try again.' })
    }
    setBusy(false)
  }

  return (
    <li class={item.printed ? 'printed' : ''}>
      <p class="job-code">{item.customer}</p>
      <div class="job">
        <p class="received-name">{item.file.name.replace(`${item.customer} `, '')}</p>
        <p class="hint">
          {count(item.sheets, 'sheet')}{item.copies > 1 && `, print ${item.copies} copies`}, {item.time}{item.note && `. ${item.note}`}
        </p>
        {url && (
          <div class="received-actions">
            <button type="button" class={item.printed ? 'secondary' : ''} disabled={busy} onClick={print}>
              {busy ? 'Printing…' : item.printed ? 'Print again' : 'Print'}
            </button>
            <a href={url} target="_blank" rel="noopener">Open</a>
            <a href={url} download={item.file.name}>Download</a>
            <button type="button" class="muted-btn" aria-label={`Remove ${item.file.name}`}
              onClick={() => actor.send({ type: 'REMOVE_RECEIVED', id: item.id })}>
              Remove
            </button>
          </div>
        )}
        {dialog && url && <iframe ref={frame} class="visually-hidden" title={`Print ${item.file.name}`} src={url} onLoad={openDialog} />}
      </div>
    </li>
  )
}
