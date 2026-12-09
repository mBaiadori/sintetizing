import type { ProposalFieldView, ProposalTemplateSummaryView } from '@sintetizing/domain';
import { useCallback, useRef, useState } from 'react';

export interface ComposerSnapshot {
  readonly title: string;
  readonly deadlineInput: string;
  readonly fields: readonly ProposalFieldView[];
  readonly appliedTemplate: ProposalTemplateSummaryView | null;
}

interface HistoryState {
  readonly past: readonly ComposerSnapshot[];
  readonly present: ComposerSnapshot;
  readonly future: readonly ComposerSnapshot[];
}

const MAX_HISTORY = 50;
const COALESCE_WINDOW_MS = 700;

/**
 * Gerencia histórico de desfazer/refazer para o editor de proposta,
 * agrupando digitação contínua e registrando ações discretas (blocos/modelos).
 */
export function useComposerHistory(initial: ComposerSnapshot) {
  const [history, setHistory] = useState<HistoryState>({
    past: [],
    present: initial,
    future: [],
  });
  const lastEditRef = useRef<{ key: string | null; at: number }>({ key: null, at: 0 });

  const reset = useCallback((nextInitial: ComposerSnapshot) => {
    lastEditRef.current = { key: null, at: 0 };
    setHistory({ past: [], present: nextInitial, future: [] });
  }, []);

  const commit = useCallback(
    (updater: (prev: ComposerSnapshot) => ComposerSnapshot, groupKey?: string) => {
      const now = Date.now();
      const shouldCoalesce =
        groupKey !== undefined &&
        lastEditRef.current.key === groupKey &&
        now - lastEditRef.current.at < COALESCE_WINDOW_MS;

      lastEditRef.current = { key: groupKey ?? null, at: now };

      setHistory((state) => {
        const nextPresent = updater(state.present);
        if (shouldCoalesce) {
          return {
            past: state.past,
            present: nextPresent,
            future: [],
          };
        }
        const nextPast = [...state.past, state.present].slice(-MAX_HISTORY);
        return {
          past: nextPast,
          present: nextPresent,
          future: [],
        };
      });
    },
    [],
  );

  const undo = useCallback(() => {
    lastEditRef.current = { key: null, at: 0 };
    setHistory((state) => {
      if (state.past.length === 0) {
        return state;
      }
      const previous = state.past[state.past.length - 1]!;
      return {
        past: state.past.slice(0, -1),
        present: previous,
        future: [state.present, ...state.future].slice(0, MAX_HISTORY),
      };
    });
  }, []);

  const redo = useCallback(() => {
    lastEditRef.current = { key: null, at: 0 };
    setHistory((state) => {
      if (state.future.length === 0) {
        return state;
      }
      const next = state.future[0]!;
      return {
        past: [...state.past, state.present].slice(-MAX_HISTORY),
        present: next,
        future: state.future.slice(1),
      };
    });
  }, []);

  return {
    present: history.present,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    reset,
    commit,
    undo,
    redo,
  };
}
