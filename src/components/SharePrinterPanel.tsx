import { useEffect, useRef, useState } from 'preact/hooks'
import { useSelector } from '@xstate/react'
import { actor, autoPrint, receiverConfig } from '../scripts/actor'
import { shopCode } from '../scripts/codes'
import { exportShop, importShop, renameShop } from '../scripts/identity'
import QRCode from 'react-qr-code'
import ReceivedFile from './ReceivedFile'
import './SharePrinterPanel.css'

interface Printer { name: string; available: boolean }

export default function SharePrinterPanel() {
  const shop = useSelector(actor, (s) => s.context.shop)
  const link = useSelector(actor, (s) => s.context.link)
  const isConnected = useSelector(actor, (s) => s.hasTag('printer-connected'))
  const peerCount = useSelector(actor, (s) => s.context.peers.size)
  const activeTab = useSelector(actor, (s) => s.context.activeTab)

  const isSending = useSelector(actor, (s) => s.matches('printing'))
  const received = useSelector(actor, (s) => s.context.received)
  const [senderUrl, setSenderUrl] = useState(window.location.origin + window.location.pathname)
  const [hasReceiver, setHasReceiver] = useState(false)
  const [printers, setPrinters] = useState<Printer[]>([])
  const [selectedPrinter, setSelectedPrinter] = useState('')
  const [loadingPrinters, setLoadingPrinters] = useState(false)
  const [printerError, setPrinterError] = useState('')
  const [auto, setAuto] = useState(autoPrint.get)
  const [name, setName] = useState('')
  const backupInput = useRef<HTMLInputElement>(null)
  const [backupError, setBackupError] = useState('')

  useEffect(() => setName(shop?.name ?? ''), [shop])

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

  function saveBackup() {
    const url = URL.createObjectURL(new Blob([exportShop()], { type: 'application/json' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `cloud-printing-shop-${shop ? shopCode(shop.id) : 'backup'}.json`
    anchor.click()
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  async function restoreBackup(file: File | undefined) {
    if (!file) return
    setBackupError('')
    try {
      await importShop(await file.text())
      location.reload()
    } catch (error) {
      setBackupError(error instanceof Error ? error.message : 'Could not restore this backup.')
    }
  }

  const shopUrl = new URL(senderUrl)
  shopUrl.hash = shop?.id ?? ''
  const code = shop ? shopCode(shop.id).toUpperCase() : ''

  const waiting = received.filter(item => !item.printed).length

  const status = link === 'offline' ? 'No internet. Your code stays the same and reconnects by itself.'
    : link === 'other-tab' ? 'This shop is open in another tab. Close that one to receive files here.'
    : link === 'connecting' && !isConnected ? 'Connecting…'
    : isConnected ? peerCount === 1 ? '1 customer connected' : `${peerCount} customers connected`
    : 'Ready for customers'

  return (
    <div id="tab-room" class={`tab-panel${activeTab === 'room' ? ' active' : ''}`}>
      <div class="sheet-column">
        <div class="sheet pairing">
          {isSending ? (
            <p>This device is sending to a shop. Disconnect under Send files to receive here.</p>
          ) : !shop ? (
            <p>Getting your code…</p>
          ) : (
            <>
              <p class="poster-name">{name || 'Scan to print'}</p>
              <QRCode id="room-qr" value={shopUrl.href} size={320} fgColor="#0a0a0a" bgColor="#ffffff" />
              <div>
                <p class="room-id-display">{code}</p>
                <p>{shopUrl.host}</p>
              </div>
              <p class="poster-only">Scan with your phone’s camera, choose your files and send. No app and no login.</p>
            </>
          )}
        </div>
      </div>
      <div class="controls">
        <h2 class="visually-hidden">Receive files</h2>
        <p>This is your shop’s permanent code. Print it once and put it on the counter.</p>
        <p class={`status${link === 'online' || isConnected ? ' connected' : ''}`} role="status">{isSending ? 'Not receiving while this device sends.' : status}</p>
        {shop && !shop.saved && (
          <p role="alert">This browser isn’t saving data, so your code will change when you close the page. Use a normal window, not a private one.</p>
        )}
        {received.length > 0 && (
          <div class="received" aria-live="polite">
            <div class="received-head">
              <h3>{waiting ? `${waiting} to print` : 'All printed'}</h3>
              {received.some(item => item.printed) && (
                <button type="button" class="muted-btn"
                  onClick={() => received.forEach(item => { if (item.printed) actor.send({ type: 'REMOVE_RECEIVED', id: item.id }) })}>
                  Clear printed
                </button>
              )}
            </div>
            <ul>{received.map(item => <ReceivedFile key={item.id} item={item} toPrinter={hasReceiver && selectedPrinter !== ''} />)}</ul>
            <p class="hint">{hasReceiver && selectedPrinter ? 'Printed files are also saved in the receiver’s folder.' : 'Files stay in this tab only, and are gone when you remove them or close it.'}</p>
          </div>
        )}
        {hasReceiver && !isSending && (
          <div class="printer-picker">
            <label for="output-printer">Printer</label>
            <select id="output-printer" value={selectedPrinter} disabled={loadingPrinters}
              onChange={event => {
                const name = event.currentTarget.value
                event.currentTarget.value = selectedPrinter
                void changePrinter(name)
              }}>
              <option value="">Ask with the print dialog</option>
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
            {selectedPrinter && (
              <label class="check">
                <input type="checkbox" checked={auto}
                  onChange={event => { autoPrint.set(event.currentTarget.checked); setAuto(event.currentTarget.checked) }} />
                Print every file as it arrives, without asking me
              </label>
            )}
          </div>
        )}
        <div class="shop-settings">
          <label for="shop-name">Shop name</label>
          <input id="shop-name" type="text" maxLength={40} placeholder="Shown to customers and on the poster" value={name}
            onInput={event => { setName(event.currentTarget.value); renameShop(event.currentTarget.value) }} />
          <button type="button" disabled={!shop} onClick={() => window.print()}>Print poster</button>
          <details>
            <summary>Back up your code</summary>
            <p>Your code lives in this browser. Clearing its data or changing laptops would give you a new one, and the poster would stop working. Keep a backup file somewhere safe and private: anyone who has it can receive your customers’ files.</p>
            <div class="received-actions">
              <button type="button" class="secondary" disabled={!shop} onClick={saveBackup}>Save backup</button>
              <button type="button" class="secondary" onClick={() => backupInput.current?.click()}>Restore backup</button>
            </div>
            <input ref={backupInput} type="file" accept=".json,application/json" hidden
              onChange={event => { void restoreBackup(event.currentTarget.files?.[0]); event.currentTarget.value = '' }} />
            {backupError && <p role="alert">{backupError}</p>}
          </details>
        </div>
      </div>
    </div>
  )
}
