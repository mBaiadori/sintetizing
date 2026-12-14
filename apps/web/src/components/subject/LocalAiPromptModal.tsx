import React, { useEffect, useState } from 'react';
import { DEFAULT_AI_INSTRUCTIONS_MD } from '@sintetizing/domain';
import { loadLocalAiPromptMd, saveLocalAiPromptMd } from '../../services/local-ai-prompt.js';

export interface LocalAiPromptModalProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

function getInitialContent(): string {
  const saved = loadLocalAiPromptMd().trim();
  return saved || DEFAULT_AI_INSTRUCTIONS_MD;
}

export const LocalAiPromptModal: React.FC<LocalAiPromptModalProps> = ({ open, onClose }) => {
  const [draft, setDraft] = useState<string>(() => getInitialContent());

  useEffect(() => {
    if (open) {
      setDraft(getInitialContent());
    }
  }, [open]);

  if (!open) {
    return null;
  }

  const handleSave = () => {
    const trimmed = draft.trim();
    if (!trimmed || trimmed === DEFAULT_AI_INSTRUCTIONS_MD.trim()) {
      saveLocalAiPromptMd('');
    } else {
      saveLocalAiPromptMd(trimmed);
    }
    onClose();
  };

  const handleResetDefault = () => {
    saveLocalAiPromptMd('');
    setDraft(DEFAULT_AI_INSTRUCTIONS_MD);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex h-screen w-screen flex-col bg-white dark:bg-slate-900"
      role="dialog"
      aria-modal="true"
      aria-labelledby="local-ai-prompt-title"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-700">
        <div>
          <h2
            id="local-ai-prompt-title"
            className="text-base font-semibold text-slate-900 dark:text-slate-100"
          >
            Instruções Locais da IA
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Salvo apenas neste dispositivo.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar"
          className="rounded-md px-2 py-1 text-sm text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          X
        </button>
      </div>

      <div className="flex flex-1 flex-col overflow-hidden p-5">
        <label
          htmlFor="local-ai-prompt-textarea"
          className="mb-2 text-xs font-medium text-slate-700 dark:text-slate-300"
        >
          Edite as instruções para a IA
        </label>
        <textarea
          id="local-ai-prompt-textarea"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="flex-1 resize-none rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm leading-relaxed text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-950/50 dark:text-slate-100"
        />
      </div>

      <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 dark:border-slate-700">
        <button
          type="button"
          onClick={handleResetDefault}
          className="rounded-md px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
        >
          Restaurar padrão
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onClose}
            className="rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-300 dark:hover:bg-slate-800"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-md bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
          >
            Salvar localmente
          </button>
        </div>
      </div>
    </div>
  );
};
