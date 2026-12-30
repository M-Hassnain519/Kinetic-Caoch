import React, { useState } from 'react';
import { ChevronRight } from 'lucide-react';
import type { GoalCatalogItem } from '../data/goalVisuals';

interface GoalCardProps {
  item: GoalCatalogItem;
  /** Top-left badge label over the photograph (e.g., Active, Resume, All levels, Guided, Not started) */
  badgeLabel: string;
  /** Secondary short description line */
  description?: string;
  /** Footer left metric label (e.g., "13 exercises", "Active plan", "0/12 planned") */
  footerLabel: string;
  /** Highlight border/ring in the goal's accent color (active plan on Home or selected goal on Progress) */
  highlighted?: boolean;
  /** Optional completion percentage (0-100) rendered as a sleek progress bar on Progress cards */
  progressPercent?: number;
  /** Accessible aria-pressed state when used as a toggle/selector (Progress) */
  ariaPressed?: boolean;
  /** Use shortTitle for tighter two-column layouts if desired */
  useShortTitle?: boolean;
  onClick: () => void;
}

/**
 * Shared image-led goal card used by both Home and Progress screens
 * so all six goals keep identical photography, accent colors, and proportions.
 */
export const GoalCard: React.FC<GoalCardProps> = ({
  item,
  badgeLabel,
  description,
  footerLabel,
  highlighted = false,
  progressPercent,
  ariaPressed,
  useShortTitle = false,
  onClick,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const displayTitle = useShortTitle ? item.shortTitle : item.title;
  const showProgress = typeof progressPercent === 'number';

  return (
    <button
      type="button"
      aria-pressed={ariaPressed}
      onClick={onClick}
      className={`group w-full text-left rounded-[18px] sm:rounded-[20px] overflow-hidden flex flex-col bg-white dark:bg-[#111C33] border transition-all duration-200 min-w-0 h-full cursor-pointer active:scale-[0.985] shadow-[0_6px_18px_-8px_rgba(16,27,61,0.22)] hover:shadow-[0_12px_26px_-10px_rgba(16,27,61,0.3)] dark:shadow-[0_8px_22px_-8px_rgba(0,0,0,0.55)] ${
        highlighted
          ? `${item.theme.activeRingClass} border-transparent`
          : 'border-[#101B3D]/10 dark:border-white/10 hover:border-[#101B3D]/25 dark:hover:border-white/20'
      }`}
    >
      {/* Prominent photo area with subtle coordinated accent overlay */}
      <div
        className={`relative w-full aspect-[4/3] overflow-hidden shrink-0 ${item.theme.fallbackBgClass}`}
      >
        {!imgFailed && (
          <img
            src={item.theme.image}
            alt={`${item.title} workout photograph`}
            referrerPolicy="no-referrer"
            loading="lazy"
            onError={() => setImgFailed(true)}
            className={`w-full h-full object-cover ${item.imagePosition || 'object-center'} group-hover:scale-105 transition-transform duration-500`}
          />
        )}
        <div
          aria-hidden="true"
          className={`absolute inset-0 bg-gradient-to-t ${item.theme.imageOverlayClass}`}
        />

        {/* High-contrast frosted status/difficulty label */}
        <span className="absolute top-2 left-2 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[#101B3D]/80 backdrop-blur-sm text-white text-[10.5px] font-semibold leading-tight max-w-[calc(100%-1rem)]">
          <span
            aria-hidden="true"
            className="w-1.5 h-1.5 rounded-full shrink-0"
            style={{ backgroundColor: item.theme.accentHex }}
          />
          <span className="truncate">{badgeLabel}</span>
        </span>

        {/* Optional corner completion % readout on Progress cards */}
        {showProgress && (
          <span className="absolute bottom-2 right-2 px-2 py-0.5 rounded-full bg-[#101B3D]/80 backdrop-blur-sm font-mono text-[10.5px] font-bold text-white tabular-nums leading-tight">
            {progressPercent}%
          </span>
        )}
      </div>

      {/* Crisp goal accent hairline */}
      <div
        aria-hidden="true"
        className="h-[3px] w-full shrink-0"
        style={{ backgroundColor: item.theme.accentHex }}
      />

      {/* Clean readable card body */}
      <div className="p-2.5 sm:p-3.5 flex flex-col gap-1 flex-1 min-w-0">
        <h3 className="font-display text-[14.5px] sm:text-base font-bold text-[#101B3D] dark:text-white leading-tight truncate">
          {displayTitle}
        </h3>

        {description && (
          <p className="text-[11px] sm:text-xs text-[#4A5A78] dark:text-slate-300 leading-snug line-clamp-2">
            {description}
          </p>
        )}

        {showProgress && (
          <div
            role="progressbar"
            aria-valuenow={progressPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`${item.title} completion`}
            className="mt-1 h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-white/10 overflow-hidden"
          >
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${progressPercent}%`,
                backgroundColor: item.theme.accentHex,
              }}
            />
          </div>
        )}

        <div className="mt-auto pt-2 flex items-center justify-between gap-1 text-[11px] font-semibold tabular-nums">
          <span className={`truncate ${item.theme.accentTextClass}`}>
            {footerLabel}
          </span>
          <ChevronRight
            className={`w-3.5 h-3.5 shrink-0 transition-transform group-hover:translate-x-0.5 ${item.theme.accentTextClass}`}
            aria-hidden="true"
          />
        </div>
      </div>
    </button>
  );
};
