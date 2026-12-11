import type { MediaMimeType } from '@sintetizing/wire';
import type {
  CommunityExternalVideoView,
  CommunityFilesIndexView,
  CommunityFileUsageView,
  CommunityMediaFileView,
  CommunityProjection,
  ProposalFieldView,
  SubjectWorkshopView,
} from './types.js';

const VIDEO_HOST_PROVIDERS: ReadonlyArray<readonly [string, string]> = [
  ['youtube.com', 'YouTube'],
  ['youtu.be', 'YouTube'],
  ['youtube-nocookie.com', 'YouTube'],
  ['vimeo.com', 'Vimeo'],
  ['player.vimeo.com', 'Vimeo'],
  ['odysee.com', 'Odysee'],
  ['rumble.com', 'Rumble'],
];

/**
 * Identifica se uma URL de FIELD_LINK aponta para uma plataforma de vídeo suportada.
 */
export function detectExternalVideoProvider(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    for (const [domain, provider] of VIDEO_HOST_PROVIDERS) {
      if (host === domain || host.endsWith(`.${domain}`)) {
        return provider;
      }
    }
    if (host.includes('peertube') || parsed.pathname.startsWith('/videos/watch/')) {
      return 'PeerTube';
    }
    return null;
  } catch {
    return null;
  }
}

interface MediaAccumulator {
  readonly sha256: string;
  readonly mimeType: MediaMimeType;
  readonly sizeBytes: number;
  latestLabel: string;
  latestLabelTs: number;
  readonly labels: Set<string>;
  readonly usages: CommunityFileUsageView[];
  proposalDocIds: Set<string>;
  draftDocIds: Set<string>;
  firstSeenMs: number;
  lastSeenMs: number;
}

interface VideoAccumulator {
  readonly url: string;
  readonly provider: string;
  latestLabel: string;
  latestLabelTs: number;
  readonly labels: Set<string>;
  readonly usages: CommunityFileUsageView[];
  firstSeenMs: number;
  lastSeenMs: number;
}

function collectFromFields(
  fields: readonly ProposalFieldView[],
  usage: CommunityFileUsageView,
  mediaMap: Map<string, MediaAccumulator>,
  videoMap: Map<string, VideoAccumulator>,
): void {
  for (const field of fields) {
    if (field.kind === 'MEDIA') {
      const cleanLabel = field.label.trim() || `Arquivo #${field.sha256.slice(0, 8)}`;
      const existing = mediaMap.get(field.sha256);
      if (!existing) {
        mediaMap.set(field.sha256, {
          sha256: field.sha256,
          mimeType: field.mimeType,
          sizeBytes: field.sizeBytes,
          latestLabel: cleanLabel,
          latestLabelTs: usage.timestampMs,
          labels: new Set([cleanLabel]),
          usages: [usage],
          proposalDocIds: new Set(usage.sourceKind === 'PROPOSAL' ? [usage.docIdHex] : []),
          draftDocIds: new Set(usage.sourceKind === 'DRAFT' ? [usage.docIdHex] : []),
          firstSeenMs: usage.timestampMs,
          lastSeenMs: usage.timestampMs,
        });
      } else {
        existing.labels.add(cleanLabel);
        if (
          !existing.usages.some(
            (u) => u.docIdHex === usage.docIdHex && u.sourceKind === usage.sourceKind,
          )
        ) {
          existing.usages.push(usage);
        }
        if (usage.sourceKind === 'PROPOSAL') {
          existing.proposalDocIds.add(usage.docIdHex);
        } else {
          existing.draftDocIds.add(usage.docIdHex);
        }
        if (usage.timestampMs >= existing.latestLabelTs && field.label.trim()) {
          existing.latestLabel = cleanLabel;
          existing.latestLabelTs = usage.timestampMs;
        }
        existing.firstSeenMs = Math.min(existing.firstSeenMs, usage.timestampMs);
        existing.lastSeenMs = Math.max(existing.lastSeenMs, usage.timestampMs);
      }
      continue;
    }

    if (field.kind === 'LINK') {
      const provider = detectExternalVideoProvider(field.url);
      if (!provider) {
        continue;
      }
      const cleanUrl = field.url.trim();
      const cleanLabel = field.label.trim() || `Vídeo (${provider})`;
      const existing = videoMap.get(cleanUrl);
      if (!existing) {
        videoMap.set(cleanUrl, {
          url: cleanUrl,
          provider,
          latestLabel: cleanLabel,
          latestLabelTs: usage.timestampMs,
          labels: new Set([cleanLabel]),
          usages: [usage],
          firstSeenMs: usage.timestampMs,
          lastSeenMs: usage.timestampMs,
        });
      } else {
        existing.labels.add(cleanLabel);
        if (
          !existing.usages.some(
            (u) => u.docIdHex === usage.docIdHex && u.sourceKind === usage.sourceKind,
          )
        ) {
          existing.usages.push(usage);
        }
        if (usage.timestampMs >= existing.latestLabelTs && field.label.trim()) {
          existing.latestLabel = cleanLabel;
          existing.latestLabelTs = usage.timestampMs;
        }
        existing.firstSeenMs = Math.min(existing.firstSeenMs, usage.timestampMs);
        existing.lastSeenMs = Math.max(existing.lastSeenMs, usage.timestampMs);
      }
    }
  }
}

/**
 * Projeta localmente a biblioteca deduplicada de arquivos (FIELD_MEDIA) e links de vídeo
 * da comunidade a partir dos pacotes já sincronizados no nó.
 */
export function projectCommunityFiles(
  projection: CommunityProjection | null,
  workshopsByScope?: Readonly<Record<string, SubjectWorkshopView>>,
  options?: { readonly includeDrafts?: boolean },
): CommunityFilesIndexView {
  if (!projection) {
    return {
      mediaFiles: [],
      externalVideos: [],
      totalBytesUnique: 0,
      imageCount: 0,
      documentCount: 0,
      videoCount: 0,
    };
  }

  const subjectTitleByScope = new Map<string, string>();
  for (const subj of projection.subjects) {
    subjectTitleByScope.set(subj.scope, subj.title);
  }

  const mediaMap = new Map<string, MediaAccumulator>();
  const videoMap = new Map<string, VideoAccumulator>();

  for (const prop of projection.proposals) {
    const usage: CommunityFileUsageView = {
      sourceKind: 'PROPOSAL',
      docIdHex: prop.docIdHex,
      title: prop.title,
      subjectScope: prop.scope,
      subjectTitle: subjectTitleByScope.get(prop.scope) ?? prop.scope,
      authorPubHex: prop.authorPubHex,
      timestampMs: prop.timestampMs,
    };
    collectFromFields(prop.fields, usage, mediaMap, videoMap);
  }

  if (options?.includeDrafts && workshopsByScope) {
    for (const workshop of Object.values(workshopsByScope)) {
      for (const draft of workshop.activeDrafts) {
        const usage: CommunityFileUsageView = {
          sourceKind: 'DRAFT',
          docIdHex: draft.docIdHex,
          title: draft.title,
          subjectScope: draft.scope,
          subjectTitle: subjectTitleByScope.get(draft.scope) ?? draft.scope,
          authorPubHex: draft.authorPubHex,
          timestampMs: draft.timestampMs,
        };
        collectFromFields(draft.fields, usage, mediaMap, videoMap);
      }
    }
  }

  const mediaFiles: CommunityMediaFileView[] = Array.from(mediaMap.values())
    .map((acc) => ({
      sha256: acc.sha256,
      mimeType: acc.mimeType,
      sizeBytes: acc.sizeBytes,
      latestLabel: acc.latestLabel,
      labels: Array.from(acc.labels),
      usageCount: acc.usages.length,
      proposalCount: acc.proposalDocIds.size,
      draftCount: acc.draftDocIds.size,
      isPinnedInPublishedProposal: acc.proposalDocIds.size > 0,
      firstSeenMs: acc.firstSeenMs,
      lastSeenMs: acc.lastSeenMs,
      usages: [...acc.usages].sort((a, b) => b.timestampMs - a.timestampMs),
    }))
    .sort((a, b) => b.lastSeenMs - a.lastSeenMs);

  const externalVideos: CommunityExternalVideoView[] = Array.from(videoMap.values())
    .map((acc) => ({
      url: acc.url,
      provider: acc.provider,
      latestLabel: acc.latestLabel,
      labels: Array.from(acc.labels),
      usageCount: acc.usages.length,
      firstSeenMs: acc.firstSeenMs,
      lastSeenMs: acc.lastSeenMs,
      usages: [...acc.usages].sort((a, b) => b.timestampMs - a.timestampMs),
    }))
    .sort((a, b) => b.lastSeenMs - a.lastSeenMs);

  let totalBytesUnique = 0;
  let imageCount = 0;
  let documentCount = 0;
  for (const file of mediaFiles) {
    totalBytesUnique += file.sizeBytes;
    if (file.mimeType === 'image/webp' || file.mimeType === 'image/png') {
      imageCount += 1;
    } else {
      documentCount += 1;
    }
  }

  return {
    mediaFiles,
    externalVideos,
    totalBytesUnique,
    imageCount,
    documentCount,
    videoCount: externalVideos.length,
  };
}
