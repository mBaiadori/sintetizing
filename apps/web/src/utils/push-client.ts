import {
  createDefaultNotificationPreferences,
  type MemberNotificationPreferences,
  sanitizeNotificationPreferences,
} from '@sintetizing/domain';
import { bytesToBase64, createPushAuthEvent, type PushAuthAction } from '@sintetizing/network';
import type { LocalIdentity } from '@sintetizing/storage';

const PUSH_OVERRIDE_KEY = 'sintetize:push-server-override:v1';
const PUSH_PREFS_STORAGE_KEY = 'sintetize:notification-prefs:v1';
const PUSH_DEVICE_ID_KEY = 'sintetize:push-device-id:v1';

const textEncoder = new TextEncoder();

export function getPushServerOverride(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  try {
    return window.localStorage.getItem(PUSH_OVERRIDE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function setPushServerOverride(rawUrl: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  const clean = normalizeHttpBaseUrl(rawUrl);
  try {
    if (!clean) {
      window.localStorage.removeItem(PUSH_OVERRIDE_KEY);
    } else {
      window.localStorage.setItem(PUSH_OVERRIDE_KEY, clean);
    }
  } catch {
    // Ignora falha de cota/modo privado
  }
}

function normalizeHttpBaseUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed) {
    return '';
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '';
    }
    return parsed.origin + parsed.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

/**
 * Resolve a URL HTTP(S) do Push Worker: override local, mesma origem em dev/túnel,
 * ou derivada do primeiro relay WS(S) em produção.
 */
export function resolvePushServerUrl(
  relays: readonly string[],
  overrideRaw: string = getPushServerOverride(),
): string | null {
  const override = normalizeHttpBaseUrl(overrideRaw);
  if (override) {
    return override;
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '[::1]' ||
      host.endsWith('.trycloudflare.com') ||
      host === 'sintetize.app' ||
      host.endsWith('.sintetize.app')
    ) {
      return window.location.origin;
    }
  }
  for (const relay of relays) {
    const trimmed = relay.trim().replace(/\/+$/, '');
    if (trimmed.startsWith('wss://')) {
      return `https://${trimmed.slice('wss://'.length)}`;
    }
    if (trimmed.startsWith('ws://')) {
      return `http://${trimmed.slice('ws://'.length)}`;
    }
  }
  return null;
}

export function loadLocalNotificationPrefs(nowMs: number): MemberNotificationPreferences {
  const detectedTimezone =
    typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : undefined;
  const fallback = createDefaultNotificationPreferences(nowMs, detectedTimezone);
  if (typeof window === 'undefined') {
    return fallback;
  }
  try {
    const raw = window.localStorage.getItem(PUSH_PREFS_STORAGE_KEY);
    if (!raw) {
      return fallback;
    }
    const parsed: unknown = JSON.parse(raw);
    return sanitizeNotificationPreferences(parsed, nowMs);
  } catch {
    return fallback;
  }
}

export function saveLocalNotificationPrefs(prefs: MemberNotificationPreferences): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(PUSH_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignora falha de cota/modo privado
  }
}

export function getOrCreateDeviceIdHash(): string {
  if (typeof window === 'undefined') {
    return 'ssr-device';
  }
  try {
    const existing = window.localStorage.getItem(PUSH_DEVICE_ID_KEY)?.trim();
    if (existing) {
      return existing;
    }
  } catch {
    // Continua gerando em memória
  }

  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  const generated = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  try {
    window.localStorage.setItem(PUSH_DEVICE_ID_KEY, generated);
  } catch {
    // Ignora falha de cota/modo privado
  }
  return generated;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = atob(base64);
  const output = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    output[i] = rawData.charCodeAt(i);
  }
  return output;
}

function buildPushAuthHeader(
  identity: LocalIdentity,
  communityId: string,
  action: PushAuthAction,
): string {
  const event = createPushAuthEvent(identity.privateKey, communityId, action);
  const encoded = bytesToBase64(textEncoder.encode(JSON.stringify(event)));
  return `Nostr ${encoded}`;
}

async function readErrorMessage(response: Response): Promise<string> {
  try {
    const parsed: unknown = await response.json();
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'error' in parsed &&
      typeof (parsed as { error: unknown }).error === 'string'
    ) {
      return (parsed as { error: string }).error;
    }
  } catch {
    // Fallback por status HTTP
  }
  return `Erro HTTP ${response.status}`;
}

export async function fetchVapidPublicKey(baseUrl: string): Promise<string> {
  const res = await fetch(`${baseUrl}/push/vapid-public-key`);
  if (!res.ok) {
    throw new Error(await readErrorMessage(res));
  }
  const parsed: unknown = await res.json();
  if (
    typeof parsed !== 'object' ||
    parsed === null ||
    !('publicKey' in parsed) ||
    typeof (parsed as { publicKey: unknown }).publicKey !== 'string'
  ) {
    throw new Error('Resposta inválida ao buscar chave VAPID.');
  }
  return (parsed as { publicKey: string }).publicKey;
}

export async function registerPushSubscription(params: {
  readonly baseUrl: string;
  readonly identity: LocalIdentity;
  readonly communityId: string;
  readonly deviceIdHash: string;
  readonly subscription: PushSubscription;
  readonly preferences: MemberNotificationPreferences;
}): Promise<void> {
  const res = await fetch(`${params.baseUrl}/push/subscriptions`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: buildPushAuthHeader(params.identity, params.communityId, 'subscribe'),
    },
    body: JSON.stringify({
      communityId: params.communityId,
      deviceIdHash: params.deviceIdHash,
      subscription: params.subscription.toJSON(),
      preferences: params.preferences,
    }),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res));
  }
}

export async function unregisterPushSubscription(params: {
  readonly baseUrl: string;
  readonly identity: LocalIdentity;
  readonly communityId: string;
  readonly deviceIdHash: string;
}): Promise<void> {
  const res = await fetch(`${params.baseUrl}/push/subscriptions`, {
    method: 'DELETE',
    headers: {
      'content-type': 'application/json',
      authorization: buildPushAuthHeader(params.identity, params.communityId, 'unsubscribe'),
    },
    body: JSON.stringify({
      communityId: params.communityId,
      deviceIdHash: params.deviceIdHash,
    }),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res));
  }
}

export async function sendTestPush(params: {
  readonly baseUrl: string;
  readonly identity: LocalIdentity;
  readonly communityId: string;
  readonly deviceIdHash: string;
}): Promise<void> {
  const res = await fetch(`${params.baseUrl}/push/test`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      authorization: buildPushAuthHeader(params.identity, params.communityId, 'test'),
    },
    body: JSON.stringify({
      communityId: params.communityId,
      deviceIdHash: params.deviceIdHash,
    }),
  });
  if (!res.ok) {
    throw new Error(await readErrorMessage(res));
  }
}
