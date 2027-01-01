import React, { useMemo, useState } from 'react';
import { AppProvider, useApp } from './context/AppContext';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Layout } from './components/Layout';
import { OnboardingFlow } from './components/OnboardingFlow';
import { usePWAUpdate } from './hooks/usePWAUpdate';
import { HomeScreen } from './screens/HomeScreen';
import { PlansScreen } from './screens/PlansScreen';
import { ProgressScreen } from './screens/ProgressScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { AssessmentModal } from './screens/AssessmentModal';
import { WorkoutScreen } from './screens/WorkoutScreen';
import { getProgramDayForSession } from './lib/programDuration';
import { isDraftForCompletedPushupDay } from './lib/pushupSession';
import { isDraftForCompletedPullupDay } from './lib/pullupSession';
import type { AppRoute, GoalId, PlanDay, TrainingPlan } from './types/fitness';

const AppShell: React.FC = () => {
  const {
    user,
    authReady,
    cloudDataReady,
    cloudProfileExists,
    profile,
    plans,
    workouts,
    assessments,
    activeDraft,
    canStartPlanDay,
    setActiveDraft,
    onboardingDismissed,
  } = useApp();
  const [route, setRoute] = useState<AppRoute>('home');
  const [assessmentTarget, setAssessmentTarget] = useState<{
    goalId: GoalId;
    fullBody?: boolean;
  } | null>(null);
  const [focusPlanId, setFocusPlanId] = useState<string | null>(null);
  const [onboardingSessionOpen, setOnboardingSessionOpen] = useState(false);
  const [onboardingFinishedThisSession, setOnboardingFinishedThisSession] = useState(false);
  const [activeSession, setActiveSession] = useState<{
    plan: TrainingPlan;
    weekNumber: number;
    day: PlanDay;
    programDay?: number;
  } | null>(null);

  usePWAUpdate(route === 'workout' || Boolean(activeDraft));

  // Determine cleanly whether first-time onboarding should appear without interrupting returning users
  const shouldShowOnboarding = useMemo(() => {
    if (onboardingFinishedThisSession) return false;
    if (onboardingSessionOpen) return true;
    if (!authReady) return false;
    if (user && !cloudDataReady) return false;
    if (profile.onboardingCompleted) return false;
    if (onboardingDismissed) return false;

    const hasExistingTrainingData =
      plans.length > 0 || workouts.length > 0 || assessments.length > 0;
    if (hasExistingTrainingData) return false;

    // Signed-in returning user with an existing cloud profile containing personal metrics skips onboarding
    if (
      user &&
      cloudProfileExists &&
      (profile.weightKg !== undefined ||
        profile.heightCm !== undefined ||
        profile.gender !== undefined)
    ) {
      return false;
    }

    // Resume an in-progress draft or show onboarding for a genuine first-time user
    return true;
  }, [
    onboardingFinishedThisSession,
    onboardingSessionOpen,
    authReady,
    user,
    cloudDataReady,
    cloudProfileExists,
    profile.onboardingCompleted,
    profile.weightKg,
    profile.heightCm,
    profile.gender,
    onboardingDismissed,
    plans.length,
    workouts.length,
    assessments.length,
  ]);

  const scrollToTop = () => {
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' });
  };

  const launchWorkout = (
    plan: TrainingPlan,
    weekNumber: number,
    day: PlanDay,
    programDay?: number,
  ) => {
    const livePlan = plans.find((p) => p.id === plan.id) || plan;
    const liveWeek = livePlan.weeks.find((w) => w.weekNumber === weekNumber);
    const liveDay = liveWeek?.days.find((d) => d.id === day.id) || day;
    const check = canStartPlanDay(livePlan.id, weekNumber, liveDay.id);
    if (!check.allowed) {
      setFocusPlanId(livePlan.id);
      setRoute('plans');
      scrollToTop();
      return;
    }
    setFocusPlanId(livePlan.id);
    setActiveSession({ plan: livePlan, weekNumber, day: liveDay, programDay });
    setRoute('workout');
    scrollToTop();
  };

  const handleResumeDraft = () => {
    if (!activeDraft) return;
    if (
      isDraftForCompletedPushupDay(activeDraft, plans, workouts) ||
      isDraftForCompletedPullupDay(activeDraft, plans, workouts)
    ) {
      setActiveDraft(null);
      return;
    }
    const plan = plans.find((p) => p.id === activeDraft.planId);
    const week = plan?.weeks.find((w) => w.weekNumber === activeDraft.weekNumber);
    const day = week?.days.find((d) => d.id === activeDraft.dayId);
    if (!plan || !day) {
      setActiveDraft(null);
      return;
    }
    const check = canStartPlanDay(plan.id, activeDraft.weekNumber, day.id);
    if (!check.allowed) {
      setActiveDraft(null);
      return;
    }
    const inferredProgramDay =
      activeDraft.programDay ??
      getProgramDayForSession(activeDraft.weekNumber, day);
    launchWorkout(plan, activeDraft.weekNumber, day, inferredProgramDay);
  };

  const handleDiscardDraft = () => {
    setActiveDraft(null);
    setActiveSession(null);
  };

  const handleNavigate = (next: AppRoute) => {
    const resolved: AppRoute = next === 'goals' ? 'home' : next;
    setRoute(resolved);
    scrollToTop();
  };

  const handleOpenPlan = (planId: string) => {
    setFocusPlanId(planId);
    handleNavigate('plans');
  };

  const handleStartAssessment = (goalId: GoalId, options?: { fullBody?: boolean }) => {
    setAssessmentTarget({ goalId, fullBody: options?.fullBody });
  };

  const userInitial = (() => {
    const raw = (profile.displayName || user?.displayName || '').trim();
    if (!raw || raw.toLowerCase() === 'athlete') return undefined;
    return raw.charAt(0).toUpperCase();
  })();

  return (
    <Layout route={route} onNavigate={handleNavigate} userInitial={userInitial}>
      {(route === 'home' || route === 'goals') && (
        <HomeScreen
          onOpenPlan={handleOpenPlan}
          onStartAssessment={handleStartAssessment}
          onResumeDraft={activeDraft ? handleResumeDraft : undefined}
          onDiscardDraft={activeDraft ? handleDiscardDraft : undefined}
        />
      )}

      {route === 'plans' && (
        <PlansScreen
          initialPlanId={focusPlanId}
          onBackHome={() => handleNavigate('home')}
          onStartAssessment={handleStartAssessment}
          onLaunchWorkout={launchWorkout}
        />
      )}

      {route === 'progress' && <ProgressScreen />}

      {route === 'profile' && <ProfileScreen />}

      {route === 'workout' && activeSession && (() => {
        const livePlan = plans.find((p) => p.id === activeSession.plan.id) || activeSession.plan;
        const liveWeek = livePlan.weeks.find((w) => w.weekNumber === activeSession.weekNumber);
        const liveDay = liveWeek?.days.find((d) => d.id === activeSession.day.id) || activeSession.day;
        return (
          <WorkoutScreen
            plan={livePlan}
            weekNumber={activeSession.weekNumber}
            day={liveDay}
            programDay={activeSession.programDay}
            initialDraft={activeDraft}
            onExit={() => handleNavigate(focusPlanId ? 'plans' : 'home')}
            onComplete={() => {
              setActiveSession(null);
              handleNavigate('plans');
            }}
          />
        );
      })()}

      {assessmentTarget && (
        <AssessmentModal
          goalId={assessmentTarget.goalId}
          isFullBody={assessmentTarget.fullBody}
          onClose={() => setAssessmentTarget(null)}
          onPlanCreated={(createdPlanId) => {
            setAssessmentTarget(null);
            setFocusPlanId(createdPlanId);
            handleNavigate('plans');
          }}
        />
      )}

      {shouldShowOnboarding && (
        <OnboardingFlow
          onDone={() => {
            setOnboardingSessionOpen(false);
            setOnboardingFinishedThisSession(true);
            handleNavigate('home');
          }}
        />
      )}
    </Layout>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <AppProvider>
        <AppShell />
      </AppProvider>
    </ErrorBoundary>
  );
}
