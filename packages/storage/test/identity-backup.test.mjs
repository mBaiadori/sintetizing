import assert from 'node:assert/strict';
import test from 'node:test';
import * as ed25519 from '@noble/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import {
  decryptIdentityBackup,
  exportEncryptedIdentityBackup,
  IDENTITY_BACKUP_FORMAT,
} from '../dist/index.js';

test('exporta e restaura identidade Ed25519 cifrada com PBKDF2-SHA256 + AES-GCM-256', async () => {
  const privateKey = ed25519.utils.randomPrivateKey();
  const publicKey = await ed25519.getPublicKeyAsync(privateKey);
  const publicKeyHex = bytesToHex(publicKey);

  const identity = {
    id: 'self',
    displayName: 'Maria Moradora',
    publicKey,
    privateKey,
    publicKeyHex,
    createdAtMs: 1_760_000_000_000,
    avatarSha256: 'a'.repeat(64),
    contactEmail: 'maria@exemplo.org',
    contactPhone: '+55 11 99999-0000',
  };

  const backupJson = await exportEncryptedIdentityBackup(
    identity,
    'senha-forte-2026',
    1_760_000_001_000,
  );
  const parsed = JSON.parse(backupJson);
  assert.equal(parsed.format, IDENTITY_BACKUP_FORMAT);
  assert.equal(parsed.publicKeyHex, publicKeyHex);
  assert.equal(backupJson.includes(bytesToHex(privateKey)), false);

  const restored = await decryptIdentityBackup(backupJson, 'senha-forte-2026');
  assert.equal(restored.publicKeyHex, publicKeyHex);
  assert.equal(bytesToHex(restored.privateKey), bytesToHex(privateKey));
  assert.equal(restored.displayName, 'Maria Moradora');
  assert.equal(restored.avatarSha256, 'a'.repeat(64));
  assert.equal(restored.contactEmail, 'maria@exemplo.org');
  assert.equal(restored.contactPhone, '+55 11 99999-0000');

  // Senha errada falha
  await assert.rejects(
    () => decryptIdentityBackup(backupJson, 'senha-errada-123'),
    /Senha incorreta/,
  );

  // Adulteração no ciphertext falha via AES-GCM tag
  const tampered = JSON.stringify({
    ...parsed,
    ciphertextHex: `${parsed.ciphertextHex.slice(0, -2)}${parsed.ciphertextHex.endsWith('00') ? 'ff' : '00'}`,
  });
  await assert.rejects(() => decryptIdentityBackup(tampered, 'senha-forte-2026'), /adulterado/);

  // Senha curta na exportação falha
  await assert.rejects(() => exportEncryptedIdentityBackup(identity, '1234'), /pelo menos 8/);
});
