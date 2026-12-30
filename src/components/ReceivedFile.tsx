import { useEffect, useRef, useState } from 'preact/hooks'
import type { ReceivedPdf } from '../scripts/machine'

export default function ReceivedFile({ item }: { item: ReceivedPdf }) {
  const [url, setUrl] = useState('')
  const [printing, setPrinting] = useState(false)
  const frame = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    const next = URL.createObjectURL(item.file)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [item.file])

  function openDialog() {
    try {
      frame.current?.contentWindow?.focus()
      frame.current?.contentWindow?.print()
    } catch {
      // Some browsers show PDFs in a protected viewer that can't be printed from here.
      window.open(url, '_blank', 'noopener')
    }
  }

  return (
    <li>
      <p class="received-name">{item.file.name}</p>
      <p class="hint">
        {item.time}{item.copies > 1 && `, print ${item.copies} copies`}{item.note && `. ${item.note}`}
      </p>
      {url && (
        <div class="received-actions">
          <button type="button" onClick={() => printing ? openDialog() : setPrinting(true)}>Print</button>
          <a href={url} target="_blank" rel="noopener">Open</a>
          <a href={url} download={item.file.name}>Download</a>
        </div>
      )}
      {printing && url && <iframe ref={frame} class="visually-hidden" title={`Print ${item.file.name}`} src={url} onLoad={openDialog} />}
    </li>
  )
}
