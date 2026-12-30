import type { ComponentType } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { useSelector } from '@xstate/react'
import { actor } from '../scripts/actor'
import { readShopAddress, SHOP_CODE_LENGTH } from '../scripts/codes'

type QrScannerType = ComponentType<{ onRead: (text: string) => void; onFail: () => void }>
const loadScanner = () => import('./QrScanner').then(module => module.default as QrScannerType)

export default function JoinMethods() {
  const isScanning = useSelector(actor, (s) => s.hasTag('scanning'))
  const isEnteringCode = useSelector(actor, (s) => s.hasTag('entering-code'))
  const [typed, setTyped] = useState('')
  const [problem, setProblem] = useState('')
  const [QrScanner, setQrScanner] = useState<QrScannerType | null>(null)

  useEffect(() => setProblem(''), [isScanning, isEnteringCode])

  useEffect(() => {
    if (!isScanning || QrScanner) return
    loadScanner().then(scanner => setQrScanner(() => scanner))
      .catch(() => setProblem('The scanner could not load. Type the code instead.'))
  }, [isScanning])

  function joinTyped() {
    const address = readShopAddress(typed)
    if (!address) {
      setProblem(`Type the ${SHOP_CODE_LENGTH} letters and numbers under the shop’s QR code.`)
      return
    }
    setProblem('')
    setTyped('')
    actor.send({ type: 'JOIN_ROOM', address })
  }

  return (
    <div class="join-methods">
      {!isScanning && !isEnteringCode ? (
        <div class="join-idle">
          <button onClick={() => actor.send({ type: 'START_SCAN' })}>Scan QR code</button>
          <button class="muted-btn" onClick={() => actor.send({ type: 'START_CODE_ENTRY' })}>Type the code instead</button>
        </div>
      ) : isScanning ? (
        <div class="join-scan">
          {QrScanner ? (
            <QrScanner
              onRead={text => {
                const address = readShopAddress(text)
                if (address) actor.send({ type: 'QR_DETECTED', address })
              }}
              onFail={() => setProblem('This page can’t use your camera. Scan with your phone’s own camera app, or type the code.')}
            />
          ) : !problem && <p>Starting the camera…</p>}
          <button class="muted-btn" onClick={() => actor.send({ type: 'START_CODE_ENTRY' })}>
            Type the code instead
          </button>
          <button class="muted-btn" onClick={() => actor.send({ type: 'CANCEL_JOIN' })}>
            Cancel
          </button>
        </div>
      ) : (
        <div class="join-code">
          <div class="join-room-id">
            <input
              type="text"
              id="room-id-input"
              aria-label="Shop code"
              maxLength={SHOP_CODE_LENGTH}
              autocapitalize="characters"
              autocomplete="off"
              spellcheck={false}
              value={typed}
              onInput={(e) => setTyped((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => e.key === 'Enter' && joinTyped()}
            />
            <button onClick={joinTyped}>Connect</button>
          </div>
          <button class="muted-btn" onClick={() => actor.send({ type: 'START_SCAN' })}>
            Scan QR code instead
          </button>
          <button class="muted-btn" onClick={() => actor.send({ type: 'CANCEL_JOIN' })}>
            Cancel
          </button>
        </div>
      )}
      {problem && <p role="alert">{problem}</p>}
    </div>
  )
}
