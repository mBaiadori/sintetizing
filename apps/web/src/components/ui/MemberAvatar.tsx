import { useEffect, useState } from 'react';
import { getInitials } from '../../utils/format.js';
import { fetchVerifiedMediaBytes } from '../../utils/media-client.js';
import { useMediaRuntime } from '../../utils/media-context.js';

const avatarUrlCache = new Map<string, string>();
const avatarInFlight = new Map<string, Promise<string | null>>();

async function loadVerifiedAvatarUrl(serverUrl: string, sha256: string): Promise<string | null> {
  const key = `${serverUrl}:${sha256}`;
  const cached = avatarUrlCache.get(key);
  if (cached) {
    return cached;
  }
  const existingPromise = avatarInFlight.get(key);
  if (existingPromise) {
    return existingPromise;
  }

  const promise = (async () => {
    try {
      const bytes = await fetchVerifiedMediaBytes(serverUrl, sha256);
      const copy = new Uint8Array(bytes.length);
      copy.set(bytes);
      const url = URL.createObjectURL(new Blob([copy], { type: 'image/webp' }));
      avatarUrlCache.set(key, url);
      return url;
    } catch {
      return null;
    } finally {
      avatarInFlight.delete(key);
    }
  })();

  avatarInFlight.set(key, promise);
  return promise;
}

export interface MemberAvatarProps {
  readonly displayName: string | null | undefined;
  readonly avatarSha256?: string | null | undefined;
  readonly fallbackInitials?: string;
  readonly className?: string;
  readonly previewUrl?: string | null | undefined;
}

/**
 * Renderiza o avatar verificado por SHA-256 do membro com fallback para iniciais.
 */
export function MemberAvatar({
  displayName,
  avatarSha256,
  fallbackInitials = 'MB',
  className = 'author-avatar',
  previewUrl,
}: MemberAvatarProps) {
  const { mediaServerUrl } = useMediaRuntime();
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(() => {
    if (previewUrl) {
      return previewUrl;
    }
    if (mediaServerUrl && avatarSha256) {
      return avatarUrlCache.get(`${mediaServerUrl}:${avatarSha256}`) ?? null;
    }
    return null;
  });

  useEffect(() => {
    if (previewUrl) {
      setResolvedUrl(previewUrl);
      return;
    }
    if (!mediaServerUrl || !avatarSha256) {
      setResolvedUrl(null);
      return;
    }
    const cacheKey = `${mediaServerUrl}:${avatarSha256}`;
    const cached = avatarUrlCache.get(cacheKey);
    if (cached) {
      setResolvedUrl(cached);
      return;
    }

    let cancelled = false;
    setResolvedUrl(null);
    void loadVerifiedAvatarUrl(mediaServerUrl, avatarSha256).then((url) => {
      if (!cancelled) {
        setResolvedUrl(url);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [avatarSha256, mediaServerUrl, previewUrl]);

  const initials = getInitials(displayName, fallbackInitials);

  return (
    <span className={className} aria-hidden="true">
      {resolvedUrl ? (
        <img
          src={resolvedUrl}
          alt=""
          className="h-full w-full rounded-full object-cover"
          loading="lazy"
        />
      ) : (
        initials
      )}
    </span>
  );
}
