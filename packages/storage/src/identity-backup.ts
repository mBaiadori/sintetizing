import * as ed25519 from '@noble/ed25519';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import type { LocalIdentity } from './types.js';

export const IDENTITY_BACKUP_FORMAT = 'sintetize-identity-backup-v1';
export const MIN_BACKUP_PASSPHRASE_LENGTH = 8;
const PBKDF2_ITERATIONS = 310_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder('utf-8', { fatal: true });

export interface EncryptedIdentityBackupEnvelope {
  readonly format: typeof IDENTITY_BACKUP_FORMAT;
  readonly version: 1;
  readonly publicKeyHex: string;
  readonly kdf: 'PBKDF2-SHA256';
  readonly iterations: number;
  readonly saltHex: string;
  readonly ivHex: string;
  readonly cipher: 'AES-GCM-256';
  readonly ciphertextHex: string;
  readonly exportedAtMs: number;
}

export interface ImportedIdentityPayload {
  readonly displayName: string;
  readonly privateKey: Uint8Array;
  readonly publicKey: Uint8Array;
  readonly publicKeyHex: string;
  readonly createdAtMs: number;
  readonly avatarSha256?: string | null | undefined;
  readonly contactEmail?: string | null | undefined;
  readonly contactPhone?: string | null | undefined;
}

function getWebCrypto(): Crypto {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj || !cryptoObj.subtle) {
    throw new Error('WebCrypto indisponível neste ambiente.');
  }
  return cryptoObj;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  usage: 'encrypt' | 'decrypt',
): Promise<CryptoKey> {
  const cryptoObj = getWebCrypto();
  const baseKey = await cryptoObj.subtle.importKey(
    'raw',
    textEncoder.encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return cryptoObj.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: new Uint8Array(salt),
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    [usage],
  );
}

/**
 * Exporta a identidade local Ed25519 em JSON cifrado com AES-GCM-256 + PBKDF2-SHA256.
 * A chave privada nunca sai em texto claro.
 */
export async function exportEncryptedIdentityBackup(
  identity: LocalIdentity,
  passphrase: string,
  nowMs = Date.now(),
): Promise<string> {
  const cleanPass = passphrase.trim();
  if (cleanPass.length < MIN_BACKUP_PASSPHRASE_LENGTH) {
    throw new Error(
      `A senha do backup precisa ter pelo menos ${MIN_BACKUP_PASSPHRASE_LENGTH} caracteres.`,
    );
  }
  if (identity.privateKey.length !== 32 || identity.publicKey.length !== 32) {
    throw new Error('Identidade local inválida para exportação.');
  }

  const cryptoObj = getWebCrypto();
  const salt = cryptoObj.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = cryptoObj.getRandomValues(new Uint8Array(IV_BYTES));
  const aesKey = await deriveAesKey(cleanPass, salt, PBKDF2_ITERATIONS, 'encrypt');

  const secretPayload = JSON.stringify({
    displayName: identity.displayName,
    privateKeyHex: bytesToHex(identity.privateKey),
    createdAtMs: identity.createdAtMs,
    avatarSha256: identity.avatarSha256 ?? null,
    contactEmail: identity.contactEmail ?? null,
    contactPhone: identity.contactPhone ?? null,
  });

  const cipherBuffer = await cryptoObj.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: new Uint8Array(iv),
      additionalData: textEncoder.encode(`${IDENTITY_BACKUP_FORMAT}:${identity.publicKeyHex}`),
    },
    aesKey,
    textEncoder.encode(secretPayload),
  );

  const envelope: EncryptedIdentityBackupEnvelope = {
    format: IDENTITY_BACKUP_FORMAT,
    version: 1,
    publicKeyHex: identity.publicKeyHex,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    saltHex: bytesToHex(salt),
    ivHex: bytesToHex(iv),
    cipher: 'AES-GCM-256',
    ciphertextHex: bytesToHex(new Uint8Array(cipherBuffer)),
    exportedAtMs: nowMs,
  };

  return `${JSON.stringify(envelope, null, 2)}\n`;
}

/**
 * Valida e decifra um backup `sintetize-identity-backup-v1`, verificando que
 * a chave pública derivada da chave privada corresponde exatamente ao envelope.
 */
export async function decryptIdentityBackup(
  rawJson: string,
  passphrase: string,
): Promise<ImportedIdentityPayload> {
  const cleanPass = passphrase.trim();
  if (!cleanPass) {
    throw new Error('Informe a senha do arquivo de backup.');
  }
  if (rawJson.length > 65_536) {
    throw new Error('Arquivo de backup excede o tamanho máximo esperado.');
  }

  let parsedUnknown: unknown;
  try {
    parsedUnknown = JSON.parse(rawJson);
  } catch {
    throw new Error('Arquivo de backup inválido: JSON malformado.');
  }
  if (typeof parsedUnknown !== 'object' || parsedUnknown === null || Array.isArray(parsedUnknown)) {
    throw new Error('Arquivo de backup inválido: estrutura desconhecida.');
  }

  const env = parsedUnknown as Record<string, unknown>;
  if (
    env['format'] !== IDENTITY_BACKUP_FORMAT ||
    env['version'] !== 1 ||
    env['kdf'] !== 'PBKDF2-SHA256' ||
    env['cipher'] !== 'AES-GCM-256'
  ) {
    throw new Error('Formato de backup não suportado.');
  }

  const publicKeyHex =
    typeof env['publicKeyHex'] === 'string' ? env['publicKeyHex'].trim().toLowerCase() : '';
  const saltHex = typeof env['saltHex'] === 'string' ? env['saltHex'].trim().toLowerCase() : '';
  const ivHex = typeof env['ivHex'] === 'string' ? env['ivHex'].trim().toLowerCase() : '';
  const ciphertextHex =
    typeof env['ciphertextHex'] === 'string' ? env['ciphertextHex'].trim().toLowerCase() : '';
  const iterations = typeof env['iterations'] === 'number' ? env['iterations'] : 0;

  if (
    !/^[0-9a-f]{64}$/.test(publicKeyHex) ||
    !/^[0-9a-f]{32}$/.test(saltHex) ||
    !/^[0-9a-f]{24}$/.test(ivHex) ||
    !/^[0-9a-f]+$/.test(ciphertextHex) ||
    ciphertextHex.length % 2 !== 0 ||
    !Number.isInteger(iterations) ||
    iterations < 100_000 ||
    iterations > 2_000_000
  ) {
    throw new Error('Metadados criptográficos do backup corrompidos ou fora do padrão.');
  }

  const salt = hexToBytes(saltHex);
  const iv = hexToBytes(ivHex);
  const ciphertext = hexToBytes(ciphertextHex);
  const aesKey = await deriveAesKey(cleanPass, salt, iterations, 'decrypt');

  let plainBuffer: ArrayBuffer;
  try {
    plainBuffer = await getWebCrypto().subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: new Uint8Array(iv),
        additionalData: textEncoder.encode(`${IDENTITY_BACKUP_FORMAT}:${publicKeyHex}`),
      },
      aesKey,
      new Uint8Array(ciphertext),
    );
  } catch {
    throw new Error('Senha incorreta ou arquivo de backup adulterado.');
  }

  let secretUnknown: unknown;
  try {
    secretUnknown = JSON.parse(textDecoder.decode(new Uint8Array(plainBuffer)));
  } catch {
    throw new Error('Conteúdo decifrado do backup está corrompido.');
  }
  if (typeof secretUnknown !== 'object' || secretUnknown === null || Array.isArray(secretUnknown)) {
    throw new Error('Conteúdo decifrado inválido.');
  }

  const secret = secretUnknown as Record<string, unknown>;
  const privateKeyHex =
    typeof secret['privateKeyHex'] === 'string' ? secret['privateKeyHex'].trim().toLowerCase() : '';
  if (!/^[0-9a-f]{64}$/.test(privateKeyHex)) {
    throw new Error('Chave privada inválida no backup.');
  }

  const privateKey = hexToBytes(privateKeyHex);
  const derivedPublicKey = await ed25519.getPublicKeyAsync(privateKey);
  const derivedPublicKeyHex = bytesToHex(derivedPublicKey);
  if (derivedPublicKeyHex !== publicKeyHex) {
    throw new Error(
      'Falha de integridade: a chave privada não corresponde à chave pública do backup.',
    );
  }

  const displayName =
    typeof secret['displayName'] === 'string' && secret['displayName'].trim().length > 0
      ? secret['displayName'].trim().slice(0, 64)
      : 'Membro';
  const createdAtMs =
    typeof secret['createdAtMs'] === 'number' && Number.isFinite(secret['createdAtMs'])
      ? secret['createdAtMs']
      : Date.now();
  const avatarSha256 =
    typeof secret['avatarSha256'] === 'string' && /^[0-9a-f]{64}$/i.test(secret['avatarSha256'])
      ? secret['avatarSha256'].toLowerCase()
      : null;
  const contactEmail =
    typeof secret['contactEmail'] === 'string' && secret['contactEmail'].trim().length > 0
      ? secret['contactEmail'].trim().slice(0, 120)
      : null;
  const contactPhone =
    typeof secret['contactPhone'] === 'string' && secret['contactPhone'].trim().length > 0
      ? secret['contactPhone'].trim().slice(0, 32)
      : null;

  return {
    displayName,
    privateKey,
    publicKey: derivedPublicKey,
    publicKeyHex: derivedPublicKeyHex,
    createdAtMs,
    avatarSha256,
    contactEmail,
    contactPhone,
  };
}
