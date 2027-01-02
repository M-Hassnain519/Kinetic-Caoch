import React, { useEffect } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import { KNOCK_KNEES_SAFETY_POINTS } from '../lib/knockKnees';

export interface KnockKneesSafetyModalProps {
  open: boolean;
  /** 'confirm' shows "I Understand · Start" before launching a workout; 'info' shows "Got It". */
  mode?: 'confirm' | 'info';
  onConfirm?: () => void;
  onClose: () => void;
}

export const KnockKneesSafetyModal: React.FC<KnockKneesSafetyModalProps> = ({
  open,
  mode = 'confirm',
  onConfirm,
  onClose,
}) => {
  useEffect(() => {
    if (!open) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const isConfirm = mode === 'confirm';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="knock-knees-safety-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-sm rounded-3xl border border-emerald-200/70 bg-white p-5 shadow-2xl dark:border-emerald-900/60 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#087F73]/12 text-[#087F73] dark:bg-teal-500/20 dark:text-teal-300">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h2
                id="knock-knees-safety-title"
                className="text-lg font-bold tracking-tight text-[#101B3D] dark:text-white"
              >
                Before You Start
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Knock Knees safety guide
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close safety notice"
            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <ul className="mt-4 space-y-2.5">
          {KNOCK_KNEES_SAFETY_POINTS.map((point, idx) => (
            <li
              key={idx}
              className="flex items-start gap-2.5 rounded-xl bg-slate-50 px-3 py-2.5 text-[13px] leading-snug text-slate-700 dark:bg-slate-800/70 dark:text-slate-200"
            >
              <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#087F73]/15 text-[11px] font-bold text-[#087F73] dark:bg-teal-500/25 dark:text-teal-300">
                {idx + 1}
              </span>
              <span>{point}</span>
            </li>
          ))}
        </ul>

        <div className="mt-5 flex items-center gap-2">
          {isConfirm ? (
            <>
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] flex-1 rounded-2xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => {
                  onConfirm?.();
                }}
                className="min-h-[44px] flex-[1.5] rounded-2xl bg-[#087F73] px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#06695f]"
              >
                I Understand · Start
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] w-full rounded-2xl bg-[#087F73] px-4 text-sm font-bold text-white shadow-sm transition-colors hover:bg-[#06695f]"
            >
              Got It
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
