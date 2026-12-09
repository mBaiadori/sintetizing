import {
  computeProposalContentHash,
  type ImportedProposalData,
  parseImportedProposalFromText,
  type ProposalSummaryView,
  type SubjectSummaryView,
} from '@sintetizing/domain';
import { WIRE_CONSTANTS } from '@sintetizing/wire';
import { useEffect, useRef, useState } from 'react';
import { MaterialIcon, type MaterialIconName } from '../MaterialIcon.js';

export type AiAssistantModalMode = 'subject' | 'proposal' | 'chat';

export interface ProposalAiAssistantModalProps {
  readonly open: boolean;
  readonly mode: AiAssistantModalMode;
  readonly subject: SubjectSummaryView;
  readonly existingProposals: readonly ProposalSummaryView[];
  readonly onClose: () => void;
  readonly onBuildTextPrompt: () => string;
  readonly onDownloadFilePrompt: () => void;
  readonly onApplyImported: (proposal: ImportedProposalData) => void;
  readonly onOpenExistingProposal: (docIdHex: string) => void;
}

interface ActionRowProps {
  readonly icon: MaterialIconName;
  readonly title: string;
  readonly subtitle: string;
  readonly onClick: () => void;
}

function AiActionRow({ icon, title, subtitle, onClick }: ActionRowProps) {
  return (
    <button
      type="button"
      className="flex w-full cursor-pointer items-center gap-3 rounded-[var(--radius-md)] border border-border-subtle bg-surface-paper px-3.5 py-3 text-left transition-colors hover:bg-surface-container/60"
      onClick={onClick}
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-surface-container text-primary">
        <MaterialIcon name={icon} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-on-surface">{title}</span>
        <span className="block text-xs text-on-surface-variant">{subtitle}</span>
      </span>
      <MaterialIcon name="chevron_right" className="text-on-surface-variant" />
    </button>
  );
}

/**
 * Modal simples de IA sem jargão técnico:
 * - No assunto: Enviar/Receber como texto e Enviar/Receber como arquivo.
 * - Na proposta e no chat: apenas Enviar/Receber como texto.
 */
export function ProposalAiAssistantModal({
  open,
  mode,
  subject,
  existingProposals,
  onClose,
  onBuildTextPrompt,
  onDownloadFilePrompt,
  onApplyImported,
  onOpenExistingProposal,
}: ProposalAiAssistantModalProps) {
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [duplicateMatch, setDuplicateMatch] = useState<ProposalSummaryView | null>(null);
  const [manualPasteOpen, setManualPasteOpen] = useState(false);
  const [manualText, setManualText] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setFeedback(null);
    setErrorMsg(null);
    setDuplicateMatch(null);
    setManualPasteOpen(false);
    setManualText('');
  }, [open, mode]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, open]);

  if (!open) {
    return null;
  }

  const processIncomingText = (rawText: string) => {
    setFeedback(null);
    setDuplicateMatch(null);
    const parsed = parseImportedProposalFromText(rawText);
    if (!parsed.ok) {
      setErrorMsg(
        'Não foi possível entender a proposta nesse texto. Copie toda a resposta da sua IA e tente novamente.',
      );
      return;
    }

    const candidateHash = computeProposalContentHash({
      scope: subject.scope,
      title: parsed.proposal.title,
      fields: parsed.proposal.fields,
      deadlineUnixSeconds: subject.deadlineUnixSeconds,
    });
    const dup =
      existingProposals.find((p) => p.isVotingOpen && p.contentHashHex === candidateHash) ?? null;

    if (dup) {
      setErrorMsg(null);
      setDuplicateMatch(dup);
      return;
    }

    setErrorMsg(null);
    onApplyImported(parsed.proposal);
    onClose();
  };

  const handleSendAsText = async () => {
    setErrorMsg(null);
    setDuplicateMatch(null);
    const prompt = onBuildTextPrompt();
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(prompt);
      setFeedback('Texto copiado! Agora cole no chat da sua IA.');
    } catch {
      if (mode === 'subject') {
        onDownloadFilePrompt();
        setFeedback('Não foi possível copiar direto; baixamos o arquivo para você enviar à IA.');
      } else {
        setErrorMsg('Não foi possível copiar automaticamente neste navegador.');
      }
    }
  };

  const handleReceiveAsText = async () => {
    setFeedback(null);
    setErrorMsg(null);
    setDuplicateMatch(null);
    try {
      if (!navigator.clipboard?.readText) {
        setManualPasteOpen(true);
        return;
      }
      const clipText = await navigator.clipboard.readText();
      if (!clipText.trim()) {
        setErrorMsg('Sua área de transferência está vazia. Copie a resposta da IA primeiro.');
        return;
      }
      processIncomingText(clipText);
    } catch {
      setManualPasteOpen(true);
    }
  };

  const handleSendAsFile = () => {
    setErrorMsg(null);
    setDuplicateMatch(null);
    onDownloadFilePrompt();
    setFeedback('Arquivo baixado! Envie-o no chat da sua IA.');
  };

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    if (file.size > WIRE_CONSTANTS.MAX_PACKET_SIZE) {
      setFeedback(null);
      setDuplicateMatch(null);
      setErrorMsg('Esse arquivo é grande demais. Envie um arquivo de texto menor.');
      return;
    }
    try {
      const content = await file.text();
      processIncomingText(content);
    } catch {
      setFeedback(null);
      setDuplicateMatch(null);
      setErrorMsg('Não foi possível ler o arquivo escolhido.');
    }
  };

  return (
    <div
      className="detail-drawer-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <aside
        className="detail-drawer workshop-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Usar IA"
      >
        <header className="detail-drawer__header">
          <div className="detail-drawer__context">
            <MaterialIcon name="auto_awesome" />
            <span className="detail-drawer__subject">Usar IA</span>
          </div>
          <button
            type="button"
            className="icon-btn"
            onClick={onClose}
            aria-label="Fechar"
            title="Fechar"
          >
            <MaterialIcon name="close" />
          </button>
        </header>

        <div className="workshop-sheet__body stack gap-3 p-4">
          <p className="text-sm text-on-surface-variant">
            {mode === 'subject'
              ? 'Leve este assunto para sua IA e traga uma proposta pronta para revisar.'
              : mode === 'chat'
                ? 'Transforme a conversa deste chat em uma proposta pronta para revisar.'
                : 'Peça ajuda à sua IA para escrever ou melhorar esta proposta.'}
          </p>

          <div className="stack gap-2">
            <AiActionRow
              icon="content_copy"
              title="Enviar como texto"
              subtitle={
                mode === 'subject'
                  ? 'Copia tudo pronto para colar na sua IA (assuntos menores)'
                  : mode === 'chat'
                    ? 'Copia a conversa pronta para colar na sua IA'
                    : 'Copia o rascunho pronto para colar na sua IA'
              }
              onClick={() => void handleSendAsText()}
            />

            <AiActionRow
              icon="edit_note"
              title="Receber como texto"
              subtitle="Pega a resposta copiada da IA e preenche a proposta"
              onClick={() => void handleReceiveAsText()}
            />

            {mode === 'subject' && (
              <>
                <AiActionRow
                  icon="download"
                  title="Enviar como arquivo"
                  subtitle="Baixa um arquivo para anexar na IA (assuntos maiores)"
                  onClick={handleSendAsFile}
                />

                <AiActionRow
                  icon="upload_file"
                  title="Receber como arquivo"
                  subtitle="Escolhe o arquivo com a resposta da IA"
                  onClick={() => fileInputRef.current?.click()}
                />

                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,.md,.txt,application/json,text/markdown,text/plain"
                  className="hidden"
                  onChange={(e) => void handleFileSelected(e)}
                />
              </>
            )}
          </div>

          {feedback && (
            <div
              className="flex items-center gap-2 rounded-[var(--radius-md)] border border-border-subtle bg-surface-container/60 px-3 py-2.5 text-sm text-on-surface"
              role="status"
            >
              <MaterialIcon name="check_circle" className="text-primary" />
              <span>{feedback}</span>
            </div>
          )}

          {errorMsg && (
            <div className="banner banner--error" role="alert">
              <MaterialIcon name="warning" />
              <span>{errorMsg}</span>
            </div>
          )}

          {duplicateMatch && (
            <div className="banner banner--warning stack gap-2" role="status">
              <div className="flex items-center gap-2 text-xs font-semibold">
                <MaterialIcon name="warning" />
                <span>Já existe uma proposta igual aberta neste assunto.</span>
              </div>
              <div>
                <button
                  type="button"
                  className="btn btn--outlined"
                  onClick={() => {
                    onOpenExistingProposal(duplicateMatch.docIdHex);
                    onClose();
                  }}
                >
                  <span>Abrir proposta existente</span>
                </button>
              </div>
            </div>
          )}

          {manualPasteOpen && (
            <div className="stack gap-2 rounded-[var(--radius-md)] border border-border-subtle bg-surface-container/30 p-3">
              <span className="text-xs text-on-surface-variant">
                Seu navegador pediu para colar manualmente. Cole a resposta da IA abaixo:
              </span>
              <textarea
                rows={4}
                className="w-full rounded-[var(--radius-md)] border border-border-subtle bg-surface-paper p-2.5 text-sm text-on-surface focus:border-primary focus:outline-none"
                placeholder="Cole aqui a resposta da IA..."
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  className="btn btn--ghost"
                  onClick={() => {
                    setManualPasteOpen(false);
                    setManualText('');
                  }}
                >
                  <span>Cancelar</span>
                </button>
                <button
                  type="button"
                  className="btn btn--primary"
                  disabled={!manualText.trim()}
                  onClick={() => processIncomingText(manualText)}
                >
                  <span>Usar resposta</span>
                </button>
              </div>
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
