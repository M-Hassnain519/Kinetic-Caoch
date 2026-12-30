import React from 'react';
import { AlertCircle, Cloud, Loader2 } from 'lucide-react';
import { useApp } from '../context/AppContext';

/**
 * Unobtrusive inline sync status shown only when a signed-in user has active sync
 * activity, queued pending writes, or a sync error. Never interrupts workouts.
 */
export const SyncStatusBadge: React.FC = () => {
  const { user, syncStatus, pendingSyncCount, retrySyncNow } = useApp();

  if (!user) return null;
  if (syncStatus === 'synced' && pendingSyncCount === 0) return null;
  if (syncStatus === 'guest') return null;

  if (syncStatus === 'syncing') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="w-full bg-[var(--kc-accent-soft)] border-b border-[var(--kc-border)] text-[var(--kc-accent-text)] px-3.5 py-1.5 flex items-center justify-center gap-1.5 text-[11px] font-medium"
      >
        <Loader2 className="w-3 h-3 animate-spin shrink-0" aria-hidden="true" />
        <span>
          Syncing{pendingSyncCount > 0 ? ` (${pendingSyncCount})` : '…'}
        </span>
      </div>
    );
  }

  if (syncStatus === 'pending') {
    return (
      <div
        role="status"
        aria-live="polite"
        className="w-full bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200/80 dark:border-amber-900 text-amber-900 dark:text-amber-200 px-3.5 py-1.5 flex items-center justify-center gap-2 text-[11px] font-medium"
      >
        <Cloud className="w-3 h-3 shrink-0" aria-hidden="true" />
        <span>
          {pendingSyncCount > 0
            ? `${pendingSyncCount} change${pendingSyncCount === 1 ? '' : 's'} queued — retrying automatically`
            : 'Sync pending — retrying automatically'}
        </span>
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className="w-full bg-red-50 dark:bg-red-950/40 border-b border-red-200/80 dark:border-red-900 text-red-800 dark:text-red-200 px-3.5 py-1.5 flex items-center justify-center gap-2 text-[11px] font-medium"
    >
      <AlertCircle className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span>Sync paused — changes kept on device</span>
      <button
        type="button"
        onClick={() => void retrySyncNow()}
        className="underline font-semibold whitespace-nowrap"
      >
        Retry
      </button>
    </div>
  );
};
