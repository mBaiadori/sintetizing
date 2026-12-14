import type { ProposalBacklink } from '@sintetizing/domain';
import { formatDateMs } from '../../utils/format.js';
import { MaterialIcon } from '../MaterialIcon.js';
import { CITATION_RELATION_LABELS } from '../ProposalDocumentFields.js';

export interface ProposalBacklinksSectionProps {
  readonly backlinks: readonly ProposalBacklink[];
  readonly onNavigateProposal: (docIdHex: string) => void;
}

/**
 * Seção de referências reversas exibindo propostas que citam, estendem ou contestam a atual.
 */
export function ProposalBacklinksSection({
  backlinks,
  onNavigateProposal,
}: ProposalBacklinksSectionProps) {
  if (backlinks.length === 0) {
    return null;
  }

  return (
    <section
      id="proposal-backlinks"
      className="proposal-backlinks proposal-field-anchor"
      aria-label="Referenciada por"
    >
      <h2 className="md-title-medium flex items-center gap-1.5">
        <MaterialIcon name="link" className="gov-icon-sm" />
        <span>Referenciada por ({backlinks.length})</span>
      </h2>
      <div className="entity-list">
        {backlinks.map((item) => (
          <button
            key={`${item.sourceProposal.docIdHex}:${item.relation}`}
            type="button"
            className="fork-child-row"
            onClick={() => onNavigateProposal(item.sourceProposal.docIdHex)}
          >
            <div className="fork-child-item__main">
              <span className="fork-child-item__title">{item.sourceProposal.title}</span>
              <span className="md-label-medium">
                {CITATION_RELATION_LABELS[item.relation]}
                {item.label ? ` · ${item.label}` : ''} ·{' '}
                {formatDateMs(item.sourceProposal.timestampMs)}
              </span>
            </div>
            <span className="chip gov-tabular">
              {item.sourceProposal.pickCount}{' '}
              {item.sourceProposal.pickCount === 1 ? 'apoio' : 'apoios'}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
