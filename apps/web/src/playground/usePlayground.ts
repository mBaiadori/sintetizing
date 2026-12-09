import type { CommunityProjection, SubjectWorkshopView } from '@sintetizing/domain';
import type { LocalIdentity, SintetizeLocalStore } from '@sintetizing/storage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  bootstrapPlaygroundCommunity,
  clearSavedPlaygroundState,
  generatePendingInviteFromBot,
  inviteExtraBotIntoCommunity,
  loadSavedPlaygroundState,
  runBotStep,
  savePlaygroundState,
} from './bot-engine.js';
import type { BotActionToast, CreatePlaygroundCommunityInput, PlaygroundBot } from './types.js';

export interface UsePlaygroundParams {
  readonly enabled: boolean;
  readonly getLocalStore: () => SintetizeLocalStore;
  readonly baseIdentity: LocalIdentity | null;
  readonly selectedCommunityId: string | null;
  readonly projection: CommunityProjection | null;
  readonly workshopsByScope: Readonly<Record<string, SubjectWorkshopView>>;
  readonly reloadFromStore: (targetCommunityId?: string | null) => Promise<void>;
}

const MAX_VISIBLE_TOASTS = 4;
const MAX_HISTORY_ITEMS = 30;
const TOAST_TTL_MS = 14_000;

export function usePlayground({
  enabled,
  getLocalStore,
  baseIdentity,
  selectedCommunityId,
  projection,
  workshopsByScope,
  reloadFromStore,
}: UsePlaygroundParams) {
  const [bots, setBots] = useState<PlaygroundBot[]>(() =>
    enabled ? loadSavedPlaygroundState().bots : [],
  );
  const [activePersonaPubHex, setActivePersonaPubHex] = useState<string | null>(null);
  const [autoPlay, setAutoPlay] = useState(false);
  const [intervalMs, setIntervalMs] = useState(4500);
  const [toasts, setToasts] = useState<BotActionToast[]>([]);
  const [history, setHistory] = useState<BotActionToast[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastInviteCode, setLastInviteCode] = useState<string | null>(null);
  const [pausedHover, setPausedHover] = useState(false);

  const steppingRef = useRef(false);
  const botsRef = useRef(bots);
  botsRef.current = bots;

  const projectionRef = useRef(projection);
  projectionRef.current = projection;

  const workshopsRef = useRef(workshopsByScope);
  workshopsRef.current = workshopsByScope;

  const selectedCommunityIdRef = useRef(selectedCommunityId);
  selectedCommunityIdRef.current = selectedCommunityId;

  const identityOverride = useMemo(() => {
    if (!enabled || !activePersonaPubHex) {
      return null;
    }
    const found = bots.find((b) => b.identity.publicKeyHex === activePersonaPubHex);
    return found?.identity ?? null;
  }, [activePersonaPubHex, bots, enabled]);

  const activePersonaName = useMemo(() => {
    if (identityOverride) {
      return identityOverride.displayName;
    }
    return baseIdentity?.displayName ?? 'Você';
  }, [baseIdentity?.displayName, identityOverride]);

  const pushToasts = useCallback((incoming: readonly BotActionToast[]) => {
    if (incoming.length === 0) {
      return;
    }
    setToasts((prev) => [...prev, ...incoming].slice(-MAX_VISIBLE_TOASTS));
    setHistory((prev) => [...incoming, ...prev].slice(0, MAX_HISTORY_ITEMS));
  }, []);

  const dismissToast = useCallback((toastId: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== toastId));
  }, []);

  // Expira toasts automaticamente (pausado quando o usuário passa o mouse em cima)
  useEffect(() => {
    if (!enabled || toasts.length === 0 || pausedHover) {
      return;
    }
    const timer = setInterval(() => {
      const now = Date.now();
      setToasts((prev) => prev.filter((t) => now - t.createdAtMs < TOAST_TTL_MS));
    }, 1000);
    return () => clearInterval(timer);
  }, [enabled, pausedHover, toasts.length]);

  const createCommunity = useCallback(
    async (
      input: CreatePlaygroundCommunityInput,
      options?: { readonly humanName?: string; readonly startAutoPlay?: boolean },
    ): Promise<string | null> => {
      if (!enabled || steppingRef.current) {
        return null;
      }
      steppingRef.current = true;
      setBusy(true);
      setError(null);
      try {
        const store = getLocalStore();
        const humanIdentity =
          baseIdentity ??
          (await store.createIdentity(options?.humanName?.trim() || 'Você (Treino)'));
        const result = await bootstrapPlaygroundCommunity({
          store,
          humanIdentity,
          input,
        });
        savePlaygroundState(result.communityId, result.bots);
        setBots(result.bots);
        setActivePersonaPubHex(null);
        setLastInviteCode(null);
        await reloadFromStore(result.communityId);
        pushToasts(result.initialToasts);
        if (options?.startAutoPlay) {
          setAutoPlay(true);
        }
        return result.communityId;
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        steppingRef.current = false;
        setBusy(false);
      }
    },
    [baseIdentity, enabled, getLocalStore, pushToasts, reloadFromStore],
  );

  const stepOnce = useCallback(
    async (preferredBotId?: string): Promise<BotActionToast | null> => {
      const commId = selectedCommunityIdRef.current;
      const proj = projectionRef.current;
      if (!enabled || !commId || !proj || steppingRef.current) {
        return null;
      }
      if (botsRef.current.length === 0) {
        return null;
      }
      steppingRef.current = true;
      setBusy(true);
      setError(null);
      try {
        const toast = await runBotStep({
          store: getLocalStore(),
          communityId: commId,
          projection: proj,
          workshopsByScope: workshopsRef.current,
          bots: botsRef.current,
          preferredBotId,
        });
        if (toast) {
          await reloadFromStore(commId);
          pushToasts([toast]);
        }
        return toast;
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : String(err));
        return null;
      } finally {
        steppingRef.current = false;
        setBusy(false);
      }
    },
    [enabled, getLocalStore, pushToasts, reloadFromStore],
  );

  // Auto-play loop com bloqueio de concorrência
  useEffect(() => {
    if (!enabled || !autoPlay || !selectedCommunityId || bots.length === 0) {
      return;
    }
    const timer = setInterval(() => {
      void stepOnce();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [autoPlay, bots.length, enabled, intervalMs, selectedCommunityId, stepOnce]);

  const inviteExtraBot = useCallback(async () => {
    const commId = selectedCommunityIdRef.current;
    const proj = projectionRef.current;
    if (!enabled || !commId || !proj || !baseIdentity || steppingRef.current) {
      return;
    }
    steppingRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const { bot, toast } = await inviteExtraBotIntoCommunity({
        store: getLocalStore(),
        communityId: commId,
        projection: proj,
        humanIdentity: baseIdentity,
        existingBots: botsRef.current,
      });
      const nextBots = [...botsRef.current, bot];
      setBots(nextBots);
      savePlaygroundState(commId, nextBots);
      await reloadFromStore(commId);
      pushToasts([toast]);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      steppingRef.current = false;
      setBusy(false);
    }
  }, [baseIdentity, enabled, getLocalStore, pushToasts, reloadFromStore]);

  const generateInviteForUser = useCallback(async (): Promise<string | null> => {
    const commId = selectedCommunityIdRef.current;
    const proj = projectionRef.current;
    if (!enabled || !commId || !proj || steppingRef.current) {
      return null;
    }
    steppingRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await generatePendingInviteFromBot({
        communityId: commId,
        projection: proj,
        bots: botsRef.current,
      });
      setLastInviteCode(res.inviteCode);
      pushToasts([res.toast]);
      return res.inviteCode;
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      steppingRef.current = false;
      setBusy(false);
    }
  }, [enabled, pushToasts]);

  const toggleBotEnabled = useCallback((botId: string) => {
    setBots((prev) => {
      const next = prev.map((b) => (b.id === botId ? { ...b, enabled: !b.enabled } : b));
      savePlaygroundState(selectedCommunityIdRef.current, next);
      return next;
    });
  }, []);

  const assumePersona = useCallback((pubHex: string | null) => {
    setActivePersonaPubHex(pubHex);
  }, []);

  const wipePlayground = useCallback(async () => {
    setAutoPlay(false);
    steppingRef.current = true;
    setBusy(true);
    setError(null);
    try {
      await getLocalStore().clearAll();
      clearSavedPlaygroundState();
      setBots([]);
      setActivePersonaPubHex(null);
      setToasts([]);
      setHistory([]);
      setLastInviteCode(null);
      await reloadFromStore(null);
    } finally {
      steppingRef.current = false;
      setBusy(false);
    }
  }, [getLocalStore, reloadFromStore]);

  return {
    bots,
    activePersonaPubHex,
    activePersonaName,
    identityOverride,
    isImpersonatingBot: identityOverride !== null,
    autoPlay,
    setAutoPlay,
    intervalMs,
    setIntervalMs,
    toasts,
    history,
    busy,
    error,
    lastInviteCode,
    setPausedHover,
    dismissToast,
    createCommunity,
    stepOnce,
    inviteExtraBot,
    generateInviteForUser,
    toggleBotEnabled,
    assumePersona,
    wipePlayground,
  };
}
