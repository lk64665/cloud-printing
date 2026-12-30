import { setup, assign, fromCallback, enqueueActions } from 'xstate'

import type { PaperSize } from './printLayout'
import { generateRoomId } from './utils'

export interface ReceivedPdf {
  id: string
  file: File
  copies: number
  time: string
  note: string
}

export interface FileMetadata {
  name: string
  type: string
  size: number
  jobId: string
  paper?: PaperSize
  copies?: number
}

export interface AppContext {
  printerRoomId: string   // the room this device owns
  printingRoomId: string  // the room this device is sending to
  peers: Set<string>
  fileToSend: File | null
  sendProgress: number
  paper?: PaperSize
  copies: number
  sendStatus: string
  received: ReceivedPdf[]
  activeTab: 'room' | 'print'
}

export type AppEvent =
  // From printerRoomActor / printingRoomActor
  | { type: 'PEER_JOINED'; peerId: string }
  | { type: 'PEER_LEFT'; peerId: string }
  // From QR scanner component
  | { type: 'QR_DETECTED'; roomId: string }
  // From fileTransferActor
  | { type: 'SEND_PROGRESS'; percent: number }
  | { type: 'SEND_DONE'; message: string }
  | { type: 'PDF_RECEIVED'; item: ReceivedPdf }
  // User interactions — join flow
  | { type: 'START_SCAN' }
  | { type: 'START_CODE_ENTRY' }
  | { type: 'CANCEL_JOIN' }
  | { type: 'JOIN_ROOM'; roomId: string }
  | { type: 'DISCONNECT' }
  | { type: 'NEW_CODE' }
  | { type: 'SEND_FILE'; file: File; paper?: PaperSize; copies: number }
  | { type: 'SEND_CANCEL' }
  | { type: 'SWITCH_TAB'; tab: 'room' | 'print' }

// Actor input types — used by actor.ts when providing implementations
export interface RoomActorInput { roomId: string; receiving: boolean }
export interface FileTransferActorInput { file: File; peerId: string; paper?: PaperSize; copies: number }

export const printerPartyMachine = setup({
  types: {
    context: {} as AppContext,
    events: {} as AppEvent,
    input: {} as { initialRoomId: string },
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
    setPrintingRoomId: assign({
      printingRoomId: ({ event }) => {
        if (event.type === 'QR_DETECTED' || event.type === 'JOIN_ROOM') return event.roomId
        return ''
      },
    }),
    setFileToSend: assign({
      fileToSend: ({ event }) => (event.type === 'SEND_FILE' ? event.file : null),
      paper: ({ event }) => event.type === 'SEND_FILE' ? event.paper : undefined,
      copies: ({ event }) => event.type === 'SEND_FILE' ? event.copies : 1,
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
    hasPeers: ({ context }) => context.peers.size > 0,
    noPeers: ({ context }) => context.peers.size === 0,
    isDesktop: () => window.matchMedia('(min-width: 641px)').matches,
  },
}).createMachine({
  id: 'printerParty',
  context: ({ input }) => ({
    printerRoomId: input.initialRoomId,
    printingRoomId: '',
    peers: new Set<string>(),
    fileToSend: null,
    sendProgress: 0,
    sendStatus: '',
    received: [],
    copies: 1,
    activeTab: 'print' as const,
  }),
  on: {
    SWITCH_TAB: { actions: 'switchTab' },
    PEER_JOINED: { actions: 'addPeer' },
    PEER_LEFT: { actions: 'removePeer' },
  },
  initial: 'printer',
  states: {
    // This device owns the receiving room.
    printer: {
      type: 'parallel',
      invoke: {
        id: 'printerRoom',
        src: 'printerRoomActor',
        input: ({ context }): RoomActorInput => ({ roomId: context.printerRoomId, receiving: true }),
      },
      on: {
        PDF_RECEIVED: {
          actions: assign({ received: ({ context, event }) => [event.item, ...context.received].slice(0, 10) }),
        },
        NEW_CODE: {
          target: 'printer',
          reenter: true,
          actions: ['clearPeers', assign({ printerRoomId: () => generateRoomId() })],
        },
        DISCONNECT: {
          target: 'printer',
          reenter: true,
          actions: ['clearPeers', 'clearFileToSend', 'setSendStatus'],
        },
        JOIN_ROOM: {
          target: 'printing',
          actions: ['setPrintingRoomId', 'clearPeers', 'clearFileToSend', 'setSendStatus'],
        },
        QR_DETECTED: {
          target: 'printing',
          actions: ['setPrintingRoomId', 'clearPeers', 'clearFileToSend', 'setSendStatus'],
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
        input: ({ context }): RoomActorInput => ({ roomId: context.printingRoomId, receiving: false }),
      },
      on: {
        DISCONNECT: {
          target: 'printer',
          actions: ['clearPeers', 'clearFileToSend', 'setSendStatus'],
        },
        JOIN_ROOM: {
          target: 'printing',
          reenter: true,
          actions: ['setPrintingRoomId', 'clearPeers', 'clearFileToSend', 'setSendStatus'],
        },
        QR_DETECTED: {
          target: 'printing',
          reenter: true,
          actions: ['setPrintingRoomId', 'clearPeers', 'clearFileToSend', 'setSendStatus'],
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
