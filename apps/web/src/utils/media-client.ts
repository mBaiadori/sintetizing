import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex } from '@noble/hashes/utils';
import { createBlossomPinAuthHeader, createBlossomUploadAuthHeader } from '@sintetizing/network';
import { MEDIA_MIME_MAX_BYTES, type MediaMimeType } from '@sintetizing/wire';

export const IMAGE_MAX_SIDE_PX = 1280;
export const IMAGE_WEBP_QUALITIES = [0.7, 0.58, 0.45] as const;
export const ACCEPTED_MEDIA_FILE_INPUT =
  'image/png,image/jpeg,image/webp,application/pdf,.md,.txt,.csv,.json,.bib,.ris,.docx,.xlsx,.odt,.ods,text/markdown,text/plain,text/csv,application/json';
const MEDIA_CACHE_NAME = 'sintetize-media-v1';
const STAGED_MEDIA_CACHE_NAME = 'sintetize-staged-media-v1';
const MEDIA_OVERRIDE_STORAGE_KEY = 'sintetize:media-server-url';

const MIME_TO_EXT: Readonly<Record<MediaMimeType, string>> = {
  'image/webp': 'webp',
  'image/png': 'png',
  'application/pdf': 'pdf',
  'text/markdown': 'md',
  'text/plain': 'txt',
  'text/csv': 'csv',
  'application/json': 'json',
  'application/x-bibtex': 'bib',
  'application/x-research-info-systems': 'ris',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'application/vnd.oasis.opendocument.text': 'odt',
  'application/vnd.oasis.opendocument.spreadsheet': 'ods',
};

const EXT_TO_DOC_MIME: Readonly<
  Record<
    string,
    { readonly mimeType: MediaMimeType; readonly kind: 'pdf' | 'zip' | 'text' | 'json' }
  >
> = {
  '.pdf': { mimeType: 'application/pdf', kind: 'pdf' },
  '.md': { mimeType: 'text/markdown', kind: 'text' },
  '.markdown': { mimeType: 'text/markdown', kind: 'text' },
  '.txt': { mimeType: 'text/plain', kind: 'text' },
  '.csv': { mimeType: 'text/csv', kind: 'text' },
  '.json': { mimeType: 'application/json', kind: 'json' },
  '.bib': { mimeType: 'application/x-bibtex', kind: 'text' },
  '.ris': { mimeType: 'application/x-research-info-systems', kind: 'text' },
  '.docx': {
    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    kind: 'zip',
  },
  '.xlsx': {
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    kind: 'zip',
  },
  '.odt': { mimeType: 'application/vnd.oasis.opendocument.text', kind: 'zip' },
  '.ods': { mimeType: 'application/vnd.oasis.opendocument.spreadsheet', kind: 'zip' },
};

export function getExtensionForMime(mimeType: MediaMimeType): string {
  return MIME_TO_EXT[mimeType] ?? 'bin';
}

export interface PreparedMediaFile {
  readonly bytes: Uint8Array;
  readonly sha256: string;
  readonly mimeType: MediaMimeType;
  readonly sizeBytes: number;
  readonly originalSizeBytes: number;
  readonly label: string;
}

export interface UploadedMediaResult {
  readonly sha256: string;
  readonly mimeType: MediaMimeType;
  readonly sizeBytes: number;
  readonly deduplicated: boolean;
}

export function getMediaServerOverride(): string {
  if (typeof window === 'undefined') {
    return '';
  }
  return window.localStorage.getItem(MEDIA_OVERRIDE_STORAGE_KEY)?.trim() ?? '';
}

export function setMediaServerOverride(url: string): void {
  if (typeof window === 'undefined') {
    return;
  }
  const clean = url.trim().replace(/\/+$/g, '');
  if (!clean) {
    window.localStorage.removeItem(MEDIA_OVERRIDE_STORAGE_KEY);
  } else {
    window.localStorage.setItem(MEDIA_OVERRIDE_STORAGE_KEY, clean);
  }
}

export function resolveMediaServerUrl(communityMediaServerUrl: string | null | undefined): string {
  // Preferência explícita do usuário neste dispositivo tem prioridade máxima
  const override = getMediaServerOverride();
  if (override) {
    return override;
  }
  const fromCmnt = communityMediaServerUrl?.trim().replace(/\/+$/g, '');
  if (fromCmnt) {
    return fromCmnt;
  }
  const envUrl =
    typeof import.meta !== 'undefined'
      ? (import.meta.env?.VITE_MEDIA_SERVER_URL as string | undefined)?.trim().replace(/\/+$/g, '')
      : undefined;
  if (envUrl) {
    return envUrl;
  }
  if (typeof window !== 'undefined') {
    if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
      return 'http://127.0.0.1:8787';
    }
    const host = window.location.hostname.toLowerCase();
    if (host === 'sintetize.app') {
      return 'https://media.sintetize.app';
    }
    if (
      (typeof import.meta !== 'undefined' && import.meta.env?.DEV) ||
      host.endsWith('.trycloudflare.com') ||
      host.endsWith('.sintetize.app')
    ) {
      return `${window.location.origin}/media`;
    }
  }
  return '';
}

function stripFileExtension(name: string): string {
  return name.replace(/\.[a-z0-9]{1,6}$/i, '').trim();
}

const AVATAR_SIZE_PX = 256;
const AVATAR_MAX_BYTES = 128 * 1024;
const AVATAR_WEBP_QUALITIES = [0.78, 0.65, 0.5] as const;

async function canvasToWebpBytes(
  bitmap: ImageBitmap,
  targetWidth: number,
  targetHeight: number,
  quality: number,
  sourceCrop?: { readonly sx: number; readonly sy: number; readonly sSize: number },
): Promise<Uint8Array> {
  if (typeof OffscreenCanvas !== 'undefined') {
    const canvas = new OffscreenCanvas(targetWidth, targetHeight);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Contexto 2D indisponível para compressão de imagem.');
    }
    if (sourceCrop) {
      ctx.drawImage(
        bitmap,
        sourceCrop.sx,
        sourceCrop.sy,
        sourceCrop.sSize,
        sourceCrop.sSize,
        0,
        0,
        targetWidth,
        targetHeight,
      );
    } else {
      ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
    }
    const blob = await canvas.convertToBlob({ type: 'image/webp', quality });
    return new Uint8Array(await blob.arrayBuffer());
  }

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Contexto 2D indisponível para compressão de imagem.');
  }
  if (sourceCrop) {
    ctx.drawImage(
      bitmap,
      sourceCrop.sx,
      sourceCrop.sy,
      sourceCrop.sSize,
      sourceCrop.sSize,
      0,
      0,
      targetWidth,
      targetHeight,
    );
  } else {
    ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
  }
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, 'image/webp', quality),
  );
  if (!blob) {
    throw new Error('Navegador não suportou codificação WebP.');
  }
  return new Uint8Array(await blob.arrayBuffer());
}

function detectDocumentSpec(
  file: File,
): { readonly mimeType: MediaMimeType; readonly kind: 'pdf' | 'zip' | 'text' | 'json' } | null {
  const lower = file.name.toLowerCase();
  for (const [ext, spec] of Object.entries(EXT_TO_DOC_MIME)) {
    if (lower.endsWith(ext)) {
      return spec;
    }
  }
  for (const spec of Object.values(EXT_TO_DOC_MIME)) {
    if (file.type === spec.mimeType) {
      return spec;
    }
  }
  return null;
}

const stagedMediaBySha = new Map<string, PreparedMediaFile>();

function stagedCacheRequestUrl(sha256Hex: string): string {
  return `https://staged.sintetize.local/${sha256Hex.trim().toLowerCase()}`;
}

/**
 * Prepara a mídia localmente e persiste em RAM + Cache API até o envio efetivo do documento
 * (sobrevive a recarregamentos de página enquanto o usuário edita rascunhos locais).
 */
export async function stageMediaFileForUpload(file: File): Promise<PreparedMediaFile> {
  const prepared = await prepareMediaFileForUpload(file);
  stagedMediaBySha.set(prepared.sha256, prepared);
  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(STAGED_MEDIA_CACHE_NAME);
      const body = new Uint8Array(prepared.bytes).buffer;
      await cache.put(
        stagedCacheRequestUrl(prepared.sha256),
        new Response(body, {
          headers: {
            'Content-Type': prepared.mimeType,
            'X-Sintetize-Label': encodeURIComponent(prepared.label),
            'X-Sintetize-Original-Size': String(prepared.originalSizeBytes),
          },
        }),
      );
    } catch {
      // Cache API indisponível — fallback em memória continua ativo
    }
  }
  return prepared;
}

export function getStagedMediaFile(sha256Hex: string): PreparedMediaFile | undefined {
  return stagedMediaBySha.get(sha256Hex.trim().toLowerCase());
}

export async function loadStagedMediaFile(
  sha256Hex: string,
): Promise<PreparedMediaFile | undefined> {
  const cleanSha = sha256Hex.trim().toLowerCase();
  const inMemory = stagedMediaBySha.get(cleanSha);
  if (inMemory) {
    return inMemory;
  }
  if (typeof caches === 'undefined') {
    return undefined;
  }
  try {
    const cache = await caches.open(STAGED_MEDIA_CACHE_NAME);
    const cached = await cache.match(stagedCacheRequestUrl(cleanSha));
    if (!cached) {
      return undefined;
    }
    const bytes = new Uint8Array(await cached.arrayBuffer());
    const computedSha = bytesToHex(sha256(bytes));
    if (computedSha !== cleanSha) {
      await cache.delete(stagedCacheRequestUrl(cleanSha));
      return undefined;
    }
    const mimeRaw = cached.headers.get('Content-Type') ?? '';
    if (!Object.prototype.hasOwnProperty.call(MEDIA_MIME_MAX_BYTES, mimeRaw)) {
      return undefined;
    }
    const rawLabel = cached.headers.get('X-Sintetize-Label');
    const label = rawLabel ? decodeURIComponent(rawLabel) : 'Anexo';
    const rawOrig = Number(cached.headers.get('X-Sintetize-Original-Size'));
    const originalSizeBytes = Number.isFinite(rawOrig) && rawOrig > 0 ? rawOrig : bytes.length;
    const restored: PreparedMediaFile = {
      bytes,
      sha256: cleanSha,
      mimeType: mimeRaw as MediaMimeType,
      sizeBytes: bytes.length,
      originalSizeBytes,
      label,
    };
    stagedMediaBySha.set(cleanSha, restored);
    return restored;
  } catch {
    return undefined;
  }
}

export function clearStagedMediaFile(sha256Hex: string): void {
  const cleanSha = sha256Hex.trim().toLowerCase();
  stagedMediaBySha.delete(cleanSha);
  if (typeof caches !== 'undefined') {
    void caches
      .open(STAGED_MEDIA_CACHE_NAME)
      .then((cache) => cache.delete(stagedCacheRequestUrl(cleanSha)))
      .catch(() => {});
  }
}

/**
 * Comprime imagens no navegador (máx. 1280px, WebP 0.70 sem EXIF/GPS, teto 500 KB)
 * ou valida documentos intactos (PDF, MD, TXT, CSV, DOCX, XLSX, ODT, ODS) e calcula o SHA-256 final.
 */
/**
 * Recorta ao centro (1:1), redimensiona para 256x256 e converte para WebP sem EXIF.
 */
export async function prepareAvatarFileForUpload(file: File): Promise<PreparedMediaFile> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Selecione uma imagem válida (PNG, JPG ou WebP) para o avatar.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    const sSize = Math.min(bitmap.width, bitmap.height);
    const sx = Math.floor((bitmap.width - sSize) / 2);
    const sy = Math.floor((bitmap.height - sSize) / 2);
    const side = Math.min(AVATAR_SIZE_PX, sSize);

    let chosenBytes: Uint8Array | null = null;
    for (const quality of AVATAR_WEBP_QUALITIES) {
      const candidate = await canvasToWebpBytes(bitmap, side, side, quality, { sx, sy, sSize });
      if (candidate.length <= AVATAR_MAX_BYTES) {
        chosenBytes = candidate;
        break;
      }
    }
    if (!chosenBytes) {
      throw new Error('O avatar excedeu o limite de 128 KB mesmo após compressão WebP.');
    }
    return {
      bytes: chosenBytes,
      sha256: bytesToHex(sha256(chosenBytes)),
      mimeType: 'image/webp',
      sizeBytes: chosenBytes.length,
      originalSizeBytes: file.size,
      label: 'avatar.webp',
    };
  } finally {
    bitmap.close();
  }
}

export async function prepareMediaFileForUpload(file: File): Promise<PreparedMediaFile> {
  const originalSizeBytes = file.size;
  const docSpec = detectDocumentSpec(file);

  if (docSpec) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (bytes.length < 1) {
      throw new Error('O arquivo selecionado está vazio.');
    }
    if (docSpec.kind === 'pdf') {
      const hasPdfMagic =
        bytes.length >= 5 &&
        bytes[0] === 0x25 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x44 &&
        bytes[3] === 0x46 &&
        bytes[4] === 0x2d;
      if (!hasPdfMagic) {
        throw new Error('O arquivo selecionado não possui assinatura PDF válida (%PDF-).');
      }
    } else if (docSpec.kind === 'zip') {
      const hasZipMagic =
        bytes.length >= 4 &&
        bytes[0] === 0x50 &&
        bytes[1] === 0x4b &&
        bytes[2] === 0x03 &&
        bytes[3] === 0x04;
      if (!hasZipMagic) {
        throw new Error('Documento Office/ODF inválido: assinatura ZIP (PK) ausente.');
      }
    } else {
      for (let i = 0; i < bytes.length; i += 1) {
        if (bytes[i] === 0x00) {
          throw new Error('Arquivo de texto inválido: contém bytes binários nulos.');
        }
      }
      let decoded: string;
      try {
        decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
      } catch {
        throw new Error('Arquivo de texto deve estar codificado em UTF-8 válido.');
      }
      if (docSpec.kind === 'json') {
        try {
          JSON.parse(decoded);
        } catch {
          throw new Error('Arquivo JSON inválido: sintaxe malformada.');
        }
      }
    }

    const maxBytes = MEDIA_MIME_MAX_BYTES[docSpec.mimeType];
    if (bytes.length > maxBytes) {
      const limitLabel =
        maxBytes >= 1024 * 1024
          ? `${(maxBytes / (1024 * 1024)).toFixed(0)} MB`
          : `${Math.round(maxBytes / 1024)} KB`;
      throw new Error(
        `O arquivo possui ${(bytes.length / 1024).toFixed(0)} KB e excede o limite de ${limitLabel}.`,
      );
    }

    return {
      bytes,
      sha256: bytesToHex(sha256(bytes)),
      mimeType: docSpec.mimeType,
      sizeBytes: bytes.length,
      originalSizeBytes,
      label: file.name.trim() || `Documento.${getExtensionForMime(docSpec.mimeType)}`,
    };
  }

  if (!file.type.startsWith('image/')) {
    throw new Error(
      'Formato não suportado. Envie imagens (PNG/JPG/WebP) ou documentos (PDF, MD, TXT, CSV, JSON, BIB, RIS, DOCX, XLSX, ODT, ODS).',
    );
  }

  // Preserva PNGs até 2 MB sem compressão lossy (útil para gráficos, diagramas e capturas técnicas)
  if (file.type === 'image/png' || file.name.toLowerCase().endsWith('.png')) {
    const rawPng = new Uint8Array(await file.arrayBuffer());
    const hasPngMagic =
      rawPng.length >= 8 &&
      rawPng[0] === 0x89 &&
      rawPng[1] === 0x50 &&
      rawPng[2] === 0x4e &&
      rawPng[3] === 0x47 &&
      rawPng[4] === 0x0d &&
      rawPng[5] === 0x0a &&
      rawPng[6] === 0x1a &&
      rawPng[7] === 0x0a;
    if (hasPngMagic && rawPng.length <= MEDIA_MIME_MAX_BYTES['image/png']) {
      return {
        bytes: rawPng,
        sha256: bytesToHex(sha256(rawPng)),
        mimeType: 'image/png',
        sizeBytes: rawPng.length,
        originalSizeBytes,
        label: stripFileExtension(file.name) || 'Imagem PNG',
      };
    }
  }

  const bitmap = await createImageBitmap(file);
  try {
    const maxSide = Math.max(bitmap.width, bitmap.height);
    const scale = maxSide > IMAGE_MAX_SIDE_PX ? IMAGE_MAX_SIDE_PX / maxSide : 1;
    const targetWidth = Math.max(1, Math.round(bitmap.width * scale));
    const targetHeight = Math.max(1, Math.round(bitmap.height * scale));
    const maxWebp = MEDIA_MIME_MAX_BYTES['image/webp'];

    let chosenBytes: Uint8Array | null = null;
    for (const quality of IMAGE_WEBP_QUALITIES) {
      const candidate = await canvasToWebpBytes(bitmap, targetWidth, targetHeight, quality);
      if (candidate.length <= maxWebp) {
        chosenBytes = candidate;
        break;
      }
    }

    if (!chosenBytes) {
      throw new Error(
        'Mesmo após compressão WebP (1280px), a imagem excedeu o limite máximo de 500 KB.',
      );
    }

    return {
      bytes: chosenBytes,
      sha256: bytesToHex(sha256(chosenBytes)),
      mimeType: 'image/webp',
      sizeBytes: chosenBytes.length,
      originalSizeBytes,
      label: stripFileExtension(file.name) || 'Imagem',
    };
  } finally {
    bitmap.close();
  }
}

/**
 * Verifica deduplicação via `HEAD /<sha256>` e envia via `PUT /upload` assinado (Blossom).
 */
export async function uploadPreparedMedia(params: {
  readonly serverUrl: string;
  readonly prepared: PreparedMediaFile;
  readonly ed25519PrivateKey: Uint8Array;
  readonly communityId: string;
}): Promise<UploadedMediaResult> {
  const baseUrl = params.serverUrl.trim().replace(/\/+$/g, '');
  if (!baseUrl) {
    throw new Error('Nenhum servidor de mídia configurado para esta comunidade.');
  }

  try {
    const headRes = await fetch(`${baseUrl}/${params.prepared.sha256}`, {
      method: 'HEAD',
    });
    if (headRes.ok) {
      return {
        sha256: params.prepared.sha256,
        mimeType: params.prepared.mimeType,
        sizeBytes: params.prepared.sizeBytes,
        deduplicated: true,
      };
    }
  } catch {
    // Segue para tentativa explícita de PUT caso HEAD não seja alcançável por CORS/proxy
  }

  const authHeader = createBlossomUploadAuthHeader(
    params.ed25519PrivateKey,
    params.communityId,
    params.prepared.sha256,
  );

  const payloadBuffer = new Uint8Array(params.prepared.bytes).buffer;
  let putRes: Response;
  try {
    putRes = await fetch(`${baseUrl}/upload`, {
      method: 'PUT',
      headers: {
        Authorization: authHeader,
        'Content-Type': params.prepared.mimeType,
      },
      body: payloadBuffer,
    });
  } catch {
    throw new Error(
      `Não foi possível conectar ao servidor de mídia (${baseUrl}). Rode "pnpm dev:media" na raiz do projeto ou configure a URL na aba Arquivos.`,
    );
  }

  if (!putRes.ok) {
    let reason = `HTTP ${putRes.status}`;
    try {
      const errJson = (await putRes.json()) as { readonly error?: string };
      if (errJson.error) {
        reason = errJson.error;
      }
    } catch {
      // ignora erro de parse
    }
    throw new Error(`Falha ao enviar mídia para ${baseUrl}: ${reason}`);
  }

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(MEDIA_CACHE_NAME);
      await cache.put(
        `${baseUrl}/${params.prepared.sha256}`,
        new Response(new Uint8Array(params.prepared.bytes).buffer, {
          status: 200,
          headers: {
            'Content-Type': params.prepared.mimeType,
            'Cache-Control': 'public, max-age=31536000, immutable',
          },
        }),
      );
    } catch {
      // ignora erro de cota
    }
  }

  const result = (await putRes.json()) as {
    readonly sha256?: string;
    readonly deduplicated?: boolean;
  };

  return {
    sha256: result.sha256 ?? params.prepared.sha256,
    mimeType: params.prepared.mimeType,
    sizeBytes: params.prepared.sizeBytes,
    deduplicated: Boolean(result.deduplicated),
  };
}

/**
 * Notifica o servidor de mídia com o pacote `.stze`/`.cmnt` assinado para fixar hashes (`pinning`)
 * e atualizar `MEDIA_ORPHAN_DAYS` quando aplicável. Falha silenciosamente em modo offline.
 */
export async function notifyMediaServerPin(
  serverUrl: string,
  signedPacketBytes: Uint8Array,
  auth?: { readonly communityId: string; readonly ed25519PrivateKey: Uint8Array },
): Promise<void> {
  const baseUrl = serverUrl.trim().replace(/\/+$/g, '');
  if (!baseUrl) {
    return;
  }
  try {
    const body = new Uint8Array(signedPacketBytes).buffer;
    const headers: Record<string, string> = { 'Content-Type': 'application/octet-stream' };
    if (auth) {
      const docIdHex = bytesToHex(sha256(signedPacketBytes));
      headers['Authorization'] = createBlossomPinAuthHeader(
        auth.ed25519PrivateKey,
        auth.communityId,
        docIdHex,
      );
    }
    await fetch(`${baseUrl}/pin`, {
      method: 'POST',
      headers,
      body,
    });
  } catch {
    // Local-first: não bloqueia publicação quando offline
  }
}

/**
 * Baixa a mídia, verifica integridade criptográfica (`SHA-256(bytes) === sha256`)
 * e cacheia localmente no navegador via Cache API.
 */
export async function fetchVerifiedMediaBytes(
  serverUrl: string,
  sha256Hex: string,
): Promise<Uint8Array> {
  const cleanSha = sha256Hex.trim().toLowerCase();
  const baseUrl = serverUrl.trim().replace(/\/+$/g, '');
  if (!baseUrl) {
    throw new Error('Servidor de mídia não configurado.');
  }
  const url = `${baseUrl}/${cleanSha}`;

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(MEDIA_CACHE_NAME);
      const cached = await cache.match(url);
      if (cached && cached.ok) {
        const cachedBytes = new Uint8Array(await cached.arrayBuffer());
        if (bytesToHex(sha256(cachedBytes)) === cleanSha) {
          return cachedBytes;
        }
        await cache.delete(url);
      }
    } catch {
      // ignora erro de Cache API em contextos restritos
    }
  }

  const res = await fetch(url, { method: 'GET' });
  if (res.status === 410) {
    throw new Error('Mídia removida ou indisponível neste servidor (410).');
  }
  if (!res.ok) {
    throw new Error(`Arquivo indisponível (HTTP ${res.status}).`);
  }

  const bytes = new Uint8Array(await res.arrayBuffer());
  const actualSha = bytesToHex(sha256(bytes));
  if (actualSha !== cleanSha) {
    throw new Error(
      `Falha de integridade: hash recebido (${actualSha.slice(0, 12)}) difere de ${cleanSha.slice(0, 12)}.`,
    );
  }

  if (typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(MEDIA_CACHE_NAME);
      await cache.put(
        url,
        new Response(new Uint8Array(bytes).buffer, {
          status: 200,
          headers: {
            'Content-Type': res.headers.get('Content-Type') || 'application/octet-stream',
            'Cache-Control': 'public, max-age=31536000, immutable',
          },
        }),
      );
    } catch {
      // ignora erro de cota do cache
    }
  }

  return bytes;
}
