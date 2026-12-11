import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { MEDIA_MIME_MAX_BYTES, type MediaMimeType } from '@sintetizing/wire';
import { type Event, verifyEvent } from 'nostr-tools';

export const BLOSSOM_AUTH_KIND = 24242;
const MAX_AUTH_WINDOW_SECONDS = 600;
const HEX_64_REGEX = /^[0-9a-f]{64}$/;

export interface VerifiedUploadAuth {
  readonly pubkey: string;
  readonly eventId: string;
  readonly communityId: string;
  readonly expirationSec: number;
}

/**
 * Calcula o SHA-256 em hexadecimal minúsculo (64 chars).
 */
export function computeSha256Hex(bytes: Uint8Array): string {
  return bytesToHex(sha256(bytes));
}

/**
 * Normaliza e valida um identificador SHA-256 hexadecimal (opcionalmente com extensão, estilo Blossom).
 */
export function parseSha256PathParam(rawParam: string): string | null {
  const clean = rawParam
    .trim()
    .replace(/\.[a-z0-9]+$/i, '')
    .toLowerCase();
  return HEX_64_REGEX.test(clean) ? clean : null;
}

const ZIP_OFFICE_MIMES: ReadonlySet<MediaMimeType> = new Set([
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.oasis.opendocument.text',
  'application/vnd.oasis.opendocument.spreadsheet',
]);

const TEXT_DOC_MIMES: ReadonlySet<MediaMimeType> = new Set([
  'text/markdown',
  'text/plain',
  'text/csv',
  'application/x-bibtex',
  'application/x-research-info-systems',
]);

function normalizeContentType(raw: string | null | undefined): string {
  if (!raw) {
    return '';
  }
  return (raw.split(';')[0] ?? '').trim().toLowerCase();
}

function decodeUtf8Text(bytes: Uint8Array): string | null {
  for (let i = 0; i < bytes.length; i += 1) {
    if (bytes[i] === 0x00) {
      return null;
    }
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

function isValidJsonText(bytes: Uint8Array): boolean {
  const text = decodeUtf8Text(bytes);
  if (text === null) {
    return false;
  }
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

/**
 * Detecta e valida o MIME real pelos magic bytes / conteúdo do arquivo
 * (exige correspondência com o Content-Type declarado para Office/ODF, JSON e textos estruturados).
 */
export function inspectMagicBytes(
  bytes: Uint8Array,
  declaredContentType?: string | null,
): MediaMimeType | null {
  // WebP: "RIFF" <4B size> "WEBP"
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }

  // PNG: \x89PNG\r\n\x1a\n
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }

  // PDF: "%PDF-"
  if (
    bytes.length >= 5 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46 &&
    bytes[4] === 0x2d
  ) {
    return 'application/pdf';
  }

  const declared = normalizeContentType(declaredContentType);

  // Office Open XML (.docx, .xlsx) e OpenDocument (.odt, .ods): assinatura ZIP PK\x03\x04
  if (
    bytes.length >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    bytes[2] === 0x03 &&
    bytes[3] === 0x04 &&
    ZIP_OFFICE_MIMES.has(declared as MediaMimeType)
  ) {
    return declared as MediaMimeType;
  }

  // JSON: UTF-8 estrito + sintaxe JSON válida
  if (declared === 'application/json' && isValidJsonText(bytes)) {
    return 'application/json';
  }

  // Documentos de texto (.md, .txt, .csv, .bib, .ris): UTF-8 estrito sem bytes nulos
  if (TEXT_DOC_MIMES.has(declared as MediaMimeType) && decodeUtf8Text(bytes) !== null) {
    return declared as MediaMimeType;
  }

  return null;
}

export function getMaxAllowedUploadBytes(): number {
  let max = 0;
  for (const limit of Object.values(MEDIA_MIME_MAX_BYTES)) {
    if (limit > max) {
      max = limit;
    }
  }
  return max;
}

function decodeBase64Utf8(b64: string): string {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
}

function findTagValue(tags: readonly string[][], name: string): string | null {
  for (const tag of tags) {
    if (tag[0] === name && typeof tag[1] === 'string') {
      return tag[1];
    }
  }
  return null;
}

/**
 * Valida cabeçalho `Authorization: Nostr <base64>` (Blossom kind 24242)
 * exigindo assinatura válida, ação "upload", hash x === expectedSha256,
 * comunidade "c" não vazia e expiração curta.
 */
export function verifyBlossomUploadAuth(
  authHeader: string | null,
  expectedSha256: string,
  nowMs: number,
): VerifiedUploadAuth {
  if (!authHeader || !authHeader.startsWith('Nostr ')) {
    throw new Error('Cabeçalho Authorization: Nostr <base64> obrigatório para upload.');
  }

  const rawB64 = authHeader.slice('Nostr '.length).trim();
  if (!rawB64) {
    throw new Error('Token Nostr vazio.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(decodeBase64Utf8(rawB64));
  } catch {
    throw new Error('Autorização Nostr malformada (Base64/JSON inválido).');
  }

  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Evento de autorização Nostr inválido.');
  }

  const event = parsed as Event;
  if (event.kind !== BLOSSOM_AUTH_KIND) {
    throw new Error(`Kind inválido para autorização Blossom: esperado ${BLOSSOM_AUTH_KIND}.`);
  }
  if (!verifyEvent(event)) {
    throw new Error('Assinatura do evento Nostr de autorização inválida.');
  }

  const action = findTagValue(event.tags, 't');
  if (action !== 'upload') {
    throw new Error("Tag ['t', 'upload'] obrigatória na autorização Blossom.");
  }

  const tagHash = findTagValue(event.tags, 'x')?.toLowerCase();
  if (tagHash !== expectedSha256) {
    throw new Error("Hash ['x'] da autorização não confere com o SHA-256 real do arquivo.");
  }

  const communityId = findTagValue(event.tags, 'c')?.trim() ?? '';
  if (communityId.length < 1 || communityId.length > 128) {
    throw new Error("Tag ['c', communityId] obrigatória para escopo da comunidade.");
  }

  const expRaw = findTagValue(event.tags, 'expiration');
  const expirationSec = expRaw ? Number(expRaw) : Number.NaN;
  const nowSec = Math.floor(nowMs / 1000);
  if (!Number.isInteger(expirationSec) || expirationSec <= nowSec) {
    throw new Error('Autorização Blossom expirada.');
  }
  if (expirationSec > nowSec + MAX_AUTH_WINDOW_SECONDS) {
    throw new Error('Janela de expiração da autorização excede o limite de 10 minutos.');
  }

  return {
    pubkey: event.pubkey,
    eventId: event.id,
    communityId,
    expirationSec,
  };
}

/**
 * Comparação em tempo constante para tokens administrativos.
 */
export function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}
