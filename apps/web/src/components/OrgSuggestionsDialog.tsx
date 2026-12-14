import type {
  CategorySummaryView,
  OrgSuggestionSummaryView,
  SubjectSummaryView,
} from '@sintetizing/domain';
import { FormEvent, useMemo, useState } from 'react';
import type { CreateOrgSuggestionInput } from '../hooks/useExplorer.js';
import { flattenCategoryTree } from '../utils/category-tree.js';
import { GENERAL_CATEGORY_ID } from '../utils/format.js';
import { MaterialIcon } from './MaterialIcon.js';
import { SelectMenu } from './SelectMenu.js';
import { Badge, Button, Dialog, Field, Input } from './ui/index.js';

export interface OrgSuggestionsDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly myPubHex: string;
  readonly busy: boolean;
  readonly orgQuorumPct: number;
  readonly categories: readonly CategorySummaryView[];
  readonly subjects: readonly SubjectSummaryView[];
  readonly orgSuggestions: readonly OrgSuggestionSummaryView[];
  readonly onCreateSuggestion: (input: CreateOrgSuggestionInput) => Promise<string | null>;
  readonly onPickSuggestion: (scope: string, suggestionDocIdHex: string) => Promise<void>;
}

const ACTION_LABELS: Record<OrgSuggestionSummaryView['action'], string> = {
  MOVE_SUBJECT: 'Mover assunto',
  REPARENT_CATEGORY: 'Aninhar / mover pasta',
  RENAME_CATEGORY: 'Renomear pasta',
  ABSORB_CATEGORY: 'Absorver pasta duplicada',
};

export function OrgSuggestionsDialog({
  open,
  onOpenChange,
  myPubHex,
  busy,
  orgQuorumPct,
  categories,
  subjects,
  orgSuggestions,
  onCreateSuggestion,
  onPickSuggestion,
}: OrgSuggestionsDialogProps) {
  const [action, setAction] = useState<CreateOrgSuggestionInput['action']>('MOVE_SUBJECT');
  const [targetId, setTargetId] = useState('');
  const [destCatId, setDestCatId] = useState(GENERAL_CATEGORY_ID);
  const [newTitle, setNewTitle] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const flattenedCats = useMemo(() => flattenCategoryTree(categories), [categories]);
  const catTitleMap = useMemo(
    () => new Map(categories.map((c) => [c.docIdHex, c.title])),
    [categories],
  );
  const subjectTitleMap = useMemo(
    () => new Map(subjects.map((s) => [s.docIdHex, s.title])),
    [subjects],
  );

  const pendingSuggestions = useMemo(
    () => orgSuggestions.filter((s) => s.status === 'PENDING'),
    [orgSuggestions],
  );

  const effectiveTargetId =
    action === 'MOVE_SUBJECT'
      ? targetId && subjects.some((s) => s.docIdHex === targetId)
        ? targetId
        : (subjects[0]?.docIdHex ?? '')
      : targetId && flattenedCats.some((c) => c.category.docIdHex === targetId)
        ? targetId
        : (flattenedCats[0]?.category.docIdHex ?? '');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!effectiveTargetId) {
      setFormError('Selecione um item de destino.');
      return;
    }

    if (action === 'RENAME_CATEGORY') {
      const trimmed = newTitle.trim();
      if (trimmed.length < 3) {
        setFormError('O novo nome deve ter pelo menos 3 caracteres.');
        return;
      }
      const created = await onCreateSuggestion({
        action,
        targetDocIdHex: effectiveTargetId,
        title: trimmed,
      });
      if (created) {
        setNewTitle('');
      }
      return;
    }

    if (action === 'ABSORB_CATEGORY') {
      if (!destCatId || destCatId === GENERAL_CATEGORY_ID || destCatId === effectiveTargetId) {
        setFormError('Escolha outra categoria de destino para absorver esta pasta.');
        return;
      }
    }

    if (action === 'REPARENT_CATEGORY' && destCatId === effectiveTargetId) {
      setFormError('Uma pasta não pode ficar dentro de si mesma.');
      return;
    }

    const targetLabel =
      action === 'MOVE_SUBJECT'
        ? (subjectTitleMap.get(effectiveTargetId) ?? 'Assunto')
        : (catTitleMap.get(effectiveTargetId) ?? 'Categoria');
    const destLabel =
      destCatId === GENERAL_CATEGORY_ID
        ? action === 'MOVE_SUBJECT'
          ? 'Geral'
          : 'Raiz'
        : (catTitleMap.get(destCatId) ?? 'Destino');

    await onCreateSuggestion({
      action,
      targetDocIdHex: effectiveTargetId,
      targetCategoryHashHex: destCatId === GENERAL_CATEGORY_ID ? null : destCatId,
      title: `${ACTION_LABELS[action]}: ${targetLabel} → ${destLabel}`,
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Organizar Pastas e Assuntos"
      closeLabel="Fechar organização"
    >
      <div className="flex flex-col gap-4">
        <p className="md-body-small text-fg-muted">
          Alterações próprias aplicam na hora. Reorganizações em itens de terceiros ou pastas
          consolidadas entram na árvore oficial ao atingir <strong>{orgQuorumPct}%</strong> de
          apoios (Pick).
        </p>

        {pendingSuggestions.length > 0 && (
          <div className="flex flex-col gap-2">
            <h3 className="md-title-small">Sugestões em votação ({pendingSuggestions.length})</h3>
            <div className="flex max-h-56 flex-col gap-2 overflow-y-auto pr-1">
              {pendingSuggestions.map((sug) => {
                const alreadyPicked = sug.supporterPubs.includes(myPubHex);
                const destName = sug.targetCategoryHashHex
                  ? (catTitleMap.get(sug.targetCategoryHashHex) ?? 'Categoria')
                  : sug.action === 'MOVE_SUBJECT'
                    ? 'Geral'
                    : 'Raiz';
                const targetName =
                  sug.action === 'MOVE_SUBJECT'
                    ? (subjectTitleMap.get(sug.targetDocIdHex) ?? 'Assunto')
                    : (catTitleMap.get(sug.targetDocIdHex) ?? 'Categoria');

                return (
                  <div
                    key={sug.docIdHex}
                    className="flex items-center justify-between gap-3 rounded-lg border border-border-subtle bg-surface-muted p-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="neutral">{ACTION_LABELS[sug.action]}</Badge>
                        <span className="gov-tabular text-xs font-medium text-fg-muted">
                          {sug.pickCount}/{sug.requiredVotes} apoios ({orgQuorumPct}%)
                        </span>
                      </div>
                      <p className="mt-1 truncate text-sm font-medium">
                        {sug.action === 'RENAME_CATEGORY'
                          ? `${targetName} → ${sug.title}`
                          : `${targetName} → ${destName}`}
                      </p>
                    </div>
                    <Button
                      type="button"
                      variant={alreadyPicked ? 'outlined' : 'primary'}
                      disabled={busy || alreadyPicked}
                      onClick={() => void onPickSuggestion(sug.scope, sug.docIdHex)}
                    >
                      <MaterialIcon name={alreadyPicked ? 'check' : 'ballot'} />
                      <span>{alreadyPicked ? 'Apoiado' : 'Apoiar'}</span>
                    </Button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <form
          className="flex flex-col gap-3 border-t border-border-subtle pt-3"
          onSubmit={(e) => void handleSubmit(e)}
        >
          <h3 className="md-title-small">Nova sugestão de organização</h3>
          {formError && (
            <p className="text-xs font-medium text-removal" role="alert">
              {formError}
            </p>
          )}
          <Field label="Ação">
            <SelectMenu
              value={action}
              options={[
                { value: 'MOVE_SUBJECT', label: 'Mover assunto para outra pasta' },
                { value: 'REPARENT_CATEGORY', label: 'Aninhar ou mover pasta na árvore' },
                { value: 'RENAME_CATEGORY', label: 'Renomear pasta' },
                { value: 'ABSORB_CATEGORY', label: 'Absorver pasta duplicada em outra' },
              ]}
              onChange={(val) => {
                setAction(val as CreateOrgSuggestionInput['action']);
                setTargetId('');
                setFormError(null);
              }}
              icon="filter_list"
              variant="pill"
              ariaLabel="Selecionar ação organizacional"
            />
          </Field>

          <Field label={action === 'MOVE_SUBJECT' ? 'Assunto' : 'Pasta alvo'}>
            <SelectMenu
              value={effectiveTargetId}
              options={
                action === 'MOVE_SUBJECT'
                  ? subjects.map((s) => ({ value: s.docIdHex, label: s.title }))
                  : flattenedCats.map((c) => ({
                      value: c.category.docIdHex,
                      label: c.indentedTitle,
                    }))
              }
              onChange={setTargetId}
              icon="category"
              variant="pill"
              ariaLabel="Selecionar item alvo"
            />
          </Field>

          {action === 'RENAME_CATEGORY' ? (
            <Field label="Novo nome da pasta" htmlFor="org-rename-title">
              <Input
                id="org-rename-title"
                minLength={3}
                required
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Ex.: Infraestrutura e Obras"
              />
            </Field>
          ) : (
            <Field
              label={
                action === 'ABSORB_CATEGORY'
                  ? 'Pasta principal de destino'
                  : action === 'REPARENT_CATEGORY'
                    ? 'Nova pasta-pai'
                    : 'Pasta de destino'
              }
            >
              <SelectMenu
                value={destCatId}
                options={[
                  ...(action !== 'ABSORB_CATEGORY'
                    ? [
                        {
                          value: GENERAL_CATEGORY_ID,
                          label: action === 'MOVE_SUBJECT' ? 'Geral' : 'Raiz (nível principal)',
                        },
                      ]
                    : []),
                  ...flattenedCats
                    .filter((c) => c.category.docIdHex !== effectiveTargetId)
                    .map((c) => ({
                      value: c.category.docIdHex,
                      label: c.indentedTitle,
                    })),
                ]}
                onChange={setDestCatId}
                icon="category"
                variant="pill"
                ariaLabel="Selecionar pasta de destino"
              />
            </Field>
          )}

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outlined" onClick={() => onOpenChange(false)}>
              Fechar
            </Button>
            <Button type="submit" variant="primary" disabled={busy || !effectiveTargetId}>
              <MaterialIcon name="send" />
              <span>Enviar sugestão</span>
            </Button>
          </div>
        </form>
      </div>
    </Dialog>
  );
}
