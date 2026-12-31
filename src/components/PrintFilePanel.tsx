import { useSelector } from '@xstate/react'
import { actor } from '../scripts/actor'
import { shopCode } from '../scripts/codes'
import JoinMethods from './JoinMethods'
import SendSection from './SendSection'
import './PrintFilePanel.css'

export default function PrintFilePanel() {
  const isConnected = useSelector(actor, (s) => s.hasTag('peer-connected'))
  const isConnecting = useSelector(actor, (s) => s.matches('printing') && !s.hasTag('peer-connected'))
  const address = useSelector(actor, (s) => s.context.address)
  const shop = useSelector(actor, (s) => s.context.connectedShop)
  const customer = useSelector(actor, (s) => s.context.customer)
  const isSending = useSelector(actor, (s) => s.hasTag('sending'))
  const sendProgress = useSelector(actor, (s) => s.context.sendProgress)
  const sendStatus = useSelector(actor, (s) => s.context.sendStatus)
  const fileName = useSelector(actor, (s) => s.context.fileToSend?.name ?? '')
  const activeTab = useSelector(actor, (s) => s.context.activeTab)
  const isOffline = useSelector(actor, (s) => s.context.link === 'offline')

  return (
    <div id="tab-print" class={`tab-panel${activeTab === 'print' ? ' active' : ''}`}>
      <SendSection
        connect={<>
          <h3 class="step-label">1. Connect to the shop</h3>

          {isConnecting && (
            <div class="connecting">
              <div class="connect-status">
                <span class="status" role="status">
                  {isOffline ? 'You’re offline. Waiting for the internet…' : `Looking for shop ${shopCode(address).toUpperCase()}…`}
                </span>
                <button class="muted-btn" onClick={() => actor.send({ type: 'DISCONNECT' })}>Stop</button>
              </div>
              <p class="hint">You can add your files while you wait. If this takes more than 30 seconds, check that the shop’s laptop is on, or try another network.</p>
            </div>
          )}
          {!isConnected && !isConnecting && <JoinMethods />}

          {isConnected && shop && (
            <>
              <div class="connect-status">
                <span class="status connected" role="status">
                  Connected to {shop.name || `shop ${shopCode(shop.id).toUpperCase()}`}
                </span>
                <button class="muted-btn" onClick={() => actor.send({ type: 'DISCONNECT' })}>
                  Disconnect
                </button>
              </div>
              <div class="token-ticket">
                <p class="customer-code"><span class="token-label">Your code here</span> <strong>{customer}</strong></p>
                <p class="hint">It’s printed small on the top left of every sheet. Tell it to the shop when you collect.</p>
              </div>
            </>
          )}
        </>}
          isConnected={isConnected}
          owner={isConnected && shop ? `${shop.id}/${customer}` : ''}
          isSending={isSending}
          sendProgress={sendProgress}
          fileName={fileName}
          sendStatus={sendStatus}
          onSendFile={(file, paper, copies, sheets) => actor.send({ type: 'SEND_FILE', file, paper, copies, sheets })}
          onCancelSend={() => actor.send({ type: 'SEND_CANCEL' })}
        />
    </div>
  )
}
