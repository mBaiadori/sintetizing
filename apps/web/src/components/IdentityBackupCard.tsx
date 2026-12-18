import { MIN_BACKUP_PASSPHRASE_LENGTH } from '@sintetizing/storage';
import { type ChangeEvent, type FormEvent, useRef, useState } from 'react';
import { downloadTextFile, slugifyFilename } from '../utils/file-download.js';
import { MaterialIcon } from './MaterialIcon.js';
import { Button, Field, Input } from './ui/index.js';

export interface IdentityBackupCardProps {
  readonly mode: 'profile' | 'onboarding';
  readonly displayName?: string | undefined;
  readonly isBusy: boolean;
  readonly onExportBackup?: ((passphrase: string) => Promise<string | null>) | undefined;
  readonly onImportBackup: (rawJson: string, passphrase: string) => Promise<boolean | null>;
}

/**
 * Controle de exportação e restauração cifrada (PBKDF2-SHA256 + AES-GCM-256)
 * da chave privada Ed25519 local.
 */
export function IdentityBackupCard({
  mode,
  displayName,
  isBusy,
  onExportBackup,
  onImportBackup,
}: IdentityBackupCardProps) {
  const [exportPass, setExportPass] = useState('');
  const [exportConfirm, setExportConfirm] = useState('');
  const [importPass, setImportPass] = useState('');
  const [importRawJson, setImportRawJson] = useState('');
  const [importFilename, setImportFilename] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleExport = async (e: FormEvent) => {
    e.preventDefault();
    if (!onExportBackup) {
      return;
    }
    if (exportPass.trim().length < MIN_BACKUP_PASSPHRASE_LENGTH) {
      setLocalError(
        `A senha do backup precisa ter pelo menos ${MIN_BACKUP_PASSPHRASE_LENGTH} caracteres.`,
      );
      return;
    }
    if (exportPass !== exportConfirm) {
      setLocalError('As senhas de confirmação não coincidem.');
      return;
    }
    setLocalError(null);
    const json = await onExportBackup(exportPass);
    if (json) {
      const slug = slugifyFilename(displayName || 'identidade');
      downloadTextFile(`sintetize-${slug}.stze-key.json`, json, 'application/json;charset=utf-8');
      setExportPass('');
      setExportConfirm('');
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) {
      return;
    }
    if (file.size > 65_536) {
      setLocalError('Arquivo de backup grande demais (limite 64 KB).');
      return;
    }
    try {
      const text = await file.text();
      setImportRawJson(text);
      setImportFilename(file.name);
      setLocalError(null);
    } catch {
      setLocalError('Não foi possível ler o arquivo selecionado.');
    }
  };

  const handleImport = async (e: FormEvent) => {
    e.preventDefault();
    if (!importRawJson.trim()) {
      setLocalError('Selecione um arquivo de backup (.stze-key.json) antes de restaurar.');
      return;
    }
    if (!importPass.trim()) {
      setLocalError('Informe a senha usada ao criar o backup.');
      return;
    }
    setLocalError(null);
    const ok = await onImportBackup(importRawJson, importPass);
    if (ok) {
      setImportPass('');
      setImportRawJson('');
      setImportFilename(null);
    }
  };

  const importBlock = (
    <form className="flex flex-col gap-2.5" onSubmit={(e) => void handleImport(e)}>
      <input
        ref={fileRef}
        type="file"
        accept=".json,.stze-key.json,application/json"
        className="hidden"
        onChange={(e) => void handleFileChange(e)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outlined"
          size="sm"
          disabled={isBusy}
          onClick={() => fileRef.current?.click()}
        >
          <MaterialIcon name="upload_file" className="gov-icon-xs" />
          <span>
            {importFilename ? `Arquivo: ${importFilename}` : 'Escolher arquivo .stze-key.json'}
          </span>
        </Button>
      </div>
      <Field label="Senha do backup">
        <Input
          type="password"
          autoComplete="current-password"
          placeholder="Digite a senha usada na exportação"
          value={importPass}
          onChange={(e) => setImportPass(e.target.value)}
        />
      </Field>
      <div>
        <Button
          type="submit"
          variant={mode === 'onboarding' ? 'primary' : 'outlined'}
          size="sm"
          disabled={isBusy || !importRawJson.trim() || !importPass.trim()}
        >
          <MaterialIcon name="key" className="gov-icon-xs" />
          <span>Restaurar identidade</span>
        </Button>
      </div>
    </form>
  );

  if (mode === 'onboarding') {
    return (
      <div className="flex flex-col gap-3 rounded-lg border border-outline-variant/70 bg-surface-subtle/50 p-3.5">
        <p className="md-body-small text-on-surface-variant">
          Importe seu arquivo de backup criptografado para recuperar a mesma chave de assinatura e
          seu histórico neste dispositivo.
        </p>
        {localError && (
          <p className="text-xs font-medium text-removal" role="alert">
            {localError}
          </p>
        )}
        {importBlock}
      </div>
    );
  }

  return (
    <details className="text-xs text-on-surface-variant">
      <summary className="cursor-pointer py-0.5 font-medium select-none">
        Backup e restauração da identidade (chave criptografada)
      </summary>
      <div className="mt-2.5 flex flex-col gap-4 border-l-2 border-outline-variant pl-3">
        <p className="leading-relaxed">
          Guarde uma cópia criptografada da sua identidade em local seguro. Se trocar ou perder o
          dispositivo, basta importar o arquivo com sua senha.
        </p>
        {localError && (
          <p className="text-xs font-medium text-removal" role="alert">
            {localError}
          </p>
        )}
        {onExportBackup && (
          <form className="flex flex-col gap-2.5" onSubmit={(e) => void handleExport(e)}>
            <strong className="text-xs font-semibold text-on-surface">
              Exportar backup protegido por senha
            </strong>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <Field label={`Senha (mín. ${MIN_BACKUP_PASSPHRASE_LENGTH} caracteres)`}>
                <Input
                  type="password"
                  autoComplete="new-password"
                  placeholder="Crie uma senha forte"
                  value={exportPass}
                  onChange={(e) => setExportPass(e.target.value)}
                />
              </Field>
              <Field label="Confirmar senha">
                <Input
                  type="password"
                  autoComplete="new-password"
                  placeholder="Repita a senha"
                  value={exportConfirm}
                  onChange={(e) => setExportConfirm(e.target.value)}
                />
              </Field>
            </div>
            <div>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                disabled={isBusy || exportPass.trim().length < MIN_BACKUP_PASSPHRASE_LENGTH}
              >
                <MaterialIcon name="download" className="gov-icon-xs" />
                <span>Baixar backup (.stze-key.json)</span>
              </Button>
            </div>
          </form>
        )}

        <div className="border-t border-outline-variant/50 pt-3">
          <strong className="mb-2 block text-xs font-semibold text-on-surface">
            Substituir por outro backup
          </strong>
          {importBlock}
        </div>
      </div>
    </details>
  );
}
