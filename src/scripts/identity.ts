/**
 * A shop's code is made from its private key, which stays in this browser.
 * That keeps the code permanent without accounts, and lets the shop prove to
 * each phone that it owns the code: a copied poster isn't enough to receive files.
 */
import { customerCode, encodeShopId, shopCode } from './codes'

const SHOP_KEY = 'cloud-printing-shop'
const CUSTOMER_KEY = 'cloud-printing-customer'
const ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256' }
const SIGNING = { name: 'ECDSA', hash: 'SHA-256' }
const MAX_CUSTOMERS = 3000

interface StoredShop {
  version: 1
  key: JsonWebKey
  name: string
  next: number
  customers: [string, number][]
}

export interface Shop {
  id: string
  name: string
  /** False when the browser won't store data, so the code can't survive a reload. */
  saved: boolean
}

export interface ShopProof {
  id: string
  name: string
  key: { x: string; y: string }
  signature: string
}

let stored: StoredShop
let privateKey: CryptoKey

const encoder = new TextEncoder()
const toBase64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const fromBase64 = (text: string) => Uint8Array.from(atob(text), char => char.charCodeAt(0))
const sha256 = async (text: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(text)))
const idOf = async (key: JsonWebKey) => encodeShopId(await sha256(`${key.x}.${key.y}`))

export const cleanName = (name: unknown) =>
  typeof name === 'string' ? name.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 40) : ''

function save() {
  try {
    localStorage.setItem(SHOP_KEY, JSON.stringify(stored))
    return true
  } catch {
    return false
  }
}

function parse(text: string | null): StoredShop | null {
  try {
    const shop = JSON.parse(text ?? 'null')
    if (shop?.version !== 1 || typeof shop.key?.d !== 'string') return null
    return {
      version: 1,
      key: shop.key,
      name: cleanName(shop.name),
      next: Number.isInteger(shop.next) && shop.next >= 0 ? shop.next : 0,
      customers: Array.isArray(shop.customers) ? shop.customers : [],
    }
  } catch {
    return null
  }
}

const importPrivate = (key: JsonWebKey) => crypto.subtle.importKey('jwk', key, ALGORITHM, false, ['sign'])

async function load(): Promise<Shop> {
  let existing: StoredShop | null = null
  try {
    existing = parse(localStorage.getItem(SHOP_KEY))
  } catch {
    // Storage is blocked. The shop still works until the page closes.
  }
  if (existing) {
    try {
      privateKey = await importPrivate(existing.key)
      stored = existing
    } catch {
      existing = null
    }
  }
  if (!existing) {
    const pair = await crypto.subtle.generateKey(ALGORITHM, true, ['sign', 'verify'])
    privateKey = pair.privateKey
    stored = { version: 1, key: await crypto.subtle.exportKey('jwk', pair.privateKey), name: '', next: 0, customers: [] }
  }
  const saved = save()
  return { id: await idOf(stored.key), name: stored.name, saved }
}

let loading: Promise<Shop> | undefined
export const loadShop = () => loading ??= load()

export function renameShop(name: string) {
  stored.name = cleanName(name)
  save()
  return stored.name
}

export const currentName = () => stored.name

/** Gives a returning phone the same code, and a new phone the next one. */
export function codeForCustomer(customer: string) {
  const known = stored.customers.find(([id]) => id === customer)
  if (known) return customerCode(known[1])
  const index = stored.next++
  stored.customers = [...stored.customers, [customer, index] as [string, number]].slice(-MAX_CUSTOMERS)
  save()
  return customerCode(index)
}

export const exportShop = () => JSON.stringify({ ...stored, customers: [] })

/** Checks a backup before replacing the current shop. The caller reloads the page. */
export async function importShop(text: string) {
  const shop = parse(text)
  if (!shop) throw new Error('This isn’t a Cloud Printing backup file.')
  await importPrivate(shop.key).catch(() => {
    throw new Error('This backup file is damaged.')
  })
  // Codes given out after the backup was made aren't in it, so skip to a new letter.
  stored = { ...shop, next: Math.ceil(shop.next / 999) * 999 + 999 }
  if (!save()) throw new Error('This browser won’t let the site save data, so the shop can’t be restored here.')
  return shopCode(await idOf(shop.key))
}

/**
 * Both ends of an encrypted connection know both certificates. Signing them ties
 * the proof to this connection, so it can't be replayed or passed along.
 */
function bindingOf(connection: RTCPeerConnection, asShop: boolean) {
  const read = (sdp?: string) => /a=fingerprint:(\S+ \S+)/.exec(sdp ?? '')?.[1].toUpperCase()
  const mine = read(connection.currentLocalDescription?.sdp)
  const theirs = read(connection.currentRemoteDescription?.sdp)
  if (!mine || !theirs) throw new Error('This connection has no certificate.')
  return encoder.encode(`cloud-printing shop ${asShop ? mine : theirs} customer ${asShop ? theirs : mine}`)
}

export async function proveShop(connection: RTCPeerConnection): Promise<ShopProof> {
  const { id } = await loadShop()
  const signature = await crypto.subtle.sign(SIGNING, privateKey, bindingOf(connection, true))
  return { id, name: stored.name, key: { x: stored.key.x!, y: stored.key.y! }, signature: toBase64(signature) }
}

/** `address` is what the customer typed or scanned. */
export async function checkShop(connection: RTCPeerConnection, address: string, proof: ShopProof): Promise<boolean> {
  try {
    const key = { kty: 'EC', crv: 'P-256', x: proof.key.x, y: proof.key.y }
    const id = await idOf(key)
    if (id !== proof.id || !id.startsWith(address)) return false
    const publicKey = await crypto.subtle.importKey('jwk', key, ALGORITHM, false, ['verify'])
    return await crypto.subtle.verify(SIGNING, publicKey, fromBase64(proof.signature), bindingOf(connection, false))
  } catch {
    return false
  }
}

/** Different for every shop, so shops can't compare lists of customers. */
export async function customerIdFor(shopId: string) {
  let secret = ''
  try {
    secret = localStorage.getItem(CUSTOMER_KEY) ?? ''
    if (!secret) {
      secret = crypto.randomUUID()
      localStorage.setItem(CUSTOMER_KEY, secret)
    }
  } catch {
    secret ||= crypto.randomUUID()
  }
  const hash = await sha256(`${secret} ${shopId}`)
  return Array.from(hash.slice(0, 10), byte => byte.toString(16).padStart(2, '0')).join('')
}
