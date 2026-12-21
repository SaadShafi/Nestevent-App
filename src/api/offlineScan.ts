/**
 * EVT-09 offline door scanning.
 *
 * 1. `prepareOffline(eventId)`: register this device (POST /events/:id/scan/devices → deviceKey, returned once
 *    and kept in secure storage), download the encrypted roster and decrypt it on the device.
 *    Key = HKDF-SHA256(deviceKey, salt = eventId, info = "nest-roster-v1", 32 bytes); cipher AES-256-GCM.
 * 2. `scanOffline(eventId, code)`: check a QR code against the roster with no network, mark it used locally and
 *    queue the admission.
 * 3. `syncOffline(eventId)`: upload queued admissions in order (POST /scan/sync). The first scan the server
 *    accepts wins; duplicates come back as conflicts.
 *
 * Pure-JS crypto (@noble), so no extra native module is needed.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { gcm } from '@noble/ciphers/aes.js';
import { bytesToUtf8 } from '@noble/ciphers/utils.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

import { uid } from '@/lib/format';

import { scanningApi } from './services/scanning';
import { getDeviceId } from './session';

export type RosterTicket = {
  id: string;
  code?: string;
  status?: string;
  holderName?: string;
  ticketTypeName?: string;
  [k: string]: unknown;
};
export type OfflineRoster = { eventId: string; generatedAt: string; tickets: RosterTicket[]; raw: unknown };
export type OfflineScanResult = { result: 'valid' | 'already_used' | 'invalid' | 'not_valid'; ticket?: RosterTicket; message: string };
type QueuedScan = { scanId: string; code: string; scannedAt: string; sequence: number };

const KEY_PREFIX = 'nest.scan.key.'; // device key per event (secure store when available)
const ROSTER_PREFIX = 'nest.scan.roster.';
const QUEUE_PREFIX = 'nest.scan.queue.';
const USED_PREFIX = 'nest.scan.used.';

// ---------- storage helpers ----------
async function secureGet(k: string) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return await (require('expo-secure-store') as typeof import('expo-secure-store')).getItemAsync(k);
  } catch {
    return AsyncStorage.getItem(k);
  }
}
async function secureSet(k: string, v: string) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    await (require('expo-secure-store') as typeof import('expo-secure-store')).setItemAsync(k, v);
  } catch {
    await AsyncStorage.setItem(k, v);
  }
}
async function readJson<T>(k: string, fallback: T): Promise<T> {
  const raw = await AsyncStorage.getItem(k);
  return raw ? (JSON.parse(raw) as T) : fallback;
}

// ---------- crypto ----------
function b64ToBytes(b64: string): Uint8Array {
  const clean = b64.replace(/-/g, '+').replace(/_/g, '/');
  const bin = globalThis.atob(clean + '='.repeat((4 - (clean.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** The key encoding isn't documented, so try base64, hex, then raw UTF-8; GCM's tag check tells us which is right. */
function keyCandidates(deviceKey: string): Uint8Array[] {
  const out: Uint8Array[] = [];
  if (/^[0-9a-f]+$/i.test(deviceKey) && deviceKey.length % 2 === 0) out.push(hexToBytes(deviceKey));
  try {
    out.push(b64ToBytes(deviceKey));
  } catch {
    // not base64
  }
  out.push(utf8ToBytes(deviceKey));
  return out;
}

type EncryptedRoster = { alg?: string; kdf?: string; salt?: string; info?: string; iv: string; tag: string; ciphertext: string; generatedAt?: string };

export function decryptRoster(enc: EncryptedRoster, deviceKey: string, eventId: string): unknown {
  const salt = utf8ToBytes(enc.salt ?? eventId);
  const info = utf8ToBytes(enc.info ?? 'nest-roster-v1');
  const iv = b64ToBytes(enc.iv);
  const sealed = new Uint8Array([...b64ToBytes(enc.ciphertext), ...b64ToBytes(enc.tag)]);
  for (const ikm of keyCandidates(deviceKey)) {
    try {
      const key = hkdf(sha256, ikm, salt, info, 32);
      return JSON.parse(bytesToUtf8(gcm(key, iv).decrypt(sealed)));
    } catch {
      // wrong key encoding → GCM tag mismatch; try the next one
    }
  }
  throw new Error('Could not decrypt the roster with this device key');
}

/** The roster's plaintext shape isn't documented; accept `{ tickets: [...] }`, `{ entries: [...] }` or a bare array. */
function normalizeTickets(plain: unknown): RosterTicket[] {
  const p = plain as Record<string, unknown> | unknown[];
  const list = Array.isArray(p) ? p : ((p.tickets ?? p.entries ?? p.roster ?? []) as unknown[]);
  return list
    .map((t) => t as Record<string, unknown>)
    .map((t) => ({ ...t, id: String(t.id ?? t.ticketId ?? t._id ?? ''), code: (t.code ?? t.ticketCode) as string | undefined }))
    .filter((t) => t.id);
}

// ---------- public API ----------
/** Register this device (if needed) and download + decrypt the roster. Call while online, before doors open. */
export async function prepareOffline(eventId: string, deviceName = 'Door scanner'): Promise<OfflineRoster> {
  const deviceId = await getDeviceId();
  let deviceKey = await secureGet(KEY_PREFIX + eventId);
  if (!deviceKey) {
    // The key is returned only once; re-registering rotates it.
    const reg = await scanningApi.registerDevice(eventId, deviceId, deviceName);
    deviceKey = reg.deviceKey;
    await secureSet(KEY_PREFIX + eventId, deviceKey);
  }
  let enc: EncryptedRoster;
  try {
    enc = (await scanningApi.roster(eventId)) as unknown as EncryptedRoster;
  } catch (e) {
    // DEVICE_NOT_AUTHORIZED: the stored key is stale (revoked or rotated) — register again once.
    if ((e as { code?: string }).code !== 'DEVICE_NOT_AUTHORIZED') throw e;
    const reg = await scanningApi.registerDevice(eventId, deviceId, deviceName);
    deviceKey = reg.deviceKey;
    await secureSet(KEY_PREFIX + eventId, deviceKey);
    enc = (await scanningApi.roster(eventId)) as unknown as EncryptedRoster;
  }
  const plain = decryptRoster(enc, deviceKey, eventId);
  const roster: OfflineRoster = { eventId, generatedAt: enc.generatedAt ?? new Date().toISOString(), tickets: normalizeTickets(plain), raw: plain };
  await AsyncStorage.setItem(ROSTER_PREFIX + eventId, JSON.stringify(roster));
  return roster;
}

export async function loadOfflineRoster(eventId: string): Promise<OfflineRoster | null> {
  return readJson<OfflineRoster | null>(ROSTER_PREFIX + eventId, null);
}

/** QR payloads look like `NEST2|…|<ticketId>|…|<code>`; match any `|` part against roster ids / codes. */
function findTicket(roster: OfflineRoster, code: string) {
  const parts = new Set([code.trim(), ...code.split('|').map((x) => x.trim())]);
  return roster.tickets.find((t) => parts.has(t.id) || (t.code != null && parts.has(t.code)));
}

export async function scanOffline(eventId: string, code: string): Promise<OfflineScanResult> {
  const roster = await loadOfflineRoster(eventId);
  if (!roster) return { result: 'invalid', message: 'Download the guest list before scanning offline' };
  const ticket = findTicket(roster, code);
  if (!ticket) return { result: 'invalid', message: 'Ticket not found on this guest list' };
  const status = String(ticket.status ?? 'valid');
  if (['refunded', 'cancelled', 'void', 'revoked'].includes(status)) return { result: 'not_valid', ticket, message: `Ticket is ${status}` };
  const used = await readJson<string[]>(USED_PREFIX + eventId, []);
  if (status === 'used' || used.includes(ticket.id)) return { result: 'already_used', ticket, message: 'Already scanned' };
  const queue = await readJson<QueuedScan[]>(QUEUE_PREFIX + eventId, []);
  queue.push({ scanId: uid('scan'), code, scannedAt: new Date().toISOString(), sequence: queue.length + 1 });
  await AsyncStorage.multiSet([
    [QUEUE_PREFIX + eventId, JSON.stringify(queue)],
    [USED_PREFIX + eventId, JSON.stringify([...used, ticket.id])],
  ]);
  return { result: 'valid', ticket, message: 'Valid ticket (offline)' };
}

export async function pendingOfflineScans(eventId: string) {
  return (await readJson<QueuedScan[]>(QUEUE_PREFIX + eventId, [])).length;
}

/** Upload queued admissions. Returns the server results; rejected ones are listed in `/scan/conflicts`. */
export async function syncOffline(eventId: string) {
  const queue = await readJson<QueuedScan[]>(QUEUE_PREFIX + eventId, []);
  if (!queue.length) return { accepted: 0, results: [] as { scanId: string; outcome: string; reason?: string }[] };
  const r = await scanningApi.sync(eventId, await getDeviceId(), queue);
  await AsyncStorage.removeItem(QUEUE_PREFIX + eventId);
  return r;
}
