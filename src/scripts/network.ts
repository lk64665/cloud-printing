/**
 * Two fixes on top of Trystero:
 * - QuickPeerConnection stops waiting for slow address lookups. Trystero drops an
 *   offer after 4.8 s, but can wait 5 s for lookups on each side, so on mobile
 *   data its attempts often expired just before they would have worked.
 * - The file channel sends files over their own data channel with larger messages
 *   and a deeper queue, and reports progress a few times a second, not per chunk.
 */

const ICE_EVENT = 'icegatheringstatechange'
const ICE_MAX_WAIT = 1500
const ICE_SETTLE = 400 // After the first public address, allow time for the other IP version.

export const iceServers = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
]

const open = new Set<RTCPeerConnection>()

/** Trystero keeps spare connections after leaving a room. Close them before joining again. */
export function closeAllConnections() {
  for (const connection of open) connection.close()
  open.clear()
}

const NativePeerConnection = globalThis.RTCPeerConnection as typeof RTCPeerConnection | undefined

export const QuickPeerConnection = NativePeerConnection && class extends NativePeerConnection {
  #enough = false
  #started = false

  constructor(config?: RTCConfiguration) {
    super(config)
    open.add(this)
    this.addEventListener('icecandidate', event => {
      if (event.candidate?.type === 'srflx') setTimeout(() => this.#finish(), ICE_SETTLE)
    })
  }

  #finish() {
    if (this.#enough || this.signalingState === 'closed') return
    this.#enough = true
    this.dispatchEvent(new Event(ICE_EVENT))
  }

  override close() {
    open.delete(this)
    super.close()
  }

  override async setLocalDescription(description?: RTCLocalSessionDescriptionInit) {
    await super.setLocalDescription(description)
    if (!this.#started) {
      this.#started = true
      setTimeout(() => this.#finish(), ICE_MAX_WAIT)
    }
  }

  override get iceGatheringState(): RTCIceGatheringState {
    return this.#enough ? 'complete' : super.iceGatheringState
  }
}

const CHANNEL_ID = 100
const CHUNK = 64 * 1024
const QUEUE_HIGH = 2 * 1024 * 1024
const QUEUE_LOW = 512 * 1024
const PROGRESS_MS = 150

export function openFileChannel(connection: RTCPeerConnection) {
  // Both sides open the same id, so no extra negotiation is needed.
  const channel = connection.createDataChannel('files', { negotiated: true, id: CHANNEL_ID })
  channel.binaryType = 'arraybuffer'
  channel.bufferedAmountLowThreshold = QUEUE_LOW
  return channel
}

export function receiveFiles(channel: RTCDataChannel, maxSize: number, onFile: (data: ArrayBuffer, metadata: unknown) => void) {
  let incoming: { bytes: Uint8Array<ArrayBuffer>; received: number; metadata: unknown } | undefined

  channel.addEventListener('message', ({ data }) => {
    if (typeof data === 'string') {
      incoming = undefined // A new header, or a cancel, replaces an unfinished file.
      try {
        const header = JSON.parse(data)
        if (Number.isInteger(header.size) && header.size > 0 && header.size <= maxSize) {
          incoming = { bytes: new Uint8Array(header.size), received: 0, metadata: header.metadata }
        }
      } catch {
        // Not a header we understand.
      }
      return
    }
    if (!incoming) return
    const chunk = new Uint8Array(data)
    if (incoming.received + chunk.byteLength > incoming.bytes.byteLength) {
      incoming = undefined
      return
    }
    incoming.bytes.set(chunk, incoming.received)
    incoming.received += chunk.byteLength
    if (incoming.received === incoming.bytes.byteLength) {
      const { bytes, metadata } = incoming
      incoming = undefined
      onFile(bytes.buffer, metadata)
    }
  })
}

const drainedOrClosed = (channel: RTCDataChannel, ms: number) => new Promise<void>(resolve => {
  const done = () => {
    clearTimeout(timer)
    channel.removeEventListener('bufferedamountlow', done)
    channel.removeEventListener('close', done)
    resolve()
  }
  const timer = setTimeout(done, ms)
  channel.addEventListener('bufferedamountlow', done)
  channel.addEventListener('close', done)
})

export async function sendFileOver(
  channel: RTCDataChannel, data: ArrayBuffer, metadata: unknown, maxMessage: number,
  signal: AbortSignal, onProgress: (fraction: number) => void,
) {
  const size = data.byteLength
  const chunk = Math.min(CHUNK, maxMessage || CHUNK)
  let queued = 0
  let reported = 0
  const report = () => {
    if (Date.now() - reported < PROGRESS_MS) return
    reported = Date.now()
    // Count what has left the queue, so 100% means sent rather than waiting.
    onProgress(Math.min(0.99, Math.max(0, queued - channel.bufferedAmount) / size))
  }
  const check = () => {
    if (channel.readyState !== 'open') throw new Error('The connection closed.')
    if (signal.aborted) {
      channel.send('{"cancelled":true}')
      throw new Error('Cancelled.')
    }
  }

  check()
  channel.send(JSON.stringify({ size, metadata }))
  while (queued < size) {
    check()
    while (queued < size && channel.bufferedAmount < QUEUE_HIGH) {
      const end = Math.min(size, queued + chunk)
      channel.send(new Uint8Array(data, queued, end - queued))
      queued = end
    }
    report()
    if (queued < size) await drainedOrClosed(channel, PROGRESS_MS)
  }
  while (channel.bufferedAmount > 0) {
    check()
    report()
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  onProgress(1)
}

/** Says how the two devices are connected, or '' when the browser doesn't tell. */
export async function describeRoute(connection: RTCPeerConnection) {
  try {
    const stats = await connection.getStats()
    let pairId = ''
    stats.forEach(item => { if (item.type === 'transport' && item.selectedCandidatePairId) pairId = item.selectedCandidatePairId })
    const pair = stats.get(pairId)
    if (!pair) return ''
    const types = [stats.get(pair.localCandidateId)?.candidateType, stats.get(pair.remoteCandidateId)?.candidateType]
    if (types.includes('srflx')) return 'over the internet'
    return types.every(type => type === 'host') ? 'over your local network' : ''
  } catch {
    return ''
  }
}
