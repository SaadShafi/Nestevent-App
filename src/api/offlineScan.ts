/**
 * EVT-09 offline door scanning.
 *
 * 1. `prepareOffline(eventId)`: register this device (POST /events/:id/scan/devices → deviceKey, returned once
 *    and kept in secure storage), download the encrypted roster and decrypt it on the device.
 *    Key = HKDF-SHA256(deviceKey, salt = eventId, info = "nest-roster-v1", 32 bytes); cipher AES-256-GCM.
 * 2. `scanOffline(eventId, code)`: check a QR code against the roster with no network, mark it used locally and
 *    queue the admission. NEST2 signatures are verified with the per-event key inside the roster (C11), and the
 *    ticket code must match the roster's `codeHash` (sha256 hex — the plain code is never in the roster).
 * 3. `syncOffline(eventId)`: upload queued admissions in order (POST /scan/sync). The first scan the server
 *    accepts wins; duplicates come back as conflicts.
 *
 * Pure-JS crypto (@noble), so no extra native module is needed.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import { gcm } from '@noble/ciphers/aes.js';
import { bytesToUtf8 } from '@noble/ciphers/utils.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { hmac } from '@noble/hashes/hmac.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils.js';

import { newIdempotencyKey } from './client';
import { scanningApi } from './services/scanning';
import { getDeviceId } from './session';
import type { Schema } from './types';

/** D1: one roster entry (decrypted `OfflineRosterDto.tickets[]`). */
export type RosterTicket = Schema<'OfflineRosterTicketDto'>;
export type OfflineRoster = {
  eventId: string;
  generatedAt: string;
  authorizedUntil?: string;
  /** Per-event QR verification key (base64) — verifies NEST2 signatures offline. */
  qrKey?: string;
  tickets: RosterTicket[];
};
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

function b64UrlNoPad(bytes: Uint8Array) {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return globalThis.btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/** C11: sig = first 22 chars of base64url(HMAC-SHA256(eventKey, "ticketId|eventId|code")). */
export function qrSignature(qrKey: string, ticketId: string, eventId: string, code: string) {
  return b64UrlNoPad(hmac(sha256, b64ToBytes(qrKey), utf8ToBytes(`${ticketId}|${eventId}|${code}`))).slice(0, 22);
}

/** `NEST2|ticketId|eventId|code|sig`, legacy `NEST|ticketId|eventId|code`, or a typed `NEST-XXXXXXXXXX` code. */
function parseQr(input: string): { code: string; ticketId?: string; eventId?: string; sig?: string } {
  const raw = input.trim();
  if (!raw.includes('|')) return { code: raw.toUpperCase() };
  const parts = raw.split('|');
  if (parts[0] === 'NEST2' && parts.length === 5) return { ticketId: parts[1], eventId: parts[2], code: parts[3], sig: parts[4] };
  return { ticketId: parts[1], eventId: parts[2], code: parts[parts.length - 1] };
}

const codeHash = (code: string) => bytesToHex(sha256(utf8ToBytes(code)));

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
  const plain = decryptRoster(enc, deviceKey, eventId) as Schema<'OfflineRosterDto'>;
  const roster: OfflineRoster = {
    eventId,
    generatedAt: plain.syncAt ?? enc.generatedAt ?? new Date().toISOString(),
    authorizedUntil: plain.authorizedUntil,
    qrKey: plain.qr?.key,
    tickets: plain.tickets ?? [],
  };
  await AsyncStorage.setItem(ROSTER_PREFIX + eventId, JSON.stringify(roster));
  return roster;
}

export async function loadOfflineRoster(eventId: string): Promise<OfflineRoster | null> {
  return readJson<OfflineRoster | null>(ROSTER_PREFIX + eventId, null);
}

/** Checks a scanned code against the roster the way the server does, without the network. */
export function checkOffline(roster: OfflineRoster, input: string, now = Date.now()): OfflineScanResult {
  const qr = parseQr(input);
  if (qr.eventId && qr.eventId !== roster.eventId) return { result: 'invalid', message: 'This ticket is for another event' };
  if (qr.sig != null) {
    if (!roster.qrKey) return { result: 'invalid', message: 'Download the guest list again to verify tickets offline' };
    if (qrSignature(roster.qrKey, qr.ticketId!, qr.eventId!, qr.code) !== qr.sig) return { result: 'invalid', message: 'Invalid ticket (signature check failed)' };
  }
  const hash = codeHash(qr.code);
  const ticket = roster.tickets.find((t) => (qr.ticketId ? t.id === qr.ticketId : true) && t.codeHash === hash);
  if (!ticket) return { result: 'invalid', message: 'Ticket not found on this guest list' };
  if (ticket.revoked || ticket.refunded || ['refunded', 'cancelled', 'void'].includes(ticket.status)) {
    return { result: 'not_valid', ticket, message: ticket.refunded || ticket.status === 'refunded' ? 'Ticket was refunded' : 'Ticket is no longer valid' };
  }
  if (ticket.refundPending) return { result: 'not_valid', ticket, message: 'A refund is pending for this ticket' };
  if (ticket.validFrom && now < Date.parse(ticket.validFrom)) return { result: 'not_valid', ticket, message: 'Ticket is not valid yet' };
  if (ticket.validUntil && now > Date.parse(ticket.validUntil)) return { result: 'not_valid', ticket, message: 'Ticket has expired' };
  if (ticket.checkedIn || ticket.status === 'used') return { result: 'already_used', ticket, message: 'Already scanned' };
  return { result: 'valid', ticket, message: 'Valid ticket (offline)' };
}

export async function scanOffline(eventId: string, code: string): Promise<OfflineScanResult> {
  const roster = await loadOfflineRoster(eventId);
  if (!roster) return { result: 'invalid', message: 'Download the guest list before scanning offline' };
  const check = checkOffline(roster, code);
  if (check.result !== 'valid' || !check.ticket) return check;
  const ticket = check.ticket;
  const used = await readJson<string[]>(USED_PREFIX + eventId, []);
  if (used.includes(ticket.id)) return { result: 'already_used', ticket, message: 'Already scanned' };
  const queue = await readJson<QueuedScan[]>(QUEUE_PREFIX + eventId, []);
  // The server requires a UUID scanId (it de-duplicates retried uploads by it).
  queue.push({ scanId: newIdempotencyKey(), code, scannedAt: new Date().toISOString(), sequence: queue.length + 1 });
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
