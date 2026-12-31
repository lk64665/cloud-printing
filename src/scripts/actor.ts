import { createActor, fromCallback } from 'xstate'
import { getRelaySockets, joinRoom } from 'trystero/nostr'
import type { JsonValue } from 'trystero'
import { isCustomerCode, readShopAddress, shopCode } from './codes'
import { checkShop, cleanName, codeForCustomer, customerIdFor, loadShop, proveShop } from './identity'
import type { ShopProof } from './identity'
import { printerPartyMachine } from './machine'
import type { FileMetadata, AppEvent, ReceivedPdf, RoomActorInput, FileTransferActorInput } from './machine'
import { closeAllConnections, describeRoute, iceServers, openFileChannel, QuickPeerConnection, receiveFiles, sendFileOver } from './network'

const MAX_FILE = 25 * 1024 * 1024
const MAX_WAITING = 60
const MAX_WAITING_BYTES = 400 * 1024 * 1024
const AUTO_PRINT_KEY = 'cloud-printing-auto-print'

let fileChannel: { peerId: string; channel: RTCDataChannel; maxMessage: number; connection: RTCPeerConnection } | undefined
export const receiverConfig: Promise<{ senderUrl: string } | null> =
  ['127.0.0.1', 'localhost'].includes(location.hostname)
    ? fetch('./api/receiver')
      .then(async response => {
        if (!response.ok) return null
        const config = await response.json()
        return typeof config.senderUrl === 'string' ? config : null
      })
      .catch(() => null)
    : Promise.resolve(null)

let onReceipt: ((peerId: string, jobId: string, message: string) => void) | undefined

export const autoPrint = {
  get: () => {
    try {
      return localStorage.getItem(AUTO_PRINT_KEY) === 'yes'
    } catch {
      return false
    }
  },
  set: (on: boolean) => {
    try {
      localStorage.setItem(AUTO_PRINT_KEY, on ? 'yes' : 'no')
    } catch {
      // Without storage the choice can't be kept, so jobs keep waiting for a click.
    }
  },
}

const within = (value: unknown, max: number) =>
  Number.isInteger(value) && Number(value) >= 1 && Number(value) <= max ? Number(value) : 1

function receivedPdf(data: ArrayBuffer, metadata: FileMetadata, customer: string): ReceivedPdf {
  const stem = metadata.name.replace(/\.pdf$/i, '').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').trim().slice(0, 120)
  return {
    id: crypto.randomUUID(),
    file: new File([data], `${customer} ${stem || 'document'}.pdf`, { type: 'application/pdf' }),
    customer,
    paper: metadata.paper,
    sheets: within(metadata.sheets, 10_000),
    copies: within(metadata.copies, 20),
    time: new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
    receivedAt: Date.now(),
    ...(typeof metadata.gray === 'boolean' && { gray: metadata.gray }),
    ...(typeof metadata.duplex === 'boolean' && { duplex: metadata.duplex }),
    note: '',
    printed: false,
  }
}

/** Saves and prints through the Windows receiver. */
export async function printThroughReceiver(item: ReceivedPdf) {
  const params = new URLSearchParams({ name: item.file.name, copies: String(item.copies) })
  if (item.paper) params.set('paper', item.paper)
  const response = await fetch(`./api/print?${params}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/pdf' },
    body: item.file,
    signal: AbortSignal.timeout(75_000),
  })
  const result = await response.json()
  if (typeof result.message !== 'string') throw new Error('Invalid response from the laptop receiver.')
  return result.message as string
}

/** Only one tab may answer for a shop. The next tab takes over when it closes. */
function onlyTab(signal: AbortSignal, onWait: () => void, run: () => void) {
  if (!navigator.locks) return run()
  const hold = () => new Promise<void>(resolve => {
    if (signal.aborted) return resolve()
    signal.addEventListener('abort', () => resolve())
    run()
  })
  void navigator.locks.request('cloud-printing-shop', { ifAvailable: true }, lock => lock ? hold() : 'busy').then(result => {
    if (result !== 'busy' || signal.aborted) return
    onWait()
    return navigator.locks.request('cloud-printing-shop', { signal }, hold)
  }).catch(() => {})
}

const roomActorImpl = fromCallback<AppEvent, RoomActorInput>(({ input, sendBack }) => {
  const stopped = new AbortController()
  let leave: (() => Promise<void>) | undefined
  let restarting = false
  let busy = 0 // Files arriving or being saved right now.

  function join() {
    const room = joinRoom({
      appId: 'cloud-printing-shops',
      relayRedundancy: 10,
      rtcConfig: { iceServers },
      ...(QuickPeerConnection && { rtcPolyfill: QuickPeerConnection }),
    }, shopCode(input.address))
    leave = () => {
      // Trystero stays silent about peers when we are the one leaving.
      for (const peerId of Object.keys(room.getPeers())) sendBack({ type: 'PEER_LEFT', peerId })
      return room.leave() as unknown as Promise<void>
    }

    const [sendProof, getProof] = room.makeAction<JsonValue>('shop')
    const [askForProof, getProofRequest] = room.makeAction<string>('shop-req')
    const [sendCustomer, getCustomer] = room.makeAction<string>('customer')
    const [sendWelcome, getWelcome] = room.makeAction<string>('welcome')
    const [postReceipt, getReceipt] = room.makeAction<{ jobId: string; message: string }>('receipt')

    room.onPeerLeave(peerId => {
      if (fileChannel?.peerId === peerId) fileChannel = undefined
      sendBack({ type: 'PEER_LEFT', peerId })
    })

    if (input.receiving) {
      const customers = new Map<string, string>()

      const acceptFile = async (data: ArrayBuffer, peerId: string, rawMetadata: unknown) => {
        const metadata = rawMetadata as FileMetadata | undefined
        const customer = customers.get(peerId)
        if (!customer || !metadata || typeof metadata.jobId !== 'string' || typeof metadata.name !== 'string') return
        const waiting = actor.getSnapshot().context.received
        let message: string
        if (data.byteLength > MAX_FILE || new TextDecoder().decode(data.slice(0, 5)) !== '%PDF-') {
          message = 'The shop’s laptop rejected the file. Send a PDF up to 25 MB.'
        } else if (waiting.length >= MAX_WAITING ||
          waiting.reduce((total, item) => total + item.file.size, data.byteLength) > MAX_WAITING_BYTES) {
          message = 'The shop’s list is full. Ask them to clear finished jobs, then send again.'
        } else {
          const item = receivedPdf(data, metadata, customer)
          message = 'The shop has your file.'
          if (await receiverConfig && autoPrint.get()) {
            busy++
            try {
              item.note = await printThroughReceiver(item)
              item.printed = item.note.includes('sent to the printer')
              if (item.printed) message = 'The shop has your file and sent it to the printer.'
            } catch (error) {
              console.error('Automatic printing:', error)
              item.note = 'Automatic printing failed.'
            }
            busy--
          }
          sendBack({ type: 'PDF_RECEIVED', item })
        }
        void postReceipt({ jobId: metadata.jobId, message }, peerId).catch(console.error)
      }

      const offerProof = async (peerId: string) => {
        const connection = room.getPeers()[peerId]
        if (connection) await sendProof(await proveShop(connection) as unknown as JsonValue, peerId)
      }
      room.onPeerJoin(peerId => {
        receiveFiles(openFileChannel(room.getPeers()[peerId]), MAX_FILE, (data, metadata) => void acceptFile(data, peerId, metadata))
        void offerProof(peerId).catch(console.error)
      })
      getProofRequest((_, peerId) => void offerProof(peerId).catch(console.error))
      getCustomer((id, peerId) => {
        if (typeof id !== 'string' || !/^[0-9a-f]{20}$/.test(id)) return
        const code = customers.get(peerId) ?? codeForCustomer(id)
        customers.set(peerId, code)
        sendBack({ type: 'PEER_JOINED', peerId })
        void sendWelcome(code, peerId).catch(console.error)
      })
    } else {
      // Phones in a shop can see each other here, so talk only to the peer that proves it's the shop.
      let shop: { peerId: string; id: string; name: string } | undefined
      room.onPeerJoin(peerId => void askForProof('', peerId).catch(console.error))
      getProof(async (proof, peerId) => {
        const connection = room.getPeers()[peerId]
        if (!connection || shop && room.getPeers()[shop.peerId]) return
        const details = proof as unknown as ShopProof
        if (!await checkShop(connection, input.address, details)) return
        shop = { peerId, id: details.id, name: cleanName(details.name) }
        fileChannel = { peerId, channel: openFileChannel(connection), maxMessage: connection.sctp?.maxMessageSize ?? 0, connection }
        await sendCustomer(await customerIdFor(details.id), peerId)
      })
      getWelcome((customer, peerId) => {
        if (peerId !== shop?.peerId || !isCustomerCode(customer)) return
        sendBack({ type: 'WELCOMED', peerId, shop: { id: shop.id, name: shop.name }, customer })
      })
      getReceipt(({ jobId, message }, peerId) => {
        if (peerId === shop?.peerId) onReceipt?.(peerId, jobId, message)
      })
    }
  }

  // Trystero reopens relay sockets after a network drop but doesn't listen for the
  // room again, so the code would look fine and never answer. Join again instead.
  let sockets: Record<string, WebSocket> = {}
  const live = () => Object.entries(getRelaySockets() as Record<string, WebSocket>)
    .filter(([url, socket]) => (sockets[url] ??= socket) === socket && socket.readyState === WebSocket.OPEN).length

  async function restart() {
    restarting = true
    const old = Object.values(getRelaySockets() as Record<string, WebSocket>)
    await leave?.()
    for (const socket of old) {
      socket.onclose = null
      socket.close()
    }
    closeAllConnections()
    sockets = {}
    if (!stopped.signal.aborted) join()
    restarting = false
  }

  let deafSince = 0
  function check() {
    if (restarting || !leave) return
    const listening = live() > 0
    sendBack({ type: 'LINK', link: listening ? 'online' : navigator.onLine === false ? 'offline' : 'connecting' })
    if (listening) deafSince = 0
    else deafSince ||= Date.now()
    const reopened = Object.entries(getRelaySockets() as Record<string, WebSocket>)
      .some(([url, socket]) => sockets[url] !== socket && socket.readyState === WebSocket.OPEN)
    // A phone that already has its shop doesn't need the relays.
    if (!input.receiving && fileChannel?.channel.readyState === 'open') return
    const transferring = busy > 0 || actor.getSnapshot().hasTag('sending')
    if (!listening && !transferring && navigator.onLine !== false && (reopened || Date.now() - deafSince > 15_000)) {
      deafSince = 0
      void restart()
    }
  }

  function begin() {
    join()
    const timer = setInterval(check, 1000)
    const wake = () => setTimeout(check, 300)
    window.addEventListener('online', wake)
    window.addEventListener('offline', wake)
    document.addEventListener('visibilitychange', wake)
    stopped.signal.addEventListener('abort', () => {
      clearInterval(timer)
      window.removeEventListener('online', wake)
      window.removeEventListener('offline', wake)
      document.removeEventListener('visibilitychange', wake)
      if (!restarting) void leave?.()
    })
  }

  if (input.receiving) onlyTab(stopped.signal, () => sendBack({ type: 'LINK', link: 'other-tab' }), begin)
  else begin()

  return () => {
    stopped.abort()
    if (!input.receiving) fileChannel = undefined
  }
})

const fileTransferActorImpl = fromCallback<AppEvent, FileTransferActorInput>(({ input, sendBack }) => {
  const link = fileChannel?.peerId === input.peerId ? fileChannel : undefined
  const jobId = crypto.randomUUID()
  let active = true
  const started = Date.now()
  const cancel = new AbortController()
  let timeout: ReturnType<typeof setTimeout> | undefined

  function finish(message: string) {
    if (active) sendBack({ type: 'SEND_DONE', message })
  }

  onReceipt = (peerId, receivedJobId, message) => {
    if (peerId !== input.peerId || receivedJobId !== jobId) return
    const seconds = Math.max(1, Math.round((Date.now() - started) / 1000))
    const size = Math.max(0.1, input.file.size / 1e6).toFixed(1)
    void (link ? describeRoute(link.connection) : Promise.resolve('')).then(text => finish(`${message} Sent ${size} MB in ${seconds} s${text && ` ${text}`}.`))
  }
  const metadata: FileMetadata = {
    jobId,
    name: input.file.name,
    type: input.file.type,
    size: input.file.size,
    paper: input.paper,
    copies: input.copies,
    sheets: input.sheets,
    gray: input.gray,
    duplex: input.duplex,
  }

  if (link) {
    timeout = setTimeout(() => finish('No confirmation from the shop. Ask the shop whether your file arrived before sending again.'), 120_000)
    void input.file.arrayBuffer().then(async buffer => {
      if (!active) return
      const onProgress = (percent: number) => {
        if (active) sendBack({ type: 'SEND_PROGRESS', percent })
      }
      await sendFileOver(link.channel, buffer, metadata, link.maxMessage, cancel.signal, onProgress)
    }).catch(() => finish('The transfer failed. Try sending again.'))
  } else {
    finish('The shop disconnected. Wait until it’s connected again, then send.')
  }

  return () => {
    active = false
    cancel.abort()
    clearTimeout(timeout)
    onReceipt = undefined
  }
})

const linked = readShopAddress(location.href)
if (linked) history.replaceState(null, '', location.pathname + location.search)

export const actor = createActor(
  printerPartyMachine.provide({
    actors: {
      printerRoomActor: roomActorImpl,
      printingRoomActor: roomActorImpl,
      fileTransferActor: fileTransferActorImpl,
    },
  }),
  { input: { address: linked ?? '' } },
)

actor.start()
if (!linked && !window.matchMedia('(max-width: 760px)').matches) actor.send({ type: 'SWITCH_TAB', tab: 'room' })
void loadShop().then(shop => actor.send({ type: 'SHOP_READY', shop }))

// A second scan can reuse this tab, which changes only the part after #.
window.addEventListener('hashchange', () => {
  const address = readShopAddress(location.href)
  if (!address) return
  history.replaceState(null, '', location.pathname + location.search)
  actor.send({ type: 'SWITCH_TAB', tab: 'print' })
  actor.send({ type: 'JOIN_ROOM', address })
})

window.addEventListener('beforeunload', event => {
  if (actor.getSnapshot().context.received.some(item => !item.printed)) event.preventDefault()
})
