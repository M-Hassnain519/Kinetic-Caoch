import { useCallback, useEffect, useRef } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';

const CHECK_INTERVAL_MS = 30 * 60 * 1000;
const RELOAD_GUARD_KEY = 'kinetic_sw_auto_reload_at';
const RELOAD_COOLDOWN_MS = 30 * 1000;

function canSafelyAutoReload(): boolean {
  try {
    const raw = window.sessionStorage.getItem(RELOAD_GUARD_KEY);
    if (!raw) return true;
    const lastTs = Number(raw);
    if (!Number.isFinite(lastTs)) return true;
    return Date.now() - lastTs > RELOAD_COOLDOWN_MS;
  } catch {
    return true;
  }
}

function markAutoReloadTimestamp(): void {
  try {
    window.sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()));
  } catch {
    // ignore storage errors in private contexts
  }
}

/**
 * Registers the PWA Service Worker and applies newly deployed updates
 * silently in the background with zero user-facing banners or prompts.
 * Defers activation/reload whenever a workout is active or paused in progress.
 */
export function usePWAUpdate(isWorkoutInProgress: boolean): void {
  const regRef = useRef<ServiceWorkerRegistration | null>(null);
  const updatingRef = useRef(false);

  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    immediate: true,
    onRegisteredSW(_swUrl, registration) {
      regRef.current = registration || null;
      if (registration) {
        registration.update().catch(() => {});
      }
    },
    onRegisterError(error) {
      console.warn('Service worker registration error:', error);
    },
  });

  const checkForUpdatesSilently = useCallback(async () => {
    try {
      const reg =
        regRef.current || (await navigator.serviceWorker?.getRegistration?.()) || null;
      if (!reg) return;
      regRef.current = reg;
      await reg.update();
    } catch {
      // Offline or transient failure — retry quietly on next check
    }
  }, []);

  // Poll silently when tab regains visibility, network returns, or interval fires
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdatesSilently();
      }
    };
    const handleOnline = () => {
      void checkForUpdatesSilently();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('online', handleOnline);
    const interval = window.setInterval(() => {
      void checkForUpdatesSilently();
    }, CHECK_INTERVAL_MS);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('online', handleOnline);
      window.clearInterval(interval);
    };
  }, [checkForUpdatesSilently]);

  // Automatically activate waiting SW and refresh once when no workout is in progress
  useEffect(() => {
    if (!needRefresh || isWorkoutInProgress || updatingRef.current) return;
    if (!canSafelyAutoReload()) return;

    updatingRef.current = true;
    markAutoReloadTimestamp();
    void updateServiceWorker(true).catch(() => {
      updatingRef.current = false;
    });
  }, [needRefresh, isWorkoutInProgress, updateServiceWorker]);
}
