import { actor, printThroughReceiver } from './actor'
import type { ReceivedPdf } from './machine'

/*
  A job moves from the ticket to the list as soon as it's printed. Its PDF frame lives
  outside both, because removing a frame while the print dialog opens cancels the print.
*/
const open = new Map<string, { url: string; frame?: HTMLIFrameElement }>()

export function jobUrl(item: ReceivedPdf): string {
  let job = open.get(item.id)
  if (!job) open.set(item.id, job = { url: URL.createObjectURL(item.file) })
  return job.url
}

actor.subscribe(({ context }) => {
  for (const [id, { url, frame }] of open) {
    if (context.received.some(item => item.id === id)) continue
    frame?.remove()
    URL.revokeObjectURL(url)
    open.delete(id)
  }
})

const update = (id: string, changes: { printed?: boolean; note?: string }) =>
  actor.send({ type: 'UPDATE_RECEIVED', id, changes })

function openDialog(item: ReceivedPdf): Promise<void> {
  const url = jobUrl(item)
  const job = open.get(item.id)!
  const show = () => {
    try {
      job.frame!.contentWindow!.focus()
      job.frame!.contentWindow!.print()
    } catch {
      // Some browsers show PDFs in a protected viewer that can't be printed from here.
      window.open(url, '_blank', 'noopener')
    }
    update(item.id, { printed: true })
  }
  if (job.frame) {
    job.frame.onload = null // A late load must not open a second dialog.
    show()
    return Promise.resolve()
  }
  return new Promise(resolve => {
    const frame = job.frame = document.createElement('iframe')
    frame.className = 'visually-hidden'
    frame.title = `Print ${item.file.name}`
    frame.onload = () => {
      frame.onload = null
      show()
      resolve()
    }
    frame.src = url
    document.body.append(frame)
    // A browser that never reports the PDF as loaded must not leave the button stuck. Pressing it again prints.
    setTimeout(resolve, 5000)
  })
}

export async function printJob(item: ReceivedPdf, toPrinter: boolean): Promise<void> {
  if (!toPrinter) return openDialog(item)
  try {
    const note = await printThroughReceiver(item)
    update(item.id, { note, printed: note.includes('sent to the printer') })
  } catch {
    update(item.id, { note: 'Printing failed. Check the receiver window, then try again.' })
  }
}
