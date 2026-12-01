import type { CommunityFilesIndexView, CommunityProjection, SubjectWorkshopView } from './types.js';
/**
 * Identifica se uma URL de FIELD_LINK aponta para uma plataforma de vídeo suportada.
 */
export declare function detectExternalVideoProvider(rawUrl: string): string | null;
/**
 * Projeta localmente a biblioteca deduplicada de arquivos (FIELD_MEDIA) e links de vídeo
 * da comunidade a partir dos pacotes já sincronizados no nó.
 */
export declare function projectCommunityFiles(projection: CommunityProjection | null, workshopsByScope?: Readonly<Record<string, SubjectWorkshopView>>, options?: {
    readonly includeDrafts?: boolean;
}): CommunityFilesIndexView;
//# sourceMappingURL=media-index.d.ts.map