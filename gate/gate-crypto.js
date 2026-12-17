/**
 * The password lock on the hosted page. The app's index.html is encrypted with a key made
 * from the password, so the published page holds neither readable app markup nor the password.
 *   key:        PBKDF2-SHA256, 600,000 rounds, random 16-byte salt
 *   encryption: AES-GCM with a random 12-byte IV, which also rejects a wrong password
 * Runs in the browser and in Node 20+ (globalThis.crypto.subtle), so the build and the page share it.
 */
export const ITERATIONS = 600_000;
export const MIN_PASSWORD_LENGTH = 8;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

const subtle = () => globalThis.crypto.subtle;

/** @param {Uint8Array} bytes @returns {string} */
export function toBase64(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

/** @param {string} text @returns {Uint8Array} */
export function fromBase64(text) {
  if (typeof text !== 'string' || !BASE64.test(text)) throw new Error('Not base64.');
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
}

/** @returns {Promise<CryptoKey>} an AES-GCM key; extractable so "Remember on this device" can keep it */
export async function deriveKey(password, salt, iterations = ITERATIONS) {
  const material = await subtle().importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return subtle().deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt'],
  );
}

/**
 * @param {string} text what to protect
 * @param {string} password
 * @param {{ salt?: string, iterations?: number }} [options] salt: reuse the last build's, so a
 *   device that chose "Remember" stays unlocked after a redeploy with the same password
 * @returns {Promise<{ salt: string, iv: string, iterations: number, payload: string }>} all base64 but iterations
 */
export async function lock(text, password, { salt, iterations = ITERATIONS } = {}) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new Error(`The password needs at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  const saltBytes = salt ? fromBase64(salt) : globalThis.crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveKey(password, saltBytes, iterations);
  const sealed = await subtle().encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(text));
  return { salt: toBase64(saltBytes), iv: toBase64(iv), iterations, payload: toBase64(new Uint8Array(sealed)) };
}

/** @returns {Promise<string|null>} the text, or null when the key doesn't open it */
export async function unlockWithKey(locked, key) {
  try {
    const plain = await subtle().decrypt({ name: 'AES-GCM', iv: fromBase64(locked.iv) }, key, fromBase64(locked.payload));
    return new TextDecoder().decode(plain);
  } catch {
    return null;
  }
}

/** @returns {Promise<string|null>} the text, or null for a wrong password */
export async function unlock(locked, password) {
  const key = await deriveKey(password, fromBase64(locked.salt), Number(locked.iterations));
  return unlockWithKey(locked, key);
}

/** @param {CryptoKey} key @returns {Promise<string>} */
export const exportKey = async (key) => toBase64(new Uint8Array(await subtle().exportKey('raw', key)));

/** @param {string} raw from exportKey @returns {Promise<CryptoKey>} */
export const importKey = (raw) => subtle().importKey('raw', fromBase64(raw), 'AES-GCM', true, ['decrypt']);
