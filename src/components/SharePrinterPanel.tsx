import { useEffect, useState } from 'preact/hooks'
import { useSelector } from '@xstate/react'
import { actor, receiverConfig } from '../scripts/actor'
import QRCode from 'react-qr-code'
import ReceivedFile from './ReceivedFile'
import './SharePrinterPanel.css'

interface Printer { name: string; available: boolean }

export default function SharePrinterPanel() {
  const roomId = useSelector(actor, (s) => s.context.printerRoomId)
  const isConnected = useSelector(actor, (s) => s.hasTag('printer-connected'))
  const peerCount = useSelector(actor, (s) => s.context.peers.size)
  const activeTab = useSelector(actor, (s) => s.context.activeTab)

  const isSending = useSelector(actor, (s) => s.matches('printing'))
  const received = useSelector(actor, (s) => s.context.received)
  const [senderUrl, setSenderUrl] = useState(window.location.href)
  const [hasReceiver, setHasReceiver] = useState(false)
  const [printers, setPrinters] = useState<Printer[]>([])
  const [selectedPrinter, setSelectedPrinter] = useState('')
  const [loadingPrinters, setLoadingPrinters] = useState(false)
  const [printerError, setPrinterError] = useState('')

  async function refreshPrinters() {
    setLoadingPrinters(true)
    setPrinterError('')
    try {
      const response = await fetch('./api/printers', { cache: 'no-store' })
      if (!response.ok) throw new Error()
      const result = await response.json()
      setPrinters(result.printers)
      setSelectedPrinter(result.selectedPrinter)
    } catch {
      setPrinterError('Could not load Windows printers. Try refreshing the list.')
    } finally {
      setLoadingPrinters(false)
    }
  }

  async function changePrinter(name: string) {
    setLoadingPrinters(true)
    setPrinterError('')
    try {
      const response = await fetch('./api/printers?' + new URLSearchParams({ name }), { method: 'POST' })
      const result = await response.json()
      if (!response.ok) throw new Error(result.message)
      setSelectedPrinter(result.selectedPrinter)
    } catch (error) {
      setPrinterError(error instanceof Error ? error.message : 'Could not select that printer.')
    } finally {
      setLoadingPrinters(false)
    }
  }

  useEffect(() => {
    void receiverConfig.then(config => {
      if (!config) return
      if (config.senderUrl) setSenderUrl(config.senderUrl)
      setHasReceiver(true)
      void refreshPrinters()
    })
  }, [])

  const roomUrl = new URL(senderUrl)
  roomUrl.hash = roomId

  const peerText = isConnected
    ? peerCount === 1
      ? '1 phone connected'
      : `${peerCount} devices connected`
    : 'Waiting for a phone'

  return (
    <div id="tab-room" class={`tab-panel${activeTab === 'room' ? ' active' : ''}`}>
      <div class="sheet-column">
        <div class="sheet pairing">
          {isSending ? (
            <p>This device is sending. Disconnect under Send files to receive here.</p>
          ) : (
            <>
              <QRCode id="room-qr" value={roomUrl.href} size={320} fgColor="#0a0a0a" bgColor="#ffffff" />
              <div>
                <p class="room-id-display">{roomId}</p>
                <p>{roomUrl.host}</p>
              </div>
            </>
          )}
        </div>
      </div>
      <div class="controls">
        <h2 class="visually-hidden">Receive files</h2>
        <p>Point your phone’s camera at the page. Or open the address on your phone and type the four characters.</p>
        <div class="connect-status">
          <p class={`status${isConnected ? ' connected' : ''}`} role="status">{peerText}</p>
          {!isSending && (
            <button type="button" class="muted-btn" title="Disconnects any phone using the old code"
              onClick={() => actor.send({ type: 'NEW_CODE' })}>
              New code
            </button>
          )}
        </div>
        {hasReceiver && !isSending && (
          <div class="printer-picker">
            <label for="output-printer">Printer</label>
            <select id="output-printer" value={selectedPrinter} disabled={loadingPrinters}
              onChange={event => {
                const name = event.currentTarget.value
                event.currentTarget.value = selectedPrinter
                void changePrinter(name)
              }}>
              <option value="">Save PDF only</option>
              {selectedPrinter && !printers.some(printer => printer.name === selectedPrinter) && (
                <option value={selectedPrinter} disabled>{selectedPrinter} (unavailable)</option>
              )}
              {printers.map(printer => (
                <option key={printer.name} disabled={!printer.available} value={printer.name}>
                  {printer.name}{printer.available ? '' : ' (unavailable)'}
                </option>
              ))}
            </select>
            <button type="button" class="secondary" disabled={loadingPrinters} onClick={refreshPrinters}>
              Refresh printers
            </button>
            {printerError && <p role="alert">{printerError}</p>}
          </div>
        )}
        {received.length > 0 && (
          <div class="received" aria-live="polite">
            <h3>Received files</h3>
            <ul>{received.map(item => <ReceivedFile key={item.id} item={item} />)}</ul>
            <p class="hint">This list clears when you close or reload the tab.</p>
          </div>
        )}
      </div>
    </div>
  )
}
