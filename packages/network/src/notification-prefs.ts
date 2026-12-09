import { sha256 } from '@noble/hashes/sha256';
import {
  type MemberNotificationPreferences,
  sanitizeNotificationPreferences,
} from '@sintetizing/domain';
import { type Event, finalizeEvent, getPublicKey, verifyEvent } from 'nostr-tools';
import { base64ToBytes, bytesToBase64, deriveNostrSecretKey } from './nostr-codec.js';

/**
 * Evento substituível NIP-78 reservado para backup cifrado das preferências de notificação do membro.
 */
export const SINTETIZE_PREFS_NOSTR_KIND = 30078;

/**
 * Tag `d` estável do evento de preferências no perfil Nostr.
 */
export const SINTETIZE_PREFS_D_TAG = 'sintetize:notification-prefs:v1';

/**
 * Evento efêmero assinado para autenticação HTTP no Push Worker do relay.
 */
export const SINTETIZE_PUSH_AUTH_KIND = 24243;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });
const PREFS_CIPHER_PREFIX = 'v1:';
const AES_GCM_IV_BYTES = 12;
const MAX_PREFS_PAYLOAD_BYTES = 32_768;

function toArrayBufferView(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy;
}

/**
 * Deriva deterministicamente a chave secp256k1 global do perfil para preferências Nostr,
 * desacoplada das chaves derivadas por comunidade.
 */
export function derivePrefsNostrSecretKey(ed25519PrivateKey: Uint8Array): Uint8Array {
  if (ed25519PrivateKey.length !== 32) {
    throw new Error('ed25519PrivateKey deve ter 32 bytes.');
  }
  const domain = textEncoder.encode('sintetize:prefs:nostr:v1:');
  const material = new Uint8Array(domain.length + ed25519PrivateKey.length);
  material.set(domain, 0);
  material.set(ed25519PrivateKey, domain.length);
  return sha256(material);
}

async function importPrefsAesKey(ed25519PrivateKey: Uint8Array): Promise<CryptoKey> {
  if (ed25519PrivateKey.length !== 32) {
    throw new Error('ed25519PrivateKey deve ter 32 bytes.');
  }
  const domain = textEncoder.encode('sintetize:prefs:aes-gcm:v1:');
  const material = new Uint8Array(domain.length + ed25519PrivateKey.length);
  material.set(domain, 0);
  material.set(ed25519PrivateKey, domain.length);
  const keyBytes = toArrayBufferView(sha256(material));
  return globalThis.crypto.subtle.importKey('raw', keyBytes, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ]);
}

/**
 * Criptografa as preferências do membro com AES-256-GCM derivado da chave Ed25519 local.
 */
export async function encryptNotificationPrefs(
  prefs: MemberNotificationPreferences,
  ed25519PrivateKey: Uint8Array,
): Promise<string> {
  const aesKey = await importPrefsAesKey(ed25519PrivateKey);
  const iv = new Uint8Array(AES_GCM_IV_BYTES);
  globalThis.crypto.getRandomValues(iv);
  const plaintext = toArrayBufferView(textEncoder.encode(JSON.stringify(prefs)));
  const encrypted = await globalThis.crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    plaintext,
  );
  return `${PREFS_CIPHER_PREFIX}${bytesToBase64(iv)}:${bytesToBase64(new Uint8Array(encrypted))}`;
}

/**
 * Descriptografa e valida na borda as preferências do membro.
 */
export async function decryptNotificationPrefs(
  payload: string,
  ed25519PrivateKey: Uint8Array,
  nowMs: number,
): Promise<MemberNotificationPreferences | null> {
  if (!payload.startsWith(PREFS_CIPHER_PREFIX) || payload.length > MAX_PREFS_PAYLOAD_BYTES) {
    return null;
  }
  const rest = payload.slice(PREFS_CIPHER_PREFIX.length);
  const parts = rest.split(':');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return null;
  }
  try {
    const iv = toArrayBufferView(base64ToBytes(parts[0]));
    if (iv.byteLength !== AES_GCM_IV_BYTES) {
      return null;
    }
    const cipherBytes = toArrayBufferView(base64ToBytes(parts[1]));
    const aesKey = await importPrefsAesKey(ed25519PrivateKey);
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      aesKey,
      cipherBytes,
    );
    const jsonText = textDecoder.decode(new Uint8Array(decrypted));
    const parsed: unknown = JSON.parse(jsonText);
    return sanitizeNotificationPreferences(parsed, nowMs);
  } catch {
    return null;
  }
}

/**
 * Empacota as preferências cifradas em um evento Nostr substituível NIP-78.
 */
export async function encodeNotificationPrefsEvent(
  prefs: MemberNotificationPreferences,
  ed25519PrivateKey: Uint8Array,
): Promise<Event> {
  const secretKey = derivePrefsNostrSecretKey(ed25519PrivateKey);
  const content = await encryptNotificationPrefs(prefs, ed25519PrivateKey);
  return finalizeEvent(
    {
      kind: SINTETIZE_PREFS_NOSTR_KIND,
      created_at: Math.floor(Math.max(0, prefs.updatedAtMs) / 1000),
      tags: [['d', SINTETIZE_PREFS_D_TAG]],
      content,
    },
    secretKey,
  );
}

/**
 * Valida assinatura, autoria e descriptografa um evento NIP-78 de preferências.
 */
export async function decodeNotificationPrefsEvent(
  event: Event,
  ed25519PrivateKey: Uint8Array,
  nowMs: number,
): Promise<MemberNotificationPreferences | null> {
  if (event.kind !== SINTETIZE_PREFS_NOSTR_KIND || !verifyEvent(event)) {
    return null;
  }
  const expectedPubkey = getPublicKey(derivePrefsNostrSecretKey(ed25519PrivateKey));
  if (event.pubkey !== expectedPubkey) {
    return null;
  }
  const hasDTag = event.tags.some((t) => t[0] === 'd' && t[1] === SINTETIZE_PREFS_D_TAG);
  if (!hasDTag) {
    return null;
  }
  return decryptNotificationPrefs(event.content, ed25519PrivateKey, nowMs);
}

export type PushAuthAction = 'subscribe' | 'unsubscribe' | 'test';

/**
 * Cria evento efêmero assinado pela identidade comunitária do membro para autenticar chamadas ao Push Worker.
 */
export function createPushAuthEvent(
  ed25519PrivateKey: Uint8Array,
  communityId: string,
  action: PushAuthAction,
  nowMs: number = Date.now(),
): Event {
  const secretKey = deriveNostrSecretKey(ed25519PrivateKey, communityId);
  return finalizeEvent(
    {
      kind: SINTETIZE_PUSH_AUTH_KIND,
      created_at: Math.floor(nowMs / 1000),
      tags: [
        ['t', communityId],
        ['action', action],
      ],
      content: '',
    },
    secretKey,
  );
}
