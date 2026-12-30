import { useSelector } from '@xstate/react'
import { actor } from '../scripts/actor'

export default function TabNav() {
  const activeTab = useSelector(actor, (s) => s.context.activeTab)

  return (
    <nav id="tabs" aria-label="Mode">
      <button
        class={`tab${activeTab === 'room' ? ' active' : ''}`}
        aria-pressed={activeTab === 'room'}
        onClick={() => actor.send({ type: 'SWITCH_TAB', tab: 'room' })}
      >
        Receive here
      </button>
      <button
        class={`tab${activeTab === 'print' ? ' active' : ''}`}
        aria-pressed={activeTab === 'print'}
        onClick={() => actor.send({ type: 'SWITCH_TAB', tab: 'print' })}
      >
        Send a file
      </button>
    </nav>
  )
}
