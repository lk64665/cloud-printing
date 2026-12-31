import { setup, assign, fromCallback, enqueueActions } from 'xstate'

import type { PaperSize } from './printLayout'
import type { Shop } from './identity'

export interface ReceivedPdf {
  id: string
  file: File
  customer: string
  paper?: PaperSize
  sheets: number
  copies: number
  time: string
  receivedAt: number
  // Unknown when the phone runs an older version of the site.
  gray?: boolean
  duplex?: boolean
  note: string
  printed: boolean
}

export interface FileMetadata {
  name: string
  type: string
  size: number
  jobId: string
  paper?: PaperSize
  copies?: number
  sheets?: number
  gray?: boolean
  duplex?: boolean
}

export type Link = 'connecting' | 'online' | 'offline' | 'other-tab'

export interface AppContext {
  shop: Shop | null       // this device's own shop
  link: Link              // whether this device can be found right now
  address: string         // the shop code or id this device is sending to
  connectedShop: { id: string; name: string } | null
  customer: string        // the code that shop gave this device
  peers: Set<string>
  fileToSend: File | null
  sendProgress: number
  paper?: PaperSize
  copies: number
  sheets: number
  gray: boolean
  duplex: boolean
  sendStatus: string
  received: ReceivedPdf[]
  activeTab: 'room' | 'print'
}

export type AppEvent =
  // From printerRoomActor / printingRoomActor
  | { type: 'PEER_JOINED'; peerId: string }
  | { type: 'PEER_LEFT'; peerId: string }
  // From QR scanner component
  | { type: 'QR_DETECTED'; address: string }
  | { type: 'SHOP_READY'; shop: Shop }
  | { type: 'LINK'; link: Link }
  | { type: 'WELCOMED'; peerId: string; shop: { id: string; name: string }; customer: string }
  | { type: 'UPDATE_RECEIVED'; id: string; changes: Partial<Pick<ReceivedPdf, 'printed' | 'note'>> }
  | { type: 'REMOVE_RECEIVED'; id: string }
  // From fileTransferActor
  | { type: 'SEND_PROGRESS'; percent: number }
  | { type: 'SEND_DONE'; message: string }
  | { type: 'PDF_RECEIVED'; item: ReceivedPdf }
  // User interactions — join flow
  | { type: 'START_SCAN' }
  | { type: 'START_CODE_ENTRY' }
  | { type: 'CANCEL_JOIN' }
  | { type: 'JOIN_ROOM'; address: string }
  | { type: 'DISCONNECT' }
  | { type: 'SEND_FILE'; file: File; paper?: PaperSize; copies: number; sheets: number; gray: boolean; duplex: boolean }
  | { type: 'SEND_CANCEL' }
  | { type: 'SWITCH_TAB'; tab: 'room' | 'print' }

// Actor input types — used by actor.ts when providing implementations
export interface RoomActorInput { address: string; receiving: boolean }
export interface FileTransferActorInput { file: File; peerId: string; paper?: PaperSize; copies: number; sheets: number; gray: boolean; duplex: boolean }

export const printerPartyMachine = setup({
  types: {
    context: {} as AppContext,
    events: {} as AppEvent,
    input: {} as { address: string },
  },
  actors: {
    // Placeholder implementations — overridden via machine.provide() in actor.ts
    printerRoomActor: fromCallback<AppEvent, RoomActorInput>(() => () => {}),
    printingRoomActor: fromCallback<AppEvent, RoomActorInput>(() => () => {}),
    fileTransferActor: fromCallback<AppEvent, FileTransferActorInput>(() => () => {}),
  },
  actions: {
    addPeer: assign({
      peers: ({ context, event }) => {
        if (event.type !== 'PEER_JOINED') return context.peers
        const next = new Set(context.peers)
        next.add(event.peerId)
        return next
      },
    }),
    removePeer: assign({
      peers: ({ context, event }) => {
        if (event.type !== 'PEER_LEFT') return context.peers
        const next = new Set(context.peers)
        next.delete(event.peerId)
        return next
      },
    }),
    clearPeers: assign({ peers: () => new Set<string>() }),
    setAddress: assign({
      address: ({ context, event }) =>
        event.type === 'QR_DETECTED' || event.type === 'JOIN_ROOM' ? event.address : context.address,
      connectedShop: null,
      customer: '',
      link: 'connecting' as const,
    }),
    welcome: assign(({ context, event }) => event.type === 'WELCOMED' ? {
      peers: new Set([event.peerId]),
      connectedShop: event.shop,
      customer: event.customer,
      // Reconnecting later must find the same shop, even if only the short code was typed.
      address: event.shop.id,
    } : { peers: context.peers }),
    setFileToSend: assign({
      fileToSend: ({ event }) => (event.type === 'SEND_FILE' ? event.file : null),
      paper: ({ event }) => event.type === 'SEND_FILE' ? event.paper : undefined,
      copies: ({ event }) => event.type === 'SEND_FILE' ? event.copies : 1,
      sheets: ({ event }) => event.type === 'SEND_FILE' ? event.sheets : 1,
      gray: ({ event }) => event.type === 'SEND_FILE' && event.gray,
      duplex: ({ event }) => event.type === 'SEND_FILE' && event.duplex,
      sendStatus: '',
    }),
    clearFileToSend: assign({ fileToSend: null, paper: undefined }),
    setSendStatus: assign({
      sendStatus: ({ event }) => event.type === 'SEND_DONE' ? event.message : '',
    }),
    updateProgress: assign({
      sendProgress: ({ event }) => (event.type === 'SEND_PROGRESS' ? event.percent : 0),
    }),
    resetProgress: assign({ sendProgress: 0 }),
    switchTab: assign({
      activeTab: ({ event }) => (event.type === 'SWITCH_TAB' ? event.tab : 'print'),
    }),
    startCodeEntryOnDesktop: enqueueActions(({ enqueue, check }) => {
      if (check('isDesktop')) enqueue.raise({ type: 'START_CODE_ENTRY' })
    }),
  },
  guards: {
    hasAddress: ({ context }) => context.address !== '',
    hasShop: ({ context }) => context.shop !== null,
    hasPeers: ({ context }) => context.peers.size > 0,
    noPeers: ({ context }) => context.peers.size === 0,
    isDesktop: () => window.matchMedia('(min-width: 641px)').matches,
  },
}).createMachine({
  id: 'printerParty',
  context: ({ input }) => ({
    shop: null,
    link: 'connecting' as const,
    address: input.address,
    connectedShop: null,
    customer: '',
    peers: new Set<string>(),
    fileToSend: null,
    sendProgress: 0,
    sendStatus: '',
    received: [],
    copies: 1,
    sheets: 1,
    gray: false,
    duplex: false,
    activeTab: 'print' as const,
  }),
  on: {
    SWITCH_TAB: { actions: 'switchTab' },
    PEER_JOINED: { actions: 'addPeer' },
    PEER_LEFT: { actions: 'removePeer' },
    SHOP_READY: { actions: assign({ shop: ({ event }) => event.shop }) },
    LINK: { actions: assign({ link: ({ event }) => event.link }) },
    WELCOMED: { actions: 'welcome' },
    PDF_RECEIVED: { actions: assign({ received: ({ context, event }) => [...context.received, event.item] }) },
    UPDATE_RECEIVED: {
      actions: assign({
        received: ({ context, event }) =>
          context.received.map(item => item.id === event.id ? { ...item, ...event.changes } : item),
      }),
    },
    REMOVE_RECEIVED: {
      actions: assign({ received: ({ context, event }) => context.received.filter(item => item.id !== event.id) }),
    },
  },
  initial: 'start',
  states: {
    // A scanned link goes straight to that shop. Setting up this device's own shop first made scanning slow.
    start: {
      always: [{ guard: 'hasAddress', target: 'printing' }, { guard: 'hasShop', target: 'printer' }],
      on: {
        JOIN_ROOM: { target: 'printing', actions: 'setAddress' },
      },
    },

    // This device owns the receiving room.
    printer: {
      type: 'parallel',
      invoke: {
        id: 'printerRoom',
        src: 'printerRoomActor',
        input: ({ context }): RoomActorInput => ({ address: context.shop!.id, receiving: true }),
      },
      on: {
        DISCONNECT: {
          target: 'printer',
          reenter: true,
          actions: ['clearPeers', 'clearFileToSend', 'setSendStatus'],
        },
        JOIN_ROOM: {
          target: 'printing',
          actions: ['setAddress', 'clearPeers', 'clearFileToSend', 'setSendStatus'],
        },
        QR_DETECTED: {
          target: 'printing',
          actions: ['setAddress', 'clearPeers', 'clearFileToSend', 'setSendStatus'],
        },
      },
      states: {
        // Tracks whether any senders have connected to this printer.
        status: {
          initial: 'waiting',
          states: {
            waiting: {
              always: [{ guard: 'hasPeers', target: 'connected' }],
            },
            connected: {
              tags: ['printer-connected'],
              always: [{ guard: 'noPeers', target: 'waiting' }],
            },
          },
        },
        // Tracks which join method UI is active.
        joinMethod: {
          initial: 'idle',
          states: {
            idle: {
              entry: 'startCodeEntryOnDesktop',
              on: {
                START_SCAN: 'scanning',
                START_CODE_ENTRY: 'enteringCode',
              },
            },
            scanning: {
              tags: ['scanning'],
              on: {
                CANCEL_JOIN: 'idle',
                START_CODE_ENTRY: 'enteringCode',
              },
            },
            enteringCode: {
              tags: ['entering-code'],
              on: {
                CANCEL_JOIN: 'idle',
                START_SCAN: 'scanning',
              },
            },
          },
        },
      },
    },

    // This device joined a printer's room and sends files to it.
    printing: {
      invoke: {
        id: 'printingRoom',
        src: 'printingRoomActor',
        input: ({ context }): RoomActorInput => ({ address: context.address, receiving: false }),
      },
      on: {
        DISCONNECT: {
          target: 'start',
          actions: ['clearPeers', 'clearFileToSend', 'setSendStatus', assign({ address: '', connectedShop: null, customer: '', link: 'connecting' as const })],
        },
        JOIN_ROOM: {
          target: 'printing',
          reenter: true,
          actions: ['setAddress', 'clearPeers', 'clearFileToSend', 'setSendStatus'],
        },
        QR_DETECTED: {
          target: 'printing',
          reenter: true,
          actions: ['setAddress', 'clearPeers', 'clearFileToSend', 'setSendStatus'],
        },
      },
      initial: 'connecting',
      states: {
        // Waiting for the printer peer to connect.
        connecting: {
          always: [{ guard: 'hasPeers', target: 'connected' }],
          initial: 'idle',
          states: {
            idle: {
              entry: 'startCodeEntryOnDesktop',
              on: {
                START_SCAN: 'scanning',
                START_CODE_ENTRY: 'enteringCode',
              },
            },
            scanning: {
              tags: ['scanning'],
              on: {
                CANCEL_JOIN: 'idle',
                START_CODE_ENTRY: 'enteringCode',
              },
            },
            enteringCode: {
              tags: ['entering-code'],
              on: {
                CANCEL_JOIN: 'idle',
                START_SCAN: 'scanning',
              },
            },
          },
        },

        // Printer peer is connected; ready to send files.
        connected: {
          tags: ['peer-connected'],
          always: [{ guard: 'noPeers', target: 'connecting', actions: ['clearFileToSend', 'setSendStatus'] }],
          initial: 'idle',
          states: {
            idle: {
              entry: 'resetProgress',
              on: {
                SEND_FILE: {
                  target: 'sending',
                  actions: 'setFileToSend',
                },
              },
            },
            sending: {
              tags: ['sending'],
              invoke: {
                id: 'fileTransfer',
                src: 'fileTransferActor',
                input: ({ context }): FileTransferActorInput => ({
                  file: context.fileToSend!,
                  peerId: [...context.peers][0],
                  paper: context.paper,
                  copies: context.copies,
                  sheets: context.sheets,
                  gray: context.gray,
                  duplex: context.duplex,
                }),
              },
              on: {
                SEND_PROGRESS: { actions: 'updateProgress' },
                SEND_DONE: {
                  target: 'idle',
                  actions: ['clearFileToSend', 'setSendStatus'],
                },
                SEND_CANCEL: {
                  target: 'idle',
                  actions: 'clearFileToSend',
                },
              },
            },
          },
        },
      },
    },
  },
})
