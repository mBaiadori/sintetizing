import '../styles/graph.css';
import type { CommunityProjection, MemberView, ProposalSummaryView } from '@sintetizing/domain';
import {
  PointerEvent as ReactPointerEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useViewportMode } from '../hooks/useViewportMode.js';
import { formatDateMs, GENERAL_CATEGORY_ID, getPickLockNotice, shortHex } from '../utils/format.js';
import {
  ArmTone,
  buildGraphScene,
  CollapsedCategoryNode,
  getBranchCurvePath,
  GraphFocus,
  ProposalBranchNode,
  SpineSubjectNode,
} from '../utils/sankey-graph.js';
import { FloatingPill, FloatingPillButton, FloatingPillSelect } from './FloatingPill.js';
import { MaterialIcon } from './MaterialIcon.js';
import { OverflowMenu, type OverflowMenuItem } from './OverflowMenu.js';
import { SupportersCollapsible } from './SupportersCollapsible.js';
import { Badge, Button, Dialog, Drawer } from './ui/index.js';

export interface CommunityGraphViewProps {
  readonly myPubHex: string;
  readonly communityTitle: string;
  readonly projection: CommunityProjection | null;
  readonly focus: GraphFocus;
  readonly sidebarCollapsed: boolean;
  readonly busy: boolean;
  readonly onChangeFocus: (focus: GraphFocus) => void;
  readonly onToggleSidebar: () => void;
  readonly onOpenSubjects: () => void;
  readonly onOpenCategoryInWorkspace: (categoryId: string) => void;
  readonly onOpenSubjectInWorkspace: (categoryId: string, scope: string) => void;
  readonly onOpenProposalInWorkspace: (
    categoryId: string,
    scope: string,
    proposalId: string,
  ) => void;
  readonly onPickProposal: (scope: string, docIdHex: string) => Promise<void>;
  readonly onShareProposal: (proposal: ProposalSummaryView) => Promise<void>;
}

const TONE_COLOR: Readonly<Record<ArmTone, string>> = {
  consensus: '#15803d',
  primary: '#2563eb',
  warning: '#d97706',
  muted: '#94a3b8',
};

const MIN_ZOOM = 0.35;
const MAX_ZOOM = 2.0;

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Number(value.toFixed(3))));
}

function collectBranchLineage(
  targetId: string | null,
  branches: readonly ProposalBranchNode[],
): ReadonlySet<string> {
  if (!targetId) {
    return new Set();
  }
  const byId = new Map<string, ProposalBranchNode>();
  const childrenMap = new Map<string, string[]>();
  for (const b of branches) {
    byId.set(b.id, b);
    const list = childrenMap.get(b.parentNodeId);
    if (list) {
      list.push(b.id);
    } else {
      childrenMap.set(b.parentNodeId, [b.id]);
    }
  }

  const result = new Set<string>();
  let curr = byId.get(targetId);
  while (curr) {
    result.add(curr.id);
    curr = byId.get(curr.parentNodeId);
  }
  const queue: string[] = [targetId];
  while (queue.length > 0) {
    const id = queue.shift()!;
    result.add(id);
    for (const childId of childrenMap.get(id) ?? []) {
      if (!result.has(childId)) {
        queue.push(childId);
      }
    }
  }
  return result;
}

function resolveMemberLabel(
  pubHex: string,
  myPubHex: string,
  members: readonly MemberView[],
): string {
  const member = members.find((m) => m.pubHex === pubHex);
  if (pubHex === myPubHex) {
    return member?.displayName ? `${member.displayName} (você)` : 'Você';
  }
  return member?.displayName ?? shortHex(pubHex);
}

export function CommunityGraphView({
  myPubHex,
  communityTitle,
  projection,
  focus,
  sidebarCollapsed,
  busy,
  onChangeFocus,
  onToggleSidebar,
  onOpenSubjects,
  onOpenCategoryInWorkspace,
  onOpenSubjectInWorkspace,
  onOpenProposalInWorkspace,
  onPickProposal,
  onShareProposal,
}: CommunityGraphViewProps) {
  const isMobileViewport = useViewportMode() === 'mobile';
  const [searchQuery, setSearchQuery] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const [expandedSubjectScopes, setExpandedSubjectScopes] = useState<ReadonlySet<string>>(() =>
    focus.kind === 'subject' ? new Set([focus.subjectScope]) : new Set(),
  );
  const [expandedProposalIds, setExpandedProposalIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [nodeSpacing, setNodeSpacing] = useState<number>(16);
  const [zoom, setZoom] = useState<number>(1);
  const [pan, setPan] = useState<{ readonly x: number; readonly y: number }>({
    x: 0,
    y: 0,
  });
  const [isDragging, setIsDragging] = useState(false);

  const [hoveredBranchId, setHoveredBranchId] = useState<string | null>(null);
  const [selectedProposalId, setSelectedProposalId] = useState<string | null>(null);
  const [selectedSubjectScope, setSelectedSubjectScope] = useState<string | null>(null);
  const [showMetaPopover, setShowMetaPopover] = useState(false);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const zoomRef = useRef(zoom);
  zoomRef.current = zoom;
  const panRef = useRef(pan);
  panRef.current = pan;
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{
    startDist: number;
    startZoom: number;
    startPanX: number;
    startPanY: number;
    startMidX: number;
    startMidY: number;
  } | null>(null);
  const dragStateRef = useRef<{
    active: boolean;
    pointerId: number;
    startX: number;
    startY: number;
    originPanX: number;
    originPanY: number;
    moved: boolean;
  } | null>(null);

  useEffect(() => {
    setSelectedProposalId(null);
    setSelectedSubjectScope(null);
    setHoveredBranchId(null);
    setShowMetaPopover(false);
    if (focus.kind === 'subject') {
      setExpandedSubjectScopes(new Set([focus.subjectScope]));
      const subjectForkParents = (projection?.proposals ?? [])
        .filter((p) => p.scope === focus.subjectScope && p.parentHashHex)
        .map((p) => p.parentHashHex!);
      setExpandedProposalIds(new Set(subjectForkParents));
    } else {
      setExpandedSubjectScopes(new Set());
      setExpandedProposalIds(new Set());
    }
  }, [projection?.communityId, focus]);

  useEffect(() => {
    if (projection) {
      setSearchQuery('');
    }
  }, [projection?.communityId]);

  const scene = useMemo(() => {
    if (!projection) {
      return null;
    }
    return buildGraphScene({
      projection,
      myPubHex,
      focus,
      expandedSubjectScopes,
      expandedProposalIds,
      nodeSpacing,
      searchQuery,
    });
  }, [
    projection,
    myPubHex,
    focus,
    expandedSubjectScopes,
    expandedProposalIds,
    nodeSpacing,
    searchQuery,
  ]);

  const handleFitFocus = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport || !scene) {
      return;
    }
    const vw = viewport.clientWidth;
    const vh = viewport.clientHeight;
    if (vw <= 0 || vh <= 0) {
      return;
    }
    const padX = 48;
    const padY = 92;
    const fitScale = clampZoom(Math.min(1, (vw - padX) / scene.width, (vh - padY) / scene.height));
    const nextX = Math.round((vw - scene.width * fitScale) / 2);
    const nextY = Math.round(Math.max(20, (vh - scene.height * fitScale - 36) / 2));
    setZoom(fitScale);
    setPan({ x: nextX, y: nextY });
  }, [scene]);

  const focusKey =
    focus.kind === 'community'
      ? 'community'
      : focus.kind === 'category'
        ? `cat:${focus.categoryId}`
        : `subj:${focus.categoryId}:${focus.subjectScope}`;

  useEffect(() => {
    const id = window.requestAnimationFrame(() => {
      handleFitFocus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [projection?.communityId, focusKey]);

  const applyZoomAtPoint = useCallback(
    (nextZoomRaw: number, clientX?: number, clientY?: number) => {
      const nextZoom = clampZoom(nextZoomRaw);
      const viewport = viewportRef.current;
      if (!viewport) {
        setZoom(nextZoom);
        return;
      }
      const rect = viewport.getBoundingClientRect();
      const pivotX = clientX !== undefined ? clientX - rect.left : rect.width / 2;
      const pivotY = clientY !== undefined ? clientY - rect.top : rect.height / 2;

      setZoom((prevZoom) => {
        if (prevZoom === nextZoom) {
          return prevZoom;
        }
        const ratio = nextZoom / prevZoom;
        setPan((prevPan) => ({
          x: Math.round(pivotX - (pivotX - prevPan.x) * ratio),
          y: Math.round(pivotY - (pivotY - prevPan.y) * ratio),
        }));
        return nextZoom;
      });
    },
    [],
  );

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) {
      return;
    }
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      if (e.deltaY === 0) {
        return;
      }
      const factor = e.ctrlKey
        ? Math.min(1.25, Math.max(0.8, Math.exp(-e.deltaY * 0.01)))
        : e.deltaY < 0
          ? 1.1
          : 0.9;
      applyZoomAtPoint(zoomRef.current * factor, e.clientX, e.clientY);
    };
    const onGesture = (e: Event) => {
      e.preventDefault();
    };
    viewport.addEventListener('wheel', onWheel, { passive: false });
    viewport.addEventListener('gesturestart', onGesture, { passive: false });
    viewport.addEventListener('gesturechange', onGesture, { passive: false });
    return () => {
      viewport.removeEventListener('wheel', onWheel);
      viewport.removeEventListener('gesturestart', onGesture);
      viewport.removeEventListener('gesturechange', onGesture);
    };
  }, [applyZoomAtPoint]);

  const handlePointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) {
      return;
    }
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input, select, a, .graph-controls-pill')) {
      return;
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (activePointersRef.current.size === 2) {
      const [p1, p2] = Array.from(activePointersRef.current.values());
      if (!p1 || !p2) {
        return;
      }
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const rect = e.currentTarget.getBoundingClientRect();
      dragStateRef.current = null;
      setIsDragging(false);
      if (dist > 0) {
        pinchStateRef.current = {
          startDist: dist,
          startZoom: zoomRef.current,
          startPanX: panRef.current.x,
          startPanY: panRef.current.y,
          startMidX: (p1.x + p2.x) / 2 - rect.left,
          startMidY: (p1.y + p2.y) / 2 - rect.top,
        };
      }
      return;
    }

    if (activePointersRef.current.size === 1) {
      pinchStateRef.current = null;
      dragStateRef.current = {
        active: true,
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        originPanX: panRef.current.x,
        originPanY: panRef.current.y,
        moved: false,
      };
      setIsDragging(true);
    }
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    const pinch = pinchStateRef.current;
    if (pinch && activePointersRef.current.size === 2) {
      const [p1, p2] = Array.from(activePointersRef.current.values());
      if (!p1 || !p2) {
        return;
      }
      const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      if (dist <= 0 || pinch.startDist <= 0) {
        return;
      }
      const rect = e.currentTarget.getBoundingClientRect();
      const midX = (p1.x + p2.x) / 2 - rect.left;
      const midY = (p1.y + p2.y) / 2 - rect.top;
      const nextZoom = clampZoom(pinch.startZoom * (dist / pinch.startDist));
      const ratio = nextZoom / pinch.startZoom;
      setZoom(nextZoom);
      setPan({
        x: Math.round(midX - (pinch.startMidX - pinch.startPanX) * ratio),
        y: Math.round(midY - (pinch.startMidY - pinch.startPanY) * ratio),
      });
      return;
    }

    const drag = dragStateRef.current;
    if (!drag || !drag.active || drag.pointerId !== e.pointerId) {
      return;
    }
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      drag.moved = true;
    }
    setPan({
      x: drag.originPanX + dx,
      y: drag.originPanY + dy,
    });
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);

    if (pinchStateRef.current) {
      if (activePointersRef.current.size < 2) {
        pinchStateRef.current = null;
      }
      if (activePointersRef.current.size === 1) {
        const remaining = Array.from(activePointersRef.current.entries())[0];
        if (remaining) {
          const [remainingId, remainingPos] = remaining;
          dragStateRef.current = {
            active: true,
            pointerId: remainingId,
            startX: remainingPos.x,
            startY: remainingPos.y,
            originPanX: panRef.current.x,
            originPanY: panRef.current.y,
            moved: true,
          };
          setIsDragging(true);
        }
      }
      return;
    }

    const drag = dragStateRef.current;
    if (!drag || drag.pointerId !== e.pointerId) {
      return;
    }
    if (!drag.moved) {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('button, input, select, a')) {
        setSelectedProposalId(null);
        setSelectedSubjectScope(null);
      }
    }
    dragStateRef.current = null;
    setIsDragging(false);
  };

  const categoryOptions = useMemo(() => {
    if (!projection) {
      return [];
    }
    const counts = new Map<string, number>();
    const knownIds = new Set(projection.categories.map((c) => c.docIdHex));
    for (const s of projection.subjects) {
      const cid =
        s.categoryHashHex && knownIds.has(s.categoryHashHex)
          ? s.categoryHashHex
          : GENERAL_CATEGORY_ID;
      counts.set(cid, (counts.get(cid) ?? 0) + 1);
    }

    const list: Array<{ id: string; title: string; subjectCount: number }> =
      projection.categories.map((c) => ({
        id: c.docIdHex,
        title: c.title,
        subjectCount: counts.get(c.docIdHex) ?? 0,
      }));
    if (counts.has(GENERAL_CATEGORY_ID) || list.length === 0) {
      list.unshift({
        id: GENERAL_CATEGORY_ID,
        title: 'Geral',
        subjectCount: counts.get(GENERAL_CATEGORY_ID) ?? 0,
      });
    }
    return list;
  }, [projection]);

  const activeCategoryId = focus.kind === 'community' ? null : focus.categoryId;
  const activeCategoryTitle =
    activeCategoryId !== null
      ? (categoryOptions.find((c) => c.id === activeCategoryId)?.title ?? 'Geral')
      : null;

  const activeHighlightBranchId =
    hoveredBranchId ?? (selectedProposalId ? `prop-${selectedProposalId}` : null);

  const highlightedBranchIds = useMemo(() => {
    if (!scene || scene.kind !== 'category-tree') {
      return new Set<string>();
    }
    return collectBranchLineage(activeHighlightBranchId, scene.branches);
  }, [scene, activeHighlightBranchId]);

  const selectedBranch: ProposalBranchNode | null = useMemo(() => {
    if (!scene || scene.kind !== 'category-tree' || !selectedProposalId) {
      return null;
    }
    return scene.branches.find((b) => b.proposal.docIdHex === selectedProposalId) ?? null;
  }, [scene, selectedProposalId]);

  const selectedSubjectNode: SpineSubjectNode | null = useMemo(() => {
    if (!scene || scene.kind !== 'category-tree' || !selectedSubjectScope || selectedBranch) {
      return null;
    }
    return scene.subjects.find((s) => s.subject.scope === selectedSubjectScope) ?? null;
  }, [scene, selectedSubjectScope, selectedBranch]);

  const selectedSubjectBranches: readonly ProposalBranchNode[] = useMemo(() => {
    if (!scene || scene.kind !== 'category-tree' || !selectedSubjectNode) {
      return [];
    }
    return scene.branches.filter((b) => b.proposal.scope === selectedSubjectNode.subject.scope);
  }, [scene, selectedSubjectNode]);

  const toggleSubjectExpand = (scope: string) => {
    setExpandedSubjectScopes((prev) => {
      const next = new Set(prev);
      if (next.has(scope)) {
        next.delete(scope);
      } else {
        next.add(scope);
      }
      return next;
    });
  };

  const toggleProposalExpand = (docIdHex: string) => {
    setExpandedProposalIds((prev) => {
      const next = new Set(prev);
      if (next.has(docIdHex)) {
        next.delete(docIdHex);
      } else {
        next.add(docIdHex);
      }
      return next;
    });
  };

  const allSubjectsExpanded =
    scene?.kind === 'category-tree' &&
    scene.subjects.length > 0 &&
    scene.subjects.every((s) => expandedSubjectScopes.has(s.subject.scope));

  const toggleAllSubjects = () => {
    if (scene?.kind !== 'category-tree') {
      return;
    }
    if (allSubjectsExpanded) {
      setExpandedSubjectScopes(new Set());
      setExpandedProposalIds(new Set());
    } else {
      const allScopes = new Set(scene.subjects.map((s) => s.subject.scope));
      setExpandedSubjectScopes(allScopes);
      const allForkParents = (projection?.proposals ?? [])
        .filter((p) => allScopes.has(p.scope) && p.parentHashHex)
        .map((p) => p.parentHashHex!);
      setExpandedProposalIds(new Set(allForkParents));
    }
  };

  const renderBreadcrumb = () => (
    <nav className="graph-breadcrumb" aria-label="Navegação do grafo">
      <button
        type="button"
        className={focus.kind === 'community' ? 'graph-crumb graph-crumb--active' : 'graph-crumb'}
        onClick={() => onChangeFocus({ kind: 'community' })}
      >
        <MaterialIcon name="hub" />
        <span>{communityTitle}</span>
      </button>

      {activeCategoryTitle && (
        <>
          <span className="graph-crumb-sep" aria-hidden="true">
            /
          </span>
          <span className="graph-crumb graph-crumb--active">
            <MaterialIcon name="category" />
            <span>{activeCategoryTitle}</span>
          </span>
        </>
      )}
    </nav>
  );

  const renderInspectorDrawer = () => {
    if (!projection) {
      return null;
    }

    const isOpen = selectedBranch !== null || selectedSubjectNode !== null;
    const closeInspector = () => {
      setSelectedProposalId(null);
      setSelectedSubjectScope(null);
    };

    let drawerTitle = '';
    let headerExtra: ReactNode = undefined;
    let footer: ReactNode = undefined;
    let body: ReactNode = null;

    if (selectedBranch) {
      const {
        proposal,
        subject,
        categoryId,
        categoryTitle,
        requiredVotes,
        quorumProgressPct,
        quorumReached,
        isMyPick,
        parentProposal,
        childForks,
      } = selectedBranch;

      const authorLabel = resolveMemberLabel(proposal.authorPubHex, myPubHex, projection.members);
      const lockNotice = getPickLockNotice(proposal, isMyPick);
      const overflowItems: OverflowMenuItem[] = [
        {
          id: 'open-subject',
          label: 'Abrir assunto',
          icon: 'tag',
          onSelect: () => onOpenSubjectInWorkspace(categoryId, proposal.scope),
        },
        {
          id: 'share-proposal',
          label: 'Copiar link da proposta',
          icon: 'share',
          onSelect: () => void onShareProposal(proposal),
        },
      ];

      drawerTitle = proposal.title;
      headerExtra = (
        <div className="flex items-center gap-1.5">
          <Badge variant="primary">{proposal.parentHashHex ? 'Síntese' : 'Proposta'}</Badge>
          {quorumReached && <Badge variant="consensus">Consenso</Badge>}
        </div>
      );

      footer = (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {isMyPick ? (
            <button type="button" className="vote-pill vote-pill--active" disabled>
              <MaterialIcon name="pick" filled />
              <span className="gov-tabular">Picked · {proposal.pickCount}</span>
            </button>
          ) : (
            <button
              type="button"
              className="vote-pill"
              disabled={busy || !proposal.isVotingOpen}
              onClick={() => void onPickProposal(proposal.scope, proposal.docIdHex)}
              title={proposal.isVotingOpen ? 'Pick esta proposta' : 'Prazo de votação encerrado'}
            >
              <MaterialIcon name="pick" />
              <span className="gov-tabular">
                {proposal.isVotingOpen ? 'Pick' : 'Encerrada'} · {proposal.pickCount}
              </span>
            </button>
          )}

          <div className="flex items-center gap-1.5">
            <Button
              variant="primary"
              size="sm"
              onClick={() =>
                onOpenProposalInWorkspace(categoryId, proposal.scope, proposal.docIdHex)
              }
            >
              <MaterialIcon name="open_in_new" className="text-[17px]" />
              <span>Abrir proposta</span>
            </Button>
            <OverflowMenu items={overflowItems} label="Mais ações da proposta" />
          </div>
        </div>
      );

      body = (
        <div className="flex flex-col gap-3.5">
          <p className="m-0 text-xs font-medium text-on-surface-variant">
            {categoryTitle} · #{subject.title}
          </p>

          <div className="flex flex-col gap-1.5 border-y border-border-subtle py-2.5">
            <strong className="text-sm font-semibold text-on-surface gov-tabular">
              {proposal.quorumPct === null
                ? `Assunto aberto · ${proposal.pickCount} pick(s)`
                : quorumReached
                  ? `Consenso atingido (${proposal.pickCount} picks)`
                  : `${proposal.pickCount} de ${requiredVotes} picks (${quorumProgressPct}%)`}
            </strong>
            {proposal.quorumPct !== null && (
              <div className="progress-track" aria-hidden="true">
                <div
                  className={
                    quorumReached ? 'progress-fill progress-fill--consensus' : 'progress-fill'
                  }
                  style={{ width: `${quorumProgressPct}%` }}
                />
              </div>
            )}
            {proposal.deadlineUnixSeconds !== null && (
              <p className="m-0 text-xs text-on-surface-variant">
                {proposal.isVotingOpen
                  ? `Prazo até ${formatDateMs(proposal.deadlineUnixSeconds * 1000)}`
                  : `Prazo encerrado em ${formatDateMs(proposal.deadlineUnixSeconds * 1000)} (${proposal.status === 'APPROVED' ? 'Aprovada' : 'Expirada'})`}
              </p>
            )}
          </div>

          {parentProposal && (
            <button
              type="button"
              className="graph-inspector__lineage-btn surface-flat rounded-none border-b border-border-subtle"
              onClick={() => setSelectedProposalId(parentProposal.docIdHex)}
            >
              <MaterialIcon name="fork_right" />
              <span>Baseada em: {parentProposal.title}</span>
            </button>
          )}

          <p className="m-0 whitespace-pre-wrap text-sm leading-relaxed text-on-surface">
            {proposal.body}
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border-subtle pt-2.5 text-xs text-on-surface-variant">
            <span>Por {authorLabel}</span>
            <span>{formatDateMs(proposal.timestampMs)}</span>
          </div>

          {proposal.supporterPubs.length > 0 && (
            <div className="border-t border-border-subtle pt-2">
              <SupportersCollapsible
                supporterPubs={proposal.supporterPubs}
                members={projection.members}
                myPubHex={myPubHex}
              />
            </div>
          )}

          {childForks.length > 0 && (
            <div className="flex flex-col gap-1.5 border-t border-border-subtle pt-2.5">
              <span className="md-label-medium">Sínteses derivadas ({childForks.length})</span>
              <div className="graph-inspector__fork-list">
                {childForks.map((child) => (
                  <button
                    key={child.docIdHex}
                    type="button"
                    className="graph-inspector__fork-chip surface-flat bg-surface-subtle"
                    onClick={() => setSelectedProposalId(child.docIdHex)}
                  >
                    <span className="graph-inspector__fork-title">{child.title}</span>
                    <span className="gov-tabular">{child.pickCount}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {lockNotice && (
            <div
              className={
                lockNotice.tone === 'warning' ? 'banner banner--warning' : 'banner banner--info'
              }
              role="status"
            >
              <MaterialIcon name={lockNotice.tone === 'warning' ? 'lock' : 'check_circle'} />
              <span>
                <strong>{lockNotice.title}:</strong> {lockNotice.description}
              </span>
            </div>
          )}
        </div>
      );
    } else if (selectedSubjectNode) {
      const { subject, categoryId, proposalCount, quorumReached, dateLabel, expanded } =
        selectedSubjectNode;
      const categoryLabel = activeCategoryTitle ?? 'Geral';

      drawerTitle = subject.title;
      headerExtra = (
        <div className="flex items-center gap-1.5">
          <Badge variant="primary">Assunto</Badge>
          {quorumReached && <Badge variant="consensus">Consenso</Badge>}
        </div>
      );

      footer = (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="primary"
            size="sm"
            onClick={() => onOpenSubjectInWorkspace(categoryId, subject.scope)}
          >
            <MaterialIcon name="open_in_new" className="text-[17px]" />
            <span>Abrir assunto</span>
          </Button>
          {proposalCount > 0 && (
            <Button variant="outlined" size="sm" onClick={() => toggleSubjectExpand(subject.scope)}>
              <MaterialIcon
                name={expanded ? 'unfold_less' : 'unfold_more'}
                className="text-[17px]"
              />
              <span>{expanded ? 'Recolher no grafo' : 'Expandir no grafo'}</span>
            </Button>
          )}
        </div>
      );

      body = (
        <div className="flex flex-col gap-3.5">
          <p className="m-0 text-xs font-medium text-on-surface-variant">
            {categoryLabel} · {dateLabel}
          </p>

          <div className="flex flex-col gap-2 border-t border-border-subtle pt-3">
            <span className="md-label-medium gov-tabular">
              {proposalCount} {proposalCount === 1 ? 'proposta vinculada' : 'propostas vinculadas'}
            </span>

            {selectedSubjectBranches.length > 0 ? (
              <div className="graph-inspector__fork-list">
                {selectedSubjectBranches.map((branch) => (
                  <button
                    key={branch.id}
                    type="button"
                    className="graph-inspector__fork-chip surface-flat bg-surface-subtle"
                    onClick={() => {
                      setSelectedSubjectScope(null);
                      setSelectedProposalId(branch.proposal.docIdHex);
                    }}
                  >
                    <span className="graph-inspector__fork-title">{branch.title}</span>
                    <span className="gov-tabular">
                      {branch.pickCount} {branch.pickCount === 1 ? 'pick' : 'picks'}
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <p className="md-body-medium">Nenhuma proposta criada neste assunto ainda.</p>
            )}
          </div>

          {subject.isExpired && subject.deadlineUnixSeconds !== null && (
            <div className="banner banner--warning" role="status">
              <MaterialIcon name="schedule" />
              <span>
                Assunto encerrado em {formatDateMs(subject.deadlineUnixSeconds * 1000)}. Novas
                manifestações de pick ficam bloqueadas após o prazo.
              </span>
            </div>
          )}
        </div>
      );
    }

    return (
      <Drawer
        open={isOpen}
        onOpenChange={(open) => {
          if (!open) {
            closeInspector();
          }
        }}
        title={drawerTitle}
        headerExtra={headerExtra}
        footer={footer}
        size="md"
        closeLabel="Fechar detalhes"
      >
        {body}
      </Drawer>
    );
  };

  const renderCollapsedCategoryNode = (cat: CollapsedCategoryNode) => (
    <button
      key={cat.id}
      type="button"
      className={`graph-cat-node graph-cat-node--${cat.tone}`}
      style={{ left: cat.x, top: cat.y }}
      onClick={() => onChangeFocus({ kind: 'category', categoryId: cat.categoryId })}
      title={`Abrir grafo da categoria ${cat.title}`}
    >
      <div className="graph-cat-node__top">
        <span
          className={`graph-cat-node__dot graph-cat-node__dot--${cat.tone}`}
          aria-hidden="true"
        />
        <span className="graph-cat-node__title">{cat.title}</span>
      </div>
      <div className="graph-cat-node__meta gov-tabular">
        <span>
          {cat.subjectCount} {cat.subjectCount === 1 ? 'assunto' : 'assuntos'}
        </span>
        {cat.proposalCount > 0 && (
          <span>
            · {cat.proposalCount} {cat.proposalCount === 1 ? 'proposta' : 'propostas'}
          </span>
        )}
        {cat.consensusCount > 0 && (
          <span className="graph-cat-node__consensus">· {cat.consensusCount} ✓</span>
        )}
      </div>
    </button>
  );

  const renderSpineSubject = (subjNode: SpineSubjectNode) => {
    const labelStyle =
      subjNode.labelSide === 'left'
        ? {
            right: (scene?.kind === 'category-tree' ? scene.width - scene.spineX : 0) + 16,
            top: subjNode.y,
          }
        : {
            left: (scene?.kind === 'category-tree' ? scene.spineX : 0) + 16,
            top: subjNode.y,
          };

    return (
      <div key={subjNode.id}>
        <button
          type="button"
          className={[
            'graph-spine-subject',
            `graph-spine-subject--${subjNode.tone}`,
            subjNode.expanded ? 'graph-spine-subject--expanded' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          style={{
            left: scene?.kind === 'category-tree' ? scene.spineX : 0,
            top: subjNode.y,
          }}
          onClick={() => toggleSubjectExpand(subjNode.subject.scope)}
          title={
            subjNode.expanded ? 'Clique para recolher propostas' : 'Clique para expandir propostas'
          }
          aria-expanded={subjNode.expanded}
          aria-label={`${subjNode.subject.title} (${subjNode.proposalCount} propostas)`}
        />

        <button
          type="button"
          className={[
            'graph-spine-subj-label',
            `graph-spine-subj-label--${subjNode.labelSide}`,
            subjNode.expanded ? 'graph-spine-subj-label--expanded' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          style={labelStyle}
          onClick={() => {
            setSelectedProposalId(null);
            setSelectedSubjectScope((prev) =>
              prev === subjNode.subject.scope ? null : subjNode.subject.scope,
            );
            setExpandedSubjectScopes((prev) => {
              const next = new Set(prev);
              next.add(subjNode.subject.scope);
              return next;
            });
          }}
          onDoubleClick={() =>
            onOpenSubjectInWorkspace(subjNode.categoryId, subjNode.subject.scope)
          }
          title={`${subjNode.subject.title} — clique para abrir detalhes`}
        >
          <span className="graph-spine-subj-label__line">
            <span className="graph-spine-subj-label__title">{subjNode.subject.title}</span>
            <span className="graph-spine-subj-label__count gov-tabular">
              ({subjNode.proposalCount})
            </span>
            {subjNode.quorumReached && (
              <span className="graph-arm__check" title="Consenso atingido">
                ✓
              </span>
            )}
          </span>
          <span className="graph-spine-subj-label__date gov-tabular">{subjNode.dateLabel}</span>
        </button>
      </div>
    );
  };

  const renderBranchNode = (branch: ProposalBranchNode) => {
    const isHighlighted = highlightedBranchIds.size === 0 || highlightedBranchIds.has(branch.id);
    const isSelected = selectedProposalId === branch.proposal.docIdHex;

    const positionStyle =
      branch.side === 'right'
        ? { left: branch.x - 7, top: branch.y }
        : {
            right: (scene?.kind === 'category-tree' ? scene.width - branch.x : 0) - 7,
            top: branch.y,
          };

    const dotElement = (
      <span
        className={[
          'graph-arm__dot',
          `graph-arm__dot--${branch.tone}`,
          branch.isMyPick ? 'graph-arm__dot--mypick' : '',
          isSelected ? 'graph-arm__dot--selected' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        aria-hidden="true"
      />
    );

    const textBlock = (
      <span className={`graph-branch__text graph-branch__text--${branch.side}`}>
        <span className="graph-branch__title-row">
          <span className="graph-branch__title">{branch.title}</span>
          {branch.quorumReached && (
            <span className="graph-arm__check" title="Consenso atingido">
              ✓
            </span>
          )}
        </span>
        <span className="graph-branch__supports gov-tabular">
          {branch.pickCount} {branch.pickCount === 1 ? 'pick' : 'picks'}
          {branch.isMyPick ? ' · Você' : ''}
        </span>
      </span>
    );

    const forkToggle =
      branch.childCount > 0 ? (
        <span
          role="button"
          tabIndex={0}
          className={
            branch.expanded
              ? 'graph-branch__fork-toggle graph-branch__fork-toggle--open gov-tabular'
              : 'graph-branch__fork-toggle gov-tabular'
          }
          onClick={(e) => {
            e.stopPropagation();
            toggleProposalExpand(branch.proposal.docIdHex);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              toggleProposalExpand(branch.proposal.docIdHex);
            }
          }}
          title={
            branch.expanded
              ? 'Esconder sínteses'
              : `Abrir ${branch.childCount} ${branch.childCount === 1 ? 'síntese' : 'sínteses'}`
          }
          aria-expanded={branch.expanded}
        >
          <span>{branch.childCount}</span>
        </span>
      ) : null;

    return (
      <button
        key={branch.id}
        type="button"
        className={[
          'graph-branch',
          `graph-branch--${branch.side}`,
          `graph-branch--${branch.tone}`,
          branch.childCount > 0 ? 'graph-branch--has-children' : '',
          isSelected ? 'graph-branch--selected' : '',
          !isHighlighted ? 'graph-arm--dimmed' : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={positionStyle}
        onMouseEnter={() => setHoveredBranchId(branch.id)}
        onMouseLeave={() => setHoveredBranchId(null)}
        onClick={() => {
          setSelectedSubjectScope(null);
          setSelectedProposalId((prev) =>
            prev === branch.proposal.docIdHex ? null : branch.proposal.docIdHex,
          );
        }}
        title={`${branch.title} — clique para abrir detalhes`}
      >
        {branch.side === 'right' ? (
          <>
            <span className="graph-branch__main">
              {dotElement}
              {textBlock}
            </span>
            {forkToggle}
          </>
        ) : (
          <>
            {forkToggle}
            <span className="graph-branch__main">
              {textBlock}
              {dotElement}
            </span>
          </>
        )}
      </button>
    );
  };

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

          {renderBreadcrumb()}
        </div>

        <div className="channel-topbar__actions">
          <button
            type="button"
            className="icon-btn"
            onClick={() =>
              setSearchOpen((prev) => {
                if (prev) setSearchQuery('');
                return !prev;
              })
            }
            aria-label={searchOpen ? 'Fechar busca' : 'Buscar no grafo'}
            aria-expanded={searchOpen}
            title={searchOpen ? 'Fechar busca' : 'Buscar no grafo'}
          >
            <MaterialIcon name={searchOpen ? 'search_off' : 'search'} />
          </button>
        </div>
      </header>

      {searchOpen && (
        <div className="home-search-bar px-4">
          <input
            type="search"
            className="home-search-input"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              focus.kind === 'community' ? 'Buscar categoria...' : 'Buscar assunto ou proposta...'
            }
            aria-label="Filtrar no grafo"
            autoFocus
          />
        </div>
      )}

      <div className="graph-workspace">
        <div
          ref={viewportRef}
          className={isDragging ? 'graph-viewport graph-viewport--dragging' : 'graph-viewport'}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
        >
          {!scene ? (
            <div className="empty-state">
              <MaterialIcon name="sync" />
              <p className="md-body-medium">Carregando grafo da comunidade...</p>
            </div>
          ) : (
            <>
              <div
                className="graph-stage-transform"
                style={{
                  width: scene.width,
                  height: scene.height,
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
                }}
              >
                {scene.kind === 'community-map' ? (
                  <>
                    {scene.categories.map(renderCollapsedCategoryNode)}
                    {scene.categories.length === 0 && (
                      <div className="graph-empty-overlay" style={{ top: 140 }}>
                        <p className="md-body-medium">
                          Nenhuma categoria encontrada com esse filtro.
                        </p>
                      </div>
                    )}
                  </>
                ) : (
                  <div
                    className="graph-tree"
                    style={{
                      left: 0,
                      top: 0,
                      width: scene.width,
                      height: scene.height,
                    }}
                  >
                    <svg
                      className="graph-svg"
                      width={scene.width}
                      height={scene.height}
                      viewBox={`0 0 ${scene.width} ${scene.height}`}
                      aria-hidden="true"
                    >
                      {/* Tronco vertical da categoria */}
                      <line
                        x1={scene.spineX}
                        y1={scene.spineTopY}
                        x2={scene.spineX}
                        y2={scene.spineBottomY}
                        stroke="#2563eb"
                        strokeWidth={10}
                        strokeOpacity={0.09}
                        strokeLinecap="round"
                      />
                      <line
                        x1={scene.spineX}
                        y1={scene.spineTopY}
                        x2={scene.spineX}
                        y2={scene.spineBottomY}
                        stroke="#2563eb"
                        strokeWidth={3.5}
                        strokeLinecap="round"
                      />

                      {/* Ramificações de propostas e sínteses */}
                      {scene.branches.map((branch) => {
                        const pathD = getBranchCurvePath(branch);
                        const strokeColor = TONE_COLOR[branch.tone];
                        const isHighlighted =
                          highlightedBranchIds.size === 0 || highlightedBranchIds.has(branch.id);
                        const isFocused = highlightedBranchIds.has(branch.id);
                        const opacity = isHighlighted ? 1 : 0.24;

                        return (
                          <g
                            key={branch.id}
                            style={{
                              opacity,
                              transition: 'opacity 140ms ease',
                            }}
                          >
                            <path
                              d={pathD}
                              fill="none"
                              stroke={strokeColor}
                              strokeWidth={branch.strokeWidth + (isFocused ? 8 : 5)}
                              strokeOpacity={isFocused ? 0.18 : 0.07}
                              strokeLinecap="round"
                            />
                            <path
                              d={pathD}
                              fill="none"
                              stroke={strokeColor}
                              strokeWidth={branch.strokeWidth}
                              strokeLinecap="round"
                            />
                          </g>
                        );
                      })}
                    </svg>

                    {/* Assuntos ao longo do tronco */}
                    {scene.subjects.map(renderSpineSubject)}

                    {/* Nó base: criação [categoria] */}
                    <div
                      className="graph-spine-creation"
                      style={{
                        left: scene.spineX,
                        top: scene.spineBottomY,
                      }}
                    >
                      <span className="graph-spine-creation__dot" aria-hidden="true" />
                      <div className="graph-spine-creation__text">
                        <span className="graph-spine-creation__title">{scene.creationLabel}</span>
                        <span className="graph-spine-creation__date gov-tabular">
                          {scene.creationDateLabel}
                        </span>
                      </div>
                    </div>

                    {/* Nós de propostas e ramificações */}
                    {scene.branches.map(renderBranchNode)}

                    {scene.subjects.length === 0 && (
                      <div className="graph-empty-overlay" style={{ top: scene.spineTopY + 12 }}>
                        <p className="md-body-medium">
                          {searchQuery
                            ? 'Nenhum assunto corresponde à busca.'
                            : 'Nenhum assunto criado nesta categoria ainda.'}
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Controlador flutuante de zoom, expansão e foco */}
              <div
                className="graph-controls-pill"
                role="toolbar"
                aria-label="Controles do canvas do grafo"
              >
                <div className="graph-controls-pill__group">
                  <button
                    type="button"
                    className="graph-ctrl-btn"
                    onClick={() => applyZoomAtPoint(zoom - 0.15)}
                    title="Diminuir zoom"
                    aria-label="Diminuir zoom"
                  >
                    <MaterialIcon name="remove" />
                  </button>
                  <button
                    type="button"
                    className="graph-ctrl-zoom-readout gov-tabular"
                    onClick={() => applyZoomAtPoint(1)}
                    title="Redefinir zoom para 100%"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    className="graph-ctrl-btn"
                    onClick={() => applyZoomAtPoint(zoom + 0.15)}
                    title="Aumentar zoom"
                    aria-label="Aumentar zoom"
                  >
                    <MaterialIcon name="add" />
                  </button>
                </div>

                <span className="graph-controls-pill__sep" aria-hidden="true" />

                <button
                  type="button"
                  className="graph-ctrl-action"
                  onClick={handleFitFocus}
                  title="Centralizar e ajustar grafo na tela"
                >
                  <MaterialIcon name="center_focus_strong" />
                  <span>Focar</span>
                </button>
              </div>
            </>
          )}
        </div>

        {renderInspectorDrawer()}
      </div>

      <FloatingPill ariaLabel="Ações do grafo">
        {categoryOptions.length > 0 && (
          <FloatingPillSelect
            icon="category"
            ariaLabel="Escolher categoria do grafo"
            align="right"
            direction="up"
            value={activeCategoryId ?? ''}
            active={activeCategoryId !== null}
            onChange={(catId) => {
              if (!catId) {
                onChangeFocus({ kind: 'community' });
              } else {
                onChangeFocus({ kind: 'category', categoryId: catId });
              }
            }}
            options={[
              { value: '', label: 'Todas as categorias (mapa)' },
              ...categoryOptions.map((cat) => ({
                value: cat.id,
                label: `${cat.title} (${cat.subjectCount})`,
              })),
            ]}
          />
        )}
        {scene?.kind === 'category-tree' && (
          <FloatingPillButton
            icon={allSubjectsExpanded ? 'unfold_less' : 'unfold_more'}
            ariaLabel={allSubjectsExpanded ? 'Esconder todos' : 'Mostrar todos'}
            title={allSubjectsExpanded ? 'Esconder todos' : 'Mostrar todos'}
            active={allSubjectsExpanded}
            onClick={toggleAllSubjects}
          />
        )}
        {scene && (
          <FloatingPillButton
            icon="info"
            ariaLabel="Legenda e resumo do grafo"
            title="Legenda e resumo"
            active={showMetaPopover}
            ariaPressed={showMetaPopover}
            onClick={() => setShowMetaPopover(true)}
          />
        )}
        {activeCategoryId !== null && (
          <FloatingPillButton
            icon="open_in_new"
            ariaLabel="Abrir no Workspace"
            title="Abrir no Workspace"
            onClick={() => onOpenCategoryInWorkspace(activeCategoryId)}
          />
        )}
        {!isMobileViewport && (
          <FloatingPillButton
            icon="forum"
            ariaLabel="Ver assuntos"
            title="Ver assuntos"
            onClick={onOpenSubjects}
          />
        )}
      </FloatingPill>

      <Dialog
        open={showMetaPopover && scene !== null}
        onOpenChange={setShowMetaPopover}
        title="Resumo e legenda do grafo"
        closeLabel="Fechar legenda"
      >
        {scene && (
          <div className="flex flex-col gap-3">
            <div className="graph-stats gov-tabular flex-wrap">
              {scene.kind === 'community-map' ? (
                <>
                  <span>{scene.stats.categoriesCount} categoria(s)</span>
                  <span>· {scene.stats.subjectsCount} assunto(s)</span>
                  <span>· {scene.stats.proposalsCount} proposta(s)</span>
                </>
              ) : (
                <>
                  <span>{scene.stats.subjectsCount} assunto(s)</span>
                  <span>· {scene.stats.proposalsCount} proposta(s)</span>
                  <span>· {scene.stats.totalPicks} pick(s)</span>
                  <span>· {scene.stats.consensusCount} consenso(s)</span>
                </>
              )}
            </div>

            <div
              className="graph-legend flex-col items-start gap-2 border-t border-border-subtle pt-3"
              aria-label="Legenda do grafo"
            >
              <span className="graph-legend__item">
                <span className="graph-legend__dot graph-legend__dot--primary" />
                <span>Líder / Ativo</span>
              </span>
              <span className="graph-legend__item">
                <span className="graph-legend__dot graph-legend__dot--consensus" />
                <span>Consenso</span>
              </span>
              <span className="graph-legend__item">
                <span className="graph-legend__dot graph-legend__dot--warning" />
                <span>Em síntese</span>
              </span>
            </div>

            {scene.kind === 'category-tree' && (
              <label
                className="graph-controls-pill__spacing w-full justify-between border-t border-border-subtle pt-3"
                title="Ajustar distância vertical entre os nós"
              >
                <span className="md-label-medium">Espaçamento</span>
                <input
                  type="range"
                  className="graph-slider"
                  min={6}
                  max={40}
                  step={2}
                  value={nodeSpacing}
                  onChange={(e) => setNodeSpacing(Number(e.target.value))}
                  aria-label="Distância entre nós"
                />
                <span className="graph-ctrl-spacing-val gov-tabular">{nodeSpacing}px</span>
              </label>
            )}
          </div>
        )}
      </Dialog>
    </div>
  );
}
