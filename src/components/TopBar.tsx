import { useSelector } from '@xstate/react'
import { actor } from '../scripts/actor'
import { shopCode } from '../scripts/codes'

export default function TopBar() {
  const activeTab = useSelector(actor, (s) => s.context.activeTab)
  const shop = useSelector(actor, (s) => s.context.shop)
  const link = useSelector(actor, (s) => s.context.link)
  const isSender = useSelector(actor, (s) => s.matches('printing'))
  const isConnected = useSelector(actor, (s) => s.hasTag('peer-connected'))
  const isDesk = activeTab === 'room'

  const online = isDesk ? !isSender && link === 'online' : isConnected
  const label = online ? 'Online'
    : isDesk && isSender ? 'Paused'
    : link === 'offline' ? 'Offline'
    : isDesk && link === 'other-tab' ? 'Other tab'
    : isDesk || isSender ? 'Connecting' : ''

  return (
    <header class="site-header">
      <div class="header-shop">
        <a class="brand" href={import.meta.env.BASE_URL}>
          <span class="cmyk" aria-hidden="true"><span /><span /><span /><span /></span>
          Cloud Printing
        </a>
        {isDesk && shop?.name && <span class="header-name">{shop.name}</span>}
        {isDesk && shop && (
          <span class="shop-badge">Shop {shopCode(shop.id).toUpperCase()}</span>
        )}
      </div>
      <div class="header-tools">
        {label && <span class={`online${online ? ' on' : ''}`}>{label}</span>}
        {isDesk && <a class="poster-link" href="#poster">Shop QR poster</a>}
        <button type="button" class={`muted-btn mode-switch${!isDesk && isSender ? ' connected' : ''}`}
          onClick={() => actor.send({ type: 'SWITCH_TAB', tab: isDesk ? 'print' : 'room' })}>
          {isDesk ? 'Send a file' : 'I run a shop'}
        </button>
      </div>
    </header>
  )
}
