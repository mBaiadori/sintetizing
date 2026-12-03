import { useEffect, useState } from 'react';

export type ViewportMode = 'mobile' | 'desktop';

const MOBILE_MEDIA_QUERY = '(max-width: 900px)';

export function isCompactViewport(): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  if (typeof window.matchMedia === 'function') {
    return window.matchMedia(MOBILE_MEDIA_QUERY).matches;
  }
  return window.innerWidth <= 900;
}

export function useViewportMode(): ViewportMode {
  const [mode, setMode] = useState<ViewportMode>(() =>
    isCompactViewport() ? 'mobile' : 'desktop',
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }

    const mediaQuery = window.matchMedia(MOBILE_MEDIA_QUERY);
    const update = (matches: boolean) => {
      setMode(matches ? 'mobile' : 'desktop');
    };

    update(mediaQuery.matches);

    const handleChange = (event: MediaQueryListEvent) => {
      update(event.matches);
    };

    mediaQuery.addEventListener('change', handleChange);
    return () => {
      mediaQuery.removeEventListener('change', handleChange);
    };
  }, []);

  return mode;
}
