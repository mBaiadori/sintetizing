import type { ProposalTocEntry } from '@sintetizing/domain';
import { useEffect, useState } from 'react';
import { MaterialIcon } from '../MaterialIcon.js';

export interface ProposalTocSidebarProps {
  readonly entries: readonly ProposalTocEntry[];
  readonly bare?: boolean | undefined;
  readonly onSelectEntry?: (() => void) | undefined;
  readonly className?: string | undefined;
}

/**
 * Sumário automático da proposta com destaque da seção visível e rolagem por âncora.
 */
export function ProposalTocSidebar({
  entries,
  bare = false,
  onSelectEntry,
  className = '',
}: ProposalTocSidebarProps) {
  const [activeAnchorId, setActiveAnchorId] = useState<string | null>(
    () => entries[0]?.anchorId ?? null,
  );

  useEffect(() => {
    setActiveAnchorId(entries[0]?.anchorId ?? null);
  }, [entries]);

  useEffect(() => {
    if (entries.length === 0 || typeof IntersectionObserver === 'undefined') {
      return;
    }

    const targets = entries
      .map((entry) => document.getElementById(entry.anchorId))
      .filter((el): el is HTMLElement => el !== null);

    if (targets.length === 0) {
      return;
    }

    const observer = new IntersectionObserver(
      (observed) => {
        const visible = observed
          .filter((item) => item.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveAnchorId(visible[0].target.id);
        }
      },
      {
        rootMargin: '-10% 0px -70% 0px',
        threshold: 0,
      },
    );

    for (const target of targets) {
      observer.observe(target);
    }

    return () => observer.disconnect();
  }, [entries]);

  if (entries.length === 0) {
    return null;
  }

  const handleJump = (anchorId: string) => {
    setActiveAnchorId(anchorId);
    const el = document.getElementById(anchorId);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    onSelectEntry?.();
  };

  return (
    <nav
      className={`proposal-toc ${bare ? 'proposal-toc--bare' : ''} ${className}`.trim()}
      aria-label="Sumário da proposta"
    >
      {!bare && (
        <div className="proposal-toc__header">
          <MaterialIcon name="list" className="gov-icon-sm" />
          <span>Sumário</span>
        </div>
      )}
      <ol className="proposal-toc__list">
        {entries.map((entry) => {
          const isActive = activeAnchorId === entry.anchorId;
          return (
            <li key={entry.anchorId}>
              <button
                type="button"
                className={
                  `proposal-toc__item proposal-toc__item--level-${entry.level}` +
                  (isActive ? ' proposal-toc__item--active' : '')
                }
                aria-current={isActive ? 'location' : undefined}
                onClick={() => handleJump(entry.anchorId)}
              >
                <span className="proposal-toc__item-text">{entry.label}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
