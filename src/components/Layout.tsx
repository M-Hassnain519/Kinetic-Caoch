import React from 'react';
import { Activity, Home, User } from 'lucide-react';
import type { AppRoute } from '../types/fitness';
import { OfflineBanner } from './OfflineBanner';
import { SyncStatusBadge } from './SyncStatusBadge';

interface LayoutProps {
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  userInitial?: string;
  children: React.ReactNode;
}

type PrimaryTab = 'home' | 'progress' | 'profile';

const NAV_ITEMS: {
  id: PrimaryTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'progress', label: 'Progress', icon: Activity },
  { id: 'profile', label: 'Profile', icon: User },
];

export const Layout: React.FC<LayoutProps> = ({
  route,
  onNavigate,
  userInitial,
  children,
}) => {
  const isWorkout = route === 'workout';
  const activeTab: PrimaryTab | null =
    route === 'progress'
      ? 'progress'
      : route === 'profile'
        ? 'profile'
        : route === 'workout'
          ? null
          : 'home';

  return (
    <div className="min-h-[100dvh] w-full max-w-full flex flex-col bg-[var(--kc-bg)] text-[var(--kc-ink)]">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <OfflineBanner />
      <SyncStatusBadge />

      {/* Clean single-row app header with Profile shortcut */}
      {!isWorkout && (
        <header className="sticky top-0 z-30 w-full pt-safe bg-[var(--kc-surface)]/95 backdrop-blur-md border-b border-[var(--kc-border)]">
          <div className="max-w-5xl mx-auto min-h-[56px] lg:h-16 px-4 sm:px-6 flex items-center justify-between gap-4 lg:gap-8">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              aria-label="Kinetic Coach Home"
              className="font-display text-lg lg:text-xl font-bold tracking-tight text-[var(--kc-ink)] min-w-0 shrink truncate min-h-[44px] flex items-center gap-2.5 text-left whitespace-nowrap"
            >
              <span
                aria-hidden="true"
                className="w-2.5 h-2.5 rounded-sm bg-[var(--kc-accent)] shrink-0"
              />
              <span className="truncate">Kinetic Coach</span>
            </button>

            <nav
              aria-label="Primary navigation"
              className="hidden lg:flex items-center gap-8 text-sm font-medium"
            >
              {NAV_ITEMS.map((item) => {
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => onNavigate(item.id)}
                    className={`relative py-2 min-h-[44px] whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'text-[var(--kc-accent-text)] font-semibold'
                        : 'text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)]'
                    }`}
                  >
                    {item.label}
                    {active && (
                      <span
                        aria-hidden="true"
                        className="absolute left-0 right-0 -bottom-2.5 h-0.5 rounded-full bg-[var(--kc-accent-stroke)]"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            <button
              type="button"
              onClick={() => onNavigate('profile')}
              aria-label="Open profile"
              aria-current={route === 'profile' ? 'page' : undefined}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full shrink-0 transition-colors hover:bg-[var(--kc-surface-muted)]"
            >
              <span
                className={`w-9 h-9 rounded-full flex items-center justify-center text-sm font-semibold transition-all ${
                  route === 'profile'
                    ? 'bg-[var(--kc-accent)] text-[var(--kc-accent-on)] ring-2 ring-[var(--kc-accent-stroke-soft)]'
                    : 'bg-[var(--kc-surface-muted)] text-[var(--kc-ink)] border border-[var(--kc-border)]'
                }`}
              >
                {userInitial ? (
                  userInitial
                ) : (
                  <User className="w-[18px] h-[18px]" aria-hidden="true" />
                )}
              </span>
            </button>
          </div>
        </header>
      )}

      {/* Single predictable document scroll container */}
      <main
        id="main-content"
        tabIndex={-1}
        className={`flex-1 w-full min-w-0 outline-none ${
          isWorkout
            ? 'max-w-4xl mx-auto px-4 sm:px-6 py-4 lg:py-8 pb-[calc(2rem+env(safe-area-inset-bottom,0px))]'
            : 'max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-7 lg:py-8 pb-[calc(5.25rem+env(safe-area-inset-bottom,0px))] lg:pb-12'
        }`}
      >
        <div key={route} className="kinetic-screen-enter">
          {children}
        </div>
      </main>

      {/* Fixed Bottom Navigation: 3 primary destinations */}
      {!isWorkout && (
        <nav
          aria-label="Mobile navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 pb-safe bg-[var(--kc-surface)]/95 backdrop-blur-md border-t border-[var(--kc-border)]"
        >
          <div className="grid grid-cols-3 min-h-[58px] w-full">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-current={active ? 'page' : undefined}
                  onClick={() => onNavigate(item.id)}
                  className={`relative flex flex-col items-center justify-center min-h-[48px] w-full min-w-0 px-2 py-1.5 transition-colors ${
                    active
                      ? 'text-[var(--kc-accent-text)] font-semibold'
                      : 'text-[var(--kc-ink-muted)] hover:text-[var(--kc-ink)]'
                  }`}
                >
                  {active && (
                    <span
                      aria-hidden="true"
                      className="absolute top-0 left-1/2 -translate-x-1/2 w-8 h-0.5 rounded-full bg-[var(--kc-accent-stroke)]"
                    />
                  )}
                  <Icon className="w-[21px] h-[21px] shrink-0" aria-hidden="true" />
                  <span className="mt-1 text-[11px] leading-tight truncate max-w-full">
                    {item.label}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
};
