import { buildTestPushPayload, type MemberNotificationPreferences } from '@sintetizing/domain';
import { NostrTransport } from '@sintetizing/network';
import type { LocalIdentity } from '@sintetizing/storage';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  fetchVapidPublicKey,
  getOrCreateDeviceIdHash,
  getPushServerOverride,
  loadLocalNotificationPrefs,
  registerPushSubscription,
  resolvePushServerUrl,
  saveLocalNotificationPrefs,
  sendTestPush,
  setPushServerOverride,
  unregisterPushSubscription,
  urlBase64ToUint8Array,
} from '../utils/push-client.js';

export interface UsePushNotificationsParams {
  readonly identity: LocalIdentity | null;
  readonly communityId: string | null;
  readonly communityTitle: string | null;
  readonly relays: readonly string[];
  readonly onNotifyStatus?: ((msg: string) => void) | undefined;
}

export interface UsePushNotificationsResult {
  readonly prefs: MemberNotificationPreferences;
  readonly permission: NotificationPermission | 'unsupported';
  readonly isSupported: boolean;
  readonly isSubscribed: boolean;
  readonly isIosNeedsInstall: boolean;
  readonly busy: boolean;
  readonly error: string | null;
  readonly pushServerUrl: string | null;
  readonly pushServerOverride: string;
  readonly enableOnDevice: () => Promise<void>;
  readonly disableOnDevice: () => Promise<void>;
  readonly updatePreferences: (next: MemberNotificationPreferences) => Promise<void>;
  readonly sendTestNotification: () => Promise<void>;
  readonly savePushServerOverride: (url: string) => void;
}

function detectIosNeedsInstall(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return false;
  }
  const ua = navigator.userAgent;
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (!isIos) {
    return false;
  }
  const standalone =
    window.matchMedia('(display-mode: standalone)').matches ||
    ('standalone' in navigator && Boolean((navigator as { standalone?: boolean }).standalone));
  return !standalone;
}

function checkPushSupport(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

export function usePushNotifications({
  identity,
  communityId,
  communityTitle,
  relays,
  onNotifyStatus,
}: UsePushNotificationsParams): UsePushNotificationsResult {
  const isSupported = useMemo(() => checkPushSupport(), []);
  const isIosNeedsInstall = useMemo(() => detectIosNeedsInstall(), []);

  const [prefs, setPrefs] = useState<MemberNotificationPreferences>(() =>
    loadLocalNotificationPrefs(Date.now()),
  );
  const [permission, setPermission] = useState<NotificationPermission | 'unsupported'>(() =>
    isSupported ? Notification.permission : 'unsupported',
  );
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [overrideInput, setOverrideInput] = useState(() => getPushServerOverride());

  const transportRef = useRef<NostrTransport | null>(null);
  const syncedIdentityRef = useRef<string | null>(null);

  const pushServerUrl = useMemo(
    () => resolvePushServerUrl(relays, overrideInput),
    [relays, overrideInput],
  );

  useEffect(() => {
    const transport = new NostrTransport();
    transportRef.current = transport;
    return () => {
      transport.destroy();
      if (transportRef.current === transport) {
        transportRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!isSupported) {
      return;
    }
    setPermission(Notification.permission);
    let cancelled = false;
    void navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => {
        if (!cancelled) {
          setIsSubscribed(Boolean(sub));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setIsSubscribed(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isSupported]);

  useEffect(() => {
    if (!identity || relays.length === 0 || !transportRef.current) {
      return;
    }
    const syncKey = `${identity.publicKeyHex}:${relays[0] ?? ''}`;
    if (syncedIdentityRef.current === syncKey) {
      return;
    }
    syncedIdentityRef.current = syncKey;
    const transport = transportRef.current;
    let cancelled = false;

    void transport
      .fetchNotificationPrefs(relays, identity.privateKey, Date.now())
      .then((remote) => {
        if (cancelled || !remote) {
          return;
        }
        setPrefs((current) => {
          if (remote.updatedAtMs > current.updatedAtMs) {
            saveLocalNotificationPrefs(remote);
            return remote;
          }
          return current;
        });
      })
      .catch(() => {
        // Relay offline ou sem preferências salvas ainda
      });

    return () => {
      cancelled = true;
    };
  }, [identity, relays]);

  const syncWithServerIfSubscribed = useCallback(
    async (nextPrefs: MemberNotificationPreferences) => {
      if (!isSupported || !identity || !communityId || !pushServerUrl) {
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (!sub) {
        return;
      }
      await registerPushSubscription({
        baseUrl: pushServerUrl,
        identity,
        communityId,
        deviceIdHash: getOrCreateDeviceIdHash(),
        subscription: sub,
        preferences: nextPrefs,
      });
    },
    [communityId, identity, isSupported, pushServerUrl],
  );

  const enableOnDevice = useCallback(async () => {
    setError(null);
    if (!isSupported) {
      setError('Este navegador não suporta Web Push.');
      return;
    }
    if (isIosNeedsInstall) {
      setError('No iOS, adicione o app à Tela de Início antes de ativar alertas.');
      return;
    }
    if (!identity || !communityId) {
      setError('Selecione uma comunidade antes de ativar notificações.');
      return;
    }
    if (!pushServerUrl) {
      setError('Configure um relay ou URL do servidor de Push.');
      return;
    }

    setBusy(true);
    try {
      const nextPermission = await Notification.requestPermission();
      setPermission(nextPermission);
      if (nextPermission !== 'granted') {
        setError('Permissão de notificação negada no navegador.');
        return;
      }

      const reg = await navigator.serviceWorker.ready;
      let subscription = await reg.pushManager.getSubscription();
      if (!subscription) {
        const vapidPublicKey = await fetchVapidPublicKey(pushServerUrl);
        subscription = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
        });
      }

      await registerPushSubscription({
        baseUrl: pushServerUrl,
        identity,
        communityId,
        deviceIdHash: getOrCreateDeviceIdHash(),
        subscription,
        preferences: prefs,
      });

      if (transportRef.current && relays.length > 0) {
        void transportRef.current.publishNotificationPrefs(relays, prefs, identity.privateKey);
      }

      setIsSubscribed(true);
      onNotifyStatus?.('Notificações push ativadas neste dispositivo.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao ativar notificações.';
      setError(msg);
    } finally {
      setBusy(false);
    }
  }, [
    communityId,
    identity,
    isIosNeedsInstall,
    isSupported,
    onNotifyStatus,
    prefs,
    pushServerUrl,
    relays,
  ]);

  const disableOnDevice = useCallback(async () => {
    setError(null);
    if (!isSupported) {
      return;
    }
    setBusy(true);
    try {
      const reg = await navigator.serviceWorker.ready;
      const subscription = await reg.pushManager.getSubscription();
      if (identity && communityId && pushServerUrl) {
        await unregisterPushSubscription({
          baseUrl: pushServerUrl,
          identity,
          communityId,
          deviceIdHash: getOrCreateDeviceIdHash(),
        }).catch(() => {});
      }
      if (subscription) {
        await subscription.unsubscribe();
      }
      setIsSubscribed(false);
      onNotifyStatus?.('Notificações desativadas neste dispositivo.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao desativar notificações.';
      setError(msg);
    } finally {
      setBusy(false);
    }
  }, [communityId, identity, isSupported, onNotifyStatus, pushServerUrl]);

  const updatePreferences = useCallback(
    async (next: MemberNotificationPreferences) => {
      setError(null);
      const stamped: MemberNotificationPreferences = {
        ...next,
        updatedAtMs: Date.now(),
      };
      setPrefs(stamped);
      saveLocalNotificationPrefs(stamped);

      setBusy(true);
      try {
        if (identity && relays.length > 0 && transportRef.current) {
          await transportRef.current.publishNotificationPrefs(relays, stamped, identity.privateKey);
        }
        await syncWithServerIfSubscribed(stamped);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Falha ao sincronizar preferências.';
        setError(msg);
      } finally {
        setBusy(false);
      }
    },
    [identity, relays, syncWithServerIfSubscribed],
  );

  const sendTestNotification = useCallback(async () => {
    setError(null);
    if (!communityId) {
      return;
    }
    setBusy(true);
    try {
      if (isSubscribed && identity && pushServerUrl) {
        await sendTestPush({
          baseUrl: pushServerUrl,
          identity,
          communityId,
          deviceIdHash: getOrCreateDeviceIdHash(),
        });
        onNotifyStatus?.('Notificação de teste enviada pelo servidor Push.');
        return;
      }
      if (isSupported && Notification.permission === 'granted') {
        const reg = await navigator.serviceWorker.ready;
        const payload = buildTestPushPayload({
          communityId,
          communityTitle: communityTitle ?? undefined,
          nowMs: Date.now(),
        });
        await reg.showNotification(payload.title, {
          body: payload.body,
          icon: '/icon-192.png',
          badge: '/icon-192.png',
          tag: payload.tag,
          data: { url: payload.path },
        });
        onNotifyStatus?.('Notificação de teste exibida localmente.');
        return;
      }
      setError('Ative as notificações neste dispositivo primeiro.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao enviar notificação de teste.';
      setError(msg);
    } finally {
      setBusy(false);
    }
  }, [
    communityId,
    communityTitle,
    identity,
    isSubscribed,
    isSupported,
    onNotifyStatus,
    pushServerUrl,
  ]);

  const handleSavePushServerOverride = useCallback((url: string) => {
    setPushServerOverride(url);
    setOverrideInput(getPushServerOverride());
  }, []);

  return {
    prefs,
    permission,
    isSupported,
    isSubscribed,
    isIosNeedsInstall,
    busy,
    error,
    pushServerUrl,
    pushServerOverride: overrideInput,
    enableOnDevice,
    disableOnDevice,
    updatePreferences,
    sendTestNotification,
    savePushServerOverride: handleSavePushServerOverride,
  };
}
