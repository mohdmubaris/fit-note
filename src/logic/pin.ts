// App lock PIN. Only a salted hash is stored, and only on this device.
export interface PinRecord { salt: string; hash: string }

const hex = (buf: ArrayBuffer | Uint8Array): string => [...new Uint8Array(buf as ArrayBuffer)].map((b) => b.toString(16).padStart(2, '0')).join('')

async function digest(salt: string, pin: string): Promise<string> {
  // PBKDF2 so a copied database can't be brute-forced instantly.
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 150_000 }, key, 256)
  return hex(bits)
}

export const isValidPin = (pin: string): boolean => /^\d{4}$/.test(pin)

export async function makePin(pin: string): Promise<PinRecord> {
  if (!isValidPin(pin)) throw new Error('PIN must be 4 digits')
  const salt = hex(crypto.getRandomValues(new Uint8Array(16)))
  return { salt, hash: await digest(salt, pin) }
}

export async function checkPin(pin: string, record: PinRecord): Promise<boolean> {
  if (!isValidPin(pin)) return false
  const h = await digest(record.salt, pin)
  // constant-time compare
  let diff = h.length ^ record.hash.length
  for (let i = 0; i < h.length; i++) diff |= h.charCodeAt(i) ^ (record.hash.charCodeAt(i) || 0)
  return diff === 0
}
