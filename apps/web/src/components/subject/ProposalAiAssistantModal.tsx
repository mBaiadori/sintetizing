import {
  computeProposalContentHash,
  type ImportedProposalData,
  parseImportedProposalFromText,
  type ProposalSummaryView,
  type SubjectSummaryView,
} from '@sintetizing/domain';
import { useEffect, useState } from 'react';
import { MaterialIcon, type MaterialIconName } from '../MaterialIcon.js';
import { LocalAiPromptModal } from './LocalAiPromptModal.js';

export type AiAssistantModalMode = 'subject' | 'proposal' | 'chat';

export type AiProviderId = 'gemini' | 'claude' | 'chatgpt';

interface AiProviderOption {
  readonly id: AiProviderId;
  readonly name: string;
  readonly description: string;
  readonly url: string;
}

const AI_PROVIDERS: readonly AiProviderOption[] = [
  {
    id: 'gemini',
    name: 'Gemini',
    description: 'Google Gemini (web ou app no celular)',
    url: 'https://gemini.google.com/app',
  },
  {
    id: 'claude',
    name: 'Claude',
    description: 'Anthropic Claude (web ou app no celular)',
    url: 'https://claude.ai/new',
  },
  {
    id: 'chatgpt',
    name: 'ChatGPT',
    description: 'OpenAI ChatGPT (web ou app no celular)',
    url: 'https://chatgpt.com/',
  },
];

const PREFERRED_AI_PROVIDER_KEY = 'sintetize.ai.preferred_provider.v1';

function isAiProviderId(value: string): value is AiProviderId {
  return value === 'gemini' || value === 'claude' || value === 'chatgpt';
}

function loadPreferredAiProvider(): AiProviderId | null {
  if (typeof window === 'undefined') {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(PREFERRED_AI_PROVIDER_KEY);
    return raw && isAiProviderId(raw) ? raw : null;
  } catch {
    return null;
  }
}

function savePreferredAiProvider(providerId: AiProviderId): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    window.localStorage.setItem(PREFERRED_AI_PROVIDER_KEY, providerId);
  } catch {
    // ignore storage quota or privacy mode errors
  }
}

function getOrderedProviders(preferredId: AiProviderId | null): readonly AiProviderOption[] {
  if (!preferredId) {
    return AI_PROVIDERS;
  }
  const preferred = AI_PROVIDERS.find((p) => p.id === preferredId);
  if (!preferred) {
    return AI_PROVIDERS;
  }
  return [preferred, ...AI_PROVIDERS.filter((p) => p.id !== preferredId)];
}

export interface ProposalAiAssistantModalProps {
  readonly open: boolean;
  readonly mode: AiAssistantModalMode;
  readonly subject: SubjectSummaryView;
  readonly existingProposals: readonly ProposalSummaryView[];
  readonly onClose: () => void;
  readonly onBuildTextPrompt: () => string;
  readonly onApplyImported: (proposal: ImportedProposalData) => void;
  readonly onOpenExistingProposal: (docIdHex: string) => void;
}

interface ActionRowProps {
  readonly icon: MaterialIconName;
  readonly title: string;
  readonly subtitle: string;
  readonly badge?: string | undefined;
  readonly trailingIcon?: MaterialIconName;
  readonly onClick: () => void;
}

function AiActionRow({
  icon,
  title,
  subtitle,
  badge,
  trailingIcon = 'chevron_right',
  onClick,
}: ActionRowProps) {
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
        <span className="flex items-center gap-2">
          <span className="block text-sm font-semibold text-on-surface">{title}</span>
          {badge && (
            <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[11px] font-medium text-primary">
              {badge}
            </span>
          )}
        </span>
        <span className="block text-xs text-on-surface-variant">{subtitle}</span>
      </span>
      <MaterialIcon name={trailingIcon} className="text-on-surface-variant" />
    </button>
  );
}

/**
 * Modal simples de IA com apenas duas ações principais:
 * - "Enviar para IA": copia o Markdown único e abre a seleção de modelo (Gemini, Claude, ChatGPT).
 * - "Receber da IA": lê a resposta copiada da IA e preenche a proposta.
 */
export function ProposalAiAssistantModal({
  open,
  mode,
  subject,
  existingProposals,
  onClose,
  onBuildTextPrompt,
  onApplyImported,
  onOpenExistingProposal,
}: ProposalAiAssistantModalProps) {
  const [step, setStep] = useState<'main' | 'choose_provider'>('main');
  const [preferredProvider, setPreferredProvider] = useState<AiProviderId | null>(() =>
    loadPreferredAiProvider(),
  );
  const [copiedPromptFallback, setCopiedPromptFallback] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [duplicateMatch, setDuplicateMatch] = useState<ProposalSummaryView | null>(null);
  const [manualPasteOpen, setManualPasteOpen] = useState(false);
  const [manualText, setManualText] = useState('');
  const [localPromptOpen, setLocalPromptOpen] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setStep('main');
    setPreferredProvider(loadPreferredAiProvider());
    setCopiedPromptFallback(null);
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

  const handleSendToAi = async () => {
    setErrorMsg(null);
    setDuplicateMatch(null);
    setManualPasteOpen(false);
    setCopiedPromptFallback(null);

    const prompt = onBuildTextPrompt();
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard API unavailable');
      }
      await navigator.clipboard.writeText(prompt);
      setFeedback('Conteúdo copiado! Escolha sua IA abaixo para abrir e colar.');
    } catch {
      setCopiedPromptFallback(prompt);
      setFeedback(
        'Não foi possível copiar automaticamente. Copie o texto abaixo e escolha sua IA:',
      );
    }
    setStep('choose_provider');
  };

  const handleSelectProvider = (provider: AiProviderOption) => {
    savePreferredAiProvider(provider.id);
    setPreferredProvider(provider.id);
    window.open(provider.url, '_blank', 'noopener,noreferrer');
    setFeedback(
      `${provider.name} aberto em outra aba! Cole o texto lá para conversar e, ao final, copie a resposta para trazer de volta.`,
    );
  };

  const handleReceiveFromAi = async () => {
    setStep('main');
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

  const orderedProviders = getOrderedProviders(preferredProvider);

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
        aria-label={step === 'choose_provider' ? 'Escolher IA' : 'Usar IA'}
      >
        <header className="detail-drawer__header">
          <div className="detail-drawer__context">
            {step === 'choose_provider' ? (
              <button
                type="button"
                className="icon-btn"
                onClick={() => {
                  setStep('main');
                  setFeedback(null);
                  setCopiedPromptFallback(null);
                }}
                aria-label="Voltar"
                title="Voltar"
              >
                <MaterialIcon name="arrow_back" />
              </button>
            ) : (
              <MaterialIcon name="auto_awesome" />
            )}
            <span className="detail-drawer__subject">
              {step === 'choose_provider' ? 'Escolher IA' : 'Usar IA'}
            </span>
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
          {step === 'main' ? (
            <>
              <p className="text-sm text-on-surface-variant">
                {mode === 'subject'
                  ? 'Leve este assunto para conversar com sua IA e traga uma proposta pronta para revisar.'
                  : mode === 'chat'
                    ? 'Leve a conversa deste chat para sua IA e transforme em uma proposta pronta para revisar.'
                    : 'Converse com sua IA para escrever ou aprimorar esta proposta.'}
              </p>

              <div className="stack gap-2">
                <AiActionRow
                  icon="send"
                  title="Enviar para IA"
                  subtitle="Copia tudo pronto e abre sua IA preferida para conversar"
                  onClick={() => void handleSendToAi()}
                />

                <AiActionRow
                  icon="edit_note"
                  title="Receber da IA"
                  subtitle="Pega a resposta copiada da IA e preenche a proposta"
                  onClick={() => void handleReceiveFromAi()}
                />
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-on-surface-variant">
                Escolha qual IA você quer abrir. Sua escolha fica salva para aparecer primeiro na
                próxima vez.
              </p>

              <div className="stack gap-2">
                {orderedProviders.map((provider) => (
                  <AiActionRow
                    key={provider.id}
                    icon={preferredProvider === provider.id ? 'star' : 'auto_awesome'}
                    title={provider.name}
                    subtitle={provider.description}
                    badge={preferredProvider === provider.id ? 'Preferido' : undefined}
                    trailingIcon="open_in_new"
                    onClick={() => handleSelectProvider(provider)}
                  />
                ))}
              </div>

              {copiedPromptFallback !== null && (
                <div className="stack gap-2 rounded-[var(--radius-md)] border border-border-subtle bg-surface-container/30 p-3">
                  <span className="text-xs text-on-surface-variant">
                    Selecione e copie o conteúdo abaixo para colar na IA:
                  </span>
                  <textarea
                    readOnly
                    rows={4}
                    className="w-full rounded-[var(--radius-md)] border border-border-subtle bg-surface-paper p-2.5 text-xs text-on-surface focus:border-primary focus:outline-none"
                    value={copiedPromptFallback}
                    onFocus={(e) => e.currentTarget.select()}
                  />
                </div>
              )}

              <div className="flex justify-end pt-1">
                <button
                  type="button"
                  className="btn btn--outlined"
                  onClick={() => void handleReceiveFromAi()}
                >
                  <MaterialIcon name="edit_note" />
                  <span>Já tenho a resposta · Receber da IA</span>
                </button>
              </div>
            </>
          )}

          {feedback && (
            <div
              className="flex items-center gap-2 rounded-[var(--radius-md)] border border-border-subtle bg-surface-container/60 px-3 py-2.5 text-sm text-on-surface"
              role="status"
            >
              <MaterialIcon name="check_circle" className="shrink-0 text-primary" />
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
          <div className="border-t border-border-subtle pt-3 text-right">
            <button
              type="button"
              className="btn btn--ghost text-xs text-on-surface-variant"
              onClick={() => setLocalPromptOpen(true)}
            >
              <MaterialIcon name="tune" />
              <span>Editar instruções locais da IA</span>
            </button>
          </div>
        </div>
      </aside>

      <LocalAiPromptModal open={localPromptOpen} onClose={() => setLocalPromptOpen(false)} />
    </div>
  );
}
