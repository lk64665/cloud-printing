import { useSelector } from '@xstate/react'
import { actor } from '../scripts/actor'
import { shopCode } from '../scripts/codes'
import JoinMethods from './JoinMethods'
import SendSection from './SendSection'
import { RegistrationMark, StampedPage } from './TicketParts'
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
          <p class="where">
            <span>{isConnected && shop
              ? `Printing at ${shop.name ? `${shop.name} · ` : ''}${shopCode(shop.id).toUpperCase()}`
              : 'Print from your phone · No app, no login'}</span>
            {isConnected && <button class="muted-btn" onClick={() => actor.send({ type: 'DISCONNECT' })}>Disconnect</button>}
          </p>
          <section class="ticket" aria-label="Your token">
            <div class="ticket-top">
              <p class="ticket-label">{isConnected ? 'Your token' : 'Get your token'}<RegistrationMark /></p>
              {isConnected && shop ? (
                <div role="status">
                  <p class="token">{customer}</p>
                  <p>Say this at the counter when you collect your prints.</p>
                </div>
              ) : isConnecting ? (
                <>
                  <p class="token blank" aria-hidden="true">----</p>
                  <div class="connecting connect-status">
                    <span class="status" role="status">
                      {isOffline ? 'You’re offline. Waiting for the internet…' : `Looking for shop ${shopCode(address).toUpperCase()}…`}
                    </span>
                    <button class="muted-btn" onClick={() => actor.send({ type: 'DISCONNECT' })}>Stop</button>
                  </div>
                  <p class="hint">You can add your files while you wait. If this takes more than 30 seconds, check that the shop’s laptop is on, or try another network.</p>
                </>
              ) : (
                <>
                  <h1>Connect to the shop</h1>
                  <JoinMethods />
                </>
              )}
            </div>
            <div class="ticket-stub">
              <p class="stub-note"><StampedPage /><span>Your token is stamped <b>top-left</b> on every page, so your prints never get mixed up.</span></p>
            </div>
          </section>
        </>}
          isConnected={isConnected}
          owner={isConnected && shop ? `${shop.id}/${customer}` : ''}
          isSending={isSending}
          sendProgress={sendProgress}
          fileName={fileName}
          sendStatus={sendStatus}
          onSendFile={(file, paper, copies, sheets, gray, duplex) => actor.send({ type: 'SEND_FILE', file, paper, copies, sheets, gray, duplex })}
          onCancelSend={() => actor.send({ type: 'SEND_CANCEL' })}
        />
    </div>
  )
}
