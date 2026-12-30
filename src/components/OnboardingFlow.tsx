import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Loader2, LogIn, User, X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useBodyScrollLock } from '../hooks/useBodyScrollLock';
import { IMAGE_ASSETS } from '../data/exercises';
import {
  cmToFtIn,
  GENDER_OPTIONS,
  kgToLb,
  validateAgeString,
  validateHeightCmString,
  validateHeightImperialStrings,
  validateWeightString,
} from '../lib/profileMetrics';
import type {
  GenderOption,
  OnboardingDraft,
  OnboardingStep,
  UnitPreference,
} from '../types/fitness';

interface OnboardingFlowProps {
  onDone: () => void;
}

const INFO_STEPS: OnboardingStep[] = ['name_age', 'weight', 'height', 'gender'];

export const OnboardingFlow: React.FC<OnboardingFlowProps> = ({ onDone }) => {
  const {
    user,
    cloudDataReady,
    cloudProfileExists,
    profile,
    plans,
    workouts,
    assessments,
    onboardingDraft,
    signInWithGoogle,
    updateProfile,
    saveOnboardingDraft,
    dismissOnboarding,
    completeOnboarding,
  } = useApp();

  useBodyScrollLock(true);

  const initialDraft = useRef<OnboardingDraft | null>(onboardingDraft).current;

  const [step, setStep] = useState<OnboardingStep>(() => {
    if (initialDraft?.step) return initialDraft.step;
    return 'welcome';
  });
  const [accountChosen, setAccountChosen] = useState<boolean>(
    () => Boolean(initialDraft?.accountChosen),
  );

  // Raw string states preserved verbatim while editing (no clamping or rewriting)
  const [displayName, setDisplayName] = useState<string>(() => {
    if (initialDraft) return initialDraft.displayName;
    if (profile.displayName && profile.displayName !== 'Athlete') return profile.displayName;
    return '';
  });
  const [age, setAge] = useState<string>(() => (initialDraft ? initialDraft.age : ''));
  const [units, setUnits] = useState<UnitPreference>(() => initialDraft?.units || profile.units);
  const [weight, setWeight] = useState<string>(() => {
    if (initialDraft) return initialDraft.weight;
    if (typeof profile.weightKg === 'number') {
      return String(units === 'imperial' ? kgToLb(profile.weightKg) : profile.weightKg);
    }
    return '';
  });
  const [heightCm, setHeightCm] = useState<string>(() => {
    if (initialDraft) return initialDraft.heightCm;
    if (typeof profile.heightCm === 'number') return String(profile.heightCm);
    return '';
  });
  const [heightFt, setHeightFt] = useState<string>(() => {
    if (initialDraft) return initialDraft.heightFt;
    if (typeof profile.heightCm === 'number') return String(cmToFtIn(profile.heightCm).ft);
    return '';
  });
  const [heightIn, setHeightIn] = useState<string>(() => {
    if (initialDraft) return initialDraft.heightIn;
    if (typeof profile.heightCm === 'number') return String(cmToFtIn(profile.heightCm).inches);
    return '';
  });
  const [gender, setGender] = useState<GenderOption | ''>(() =>
    initialDraft ? initialDraft.gender : profile.gender || '',
  );

  const [errors, setErrors] = useState<{
    age?: string;
    weight?: string;
    height?: string;
  }>({});
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [awaitingCloudAfterSignIn, setAwaitingCloudAfterSignIn] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [finishing, setFinishing] = useState(false);

  // Persist draft automatically whenever any onboarding field or step changes
  useEffect(() => {
    if (awaitingCloudAfterSignIn) return;
    saveOnboardingDraft({
      step,
      accountChosen,
      displayName,
      age,
      weight,
      heightCm,
      heightFt,
      heightIn,
      gender,
      units,
    });
  }, [
    step,
    accountChosen,
    displayName,
    age,
    weight,
    heightCm,
    heightFt,
    heightIn,
    gender,
    units,
    awaitingCloudAfterSignIn,
    saveOnboardingDraft,
  ]);

  // After Google sign-in resolves cloud data, skip onboarding for returning users or advance new users
  useEffect(() => {
    if (!awaitingCloudAfterSignIn || !user || !cloudDataReady) return;
    setAwaitingCloudAfterSignIn(false);
    setAuthLoading(false);

    const hasExistingCloudData =
      plans.length > 0 ||
      workouts.length > 0 ||
      assessments.length > 0 ||
      Boolean(profile.onboardingCompleted) ||
      Boolean(
        cloudProfileExists &&
          (profile.weightKg !== undefined ||
            profile.heightCm !== undefined ||
            profile.gender !== undefined),
      );

    if (hasExistingCloudData) {
      saveOnboardingDraft(null);
      onDone();
      return;
    }

    // New account: prefill Google display name if user hadn't entered one yet
    if (!displayName.trim() && user.displayName && user.displayName !== 'Athlete') {
      setDisplayName(user.displayName);
    }
    setAccountChosen(true);
    setStep('name_age');
  }, [
    awaitingCloudAfterSignIn,
    user,
    cloudDataReady,
    cloudProfileExists,
    plans.length,
    workouts.length,
    assessments.length,
    profile.onboardingCompleted,
    profile.weightKg,
    profile.heightCm,
    profile.gender,
    displayName,
    saveOnboardingDraft,
    onDone,
  ]);

  const handleClose = () => {
    if (authLoading || finishing) return;
    dismissOnboarding();
    saveOnboardingDraft(null);
    onDone();
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthLoading(true);
    try {
      await signInWithGoogle();
      setAwaitingCloudAfterSignIn(true);
    } catch {
      setAuthLoading(false);
      setAuthError('Sign-in was cancelled or could not open. You can try again or continue as Guest.');
    }
  };

  const handleContinueAsGuest = () => {
    setAuthError(null);
    setAccountChosen(true);
    setStep('name_age');
  };

  const switchUnits = (nextUnits: UnitPreference) => {
    if (nextUnits === units) return;
    // Convert only when the current raw string is valid; leave partial/invalid input untouched
    if (weight.trim()) {
      const wCheck = validateWeightString(weight, units);
      if (wCheck.kg !== null) {
        setWeight(String(nextUnits === 'imperial' ? kgToLb(wCheck.kg) : wCheck.kg));
      }
    }
    if (nextUnits === 'imperial') {
      const hCheck = validateHeightCmString(heightCm);
      if (hCheck.cm !== null) {
        const { ft, inches } = cmToFtIn(hCheck.cm);
        setHeightFt(String(ft));
        setHeightIn(String(inches));
      }
    } else {
      const hCheck = validateHeightImperialStrings(heightFt, heightIn);
      if (hCheck.cm !== null) {
        setHeightCm(String(hCheck.cm));
      }
    }
    setErrors((prev) => ({ ...prev, weight: undefined, height: undefined }));
    setUnits(nextUnits);
    void updateProfile({ units: nextUnits });
  };

  const persistNameAndAge = async (validateAge: boolean): Promise<boolean> => {
    const cleanName = displayName.trim();
    const ageCheck = validateAgeString(age);
    if (validateAge) {
      setErrors((prev) => ({ ...prev, age: ageCheck.error || undefined }));
    }
    const patch: Partial<typeof profile> = {};
    if (cleanName) patch.displayName = cleanName.slice(0, 100);
    if (ageCheck.value !== null) patch.age = ageCheck.value;
    if (Object.keys(patch).length > 0) {
      await updateProfile(patch);
    }
    return ageCheck.error === null;
  };

  const persistWeight = async (validate: boolean): Promise<boolean> => {
    const check = validateWeightString(weight, units);
    if (validate) {
      setErrors((prev) => ({ ...prev, weight: check.error || undefined }));
    }
    if (check.error) return false;
    await updateProfile({
      weightKg: check.empty ? undefined : (check.kg ?? undefined),
      units,
    });
    return true;
  };

  const persistHeight = async (validate: boolean): Promise<boolean> => {
    const check =
      units === 'imperial'
        ? validateHeightImperialStrings(heightFt, heightIn)
        : validateHeightCmString(heightCm);
    if (validate) {
      setErrors((prev) => ({ ...prev, height: check.error || undefined }));
    }
    if (check.error) return false;
    await updateProfile({
      heightCm: check.empty ? undefined : (check.cm ?? undefined),
      units,
    });
    return true;
  };

  const handleBack = () => {
    setAuthError(null);
    if (step === 'account') setStep('welcome');
    else if (step === 'name_age') setStep('account');
    else if (step === 'weight') setStep('name_age');
    else if (step === 'height') setStep('weight');
    else if (step === 'gender') setStep('height');
  };

  const handleNext = async () => {
    if (step === 'welcome') {
      setStep('account');
      return;
    }
    if (step === 'name_age') {
      const ok = await persistNameAndAge(true);
      if (!ok) return;
      setStep('weight');
      return;
    }
    if (step === 'weight') {
      const ok = await persistWeight(true);
      if (!ok) return;
      setStep('height');
      return;
    }
    if (step === 'height') {
      const ok = await persistHeight(true);
      if (!ok) return;
      setStep('gender');
      return;
    }
    if (step === 'gender') {
      await handleFinish(gender || undefined);
    }
  };

  const handleFinish = async (finalGender?: GenderOption) => {
    if (finishing) return;
    setFinishing(true);
    try {
      const patch: Partial<typeof profile> = { units };
      if (displayName.trim()) patch.displayName = displayName.trim().slice(0, 100);
      const ageCheck = validateAgeString(age);
      if (ageCheck.value !== null) patch.age = ageCheck.value;

      const wCheck = validateWeightString(weight, units);
      if (!wCheck.error) {
        patch.weightKg = wCheck.empty ? undefined : (wCheck.kg ?? undefined);
      }

      const hCheck =
        units === 'imperial'
          ? validateHeightImperialStrings(heightFt, heightIn)
          : validateHeightCmString(heightCm);
      if (!hCheck.error) {
        patch.heightCm = hCheck.empty ? undefined : (hCheck.cm ?? undefined);
      }

      patch.gender = finalGender;
      await completeOnboarding(patch);
      onDone();
    } finally {
      setFinishing(false);
    }
  };

  const infoIndex = INFO_STEPS.indexOf(step);
  const progressPct = infoIndex >= 0 ? ((infoIndex + 1) / INFO_STEPS.length) * 100 : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-slate-50 dark:bg-[#0B1120] text-slate-900 dark:text-slate-100 overflow-y-auto overscroll-contain kinetic-backdrop-enter"
      role="dialog"
      aria-modal="true"
      aria-label="Kinetic Coach Setup"
    >
      {/* Top minimal bar */}
      <div className="w-full pt-safe shrink-0">
        <div className="max-w-lg mx-auto px-4 sm:px-6 min-h-[56px] flex items-center justify-between gap-3">
          {step === 'welcome' ? (
            <span className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Kinetic Coach
            </span>
          ) : (
            <button
              type="button"
              onClick={handleBack}
              disabled={authLoading || finishing}
              aria-label="Back"
              className="min-h-[44px] min-w-[44px] -ml-2 inline-flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
            >
              <ArrowLeft className="w-5 h-5" aria-hidden="true" />
            </button>
          )}

          {infoIndex >= 0 && (
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              Step {infoIndex + 1} of {INFO_STEPS.length}
            </span>
          )}

          {step === 'account' ? (
            <button
              type="button"
              onClick={handleClose}
              disabled={authLoading}
              aria-label="Close"
              className="min-h-[44px] min-w-[44px] -mr-2 inline-flex items-center justify-center rounded-xl text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>
          ) : (
            <div className="w-[44px]" aria-hidden="true" />
          )}
        </div>

        {infoIndex >= 0 && (
          <div className="max-w-lg mx-auto px-4 sm:px-6 pb-1">
            <div className="h-1 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full bg-blue-600 dark:bg-blue-500 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Main Content */}
      <div className="flex-1 w-full max-w-lg mx-auto px-4 sm:px-6 py-5 sm:py-8 pb-[calc(2rem+env(safe-area-inset-bottom,0px))] flex flex-col justify-between gap-6">
        {awaitingCloudAfterSignIn ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-12">
            <Loader2 className="w-8 h-8 text-blue-600 dark:text-blue-400 animate-spin" aria-hidden="true" />
            <p className="mt-4 font-display text-lg font-semibold text-slate-900 dark:text-slate-100">
              Checking your account…
            </p>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Loading any existing profile and training plans.
            </p>
          </div>
        ) : step === 'welcome' ? (
          <>
            <div className="space-y-6 my-auto">
              <div className="relative overflow-hidden rounded-3xl aspect-[4/3] bg-slate-900">
                {!heroImgFailed ? (
                  <img
                    src={IMAGE_ASSETS.hero}
                    alt="Focused bodyweight strength training"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover object-center"
                  />
                ) : (
                  <div className="w-full h-full bg-gradient-to-br from-slate-800 to-slate-950" />
                )}
                <div
                  aria-hidden="true"
                  className="absolute inset-0 bg-gradient-to-t from-slate-950/65 via-transparent to-transparent"
                />
              </div>

              <div className="space-y-2.5">
                <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance leading-[1.12]">
                  Train with structure. Progress at your pace.
                </h1>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Personalized strength and mobility programmes tailored to your body, ability, and schedule.
                </p>
              </div>
            </div>

            <div className="pt-2">
              <button
                type="button"
                onClick={() => void handleNext()}
                className="w-full min-h-[50px] rounded-2xl bg-blue-600 hover:bg-blue-700 active:scale-[0.99] text-white text-base font-semibold transition-all"
              >
                Get Started
              </button>
            </div>
          </>
        ) : step === 'account' ? (
          <>
            <div className="space-y-6 my-auto">
              <div className="space-y-2.5">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
                  Save your progress
                </h1>
                <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
                  Signing in with Google keeps your profile, plans, and workout history safe across devices and after reinstalling the app.
                </p>
              </div>

              <div className="space-y-3">
                <button
                  type="button"
                  onClick={() => void handleGoogleSignIn()}
                  disabled={authLoading}
                  className="w-full min-h-[52px] px-5 rounded-2xl bg-blue-600 hover:bg-blue-700 active:scale-[0.99] disabled:opacity-60 text-white text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2.5 transition-all"
                >
                  {authLoading ? (
                    <Loader2 className="w-5 h-5 animate-spin shrink-0" aria-hidden="true" />
                  ) : (
                    <LogIn className="w-5 h-5 shrink-0" aria-hidden="true" />
                  )}
                  <span>{authLoading ? 'Signing in…' : 'Continue with Google'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleContinueAsGuest}
                  disabled={authLoading}
                  className="w-full min-h-[52px] px-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-600 active:scale-[0.99] disabled:opacity-60 text-slate-900 dark:text-slate-100 text-sm sm:text-base font-semibold inline-flex items-center justify-center gap-2.5 transition-all"
                >
                  <User className="w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                  <span>Continue as Guest</span>
                </button>
              </div>

              {authError && (
                <p
                  role="alert"
                  className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3.5 py-2.5 text-xs sm:text-sm text-amber-900 dark:text-amber-200"
                >
                  {authError}
                </p>
              )}

              <p className="text-xs text-slate-500 dark:text-slate-400 text-center leading-relaxed">
                Guest mode saves everything on this device. You can sign in with Google anytime from Profile.
              </p>
            </div>

            <div aria-hidden="true" />
          </>
        ) : (
          <>
            <div className="space-y-6 my-auto">
              {step === 'name_age' && (
                <div className="space-y-5">
                  <div className="space-y-1.5">
                    <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
                      Tell us about you
                    </h1>
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      More accurate details help personalize your training recommendations.
                    </p>
                  </div>

                  <div className="space-y-4">
                    <label htmlFor="onboard-name" className="block">
                      <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                        Name{' '}
                        <span className="font-normal text-slate-500 dark:text-slate-400">
                          (Optional)
                        </span>
                      </span>
                      <input
                        id="onboard-name"
                        type="text"
                        autoComplete="name"
                        placeholder="Your name"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        onBlur={() => {
                          const clean = displayName.trim();
                          if (clean) void updateProfile({ displayName: clean.slice(0, 100) });
                        }}
                        className="mt-1.5 w-full min-h-[48px] px-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-base text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500"
                      />
                    </label>

                    <label htmlFor="onboard-age" className="block">
                      <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                        Age
                      </span>
                      <input
                        id="onboard-age"
                        type="text"
                        inputMode="numeric"
                        pattern="[0-9]*"
                        autoComplete="off"
                        required
                        aria-invalid={Boolean(errors.age)}
                        aria-describedby={errors.age ? 'onboard-age-error' : undefined}
                        placeholder="13–100"
                        value={age}
                        onChange={(e) => {
                          const val = e.target.value;
                          setAge(val);
                          if (errors.age) setErrors((prev) => ({ ...prev, age: undefined }));
                        }}
                        onBlur={() => void persistNameAndAge(true)}
                        className={`mt-1.5 w-full min-h-[48px] px-3.5 rounded-xl bg-white dark:bg-slate-900 border text-base tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 ${
                          errors.age ? 'border-red-500' : 'border-slate-200 dark:border-slate-700'
                        }`}
                      />
                      {errors.age && (
                        <p
                          id="onboard-age-error"
                          role="alert"
                          className="mt-1.5 text-xs text-red-700 dark:text-red-400"
                        >
                          {errors.age}
                        </p>
                      )}
                    </label>
                  </div>
                </div>
              )}

              {step === 'weight' && (
                <div className="space-y-5">
                  <div className="space-y-1.5">
                    <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
                      What is your weight?{' '}
                      <span className="text-base font-normal text-slate-500 dark:text-slate-400">
                        (Optional)
                      </span>
                    </h1>
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      Helps personalize bodyweight load guidance and calculate a reference BMI in Profile.
                    </p>
                  </div>

                  <div
                    role="group"
                    aria-label="Weight unit"
                    className="inline-flex p-1 rounded-xl bg-slate-200/80 dark:bg-slate-800 gap-1"
                  >
                    {(['metric', 'imperial'] as UnitPreference[]).map((u) => (
                      <button
                        key={u}
                        type="button"
                        aria-pressed={units === u}
                        onClick={() => switchUnits(u)}
                        className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold transition-colors ${
                          units === u
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {u === 'metric' ? 'kg' : 'lb'}
                      </button>
                    ))}
                  </div>

                  <label htmlFor="onboard-weight" className="block">
                    <span className="sr-only">Weight in {units === 'metric' ? 'kilograms' : 'pounds'}</span>
                    <div className="relative">
                      <input
                        id="onboard-weight"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        aria-invalid={Boolean(errors.weight)}
                        aria-describedby={errors.weight ? 'onboard-weight-error' : undefined}
                        placeholder={units === 'metric' ? 'e.g. 70' : 'e.g. 154'}
                        value={weight}
                        onChange={(e) => {
                          setWeight(e.target.value);
                          if (errors.weight) setErrors((prev) => ({ ...prev, weight: undefined }));
                        }}
                        onBlur={() => void persistWeight(true)}
                        className={`w-full min-h-[52px] pl-4 pr-14 rounded-xl bg-white dark:bg-slate-900 border text-lg tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 ${
                          errors.weight ? 'border-red-500' : 'border-slate-200 dark:border-slate-700'
                        }`}
                      />
                      <span
                        aria-hidden="true"
                        className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-medium text-slate-500 dark:text-slate-400"
                      >
                        {units === 'metric' ? 'kg' : 'lb'}
                      </span>
                    </div>
                    {errors.weight && (
                      <p
                        id="onboard-weight-error"
                        role="alert"
                        className="mt-1.5 text-xs text-red-700 dark:text-red-400"
                      >
                        {errors.weight}
                      </p>
                    )}
                  </label>
                </div>
              )}

              {step === 'height' && (
                <div className="space-y-5">
                  <div className="space-y-1.5">
                    <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
                      What is your height?{' '}
                      <span className="text-base font-normal text-slate-500 dark:text-slate-400">
                        (Optional)
                      </span>
                    </h1>
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      Used with weight for a reference BMI estimate in Profile. You can update it anytime.
                    </p>
                  </div>

                  <div
                    role="group"
                    aria-label="Height unit"
                    className="inline-flex p-1 rounded-xl bg-slate-200/80 dark:bg-slate-800 gap-1"
                  >
                    {(['metric', 'imperial'] as UnitPreference[]).map((u) => (
                      <button
                        key={u}
                        type="button"
                        aria-pressed={units === u}
                        onClick={() => switchUnits(u)}
                        className={`min-h-[40px] px-4 rounded-lg text-xs font-semibold transition-colors ${
                          units === u
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {u === 'metric' ? 'cm' : 'ft & in'}
                      </button>
                    ))}
                  </div>

                  {units === 'metric' ? (
                    <label htmlFor="onboard-height-cm" className="block">
                      <span className="sr-only">Height in centimeters</span>
                      <div className="relative">
                        <input
                          id="onboard-height-cm"
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          aria-invalid={Boolean(errors.height)}
                          aria-describedby={errors.height ? 'onboard-height-error' : undefined}
                          placeholder="e.g. 175"
                          value={heightCm}
                          onChange={(e) => {
                            setHeightCm(e.target.value);
                            if (errors.height) setErrors((prev) => ({ ...prev, height: undefined }));
                          }}
                          onBlur={() => void persistHeight(true)}
                          className={`w-full min-h-[52px] pl-4 pr-14 rounded-xl bg-white dark:bg-slate-900 border text-lg tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 ${
                            errors.height ? 'border-red-500' : 'border-slate-200 dark:border-slate-700'
                          }`}
                        />
                        <span
                          aria-hidden="true"
                          className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-medium text-slate-500 dark:text-slate-400"
                        >
                          cm
                        </span>
                      </div>
                    </label>
                  ) : (
                    <div className="grid grid-cols-2 gap-3">
                      <label htmlFor="onboard-height-ft" className="block">
                        <span className="sr-only">Feet</span>
                        <div className="relative">
                          <input
                            id="onboard-height-ft"
                            type="text"
                            inputMode="numeric"
                            pattern="[0-9]*"
                            autoComplete="off"
                            aria-invalid={Boolean(errors.height)}
                            aria-describedby={errors.height ? 'onboard-height-error' : undefined}
                            placeholder="5"
                            value={heightFt}
                            onChange={(e) => {
                              setHeightFt(e.target.value);
                              if (errors.height) setErrors((prev) => ({ ...prev, height: undefined }));
                            }}
                            onBlur={() => void persistHeight(true)}
                            className={`w-full min-h-[52px] pl-4 pr-10 rounded-xl bg-white dark:bg-slate-900 border text-lg tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 ${
                              errors.height ? 'border-red-500' : 'border-slate-200 dark:border-slate-700'
                            }`}
                          />
                          <span
                            aria-hidden="true"
                            className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-medium text-slate-500 dark:text-slate-400"
                          >
                            ft
                          </span>
                        </div>
                      </label>
                      <label htmlFor="onboard-height-in" className="block">
                        <span className="sr-only">Inches</span>
                        <div className="relative">
                          <input
                            id="onboard-height-in"
                            type="text"
                            inputMode="decimal"
                            autoComplete="off"
                            aria-invalid={Boolean(errors.height)}
                            aria-describedby={errors.height ? 'onboard-height-error' : undefined}
                            placeholder="9"
                            value={heightIn}
                            onChange={(e) => {
                              setHeightIn(e.target.value);
                              if (errors.height) setErrors((prev) => ({ ...prev, height: undefined }));
                            }}
                            onBlur={() => void persistHeight(true)}
                            className={`w-full min-h-[52px] pl-4 pr-10 rounded-xl bg-white dark:bg-slate-900 border text-lg tabular-nums text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 ${
                              errors.height ? 'border-red-500' : 'border-slate-200 dark:border-slate-700'
                            }`}
                          />
                          <span
                            aria-hidden="true"
                            className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-medium text-slate-500 dark:text-slate-400"
                          >
                            in
                          </span>
                        </div>
                      </label>
                    </div>
                  )}

                  {errors.height && (
                    <p
                      id="onboard-height-error"
                      role="alert"
                      className="text-xs text-red-700 dark:text-red-400"
                    >
                      {errors.height}
                    </p>
                  )}
                </div>
              )}

              {step === 'gender' && (
                <div className="space-y-5">
                  <div className="space-y-1.5">
                    <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance">
                      Gender{' '}
                      <span className="text-base font-normal text-slate-500 dark:text-slate-400">
                        (Optional)
                      </span>
                    </h1>
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      Optional context for future training recommendations. You can change this anytime.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5" role="group" aria-label="Gender">
                    {GENDER_OPTIONS.map((opt) => {
                      const active = gender === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          aria-pressed={active}
                          onClick={() => {
                            const next = active ? '' : opt.value;
                            setGender(next);
                            void updateProfile({ gender: next || undefined });
                          }}
                          className={`w-full min-h-[52px] px-4 rounded-2xl border text-left text-sm sm:text-base font-medium transition-all ${
                            active
                              ? 'bg-blue-50 dark:bg-blue-950/50 border-blue-600 dark:border-blue-500 text-blue-900 dark:text-blue-200'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:border-slate-300 dark:hover:border-slate-600'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="space-y-2 pt-2">
              <button
                type="button"
                disabled={finishing}
                onClick={() => void handleNext()}
                className="w-full min-h-[50px] rounded-2xl bg-blue-600 hover:bg-blue-700 active:scale-[0.99] disabled:opacity-60 text-white text-base font-semibold transition-all inline-flex items-center justify-center gap-2"
              >
                {finishing && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
                <span>{step === 'gender' ? 'Finish' : 'Continue'}</span>
              </button>

              {(step === 'weight' || step === 'height' || step === 'gender') && (
                <button
                  type="button"
                  disabled={finishing}
                  onClick={() => {
                    if (step === 'weight') {
                      setErrors((prev) => ({ ...prev, weight: undefined }));
                      setStep('height');
                    } else if (step === 'height') {
                      setErrors((prev) => ({ ...prev, height: undefined }));
                      setStep('gender');
                    } else {
                      void handleFinish(undefined);
                    }
                  }}
                  className="w-full min-h-[44px] rounded-xl text-sm font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 transition-colors"
                >
                  Skip for now
                </button>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
