import { useEffect, useState } from 'preact/hooks'
import { actor } from '../scripts/actor'
import { jobUrl, printJob } from '../scripts/jobs'
import type { ReceivedPdf } from '../scripts/machine'
import { PrinterIcon, RegistrationMark, StampedPage } from './TicketParts'

const count = (value: number, one: string, many: string) => `${value} ${value === 1 ? one : many}`
const pad = (value: number) => String(value).padStart(2, '0')
const fileName = (item: ReceivedPdf) => item.file.name.replace(`${item.customer} `, '')

const details = (item: ReceivedPdf) => [
  count(item.sheets, 'sheet', 'sheets'),
  count(item.copies, 'copy', 'copies'),
  ...(item.gray === undefined ? [] : [item.gray ? 'B&W' : 'Colour']),
  ...(item.duplex ? ['Both sides'] : []),
]

function Links({ item }: { item: ReceivedPdf }) {
  const url = jobUrl(item)
  return (
    <span class="job-links">
      <a href={url} target="_blank" rel="noopener">Open</a>
      <a href={url} download={item.file.name}>Download</a>
      <button type="button" class="muted-btn" aria-label={`Remove ${item.file.name}`}
        onClick={() => actor.send({ type: 'REMOVE_RECEIVED', id: item.id })}>Remove</button>
    </span>
  )
}

export default function PrintDesk({ received, shop, toPrinter }: { received: ReceivedPdf[]; shop: string; toPrinter: boolean }) {
  const [printing, setPrinting] = useState<string[]>([])
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 20_000)
    return () => clearInterval(timer)
  }, [])

  async function print(item: ReceivedPdf) {
    setPrinting(ids => [...ids, item.id])
    await printJob(item, toPrinter)
    setPrinting(ids => ids.filter(id => id !== item.id))
  }

  const waiting = received.filter(item => !item.printed)
  const next = waiting[0]
  const rows = [...waiting.slice(1), ...received.filter(item => item.printed)]
  const isBusy = (item: ReceivedPdf) => printing.includes(item.id)

  return (
    <div class="queue" aria-live="polite">
      <section class="ticket" aria-label="Next job">
        {next ? (
          <>
            <div class="ticket-top">
              <p class="ticket-label live">{isBusy(next) ? 'Now printing' : 'Next to print'}<RegistrationMark /></p>
              <p class="token">{next.customer}</p>
              <p class="job-name">{fileName(next)}</p>
              <p class="chips">{details(next).map(text => <span key={text}>{text}</span>)}</p>
              {next.note && <p class="hint">{next.note}</p>}
            </div>
            <div class="ticket-stub">
              <p class="stub-note"><StampedPage /><span><b>{shop}/{next.customer}</b> is printed <span class="nowrap">top-left</span> on each page.</span></p>
              <button type="button" class="big-button" disabled={isBusy(next)} onClick={() => print(next)}>
                <PrinterIcon />{isBusy(next) ? 'Printing…' : 'Print now'}
              </button>
              <Links item={next} />
            </div>
          </>
        ) : (
          <div class="ticket-top">
            <p class="ticket-label">Next to print<RegistrationMark /></p>
            <p class="token blank" aria-hidden="true">----</p>
            <p>All printed. The next file shows up here.</p>
          </div>
        )}
      </section>

      <section class="up-next">
        <div class="card-head">
          <h2 class="step-label">Up next</h2>
          {received.some(item => item.printed) && (
            <button type="button" class="muted-btn"
              onClick={() => received.forEach(item => { if (item.printed) actor.send({ type: 'REMOVE_RECEIVED', id: item.id }) })}>
              Clear printed
            </button>
          )}
        </div>
        {rows.length ? (
          <table class="jobs">
            <thead>
              <tr><th scope="col">Token</th><th scope="col">File</th><th scope="col">Settings</th><th scope="col">Waiting</th><th scope="col"><span class="visually-hidden">Print</span></th></tr>
            </thead>
            <tbody>
              {rows.map(item => (
                <tr key={item.id} class={item.printed ? 'printed' : ''}>
                  <th scope="row">{item.customer}</th>
                  <td class="job-file"><span>{fileName(item)}</span>{item.note && <small>{item.note}</small>}<Links item={item} /></td>
                  <td class="job-details">{details(item).join(' · ')}</td>
                  <td class="job-details">{item.printed ? <span class="stamp">Printed</span> : `${pad(Math.max(0, Math.floor((now - item.receivedAt) / 60_000)))} min`}</td>
                  <td><button type="button" class="secondary" disabled={isBusy(item)} aria-label={`Print ${item.file.name}${item.printed ? ' again' : ''}`} onClick={() => print(item)}>
                    {isBusy(item) ? 'Printing…' : item.printed ? 'Again' : 'Print'}
                  </button></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : <p class="card empty-row">Nothing else is waiting.</p>}
        <p class="hint">{toPrinter ? 'Printed files are also saved in the receiver’s folder.' : 'Files stay in this tab only, and are gone when you remove them or close it.'}</p>
      </section>
    </div>
  )
}
