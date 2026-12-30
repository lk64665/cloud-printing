/** Shop and customer codes. No browser APIs, so `npm test` can cover it. */

// No i, l, o, 0 or 1, which are easy to misread on paper.
export const CODE_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789'
export const SHOP_CODE_LENGTH = 6
export const SHOP_ID_LENGTH = 20

const PATTERN = new RegExp(`^[${CODE_CHARS}]+$`)

/** Turns a hash into letters. The first six are the code people type; the QR code carries all twenty. */
export function encodeShopId(hash: Uint8Array): string {
  let value = 0n
  for (const byte of hash) value = value * 256n + BigInt(byte)
  let id = ''
  for (let i = 0; i < SHOP_ID_LENGTH; i++) {
    id += CODE_CHARS[Number(value % BigInt(CODE_CHARS.length))]
    value /= BigInt(CODE_CHARS.length)
  }
  return id
}

export const shopCode = (id: string) => id.slice(0, SHOP_CODE_LENGTH)

/** Accepts a typed shop code or the full id from a QR code. */
export function isShopAddress(text: string): boolean {
  return (text.length === SHOP_CODE_LENGTH || text.length === SHOP_ID_LENGTH) && PATTERN.test(text)
}

/** Reads a shop code or id out of typed or scanned text, including the site's own links. */
export function readShopAddress(text: string): string | null {
  const plain = text.trim()
  let address = plain
  try {
    address = new URL(plain).hash.slice(1)
  } catch {
    // Not a link, so treat it as the code itself.
  }
  address = address.toLowerCase()
  return isShopAddress(address) ? address : null
}

const LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ'

/** 0 is A001, 998 is A999, 999 is B001, and after Z999 comes AA001. */
export function customerCode(index: number): string {
  let block = Math.floor(index / 999)
  let prefix = ''
  do {
    prefix = LETTERS[block % LETTERS.length] + prefix
    block = Math.floor(block / LETTERS.length) - 1
  } while (block >= 0)
  return prefix + String(index % 999 + 1).padStart(3, '0')
}

export const isCustomerCode = (code: unknown): code is string =>
  typeof code === 'string' && /^[A-Z]{1,3}\d{3}$/.test(code)

/** The small print on each sheet: shop, customer, and which sheet of how many. */
export const sheetLabel = (shop: string, customer: string, sheet: number, total: number) =>
  `${shopCode(shop).toUpperCase()}/${customer}  ${sheet} of ${total}`
