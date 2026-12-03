import {
  instantiateTemplateFields,
  type ProposalFieldView,
  type ProposalSummaryView,
  type ProposalTemplateSummaryView,
  type SubjectSummaryView,
  type TemplateCategorySummaryView,
} from '@sintetizing/domain';
import { useEffect, useState } from 'react';
import type { CreateProposalInput } from '../../hooks/useExplorer.js';
import { MaterialIcon } from '../MaterialIcon.js';
import {
  createDefaultField,
  ProposalDocumentComposer,
  unixSecondsToLocalInput,
} from '../ProposalDocumentFields.js';
import { TemplateSelectorBar } from '../TemplateSelectorBar.js';
import { Drawer } from '../ui/index.js';

export interface ProposalComposerDrawerProps {
  readonly open: boolean;
  readonly subject: SubjectSummaryView;
  readonly baseProposal: ProposalSummaryView | null;
  readonly templateCategories: readonly TemplateCategorySummaryView[];
  readonly templates: readonly ProposalTemplateSummaryView[];
  readonly busy: boolean;
  readonly onClose: () => void;
  readonly onSubmit: (input: CreateProposalInput) => Promise<string | null>;
}

const NOOP_SAVE_DRAFT = async () => undefined;
const NOOP_DELETE_DRAFT = async () => undefined;
const NOOP_LOAD_DRAFT = () => undefined;

function buildInitialFields(baseProposal: ProposalSummaryView | null): ProposalFieldView[] {
  if (baseProposal && baseProposal.fields.length > 0) {
    return instantiateTemplateFields(baseProposal.fields, false);
  }
  return [createDefaultField('TEXT')];
}

function buildInitialDeadlineInput(
  subject: SubjectSummaryView,
  baseProposal: ProposalSummaryView | null,
): string {
  const unixSeconds = baseProposal?.deadlineUnixSeconds ?? subject.deadlineUnixSeconds;
  return unixSecondsToLocalInput(unixSeconds);
}

/**
 * Gaveta de elaboração de nova proposta estruturada ou melhoria sobre uma
 * proposta existente, com seleção opcional de modelo.
 */
export function ProposalComposerDrawer({
  open,
  subject,
  baseProposal,
  templateCategories,
  templates,
  busy,
  onClose,
  onSubmit,
}: ProposalComposerDrawerProps) {
  const [title, setTitle] = useState<string>(() => baseProposal?.title ?? '');
  const [deadlineInput, setDeadlineInput] = useState<string>(() =>
    buildInitialDeadlineInput(subject, baseProposal),
  );
  const [fields, setFields] = useState<readonly ProposalFieldView[]>(() =>
    buildInitialFields(baseProposal),
  );
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setTitle(baseProposal?.title ?? '');
    setDeadlineInput(buildInitialDeadlineInput(subject, baseProposal));
    setFields(buildInitialFields(baseProposal));
    setSubmitError(null);
  }, [open, subject, baseProposal]);

  const isImprovement = baseProposal !== null;
  const headingLabel = isImprovement ? 'Propor melhoria' : 'Nova proposta';
  const draftKey = isImprovement ? `improve-${baseProposal.docIdHex}` : `new-${subject.scope}`;

  const handleSubmitPublish = async (payload: {
    readonly title: string;
    readonly body: string;
    readonly deadlineUnixSeconds?: number | undefined;
    readonly fields: readonly ProposalFieldView[];
  }): Promise<boolean> => {
    const trimmedTitle = payload.title.trim();
    if (trimmedTitle.length < 5) {
      setSubmitError('O título da proposta deve ter pelo menos 5 caracteres.');
      return false;
    }

    if (
      payload.deadlineUnixSeconds !== undefined &&
      payload.deadlineUnixSeconds * 1000 <= Date.now()
    ) {
      setSubmitError('O prazo limite informado precisa estar no futuro.');
      return false;
    }

    setSubmitError(null);

    const createdId = await onSubmit({
      subjectScope: subject.scope,
      title: trimmedTitle,
      body: payload.body,
      ...(baseProposal ? { parentHashHex: baseProposal.docIdHex } : {}),
      ...(payload.deadlineUnixSeconds !== undefined
        ? { deadlineUnixSeconds: payload.deadlineUnixSeconds }
        : {}),
      fields: payload.fields,
    });

    if (!createdId) {
      setSubmitError('Não foi possível publicar a proposta. Tente novamente.');
      return false;
    }

    onClose();
    return true;
  };

  return (
    <Drawer
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onClose();
        }
      }}
      preventClose={busy}
      size="xl"
      closeLabel="Cancelar"
      title={
        <span className="inline-flex items-center gap-2">
          <MaterialIcon name={isImprovement ? 'edit_note' : 'add_circle'} />
          <span className="truncate">
            {headingLabel} · {subject.title}
          </span>
        </span>
      }
    >
      <div className="detail-drawer__reading stack">
        {isImprovement && (
          <div className="banner banner--info" role="status">
            <MaterialIcon name="info" />
            <span>
              Você está criando uma proposta de melhoria com base em “{baseProposal.title}”.
            </span>
          </div>
        )}

        {submitError && (
          <div className="banner banner--error" role="alert">
            <MaterialIcon name="warning" />
            <span>{submitError}</span>
          </div>
        )}

        {!isImprovement && (
          <TemplateSelectorBar
            templateCategories={templateCategories}
            templates={templates}
            onApplyTemplate={(template, clearExamples) =>
              setFields(instantiateTemplateFields(template.fields, clearExamples))
            }
          />
        )}

        <ProposalDocumentComposer
          modeLabel={headingLabel}
          submitLabel="Publicar proposta"
          submitIcon="send"
          deliberationMode={subject.deliberationMode}
          quorumPct={subject.quorumPct}
          subjectScope={subject.scope}
          parentHashHex={baseProposal?.docIdHex ?? null}
          draftId={draftKey}
          existingDrafts={[]}
          title={title}
          deadlineInput={deadlineInput}
          fields={fields}
          busy={busy}
          skipConfirm={true}
          hideLocalDraftActions={true}
          onChangeTitle={(nextTitle) => {
            setTitle(nextTitle);
            if (submitError) {
              setSubmitError(null);
            }
          }}
          onChangeDeadlineInput={(nextDeadline) => {
            setDeadlineInput(nextDeadline);
            if (submitError) {
              setSubmitError(null);
            }
          }}
          onChangeFields={setFields}
          onSaveDraft={NOOP_SAVE_DRAFT}
          onDeleteDraft={NOOP_DELETE_DRAFT}
          onLoadDraft={NOOP_LOAD_DRAFT}
          onSubmitPublish={handleSubmitPublish}
          onCancel={onClose}
        />
      </div>
    </Drawer>
  );
}
