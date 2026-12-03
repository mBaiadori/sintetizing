import type { CommunityProjection } from '@sintetizing/domain';
import { useState } from 'react';
import { formatDateMs, shortHex } from '../utils/format.js';
import { MaterialIcon } from './MaterialIcon.js';
import { PickButton } from './PickButton.js';

export interface EpochSnapshotsDrawerContentProps {
  readonly myPubHex: string;
  readonly projection: CommunityProjection | null;
  readonly busy: boolean;
  readonly onCreateSnapshot: () => Promise<void>;
  readonly onSupportSnapshot: (targetDocIdHex: string) => Promise<void>;
}

/**
 * Conteúdo da gaveta "Épocas & Snapshots (.snap)" em Governança:
 * explica as regras de preservação, exibe a prévia determinística de KEPT vs. PRUNED
 * e permite gerar ou apoiar snapshots da comunidade via COMMUNITY_PICK.
 */
export function EpochSnapshotsDrawerContent({
  myPubHex,
  projection,
  busy,
  onCreateSnapshot,
  onSupportSnapshot,
}: EpochSnapshotsDrawerContentProps) {
  const [previewTab, setPreviewTab] = useState<'kept' | 'pruned'>('kept');

  const curation = projection?.epochCuration ?? null;
  const snapshots = projection?.snapshots ?? [];

  if (!projection || !curation) {
    return (
      <div className="stack">
        <p className="md-body-medium">
          Aguardando a sincronização do estatuto inicial (`.cmnt`) para calcular as épocas da
          comunidade.
        </p>
      </div>
    );
  }

  const previewItems = previewTab === 'kept' ? curation.keptItems : curation.prunedItems;

  return (
    <div className="stack">
      <div className="banner banner--info" role="note">
        <MaterialIcon name="verified_user" />
        <div className="stack-xs">
          <strong>O que importa nunca é apagado</strong>
          <p className="md-body-small">
            Regras (<code>.cmnt</code>), membros, decisões aprovadas, itens em aberto, propostas com
            apoio, ancestrais (<code>PARENT_HASH</code>) e votos finais ficam protegidos em{' '}
            <code>KEPT_MERKLE_ROOT</code>. Apenas itens expirados com 0 apoios e trocas antigas de
            voto em pautas encerradas vão para <code>PRUNED_MERKLE_ROOT</code>.
          </p>
        </div>
      </div>

      <div className="kv-strip" style={{ alignItems: 'flex-start' }}>
        <div className="kv-box">
          <span className="md-label-medium">Época atual</span>
          <strong className="md-title-medium gov-tabular">
            #{curation.currentEpochIndex} ({curation.epochDays}d + {curation.graceDays}d carência)
          </strong>
        </div>
        <div className="kv-box">
          <span className="md-label-medium">Última época selada</span>
          <strong className="md-title-medium gov-tabular">
            {curation.lastSealedEpochIndex !== null
              ? `Época #${curation.lastSealedEpochIndex}`
              : 'Nenhuma'}
          </strong>
        </div>
        <div className="kv-box">
          <span className="md-label-medium">Sua cota nesta época</span>
          <strong className="md-title-medium gov-tabular">
            {curation.currentEpochQuotaUsed.subjects}/{curation.currentEpochQuotaUsed.maxSubjects}{' '}
            assuntos · {curation.currentEpochQuotaUsed.proposals}/
            {curation.currentEpochQuotaUsed.maxProposals} propostas
          </strong>
        </div>
        <div className="kv-box">
          <span className="md-label-medium">Próximo corte</span>
          <strong className="md-title-medium gov-tabular">
            {curation.isNextEpochReadyToSeal
              ? `Época #${curation.nextSealableEpochIndex} pronta`
              : `Fecha em ${formatDateMs(curation.currentEpochEndMs)}`}
          </strong>
        </div>
      </div>

      <div className="stack-xs">
        <div
          className="btn-row"
          style={{ justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}
        >
          <strong>Prévia determinística de curadoria</strong>
          <button
            type="button"
            className="btn btn--sm btn--primary"
            disabled={busy || !projection.activeConfig}
            onClick={() => void onCreateSnapshot()}
          >
            <MaterialIcon name="inventory_2" />
            <span>
              {curation.isNextEpochReadyToSeal
                ? `Gerar Snapshot (Época #${curation.nextSealableEpochIndex})`
                : 'Gerar Checkpoint (.snap)'}
            </span>
          </button>
        </div>
        {!curation.isNextEpochReadyToSeal && (
          <p className="md-body-small" style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
            A época atual ainda está aberta (término + carência em{' '}
            {formatDateMs(curation.graceEndMs)}). O botão acima gera um checkpoint manual com as
            raízes abaixo; o selamento definitivo de época ocorre a partir da Época #1.
          </p>
        )}

        <div className="kv-strip" style={{ alignItems: 'flex-start' }}>
          <div className="kv-box">
            <span className="md-label-medium">KEPT_MERKLE_ROOT ({curation.keptCount})</span>
            <code className="md-body-small">{shortHex(curation.candidateKeptRootHex)}</code>
          </div>
          <div className="kv-box">
            <span className="md-label-medium">PRUNED_MERKLE_ROOT ({curation.prunedCount})</span>
            <code className="md-body-small">{shortHex(curation.candidatePrunedRootHex)}</code>
          </div>
        </div>

        <div className="btn-row" role="tablist" aria-label="Prévia de itens mantidos e podados">
          <button
            type="button"
            role="tab"
            aria-selected={previewTab === 'kept'}
            className={previewTab === 'kept' ? 'btn btn--sm btn--primary' : 'btn btn--sm'}
            onClick={() => setPreviewTab('kept')}
          >
            <MaterialIcon name="check_circle" />
            <span>Mantidos ({curation.keptCount})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={previewTab === 'pruned'}
            className={previewTab === 'pruned' ? 'btn btn--sm btn--primary' : 'btn btn--sm'}
            onClick={() => setPreviewTab('pruned')}
          >
            <MaterialIcon name="delete" />
            <span>Podados ({curation.prunedCount})</span>
          </button>
        </div>

        {previewItems.length === 0 ? (
          <p className="md-body-small" style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
            {previewTab === 'pruned'
              ? 'Nenhum documento elegível para poda até o momento (todo o histórico atual está protegido).'
              : 'Nenhum documento mantido encontrado ainda.'}
          </p>
        ) : (
          <div className="entity-list" style={{ maxHeight: '260px', overflowY: 'auto' }}>
            {previewItems.slice(0, 50).map((item) => (
              <div key={item.docIdHex} className="entity-row">
                <div className="entity-row__main">
                  <div className="stack-xs">
                    <div className="btn-row" style={{ flexWrap: 'wrap' }}>
                      <strong>{item.title}</strong>
                      <span className={`chip chip--${item.universe}`}>{item.docTypeName}</span>
                      <span className="chip">Época #{item.epochIndex}</span>
                    </div>
                    <span className="md-body-small">
                      {item.reasonLabel} · <code>{shortHex(item.docIdHex)}</code>
                    </span>
                  </div>
                </div>
              </div>
            ))}
            {previewItems.length > 50 && (
              <p className="md-body-small">
                Mostrando 50 de {previewItems.length} documentos classificados.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="stack-xs">
        <strong>Snapshots na rede ({snapshots.length})</strong>
        {snapshots.length === 0 ? (
          <p className="md-body-small" style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
            Nenhum snapshot publicado ainda.
          </p>
        ) : (
          <div className="entity-list">
            {snapshots.map((snap) => {
              const supportedByMe = snap.supporterPubs.includes(myPubHex);
              return (
                <article key={snap.docIdHex} className="proposal-flat-row">
                  <div className="proposal-flat-row__main">
                    <div className="proposal-flat-row__badges" style={{ flexWrap: 'wrap' }}>
                      <span className="official-proposal-doc__badge">
                        {snap.status === 'APPROVED'
                          ? 'Aprovado'
                          : `Pendente (${snap.supportCount}/${snap.requiredSupports})`}
                      </span>
                      {snap.matchesLocalRoots === true && (
                        <span className="chip chip--stze">Merkle verificado</span>
                      )}
                      {snap.matchesLocalRoots === false && (
                        <span className="chip chip--left">Merkle divergente</span>
                      )}
                      {snap.matchesLocalRoots === null && (
                        <span className="chip">Sem raízes Merkle</span>
                      )}
                    </div>
                    <h4 className="proposal-flat-row__title">
                      Época #{snap.epochIndex} · {formatDateMs(snap.timestampMs)}
                    </h4>
                    <div className="proposal-flat-row__meta">
                      {snap.memberCount} membros · Corte {shortHex(snap.cutoffHashHex)}
                      {snap.keptMerkleRootHex && snap.prunedMerkleRootHex
                        ? ` · KEPT ${shortHex(snap.keptMerkleRootHex)} · PRUNED ${shortHex(snap.prunedMerkleRootHex)}`
                        : ''}
                    </div>
                  </div>
                  <PickButton
                    count={snap.supportCount}
                    picked={supportedByMe}
                    disabled={busy || snap.status === 'APPROVED'}
                    size="md"
                    onClick={() => void onSupportSnapshot(snap.docIdHex)}
                    ariaLabel={
                      snap.status === 'APPROVED'
                        ? 'Snapshot aprovado'
                        : supportedByMe
                          ? 'Você já deu pick neste snapshot'
                          : 'Dar pick neste snapshot'
                    }
                    title={
                      snap.status === 'APPROVED'
                        ? `${snap.supportCount} picks (aprovado)`
                        : supportedByMe
                          ? 'Você já deu pick'
                          : 'Aprovar snapshot com COMMUNITY_PICK'
                    }
                  />
                </article>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
