import { useEffect, useRef } from 'react';

interface DrawerHistoryState {
  readonly __drawerId?: string;
}

let nextIdCounter = 0;

function generateDrawerId(): string {
  nextIdCounter += 1;
  return `drawer-${Date.now()}-${nextIdCounter}`;
}

function readDrawerId(state: unknown): string | null {
  if (typeof state !== 'object' || state === null) {
    return null;
  }
  const candidate = (state as DrawerHistoryState).__drawerId;
  return typeof candidate === 'string' ? candidate : null;
}

function buildDrawerState(baseState: unknown, drawerId: string): Record<string, unknown> {
  if (typeof baseState === 'object' && baseState !== null && !Array.isArray(baseState)) {
    return { ...(baseState as Record<string, unknown>), __drawerId: drawerId };
  }
  return { __drawerId: drawerId };
}

/**
 * Integra um drawer/sheet com o histórico do navegador sem alterar a URL.
 * Ao abrir, injeta uma entrada marcada no topo do histórico para que o botão
 * "Voltar" feche apenas o drawer e mantenha o usuário na mesma página.
 * Ao fechar programaticamente (botão X, backdrop, Esc), remove a entrada
 * injetada sem duplicar nem acumular entradas no histórico.
 */
export function useDrawerHistory(open: boolean, onClose: () => void): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const pushedIdRef = useRef<string | null>(null);
  const isActiveRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined' || !open) {
      return;
    }

    isActiveRef.current = true;

    if (pushedIdRef.current === null) {
      const drawerId = generateDrawerId();
      pushedIdRef.current = drawerId;
      const currentUrl = `${window.location.pathname}${window.location.search}${window.location.hash}`;
      window.history.pushState(buildDrawerState(window.history.state, drawerId), '', currentUrl);
    }

    const onPopState = () => {
      const activeId = pushedIdRef.current;
      if (activeId !== null && readDrawerId(window.history.state) !== activeId) {
        pushedIdRef.current = null;
        onCloseRef.current();
      }
    };

    window.addEventListener('popstate', onPopState);

    return () => {
      window.removeEventListener('popstate', onPopState);
      isActiveRef.current = false;
      const idToPop = pushedIdRef.current;
      if (idToPop === null) {
        return;
      }
      queueMicrotask(() => {
        if (!isActiveRef.current && pushedIdRef.current === idToPop) {
          pushedIdRef.current = null;
          if (readDrawerId(window.history.state) === idToPop) {
            window.history.back();
          }
        }
      });
    };
  }, [open]);
}
