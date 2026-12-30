import { useSelector } from '@xstate/react'
import { actor } from '../scripts/actor'
import JoinMethods from './JoinMethods'
import SendSection from './SendSection'
import './PrintFilePanel.css'

export default function PrintFilePanel() {
  const isConnected = useSelector(actor, (s) => s.hasTag('peer-connected'))
  const isConnecting = useSelector(actor, (s) => s.matches('printing') && !s.hasTag('peer-connected'))
  const roomId = useSelector(actor, (s) => s.context.printingRoomId)
  const isSending = useSelector(actor, (s) => s.hasTag('sending'))
  const sendProgress = useSelector(actor, (s) => s.context.sendProgress)
  const sendStatus = useSelector(actor, (s) => s.context.sendStatus)
  const fileName = useSelector(actor, (s) => s.context.fileToSend?.name ?? '')
  const activeTab = useSelector(actor, (s) => s.context.activeTab)
  const peerCount = useSelector(actor, (s) => s.context.peers.size)

  const peerText = peerCount === 1 ? 'Laptop connected' : `${peerCount} receivers connected`

  return (
    <div id="tab-print" class={`tab-panel${activeTab === 'print' ? ' active' : ''}`}>
      <section id="scan-section">
        <h2 class="panel-title">Send a file</h2>
        <h3 class="step-label">1. Connect to the laptop</h3>

        {isConnecting && (
          <div class="connecting">
            <div class="connect-status">
              <span class="status" role="status">Looking for laptop {roomId}…</span>
              <button class="muted-btn" onClick={() => actor.send({ type: 'DISCONNECT' })}>Stop</button>
            </div>
            <p class="hint">Keep the site open on the laptop. If this takes more than 30 seconds, check the code or try another network.</p>
          </div>
        )}
        {!isConnected && <JoinMethods />}

        {isConnected && (
          <div class="connect-status">
            <span class="status connected" role="status">{peerText}</span>
            <button class="muted-btn" onClick={() => actor.send({ type: 'DISCONNECT' })}>
              Disconnect
            </button>
          </div>
        )}

        <SendSection
          isConnected={isConnected}
          isSending={isSending}
          sendProgress={sendProgress}
          fileName={fileName}
          sendStatus={sendStatus}
          onSendFile={(file, paper, copies) => actor.send({ type: 'SEND_FILE', file, paper, copies })}
          onCancelSend={() => actor.send({ type: 'SEND_CANCEL' })}
        />
      </section>
    </div>
  )
}
