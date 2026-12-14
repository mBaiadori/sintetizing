import {
  BUILTIN_TEMPLATE_CATEGORIES,
  buildLexicalCorpus,
  CommunityProjection,
  computeProposalContentHash,
  extractProposalSearchSignature,
  instantiateTemplateFields,
  MemberView,
  ProposalFieldView,
  ProposalSummaryView,
  ProposalTemplateSummaryView,
  searchLexicalCorpus,
  SubjectSummaryView,
  TemplateCategorySummaryView,
} from '@sintetizing/domain';
import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { useDebouncedValue } from '../hooks/useDebouncedValue.js';
import type {
  CreateProposalTemplateInput,
  CreateTemplateCategoryInput,
} from '../hooks/useExplorer.js';
import { useViewportMode } from '../hooks/useViewportMode.js';
import { flattenCategoryTree } from '../utils/category-tree.js';
import { formatDateMs, getInitials } from '../utils/format.js';
import { MaterialIcon } from './MaterialIcon.js';
import { OverflowMenu, type OverflowMenuItem } from './OverflowMenu.js';
import { ProposalDiffPanel } from './ProposalDiffPanel.js';
import {
  createDefaultField,
  ProposalDocumentComposer,
  ProposalFieldsRenderer,
} from './ProposalDocumentFields.js';
import { SelectMenu } from './SelectMenu.js';
import {
  SimilarityDetailsModal,
  SimilarityInputAlertButton,
} from './SimilaritySuggestionsBanner.js';
import { SupportersCollapsible } from './SupportersCollapsible.js';
import { Badge, Button, Dialog, Drawer, Field, Input, TabList } from './ui/index.js';

export interface CommunityTemplatesViewProps {
  readonly myPubHex: string;
  readonly communityTitle: string;
  readonly projection: CommunityProjection | null;
  readonly selectedCategoryId: string | null;
  readonly selectedTemplateId: string | null;
  readonly sidebarCollapsed: boolean;
  readonly busy: boolean;
  readonly onToggleSidebar: () => void;
  readonly onSelectCategory: (categoryId: string) => void;
  readonly onSelectTemplate: (templateId: string | null) => void;
  readonly onCreateTemplateCategory: (input: CreateTemplateCategoryInput) => Promise<string | null>;
  readonly onCreateProposalTemplate: (input: CreateProposalTemplateInput) => Promise<string | null>;
  readonly onPickTemplate: (categoryId: string, templateDocIdHex: string) => Promise<void>;
  readonly onUseTemplateInSubject: (
    template: ProposalTemplateSummaryView,
    subjectScope: string,
  ) => void;
}

type DrawerMode = 'closed' | 'new-template' | 'fork' | 'diff';

function toDiffableProposal(tpl: ProposalTemplateSummaryView): ProposalSummaryView {
  return {
    docIdHex: tpl.docIdHex,
    scope: tpl.scope,
    title: tpl.title,
    body: tpl.body,
    fields: tpl.fields,
    authorPubHex: tpl.authorPubHex,
    authorName: tpl.authorName,
    parentHashHex: tpl.parentHashHex,
    timestampMs: tpl.timestampMs,
    deadlineUnixSeconds: null,
    deliberationMode: 'OPEN',
    quorumPct: null,
    requiredVotes: 0,
    status: 'OPEN',
    isVotingOpen: true,
    supersededByDocIdHex: null,
    contentHashHex: computeProposalContentHash({
      scope: tpl.scope,
      title: tpl.title,
      fields: tpl.fields,
      deadlineUnixSeconds: null,
    }),
    duplicateOfDocIdHex: null,
    pickCount: tpl.pickCount,
    supporterPubs: tpl.supporterPubs,
  };
}

export function CommunityTemplatesView({
  myPubHex,
  communityTitle,
  projection,
  selectedCategoryId,
  selectedTemplateId,
  sidebarCollapsed,
  busy,
  onToggleSidebar,
  onSelectCategory,
  onSelectTemplate,
  onCreateTemplateCategory,
  onCreateProposalTemplate,
  onPickTemplate,
  onUseTemplateInSubject,
}: CommunityTemplatesViewProps) {
  const isMobileViewport = useViewportMode() === 'mobile';

  const categories: readonly TemplateCategorySummaryView[] =
    projection?.templateCategories ?? BUILTIN_TEMPLATE_CATEGORIES;
  const allTemplates: readonly ProposalTemplateSummaryView[] = projection?.templates ?? [];
  const members: readonly MemberView[] = projection?.members ?? [];
  const subjects: readonly SubjectSummaryView[] = projection?.subjects ?? [];
  const openSubjects = subjects.filter((s) => !s.isExpired);

  const activeCategoryId =
    selectedCategoryId && categories.some((c) => c.docIdHex === selectedCategoryId)
      ? selectedCategoryId
      : (categories[0]?.docIdHex ?? '');

  const activeCategory = categories.find((c) => c.docIdHex === activeCategoryId) ?? null;

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [originFilter, setOriginFilter] = useState<'all' | 'general' | 'subject'>('all');

  const rawCategoryTemplates = useMemo(
    () => allTemplates.filter((t) => t.categoryId === activeCategoryId),
    [activeCategoryId, allTemplates],
  );
  const hasSubjectTemplatesInCat = useMemo(
    () => rawCategoryTemplates.some((t) => t.originSubjectHashHex !== null),
    [rawCategoryTemplates],
  );

  const categoryTemplates = useMemo(() => {
    const byOrigin =
      originFilter === 'general'
        ? rawCategoryTemplates.filter((t) => t.originSubjectHashHex === null)
        : originFilter === 'subject'
          ? rawCategoryTemplates.filter((t) => t.originSubjectHashHex !== null)
          : rawCategoryTemplates;
    const q = searchQuery.trim().toLowerCase();
    if (!q) {
      return byOrigin;
    }
    return byOrigin.filter(
      (tpl) =>
        tpl.title.toLowerCase().includes(q) ||
        tpl.body.toLowerCase().includes(q) ||
        (tpl.originSubjectTitle ?? '').toLowerCase().includes(q) ||
        (tpl.authorName ?? '').toLowerCase().includes(q) ||
        tpl.fields.some((f) => f.label.toLowerCase().includes(q)),
    );
  }, [originFilter, rawCategoryTemplates, searchQuery]);

  const activeTemplate = selectedTemplateId
    ? (allTemplates.find((t) => t.docIdHex === selectedTemplateId) ?? null)
    : null;

  const [drawerMode, setDrawerMode] = useState<DrawerMode>('closed');
  const [tplTitle, setTplTitle] = useState('');
  const [tplDeadlinePlaceholder, setTplDeadlinePlaceholder] = useState('');
  const [tplFields, setTplFields] = useState<readonly ProposalFieldView[]>(() => [
    createDefaultField('TEXT'),
  ]);
  const [tplSimilarityModalOpen, setTplSimilarityModalOpen] = useState(false);

  const templatesCorpus = useMemo(
    () =>
      buildLexicalCorpus(
        allTemplates.map((tpl) => {
          const sig = extractProposalSearchSignature(tpl.fields);
          return {
            id: tpl.docIdHex,
            item: tpl,
            title: tpl.title,
            body: sig.bodyText || tpl.body,
            exactKeys: sig.exactKeys,
          };
        }),
      ),
    [allTemplates],
  );
  const debouncedTplTitle = useDebouncedValue(tplTitle, 280);
  const debouncedTplFields = useDebouncedValue(tplFields, 280);
  const similarNewTemplates = useMemo(() => {
    if (drawerMode !== 'new-template' || debouncedTplTitle.trim().length < 4) {
      return [];
    }
    const sig = extractProposalSearchSignature(debouncedTplFields);
    return searchLexicalCorpus(templatesCorpus, {
      title: debouncedTplTitle,
      body: sig.bodyText,
      exactKeys: sig.exactKeys,
      minScore: 0.52,
      limit: 3,
    });
  }, [debouncedTplFields, debouncedTplTitle, drawerMode, templatesCorpus]);

  const newTemplateSimilarityItems = similarNewTemplates.map((match) => ({
    id: match.id,
    title: match.item.title,
    meta: `${match.item.fields.length} campos · ${match.item.pickCount} apoios`,
    percent: match.percent,
    actionLabel: 'Abrir modelo',
    onSelect: () => {
      setTplSimilarityModalOpen(false);
      setDrawerMode('closed');
      onSelectCategory(match.item.categoryId);
      onSelectTemplate(match.item.docIdHex);
    },
  }));

  const [forkTitle, setForkTitle] = useState('');
  const [forkDeadlinePlaceholder, setForkDeadlinePlaceholder] = useState('');
  const [forkFields, setForkFields] = useState<readonly ProposalFieldView[]>([]);

  const [showNewCatModal, setShowNewCatModal] = useState(false);
  const [newCatTitle, setNewCatTitle] = useState('');
  const [newCatBody, setNewCatBody] = useState('');
  const [newCatParentHashHex, setNewCatParentHashHex] = useState('');
  const [newCatError, setNewCatError] = useState<string | null>(null);

  const [showUseModal, setShowUseModal] = useState(false);
  const [targetSubjectScope, setTargetSubjectScope] = useState<string>(
    () => openSubjects[0]?.scope ?? subjects[0]?.scope ?? '',
  );

  useEffect(() => {
    const firstScope = openSubjects[0]?.scope ?? subjects[0]?.scope ?? '';
    if (!targetSubjectScope && firstScope) {
      setTargetSubjectScope(firstScope);
    }
  }, [openSubjects, subjects, targetSubjectScope]);

  const isOverlayOpen = activeTemplate !== null || drawerMode === 'new-template';

  const closeOverlay = useCallback(() => {
    setDrawerMode('closed');
    setShowUseModal(false);
    onSelectTemplate(null);
  }, [onSelectTemplate]);

  const closeNewCategoryModal = useCallback(() => {
    setShowNewCatModal(false);
    setNewCatError(null);
  }, []);

  const openNewTemplateDrawer = () => {
    onSelectTemplate(null);
    setTplTitle('');
    setTplDeadlinePlaceholder('');
    setTplFields([
      {
        kind: 'TEXT',
        fieldId: 'tpl-contexto',
        label: 'Objetivo / Contexto',
        text: 'Ex.: Explique quando e por que usar este modelo de proposta.',
      },
    ]);
    setDrawerMode('new-template');
  };

  const toggleForkSplit = (tpl: ProposalTemplateSummaryView) => {
    if (drawerMode === 'fork') {
      setDrawerMode('closed');
      return;
    }
    setForkTitle(tpl.isBuiltIn ? `${tpl.title} (Comunidade)` : tpl.title);
    setForkDeadlinePlaceholder('');
    setForkFields(instantiateTemplateFields(tpl.fields, false));
    setDrawerMode('fork');
  };

  const toggleDiffSplit = () => {
    setDrawerMode((prev) => (prev === 'diff' ? 'closed' : 'diff'));
  };

  const handleCreateCategorySubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = newCatTitle.trim();
    if (trimmed.length < 5) {
      setNewCatError('O nome da categoria deve ter pelo menos 5 caracteres.');
      return;
    }
    if (categories.some((c) => c.title.trim().toLowerCase() === trimmed.toLowerCase())) {
      setNewCatError('Já existe uma categoria de modelo com esse nome.');
      return;
    }
    setNewCatError(null);
    const createdId = await onCreateTemplateCategory({
      title: trimmed,
      body: newCatBody.trim(),
      parentCategoryHashHex: newCatParentHashHex || undefined,
    });
    if (createdId) {
      setNewCatTitle('');
      setNewCatBody('');
      setNewCatParentHashHex('');
      setShowNewCatModal(false);
      onSelectCategory(createdId);
    }
  };

  const diffCandidates = activeTemplate
    ? allTemplates.filter((t) => t.categoryId === activeTemplate.categoryId).map(toDiffableProposal)
    : [];

  const drawerOverflowItems: OverflowMenuItem[] = activeTemplate
    ? [
        {
          id: 'fork-template',
          label: drawerMode === 'fork' ? 'Fechar variação' : 'Criar variação',
          icon: 'fork_right',
          disabled: busy,
          onSelect: () => toggleForkSplit(activeTemplate),
        },
        {
          id: 'diff-template',
          label: drawerMode === 'diff' ? 'Fechar comparação' : 'Comparar versões',
          icon: 'compare_arrows',
          onSelect: toggleDiffSplit,
        },
      ]
    : [];

  const renderVotePill = (tpl: ProposalTemplateSummaryView) => {
    const isMyPick = tpl.supporterPubs.includes(myPubHex);
    if (isMyPick) {
      return (
        <button type="button" className="vote-pill vote-pill--active" disabled>
          <MaterialIcon name="pick" filled />
          <span className="gov-tabular">Picked · {tpl.pickCount}</span>
        </button>
      );
    }
    return (
      <button
        type="button"
        className="vote-pill"
        disabled={busy}
        onClick={() => void onPickTemplate(tpl.categoryId, tpl.docIdHex)}
        title="Eleger este modelo como o melhor desta categoria"
      >
        <MaterialIcon name="pick" />
        <span className="gov-tabular">Pick · {tpl.pickCount}</span>
      </button>
    );
  };

  const subjectSelectOptions = (openSubjects.length > 0 ? openSubjects : subjects).map((subj) => ({
    value: subj.scope,
    label: subj.title,
  }));

  const drawerTitle =
    drawerMode === 'new-template' && !activeTemplate
      ? `Novo modelo em ${activeCategory?.title ?? 'Categoria'}`
      : (activeTemplate?.title ?? 'Modelo');

  return (
    <div className="subview-frame">
      <header className="channel-topbar">
        <div className="channel-topbar__left">
          <button
            type="button"
            className={sidebarCollapsed ? 'icon-btn' : 'icon-btn channel-topbar__menu-mobile'}
            onClick={onToggleSidebar}
            title="Mostrar barra lateral"
            aria-label="Mostrar barra lateral"
          >
            <MaterialIcon name="menu" />
          </button>
          <div className="channel-title-wrap">
            <MaterialIcon name="edit_note" filled />
            <h1 className="channel-title" title={communityTitle}>
              Modelos
            </h1>
          </div>
        </div>

        <div className="channel-topbar__actions">
          <button
            type="button"
            className="icon-btn"
            disabled={busy}
            onClick={() => {
              setNewCatError(null);
              setShowNewCatModal(true);
            }}
            aria-label="Nova categoria de modelo"
            title="Nova categoria"
          >
            <MaterialIcon name="create_new_folder" />
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={() =>
              setSearchOpen((prev) => {
                if (prev) setSearchQuery('');
                return !prev;
              })
            }
            aria-label={searchOpen ? 'Fechar busca' : 'Buscar modelos'}
            aria-expanded={searchOpen}
            title={searchOpen ? 'Fechar busca' : 'Buscar modelos'}
          >
            <MaterialIcon name={searchOpen ? 'search_off' : 'search'} />
          </button>

          {!isMobileViewport && (
            <Button
              variant="primary"
              size="sm"
              disabled={busy || !activeCategoryId}
              onClick={openNewTemplateDrawer}
            >
              <MaterialIcon name="add" className="text-[17px]" />
              <span>Novo modelo</span>
            </Button>
          )}
        </div>
      </header>

      <div className="subview-scroll home-list-surface">
        <div className="subview-container px-4 pb-6 md:px-6">
          {searchOpen && (
            <div className="home-search-bar">
              <input
                type="search"
                className="home-search-input"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar modelo por nome, autor ou campo..."
                aria-label="Buscar modelos"
                autoFocus
              />
            </div>
          )}

          <div className="flex flex-col gap-1.5 border-b border-border-subtle py-2.5">
            <TabList
              tabs={categories.map((cat) => ({
                id: cat.docIdHex,
                label: `${cat.title} · ${cat.templateCount}`,
              }))}
              activeId={activeCategoryId}
              onChange={(catId) => {
                onSelectTemplate(null);
                setDrawerMode('closed');
                onSelectCategory(catId);
              }}
              ariaLabel="Categorias de modelos"
            />

            {activeCategory?.body && (
              <p className="m-0 px-0.5 text-xs text-on-surface-variant">{activeCategory.body}</p>
            )}

            {hasSubjectTemplatesInCat && (
              <div className="flex flex-wrap gap-1.5 pt-1" role="group" aria-label="Filtrar origem">
                {(
                  [
                    { id: 'all', label: 'Todos' },
                    { id: 'general', label: 'Gerais da categoria' },
                    { id: 'subject', label: 'De assuntos' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={
                      originFilter === opt.id
                        ? 'proposal-notion-preset-chip proposal-notion-preset-chip--active'
                        : 'proposal-notion-preset-chip'
                    }
                    onClick={() => setOriginFilter(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {categoryTemplates.length === 0 ? (
            <div className="empty-state">
              <MaterialIcon name={searchQuery.trim() ? 'search' : 'edit_note'} />
              <h2 className="md-title-medium">
                {searchQuery.trim()
                  ? 'Nenhum modelo encontrado'
                  : 'Nenhum modelo nesta categoria ainda'}
              </h2>
              <p className="md-body-medium">
                {searchQuery.trim()
                  ? 'Tente outro termo ou limpe a busca atual.'
                  : 'Crie um formulário padrão com campos e exemplos para ajudar a comunidade a estruturar propostas nesta categoria.'}
              </p>
              {searchQuery.trim() ? (
                <Button variant="outlined" onClick={() => setSearchQuery('')}>
                  <MaterialIcon name="close" />
                  <span>Limpar busca</span>
                </Button>
              ) : (
                <Button variant="primary" onClick={openNewTemplateDrawer}>
                  <MaterialIcon name="add" />
                  <span>Criar primeiro modelo</span>
                </Button>
              )}
            </div>
          ) : (
            <div className="flex flex-col" role="list">
              {categoryTemplates.map((tpl) => {
                const isMyPick = tpl.supporterPubs.includes(myPubHex);
                const isSelected = tpl.docIdHex === activeTemplate?.docIdHex;

                return (
                  <article
                    key={tpl.docIdHex}
                    role="listitem"
                    className={[
                      'proposal-list-row border-b border-outline-variant/50',
                      isMyPick ? 'proposal-list-row--picked' : '',
                      isSelected ? 'proposal-list-row--selected' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                  >
                    <button
                      type="button"
                      className="proposal-list-row__main"
                      onClick={() => {
                        setDrawerMode('closed');
                        onSelectTemplate(tpl.docIdHex);
                      }}
                    >
                      <div className="proposal-list-row__head">
                        <span className="proposal-list-row__title">{tpl.title}</span>
                        {tpl.isTopInCategory && <Badge variant="consensus">Preferido</Badge>}
                        {!tpl.isTopInCategory && tpl.isBuiltIn && (
                          <Badge variant="neutral">Inicial</Badge>
                        )}
                      </div>

                      <div className="proposal-list-row__sub">
                        <span className="proposal-list-row__meta gov-tabular">
                          {tpl.authorName || 'Membro'} · {tpl.fields.length}{' '}
                          {tpl.fields.length === 1 ? 'campo' : 'campos'}
                          {tpl.originSubjectTitle && ` · Do assunto: ${tpl.originSubjectTitle}`}
                          {!tpl.isBuiltIn && ` · ${formatDateMs(tpl.timestampMs)}`}
                        </span>
                      </div>
                    </button>

                    <div className="proposal-list-row__actions">{renderVotePill(tpl)}</div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {isMobileViewport && (
        <button
          type="button"
          className="slack-fab"
          disabled={busy || !activeCategoryId}
          onClick={openNewTemplateDrawer}
          title="Novo modelo"
          aria-label="Novo modelo"
        >
          <MaterialIcon name="add" />
        </button>
      )}

      <Drawer
        open={isOverlayOpen}
        onOpenChange={(open) => {
          if (!open) {
            closeOverlay();
          }
        }}
        title={drawerTitle}
        size={drawerMode === 'fork' || drawerMode === 'diff' ? 'xl' : 'lg'}
        closeLabel="Fechar painel do modelo"
        headerExtra={
          activeTemplate ? (
            <div className="flex items-center gap-1.5">
              {!isMobileViewport && (
                <>
                  {renderVotePill(activeTemplate)}
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={subjects.length === 0}
                    onClick={() => setShowUseModal(true)}
                    title={
                      subjects.length === 0
                        ? 'Crie um assunto primeiro para usar o modelo'
                        : 'Abrir criador de proposta com este modelo'
                    }
                  >
                    <MaterialIcon name="description" className="text-[17px]" />
                    <span>Usar em proposta</span>
                  </Button>
                </>
              )}
              <OverflowMenu items={drawerOverflowItems} label="Mais ações do modelo" />
            </div>
          ) : undefined
        }
        footer={
          activeTemplate && isMobileViewport ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              {renderVotePill(activeTemplate)}
              <Button
                variant="primary"
                size="sm"
                disabled={subjects.length === 0}
                onClick={() => setShowUseModal(true)}
              >
                <MaterialIcon name="description" className="text-[17px]" />
                <span>Usar em proposta</span>
              </Button>
            </div>
          ) : undefined
        }
      >
        {drawerMode === 'new-template' && !activeTemplate ? (
          <div className="detail-drawer__reading">
            <p className="md-body-small mb-3">
              Preencha os campos com exemplos ou instruções (ex.: “Ex.: Descreva o orçamento...”)
              para orientar quem criar propostas usando este modelo.
            </p>
            <ProposalDocumentComposer
              modeLabel="Novo Modelo"
              submitLabel="publicar modelo"
              submitIcon="send"
              deliberationMode="OPEN"
              quorumPct={null}
              subjectScope={activeCategoryId}
              parentHashHex={null}
              draftId={`tpl:${activeCategoryId}`}
              existingDrafts={[]}
              title={tplTitle}
              deadlineInput={tplDeadlinePlaceholder}
              fields={tplFields}
              busy={busy}
              hideLocalDraftActions
              hideDeadlineInput
              titleLabel="Nome do modelo (mín. 5 caracteres)"
              titlePlaceholder="Ex.: Reforma ou Manutenção Predial"
              titleAdornment={
                newTemplateSimilarityItems.length > 0 ? (
                  <SimilarityInputAlertButton
                    ariaLabel={`Ver ${newTemplateSimilarityItems.length} ${newTemplateSimilarityItems.length === 1 ? 'modelo parecido' : 'modelos parecidos'}`}
                    onClick={() => setTplSimilarityModalOpen(true)}
                  />
                ) : undefined
              }
              onChangeTitle={setTplTitle}
              onChangeDeadlineInput={setTplDeadlinePlaceholder}
              onChangeFields={setTplFields}
              onSaveDraft={async () => {}}
              onDeleteDraft={async () => {}}
              onLoadDraft={() => {}}
              onSubmitPublish={async (payload) => {
                const createdId = await onCreateProposalTemplate({
                  categoryId: activeCategoryId,
                  title: payload.title,
                  body: payload.body,
                  fields: payload.fields,
                });
                if (createdId) {
                  setDrawerMode('closed');
                  onSelectTemplate(createdId);
                  return true;
                }
                return false;
              }}
              onCancel={closeOverlay}
            />
          </div>
        ) : (
          activeTemplate && (
            <div
              className={
                drawerMode === 'fork' || drawerMode === 'diff'
                  ? 'detail-drawer__split'
                  : 'detail-drawer__reading'
              }
            >
              <div className="detail-drawer__pane">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{activeCategory?.title ?? 'Modelo'}</Badge>
                  {activeTemplate.originSubjectTitle && (
                    <Badge variant="neutral">Assunto: {activeTemplate.originSubjectTitle}</Badge>
                  )}
                  {activeTemplate.isTopInCategory && (
                    <Badge variant="consensus">Preferido nesta categoria</Badge>
                  )}
                  {activeTemplate.isBuiltIn && <Badge variant="neutral">Modelo inicial</Badge>}
                </div>

                {activeTemplate.parentHashHex && (
                  <button
                    type="button"
                    className="proposal-detail__lineage"
                    onClick={() => {
                      setDrawerMode('closed');
                      onSelectTemplate(activeTemplate.parentHashHex);
                    }}
                  >
                    <MaterialIcon name="fork_right" />
                    <span>
                      Derivado de:{' '}
                      <strong>
                        {allTemplates.find((t) => t.docIdHex === activeTemplate.parentHashHex)
                          ?.title ?? 'Versão anterior'}
                      </strong>
                    </span>
                  </button>
                )}

                <div className="proposal-detail__meta">
                  <span className="author-avatar author-avatar--sm" aria-hidden="true">
                    {getInitials(activeTemplate.authorName || 'Membro', 'M')}
                  </span>
                  <div className="proposal-detail__author-line">
                    <strong>{activeTemplate.authorName || 'Membro'}</strong>
                    {!activeTemplate.isBuiltIn && (
                      <span className="proposal-card__date">
                        · {formatDateMs(activeTemplate.timestampMs)}
                      </span>
                    )}
                  </div>
                </div>

                {activeTemplate.body && <p className="md-body-medium m-0">{activeTemplate.body}</p>}

                <SupportersCollapsible
                  supporterPubs={activeTemplate.supporterPubs}
                  members={members}
                  myPubHex={myPubHex}
                />

                <ProposalFieldsRenderer fields={activeTemplate.fields} />

                <details className="progressive-details mt-2">
                  <summary>
                    <span>Detalhes técnicos</span>
                    <MaterialIcon name="expand_more" />
                  </summary>
                  <div className="progressive-details__body">
                    <div className="md-body-small">
                      <strong>Identificador:</strong>{' '}
                      <span className="mono break-all">{activeTemplate.docIdHex}</span>
                    </div>
                    {activeTemplate.parentHashHex && (
                      <div className="md-body-small">
                        <strong>Modelo de origem:</strong>{' '}
                        <span className="mono break-all">{activeTemplate.parentHashHex}</span>
                      </div>
                    )}
                  </div>
                </details>
              </div>

              {drawerMode === 'fork' && (
                <div className="detail-drawer__pane detail-drawer__pane--editor">
                  <div className="composer-card__header">
                    <div className="btn-row">
                      <MaterialIcon name="fork_right" />
                      <h2 className="md-title-medium">
                        {activeTemplate.isBuiltIn
                          ? 'Personalizar modelo'
                          : 'Criar variação do modelo'}
                      </h2>
                    </div>
                  </div>

                  <ProposalDocumentComposer
                    modeLabel={
                      activeTemplate.isBuiltIn ? 'Modelo da comunidade' : 'Variação do modelo'
                    }
                    submitLabel="publicar modelo"
                    submitIcon="fork_right"
                    deliberationMode="OPEN"
                    quorumPct={null}
                    subjectScope={activeCategoryId}
                    parentHashHex={activeTemplate.isBuiltIn ? null : activeTemplate.docIdHex}
                    draftId={`tpl-fork:${activeTemplate.docIdHex}`}
                    existingDrafts={[]}
                    title={forkTitle}
                    deadlineInput={forkDeadlinePlaceholder}
                    fields={forkFields}
                    busy={busy}
                    hideLocalDraftActions
                    hideDeadlineInput
                    titleLabel="Nome do modelo (mín. 5 caracteres)"
                    titlePlaceholder="Ex.: Modelo de Obra com Garantia"
                    onChangeTitle={setForkTitle}
                    onChangeDeadlineInput={setForkDeadlinePlaceholder}
                    onChangeFields={setForkFields}
                    onSaveDraft={async () => {}}
                    onDeleteDraft={async () => {}}
                    onLoadDraft={() => {}}
                    onSubmitPublish={async (payload) => {
                      const createdId = await onCreateProposalTemplate({
                        categoryId: activeTemplate.categoryId,
                        title: payload.title,
                        body: payload.body,
                        ...(!activeTemplate.isBuiltIn
                          ? { parentHashHex: activeTemplate.docIdHex }
                          : {}),
                        fields: payload.fields,
                      });
                      if (createdId) {
                        setDrawerMode('closed');
                        onSelectTemplate(createdId);
                        return true;
                      }
                      return false;
                    }}
                    onCancel={() => setDrawerMode('closed')}
                  />
                </div>
              )}

              {drawerMode === 'diff' && (
                <div className="detail-drawer__pane detail-drawer__pane--editor">
                  <div className="composer-card__header">
                    <div className="btn-row">
                      <MaterialIcon name="compare_arrows" />
                      <h2 className="md-title-medium">Comparar versões</h2>
                    </div>
                  </div>

                  <ProposalDiffPanel
                    targetProposal={toDiffableProposal(activeTemplate)}
                    candidates={diffCandidates}
                    defaultBaseId={activeTemplate.parentHashHex}
                    itemNoun="modelo"
                  />
                </div>
              )}
            </div>
          )
        )}
      </Drawer>

      <Dialog
        open={showNewCatModal}
        onOpenChange={(open) => {
          if (!open) {
            closeNewCategoryModal();
          }
        }}
        title="Nova Categoria de Modelo"
        closeLabel="Fechar modal"
      >
        <form className="flex flex-col gap-3" onSubmit={(e) => void handleCreateCategorySubmit(e)}>
          {newCatError && (
            <p className="text-xs font-medium text-removal" role="alert">
              {newCatError}
            </p>
          )}
          <Field label="Nome da categoria (mín. 5 caracteres)" htmlFor="new-tpl-cat-title">
            <Input
              id="new-tpl-cat-title"
              minLength={5}
              required
              autoFocus={!isMobileViewport}
              value={newCatTitle}
              onChange={(e) => {
                setNewCatTitle(e.target.value);
                if (newCatError) setNewCatError(null);
              }}
              placeholder="Ex.: Prestação de Contas"
            />
          </Field>
          <Field label="Descrição (opcional)" htmlFor="new-tpl-cat-body">
            <Input
              id="new-tpl-cat-body"
              value={newCatBody}
              onChange={(e) => setNewCatBody(e.target.value)}
              placeholder="Ex.: Relatórios mensais, notas fiscais e auditoria"
            />
          </Field>
          <Field label="Pasta-pai (opcional)">
            <SelectMenu
              value={newCatParentHashHex}
              options={[
                { value: '', label: 'Raiz (nível principal)' },
                ...flattenCategoryTree(categories)
                  .filter((n) => n.depth < 5)
                  .map((n) => ({
                    value: n.category.docIdHex,
                    label: n.indentedTitle,
                  })),
              ]}
              onChange={setNewCatParentHashHex}
              icon="category"
              variant="pill"
              ariaLabel="Selecionar pasta-pai da categoria de modelos"
            />
          </Field>
          <div className="mt-1 flex flex-wrap gap-2">
            <Button type="submit" variant="primary" disabled={busy}>
              <MaterialIcon name="send" />
              <span>Publicar categoria</span>
            </Button>
            <Button type="button" variant="outlined" onClick={closeNewCategoryModal}>
              Cancelar
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={showUseModal && activeTemplate !== null}
        onOpenChange={setShowUseModal}
        title="Usar Modelo em Assunto"
        closeLabel="Fechar modal"
      >
        {activeTemplate && (
          <div className="flex flex-col gap-3">
            <p className="md-body-medium">
              Escolha em qual assunto abrir uma nova proposta pré-preenchida com{' '}
              <strong>{activeTemplate.title}</strong>:
            </p>

            <Field label="Assunto de destino">
              <SelectMenu
                value={targetSubjectScope}
                options={subjectSelectOptions}
                onChange={setTargetSubjectScope}
                icon="category"
                variant="pill"
                ariaLabel="Selecionar assunto de destino"
              />
            </Field>

            <div className="flex flex-wrap gap-2">
              <Button
                variant="primary"
                disabled={!targetSubjectScope}
                onClick={() => {
                  setShowUseModal(false);
                  onUseTemplateInSubject(activeTemplate, targetSubjectScope);
                }}
              >
                <MaterialIcon name="description" />
                <span>Abrir criador de proposta</span>
              </Button>
              <Button variant="outlined" onClick={() => setShowUseModal(false)}>
                Cancelar
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      <SimilarityDetailsModal
        open={
          tplSimilarityModalOpen &&
          drawerMode === 'new-template' &&
          newTemplateSimilarityItems.length > 0
        }
        onOpenChange={setTplSimilarityModalOpen}
        title="Modelos parecidos já existem"
        subtitle="Você pode criar uma melhoria sobre um modelo existente em vez de duplicar."
        items={newTemplateSimilarityItems}
      />
    </div>
  );
}
