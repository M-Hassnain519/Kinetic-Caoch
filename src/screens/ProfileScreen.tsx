import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bell,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cloud,
  CloudOff,
  Download,
  Dumbbell,
  Globe,
  HardDrive,
  LogIn,
  LogOut,
  Mic,
  Monitor,
  Moon,
  Pencil,
  RefreshCw,
  Ruler,
  Scale,
  ShieldCheck,
  Smartphone,
  Sun,
  Timer,
  Trash2,
  Upload,
  UserRound,
  Volume2,
  VolumeX,
  Watch,
  AlertTriangle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { PWAInstallButton } from '../components/PWAInstallButton';
import {
  calculateBmi,
  cmToFtIn,
  GENDER_OPTIONS,
  kgToLb,
  validateAgeString,
  validateHeightCmString,
  validateHeightImperialStrings,
  validateWeightString,
} from '../lib/profileMetrics';
import {
  getNotificationPermissionState,
  isWakeLockSupported,
  PREP_TIMER_OPTIONS,
  REST_TIMER_OPTIONS,
  useAppSettings,
  useAvailableVoices,
  type NotificationPermissionState,
  type PrepTimerSeconds,
  type RestTimerPreset,
  type VoiceEngine,
  type WorkoutMode,
} from '../lib/appSettings';
import { playTestChime, speakCoachingCue, unlockWorkoutAudio } from '../lib/workoutFeedback';
import {
  buildBackupPayload,
  validateBackupJson,
  type BackupValidationResult,
} from '../lib/backup';
import { formatShortDate, formatShortTime, getAppCopy } from '../lib/i18n';
import type {
  ExperienceLevel,
  GenderOption,
  ThemePreference,
  UnitPreference,
} from '../types/fitness';

const EQUIPMENT_OPTIONS = [
  { id: 'none', label: 'Bodyweight' },
  { id: 'pullup_bar', label: 'Pull-up bar' },
  { id: 'resistance_band', label: 'Bands' },
  { id: 'chair_or_bench', label: 'Bench / chair' },
  { id: 'towel_or_mat', label: 'Mat' },
];

const THEME_OPTIONS: {
  id: ThemePreference;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'light', label: 'Light', icon: Sun },
  { id: 'dark', label: 'Dark', icon: Moon },
  { id: 'system', label: 'System', icon: Monitor },
];

interface ToggleSwitchProps {
  id?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  id,
  checked,
  onChange,
  disabled,
  label,
}) => (
  <button
    id={id}
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={label}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F73] focus-visible:ring-offset-2 ${
      disabled
        ? 'cursor-not-allowed opacity-50 bg-slate-200 dark:bg-slate-800 border-transparent'
        : checked
          ? 'bg-[#087F73] border-[#087F73] cursor-pointer'
          : 'bg-slate-200 dark:bg-[#22324F] border-slate-300/70 dark:border-white/10 cursor-pointer'
    }`}
  >
    <span
      className={`inline-block h-5 w-5 transform rounded-full bg-white shadow-sm transition-transform ${
        checked ? 'translate-x-6' : 'translate-x-1'
      }`}
    />
  </button>
);

interface SectionHeaderProps {
  id?: string;
  icon: React.ComponentType<{ className?: string }>;
  accentHex: string;
  title: string;
  subtitle: string;
  action?: React.ReactNode;
}

const SectionHeader: React.FC<SectionHeaderProps> = ({
  id,
  icon: Icon,
  accentHex,
  title,
  subtitle,
  action,
}) => (
  <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 border-b border-slate-200/80 dark:border-white/10">
    <div className="flex items-center gap-3 min-w-0">
      <span
        className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0"
        style={{ backgroundColor: `${accentHex}1F`, color: accentHex }}
      >
        <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
      </span>
      <div className="min-w-0">
        <h2
          id={id}
          className="font-display text-sm sm:text-base font-bold text-[#101B3D] dark:text-white leading-tight truncate"
        >
          {title}
        </h2>
        <p className="text-[11px] sm:text-xs text-[#4A5A78] dark:text-slate-300 leading-snug">
          {subtitle}
        </p>
      </div>
    </div>
    {action && <div className="shrink-0">{action}</div>}
  </div>
);

export const ProfileScreen: React.FC = () => {
  const {
    user,
    syncStatus,
    syncError,
    pendingSyncCount,
    lastSyncedAt,
    profile,
    plans,
    workouts,
    assessments,
    notifications,
    signInWithGoogle,
    signOut,
    retrySyncNow,
    updateProfile,
    restoreBackupMerge,
    clearAllData,
  } = useApp();

  const { settings, updateSettings } = useAppSettings();
  const { supported: speechSupported, classified: voices } = useAvailableVoices();
  const wakeLockSupported = useMemo(() => isWakeLockSupported(), []);
  const copy = useMemo(() => getAppCopy(profile.language), [profile.language]);

  const [isEditing, setIsEditing] = useState(false);
  const [notifPerm, setNotifPerm] = useState<NotificationPermissionState>(() =>
    getNotificationPermissionState(),
  );
  const [reminderNotice, setReminderNotice] = useState<string | null>(null);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<{
    tone: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [pendingImport, setPendingImport] = useState<
    Extract<BackupValidationResult, { ok: true }> | null
  >(null);
  const [importBusy, setImportBusy] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);

  const [displayName, setDisplayName] = useState(profile.displayName);
  const [age, setAge] = useState(String(profile.age));
  const [weight, setWeight] = useState(() =>
    typeof profile.weightKg === 'number'
      ? String(profile.units === 'imperial' ? kgToLb(profile.weightKg) : profile.weightKg)
      : '',
  );
  const [heightCm, setHeightCm] = useState(() =>
    typeof profile.heightCm === 'number' ? String(profile.heightCm) : '',
  );
  const [heightFt, setHeightFt] = useState(() =>
    typeof profile.heightCm === 'number' ? String(cmToFtIn(profile.heightCm).ft) : '',
  );
  const [heightIn, setHeightIn] = useState(() =>
    typeof profile.heightCm === 'number' ? String(cmToFtIn(profile.heightCm).inches) : '',
  );
  const [gender, setGender] = useState<GenderOption | ''>(profile.gender || '');
  const [experience, setExperience] = useState<ExperienceLevel>(profile.experience);

  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [ageError, setAgeError] = useState<string | null>(null);
  const [weightError, setWeightError] = useState<string | null>(null);
  const [heightError, setHeightError] = useState<string | null>(null);

  const focusedFieldRef = useRef<'displayName' | 'age' | 'weight' | 'height' | null>(null);
  const debounceTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (focusedFieldRef.current !== 'displayName') {
      setDisplayName(profile.displayName);
    }
    if (focusedFieldRef.current !== 'age') {
      setAge(String(profile.age));
      setAgeError(null);
    }
    if (focusedFieldRef.current !== 'weight') {
      setWeight(
        typeof profile.weightKg === 'number'
          ? String(profile.units === 'imperial' ? kgToLb(profile.weightKg) : profile.weightKg)
          : '',
      );
      setWeightError(null);
    }
    if (focusedFieldRef.current !== 'height') {
      if (typeof profile.heightCm === 'number') {
        setHeightCm(String(profile.heightCm));
        const { ft, inches } = cmToFtIn(profile.heightCm);
        setHeightFt(String(ft));
        setHeightIn(String(inches));
      } else {
        setHeightCm('');
        setHeightFt('');
        setHeightIn('');
      }
      setHeightError(null);
    }
    setGender(profile.gender || '');
    setExperience(profile.experience);
  }, [
    profile.displayName,
    profile.age,
    profile.weightKg,
    profile.heightCm,
    profile.gender,
    profile.experience,
    profile.units,
  ]);

  useEffect(() => {
    const syncPerm = () => setNotifPerm(getNotificationPermissionState());
    document.addEventListener('visibilitychange', syncPerm);
    return () => {
      document.removeEventListener('visibilitychange', syncPerm);
      if (debounceTimerRef.current !== null) {
        window.clearTimeout(debounceTimerRef.current);
      }
    };
  }, []);

  const flashSaveNotice = (res: { savedLocally: boolean; syncedToCloud: boolean }) => {
    if (user) {
      setSaveNotice(
        res.syncedToCloud ? 'Synced' : res.savedLocally ? 'Queued on device' : null,
      );
    } else {
      setSaveNotice(res.savedLocally ? 'Saved on device' : null);
    }
    window.setTimeout(() => setSaveNotice(null), 2200);
  };

  const commitBasics = async (
    next: { displayName: string; age: string; experience: ExperienceLevel },
    options?: { validateAge?: boolean },
  ) => {
    const cleanName = next.displayName.trim() || 'Athlete';
    const ageCheck = validateAgeString(next.age);
    if (options?.validateAge) setAgeError(ageCheck.error);

    const patch: Partial<typeof profile> = {};
    if (cleanName !== profile.displayName) patch.displayName = cleanName;
    if (next.experience !== profile.experience) patch.experience = next.experience;
    if (ageCheck.value !== null && ageCheck.value !== profile.age) {
      patch.age = ageCheck.value;
    }
    if (Object.keys(patch).length === 0) return;

    const res = await updateProfile(patch);
    flashSaveNotice(res);
  };

  const scheduleBasicsAutoSave = (next: {
    displayName: string;
    age: string;
    experience: ExperienceLevel;
  }) => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      debounceTimerRef.current = null;
      void commitBasics(next);
    }, 650);
  };

  const commitWeight = async () => {
    const check = validateWeightString(weight, profile.units);
    setWeightError(check.error);
    if (check.error) return;
    const nextVal = check.empty ? undefined : (check.kg ?? undefined);
    if (nextVal === profile.weightKg) return;
    const res = await updateProfile({ weightKg: nextVal });
    flashSaveNotice(res);
  };

  const commitHeight = async () => {
    const check =
      profile.units === 'imperial'
        ? validateHeightImperialStrings(heightFt, heightIn)
        : validateHeightCmString(heightCm);
    setHeightError(check.error);
    if (check.error) return;
    const nextVal = check.empty ? undefined : (check.cm ?? undefined);
    if (nextVal === profile.heightCm) return;
    const res = await updateProfile({ heightCm: nextVal });
    flashSaveNotice(res);
  };

  const handleGenderChange = async (val: string) => {
    const next = (val || '') as GenderOption | '';
    setGender(next);
    const res = await updateProfile({ gender: next || undefined });
    flashSaveNotice(res);
  };

  const handleDoneEditing = async () => {
    if (debounceTimerRef.current !== null) {
      window.clearTimeout(debounceTimerRef.current);
      debounceTimerRef.current = null;
    }
    await commitBasics({ displayName, age, experience }, { validateAge: true });
    await commitWeight();
    await commitHeight();
    const ageCheck = validateAgeString(age);
    const weightCheck = validateWeightString(weight, profile.units);
    const heightCheck =
      profile.units === 'imperial'
        ? validateHeightImperialStrings(heightFt, heightIn)
        : validateHeightCmString(heightCm);
    if (!ageCheck.error && !weightCheck.error && !heightCheck.error) {
      setIsEditing(false);
    }
  };

  const toggleEquipment = async (eqId: string) => {
    const exists = profile.equipment.includes(eqId);
    const next = exists
      ? profile.equipment.filter((i) => i !== eqId)
      : [...profile.equipment, eqId];
    const res = await updateProfile({ equipment: next.length > 0 ? next : ['none'] });
    flashSaveNotice(res);
  };

  const handleSignIn = async () => {
    setAuthNotice(null);
    try {
      await signInWithGoogle();
    } catch {
      setAuthNotice('Sign-in was cancelled or blocked.');
    }
  };

  const handleToggleReminder = async (enabled: boolean) => {
    setReminderNotice(null);
    if (!enabled) {
      updateSettings({ dailyReminderEnabled: false });
      return;
    }
    const perm = getNotificationPermissionState();
    setNotifPerm(perm);
    if (perm === 'unsupported') {
      setReminderNotice('Notifications are not supported in this browser.');
      return;
    }
    if (perm === 'denied') {
      setReminderNotice('Notification permission is blocked in your browser settings.');
      return;
    }
    if (perm === 'default') {
      try {
        const result = await window.Notification.requestPermission();
        setNotifPerm(result);
        if (result !== 'granted') {
          setReminderNotice('Allow notifications to turn on daily workout reminders.');
          return;
        }
      } catch {
        setReminderNotice('Could not request notification permission.');
        return;
      }
    }
    updateSettings({ dailyReminderEnabled: true });
    setReminderNotice(`Daily reminder set for ${settings.dailyReminderTime}.`);
  };

  const handleTestReminder = () => {
    setReminderNotice(null);
    if (getNotificationPermissionState() !== 'granted') {
      setReminderNotice('Grant notification permission first.');
      return;
    }
    try {
      new window.Notification('Kinetic Coach', {
        body: 'Sample reminder — your workout is ready whenever you are.',
        tag: 'kinetic-test-reminder',
      });
      setReminderNotice('Test notification sent.');
    } catch {
      setReminderNotice('Could not display a notification in this browser context.');
    }
  };

  const handleTestVoice = () => {
    setVoiceNotice(null);
    if (!speechSupported) {
      setVoiceNotice('Voice guidance is not supported on this browser.');
      return;
    }
    const ok = speakCoachingCue(
      'Kinetic Coach voice guidance is ready. Focus on smooth, controlled reps.',
      {
        enabled: true,
        engine: settings.voiceEngine,
        voiceURI: settings.voiceURI,
        lang: copy.locale,
      },
    );
    setVoiceNotice(
      ok ? 'Playing sample voice cue…' : 'Could not start speech synthesis on this device.',
    );
  };

  const handleExport = () => {
    setBackupNotice(null);
    const payload = buildBackupPayload({
      profile,
      plans,
      workouts,
      assessments,
      notifications,
      settings,
    });
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kinetic-coach-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupNotice({
      tone: 'ok',
      text: `Exported ${plans.length} ${copy.profile.programsLabel.toLowerCase()}, ${workouts.length} workouts, and settings.`,
    });
  };

  const handleSelectImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setBackupNotice(null);
    setPendingImport(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const validation = validateBackupJson(text);
      if (!validation.ok) {
        setBackupNotice({ tone: 'err', text: validation.error });
        return;
      }
      setPendingImport(validation);
    } catch {
      setBackupNotice({ tone: 'err', text: 'Could not read the selected file.' });
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImport || importBusy) return;
    setImportBusy(true);
    setBackupNotice(null);
    try {
      const res = await restoreBackupMerge(pendingImport.data);
      const parts: string[] = [];
      if (res.addedPlans > 0) parts.push(`${res.addedPlans} new plan(s)`);
      if (res.addedWorkouts > 0) parts.push(`${res.addedWorkouts} workout(s)`);
      if (res.addedAssessments > 0) parts.push(`${res.addedAssessments} assessment(s)`);
      if (res.profileUpdated) parts.push('missing profile fields');
      if (res.settingsUpdated) parts.push('app settings');
      setPendingImport(null);
      setBackupNotice({
        tone: 'ok',
        text:
          parts.length > 0
            ? `Merged safely: ${parts.join(', ')}. Existing records were kept untouched.`
            : 'Backup checked — all records already exist on this device.',
      });
    } catch {
      setBackupNotice({ tone: 'err', text: 'Import failed. Your existing data is unchanged.' });
    } finally {
      setImportBusy(false);
    }
  };

  const bmi = useMemo(
    () => calculateBmi(profile.weightKg, profile.heightCm),
    [profile.weightKg, profile.heightCm],
  );

  const formattedWeight =
    typeof profile.weightKg === 'number'
      ? profile.units === 'imperial'
        ? `${kgToLb(profile.weightKg)} lb`
        : `${profile.weightKg} kg`
      : 'Not set';

  const formattedHeight = (() => {
    if (typeof profile.heightCm !== 'number') return 'Not set';
    if (profile.units === 'imperial') {
      const { ft, inches } = cmToFtIn(profile.heightCm);
      return `${ft} ft ${inches} in`;
    }
    return `${profile.heightCm} cm`;
  })();

  const formattedGender =
    GENDER_OPTIONS.find((g) => g.value === profile.gender)?.label || 'Not specified';

  const avatarInitial = (() => {
    const raw = (profile.displayName || user?.displayName || 'A').trim();
    return raw.charAt(0).toUpperCase() || 'A';
  })();

  const syncSubtitle = (() => {
    if (!user) return 'Saved on this device';
    if (syncStatus === 'syncing') {
      return pendingSyncCount > 0 ? `Syncing ${pendingSyncCount} change(s)…` : 'Syncing…';
    }
    if (syncStatus === 'synced' && pendingSyncCount === 0) {
      if (lastSyncedAt) {
        return `${copy.profile.syncedWord} · ${formatShortTime(lastSyncedAt, profile.language)}`;
      }
      return copy.profile.syncedWord;
    }
    if (syncStatus === 'pending') {
      return `${pendingSyncCount || 1} change(s) queued — retrying automatically`;
    }
    return syncError || 'Sync paused — changes kept on this device';
  })();

  const activeProgramsCount = plans.filter((p) => p.status === 'active').length;
  const effectiveEngine: VoiceEngine =
    settings.voiceEngine === 'natural' && voices.hasNaturalVoice ? 'natural' : 'device';
  const engineVoiceList =
    effectiveEngine === 'natural' ? voices.naturalVoices : voices.deviceVoices;

  const inputClass = (hasError?: boolean) =>
    `mt-1 w-full min-h-[44px] px-3 rounded-xl bg-[#F4F7FA] dark:bg-[#16233D] border text-base sm:text-sm text-[#101B3D] dark:text-white placeholder:text-[#52627E]/70 ${
      hasError
        ? 'border-red-500'
        : 'border-[#101B3D]/12 dark:border-white/12 focus:border-[#087F73] focus:outline-none'
    }`;

  const cardClass =
    'rounded-[22px] bg-white dark:bg-[#111C33] border border-[#101B3D]/10 dark:border-white/10 shadow-[0_6px_20px_-10px_rgba(16,27,61,0.16)] dark:shadow-[0_8px_24px_-10px_rgba(0,0,0,0.48)] overflow-hidden';

  return (
    <div className="space-y-5 sm:space-y-6 min-w-0 -mx-4 px-4 -mt-5 pt-3 pb-4 sm:mx-0 sm:px-0 sm:mt-0 sm:pt-0 sm:pb-0 bg-gradient-to-b from-[#101B3D]/[0.07] via-[#087F73]/[0.03] to-transparent dark:from-[#101B3D]/65 dark:via-[#087F73]/14 dark:to-transparent sm:bg-none w-[calc(100%+2rem)] sm:w-full">
      {/* 1. Profile & Account Hero Banner */}
      <section
        aria-labelledby="profile-hero-heading"
        className="rounded-[22px] sm:rounded-[26px] bg-gradient-to-br from-[#101B3D] via-[#13294B] to-[#087F73] text-white p-4 sm:p-6 shadow-[0_14px_30px_-14px_rgba(16,27,61,0.5)] dark:shadow-[0_16px_34px_-14px_rgba(0,0,0,0.7)] space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-13 h-13 sm:w-14 sm:h-14 rounded-2xl bg-white/15 backdrop-blur-sm border border-white/25 text-white font-display text-xl font-extrabold flex items-center justify-center shrink-0">
              {avatarInitial}
            </div>
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className="w-2 h-2 rounded-full bg-[#FF795B]" />
                <span className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-[#FFB39F]">
                  {copy.profile.eyebrow}
                </span>
              </div>
              <h1
                id="profile-hero-heading"
                className="font-display text-xl sm:text-2xl font-extrabold tracking-tight text-white truncate"
              >
                {profile.displayName || 'Athlete'}
              </h1>
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-white/80 min-w-0 leading-snug">
                {user ? (
                  <Cloud className="w-3.5 h-3.5 text-[#5EEAD4] shrink-0" aria-hidden="true" />
                ) : (
                  <CloudOff className="w-3.5 h-3.5 text-white/70 shrink-0" aria-hidden="true" />
                )}
                <span className="min-w-0 break-words">
                  {user ? user.email || 'Google Account' : 'Guest Mode'} · {syncSubtitle}
                </span>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {saveNotice && (
              <span
                role="status"
                aria-live="polite"
                className="text-xs font-semibold text-[#6EE7B7]"
              >
                {saveNotice}
              </span>
            )}
            {user && (syncStatus === 'error' || syncStatus === 'pending') && (
              <button
                type="button"
                onClick={() => void retrySyncNow()}
                className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Retry</span>
              </button>
            )}
            {user ? (
              <button
                type="button"
                onClick={() => void signOut()}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3.5 rounded-xl bg-white/15 hover:bg-white/25 border border-white/20 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Sign Out</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-white hover:bg-white/90 text-[#101B3D] text-xs font-bold shadow-sm transition-colors cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>Sign In</span>
              </button>
            )}
          </div>
        </div>

        {authNotice && (
          <p className="text-xs text-amber-200 bg-amber-950/40 border border-amber-400/30 rounded-xl px-3 py-2">
            {authNotice}
          </p>
        )}

        {/* 3 Compact Hero Stats */}
        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <div className="rounded-2xl bg-white/10 backdrop-blur-sm border border-white/15 p-2.5 sm:p-3.5 flex flex-col justify-between gap-1.5 min-w-0">
            <div className="flex items-center justify-between gap-1.5">
              <span className="w-7 h-7 rounded-xl bg-[#3867F5]/35 text-[#93B4FF] flex items-center justify-center shrink-0">
                <Dumbbell className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
              <span className="font-mono text-xl sm:text-2xl font-extrabold text-white tabular-nums leading-none">
                {activeProgramsCount}
              </span>
            </div>
            <span className="text-[11px] sm:text-xs font-semibold text-white/85 leading-tight">
              {copy.profile.programsLabel}
            </span>
          </div>

          <div className="rounded-2xl bg-white/10 backdrop-blur-sm border border-white/15 p-2.5 sm:p-3.5 flex flex-col justify-between gap-1.5 min-w-0">
            <div className="flex items-center justify-between gap-1.5">
              <span className="w-7 h-7 rounded-xl bg-[#0B927A]/35 text-[#6EE7B7] flex items-center justify-center shrink-0">
                <Activity className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
              <span className="font-mono text-xl sm:text-2xl font-extrabold text-white tabular-nums leading-none">
                {workouts.length}
              </span>
            </div>
            <span className="text-[11px] sm:text-xs font-semibold text-white/85 leading-tight">
              {copy.profile.workoutsLabel}
            </span>
          </div>

          <div className="rounded-2xl bg-white/10 backdrop-blur-sm border border-white/15 p-2.5 sm:p-3.5 flex flex-col justify-between gap-1.5 min-w-0">
            <div className="flex items-center justify-between gap-1.5">
              <span className="w-7 h-7 rounded-xl bg-[#FF795B]/30 text-[#FFB39F] flex items-center justify-center shrink-0">
                <Scale className="w-3.5 h-3.5" aria-hidden="true" />
              </span>
              <span className="font-mono text-xl sm:text-2xl font-extrabold text-white tabular-nums leading-none">
                {bmi ? bmi.value.toFixed(1) : '—'}
              </span>
            </div>
            <span className="text-[11px] sm:text-xs font-semibold text-white/85 leading-tight">
              BMI
            </span>
          </div>
        </div>
      </section>

      {/* 2. Personal Details & BMI */}
      <section className={cardClass} aria-labelledby="personal-details-heading">
        <SectionHeader
          id="personal-details-heading"
          icon={UserRound}
          accentHex="#3867F5"
          title={copy.profile.personalDetails}
          subtitle={
            bmi ? `BMI ${bmi.value.toFixed(1)} (${bmi.category})` : copy.profile.bmiEmpty
          }
          action={
            isEditing ? (
              <button
                type="button"
                onClick={() => void handleDoneEditing()}
                className="min-h-[38px] px-4 rounded-xl bg-[#087F73] hover:bg-[#06695F] text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                {copy.profile.doneEditing}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsEditing(true)}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[#F4F7FA] dark:bg-[#16233D] border border-[#101B3D]/10 dark:border-white/10 text-xs font-semibold text-[#101B3D] dark:text-white hover:bg-[#E9EEF2] dark:hover:bg-[#1C2D4D] transition-colors cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{copy.profile.editDetails}</span>
              </button>
            )
          }
        />

        <div className="p-4 sm:p-5 space-y-4">
          {!isEditing ? (
            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3.5">
              <div>
                <dt className="text-[11px] font-medium text-[#52627E] dark:text-slate-400">Name</dt>
                <dd className="mt-0.5 text-sm font-semibold text-[#101B3D] dark:text-white truncate">
                  {profile.displayName || 'Athlete'}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[#52627E] dark:text-slate-400">Age</dt>
                <dd className="mt-0.5 text-sm font-semibold text-[#101B3D] dark:text-white tabular-nums">
                  {profile.age} yrs
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[#52627E] dark:text-slate-400">Gender</dt>
                <dd className="mt-0.5 text-sm font-semibold text-[#101B3D] dark:text-white truncate">
                  {formattedGender}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[#52627E] dark:text-slate-400">Height</dt>
                <dd className="mt-0.5 text-sm font-semibold text-[#101B3D] dark:text-white tabular-nums">
                  {formattedHeight}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[#52627E] dark:text-slate-400">Weight</dt>
                <dd className="mt-0.5 text-sm font-semibold text-[#101B3D] dark:text-white tabular-nums">
                  {formattedWeight}
                </dd>
              </div>
              <div>
                <dt className="text-[11px] font-medium text-[#52627E] dark:text-slate-400">
                  Experience
                </dt>
                <dd className="mt-0.5 text-sm font-semibold text-[#101B3D] dark:text-white capitalize">
                  {profile.experience}
                </dd>
              </div>
            </dl>
          ) : (
            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label htmlFor="profile-name" className="block">
                  <span className="text-xs font-medium text-[#52627E] dark:text-slate-400">Name</span>
                  <input
                    id="profile-name"
                    type="text"
                    autoComplete="name"
                    value={displayName}
                    onFocus={() => {
                      focusedFieldRef.current = 'displayName';
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDisplayName(val);
                      scheduleBasicsAutoSave({ displayName: val, age, experience });
                    }}
                    onBlur={() => {
                      focusedFieldRef.current = null;
                      if (debounceTimerRef.current !== null) {
                        window.clearTimeout(debounceTimerRef.current);
                        debounceTimerRef.current = null;
                      }
                      void commitBasics({ displayName, age, experience });
                    }}
                    className={inputClass()}
                  />
                </label>

                <label htmlFor="profile-age" className="block">
                  <span className="text-xs font-medium text-[#52627E] dark:text-slate-400">Age</span>
                  <input
                    id="profile-age"
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    autoComplete="off"
                    aria-invalid={Boolean(ageError)}
                    placeholder="13–100"
                    value={age}
                    onFocus={() => {
                      focusedFieldRef.current = 'age';
                    }}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAge(val);
                      if (ageError) setAgeError(null);
                      const check = validateAgeString(val);
                      if (check.value !== null) {
                        scheduleBasicsAutoSave({ displayName, age: val, experience });
                      } else if (debounceTimerRef.current !== null) {
                        window.clearTimeout(debounceTimerRef.current);
                        debounceTimerRef.current = null;
                      }
                    }}
                    onBlur={() => {
                      focusedFieldRef.current = null;
                      if (debounceTimerRef.current !== null) {
                        window.clearTimeout(debounceTimerRef.current);
                        debounceTimerRef.current = null;
                      }
                      void commitBasics({ displayName, age, experience }, { validateAge: true });
                    }}
                    className={`${inputClass(Boolean(ageError))} tabular-nums`}
                  />
                  {ageError && (
                    <p role="alert" className="mt-1 text-xs text-red-700 dark:text-red-400">
                      {ageError}
                    </p>
                  )}
                </label>

                <label htmlFor="profile-gender" className="block">
                  <span className="text-xs font-medium text-[#52627E] dark:text-slate-400">
                    Gender <span className="font-normal">(Optional)</span>
                  </span>
                  <select
                    id="profile-gender"
                    value={gender}
                    onChange={(e) => void handleGenderChange(e.target.value)}
                    className={inputClass()}
                  >
                    <option value="">Not specified</option>
                    {GENDER_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label htmlFor="profile-weight" className="block">
                  <span className="text-xs font-medium text-[#52627E] dark:text-slate-400">
                    Weight ({profile.units === 'imperial' ? 'lb' : 'kg'})
                  </span>
                  <input
                    id="profile-weight"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    aria-invalid={Boolean(weightError)}
                    placeholder={profile.units === 'imperial' ? '44–770' : '20–350'}
                    value={weight}
                    onFocus={() => {
                      focusedFieldRef.current = 'weight';
                    }}
                    onChange={(e) => {
                      setWeight(e.target.value);
                      if (weightError) setWeightError(null);
                    }}
                    onBlur={() => {
                      focusedFieldRef.current = null;
                      void commitWeight();
                    }}
                    className={`${inputClass(Boolean(weightError))} tabular-nums`}
                  />
                  {weightError && (
                    <p role="alert" className="mt-1 text-xs text-red-700 dark:text-red-400">
                      {weightError}
                    </p>
                  )}
                </label>

                {profile.units === 'metric' ? (
                  <label htmlFor="profile-height-cm" className="block">
                    <span className="text-xs font-medium text-[#52627E] dark:text-slate-400">
                      Height (cm)
                    </span>
                    <input
                      id="profile-height-cm"
                      type="text"
                      inputMode="decimal"
                      autoComplete="off"
                      aria-invalid={Boolean(heightError)}
                      placeholder="80–260"
                      value={heightCm}
                      onFocus={() => {
                        focusedFieldRef.current = 'height';
                      }}
                      onChange={(e) => {
                        setHeightCm(e.target.value);
                        if (heightError) setHeightError(null);
                      }}
                      onBlur={() => {
                        focusedFieldRef.current = null;
                        void commitHeight();
                      }}
                      className={`${inputClass(Boolean(heightError))} tabular-nums`}
                    />
                    {heightError && (
                      <p role="alert" className="mt-1 text-xs text-red-700 dark:text-red-400">
                        {heightError}
                      </p>
                    )}
                  </label>
                ) : (
                  <div>
                    <span className="text-xs font-medium text-[#52627E] dark:text-slate-400 block">
                      Height (ft / in)
                    </span>
                    <div className="mt-1 grid grid-cols-2 gap-2">
                      <input
                        id="profile-height-ft"
                        aria-label="Height feet"
                        type="text"
                        inputMode="numeric"
                        placeholder="ft"
                        value={heightFt}
                        onFocus={() => {
                          focusedFieldRef.current = 'height';
                        }}
                        onChange={(e) => {
                          setHeightFt(e.target.value);
                          if (heightError) setHeightError(null);
                        }}
                        onBlur={() => {
                          focusedFieldRef.current = null;
                          void commitHeight();
                        }}
                        className={`w-full min-h-[44px] px-3 rounded-xl bg-[#F4F7FA] dark:bg-[#16233D] border text-base sm:text-sm tabular-nums text-[#101B3D] dark:text-white ${
                          heightError ? 'border-red-500' : 'border-[#101B3D]/12 dark:border-white/12'
                        }`}
                      />
                      <input
                        id="profile-height-in"
                        aria-label="Height inches"
                        type="text"
                        inputMode="decimal"
                        placeholder="in"
                        value={heightIn}
                        onFocus={() => {
                          focusedFieldRef.current = 'height';
                        }}
                        onChange={(e) => {
                          setHeightIn(e.target.value);
                          if (heightError) setHeightError(null);
                        }}
                        onBlur={() => {
                          focusedFieldRef.current = null;
                          void commitHeight();
                        }}
                        className={`w-full min-h-[44px] px-3 rounded-xl bg-[#F4F7FA] dark:bg-[#16233D] border text-base sm:text-sm tabular-nums text-[#101B3D] dark:text-white ${
                          heightError ? 'border-red-500' : 'border-[#101B3D]/12 dark:border-white/12'
                        }`}
                      />
                    </div>
                    {heightError && (
                      <p role="alert" className="mt-1 text-xs text-red-700 dark:text-red-400">
                        {heightError}
                      </p>
                    )}
                  </div>
                )}

                <label htmlFor="profile-experience" className="block">
                  <span className="text-xs font-medium text-[#52627E] dark:text-slate-400">
                    Experience
                  </span>
                  <select
                    id="profile-experience"
                    value={experience}
                    onChange={(e) => {
                      const val = e.target.value as ExperienceLevel;
                      setExperience(val);
                      void commitBasics({ displayName, age, experience: val });
                    }}
                    className={inputClass()}
                  >
                    <option value="beginner">Beginner</option>
                    <option value="intermediate">Intermediate</option>
                    <option value="advanced">Advanced</option>
                  </select>
                </label>
              </div>
              <p className="text-[11px] text-[#52627E] dark:text-slate-400">
                Changes save automatically as you edit.
              </p>
            </div>
          )}

          <div
            aria-live="polite"
            className="border-t border-slate-200/80 dark:border-white/10 pt-3.5 flex flex-wrap items-center justify-between gap-2"
          >
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#101B3D] dark:text-white">
                {copy.profile.bmiLabel}
              </p>
              <p className="text-[11px] text-[#52627E] dark:text-slate-400">
                {bmi ? copy.profile.bmiHint : copy.profile.bmiEmpty}
              </p>
            </div>
            {bmi ? (
              <p className="text-right shrink-0 tabular-nums">
                <span className="font-mono text-lg font-extrabold text-[#101B3D] dark:text-white">
                  {bmi.value.toFixed(1)}
                </span>{' '}
                <span className="text-xs font-semibold text-[#087F73] dark:text-[#5EEAD4]">
                  {bmi.category}
                </span>
              </p>
            ) : (
              <span className="font-mono text-base font-bold text-[#52627E] dark:text-slate-400">
                —
              </span>
            )}
          </div>

          <div className="border-t border-slate-200/80 dark:border-white/10 pt-3.5 space-y-2">
            <p className="text-xs font-semibold text-[#101B3D] dark:text-white">
              {copy.profile.equipmentLabel}
            </p>
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="Available equipment">
              {EQUIPMENT_OPTIONS.map((eq) => {
                const active = profile.equipment.includes(eq.id);
                return (
                  <button
                    key={eq.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void toggleEquipment(eq.id)}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#087F73] border-[#087F73] text-white'
                        : 'bg-[#F4F7FA] dark:bg-[#16233D] border-[#101B3D]/10 dark:border-white/10 text-[#4A5A78] dark:text-slate-300 hover:text-[#101B3D] dark:hover:text-white'
                    }`}
                  >
                    {eq.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* 3. Workout Settings (wired directly to WorkoutScreen.tsx) */}
      <section className={cardClass} aria-labelledby="workout-settings-heading">
        <SectionHeader
          id="workout-settings-heading"
          icon={Timer}
          accentHex="#087F73"
          title={copy.profile.workoutSettingsTitle}
          subtitle={copy.profile.workoutSettingsDesc}
        />

        <div className="divide-y divide-slate-200/80 dark:divide-white/10">
          {/* Reps / Time mode */}
          <div className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#101B3D] dark:text-white">Workout Mode</p>
              <p className="text-[11px] text-[#52627E] dark:text-slate-400">
                Time mode adds a live interval countdown timer beside each exercise.
              </p>
            </div>
            <div
              role="group"
              aria-label="Workout mode"
              className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#E9EEF2] dark:bg-[#192845] sm:min-w-[190px]"
            >
              {(['reps', 'time'] as WorkoutMode[]).map((mode) => {
                const active = settings.workoutMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={active}
                    onClick={() => updateSettings({ workoutMode: mode })}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold capitalize transition-all cursor-pointer ${
                      active
                        ? 'bg-[#087F73] text-white shadow-sm'
                        : 'text-[#334361] dark:text-slate-300 hover:text-[#101B3D] dark:hover:text-white'
                    }`}
                  >
                    {mode === 'reps' ? 'Reps' : 'Time'}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Configurable Rest Timer */}
          <div className="px-4 sm:px-5 py-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#101B3D] dark:text-white">Rest Timer</p>
                <p className="text-[11px] text-[#52627E] dark:text-slate-400">
                  Use your plan’s rest duration or override with a fixed default.
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-[#087F73] dark:text-[#5EEAD4] shrink-0">
                {settings.restTimerSeconds ? `${settings.restTimerSeconds}s` : 'Plan'}
              </span>
            </div>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5" role="group" aria-label="Default rest timer">
              {REST_TIMER_OPTIONS.map((opt) => {
                const active = settings.restTimerSeconds === opt.value;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      updateSettings({ restTimerSeconds: opt.value as RestTimerPreset })
                    }
                    className={`min-h-[38px] px-2.5 rounded-xl text-xs font-semibold tabular-nums border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#087F73] border-[#087F73] text-white'
                        : 'bg-[#F4F7FA] dark:bg-[#16233D] border-[#101B3D]/10 dark:border-white/10 text-[#334361] dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Preparation Timer */}
          <div className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#101B3D] dark:text-white">
                Preparation Timer
              </p>
              <p className="text-[11px] text-[#52627E] dark:text-slate-400">
                Short countdown before the workout clock starts.
              </p>
            </div>
            <div
              role="group"
              aria-label="Preparation timer"
              className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#E9EEF2] dark:bg-[#192845] sm:min-w-[220px]"
            >
              {PREP_TIMER_OPTIONS.map((opt) => {
                const active = settings.prepTimerSeconds === opt.value;
                return (
                  <button
                    key={opt.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      updateSettings({ prepTimerSeconds: opt.value as PrepTimerSeconds })
                    }
                    className={`min-h-[36px] px-2 rounded-lg text-xs font-semibold tabular-nums transition-all cursor-pointer ${
                      active
                        ? 'bg-[#087F73] text-white shadow-sm'
                        : 'text-[#334361] dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Sound Effects */}
          <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              {settings.soundEnabled ? (
                <Volume2 className="w-4 h-4 text-[#087F73] dark:text-[#5EEAD4] shrink-0" aria-hidden="true" />
              ) : (
                <VolumeX className="w-4 h-4 text-[#52627E] dark:text-slate-400 shrink-0" aria-hidden="true" />
              )}
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#101B3D] dark:text-white">
                  Workout Sound
                </p>
                <p className="text-[11px] text-[#52627E] dark:text-slate-400">
                  Play chimes for countdowns and rest completion.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => playTestChime(settings.audioVolume)}
                className="min-h-[34px] px-2.5 rounded-lg bg-[#F4F7FA] dark:bg-[#16233D] border border-[#101B3D]/10 dark:border-white/10 text-[11px] font-semibold text-[#101B3D] dark:text-white cursor-pointer"
              >
                Test
              </button>
              <ToggleSwitch
                label="Workout sound"
                checked={settings.soundEnabled}
                onChange={(next) => {
                  updateSettings({ soundEnabled: next });
                  if (next) unlockWorkoutAudio();
                }}
              />
            </div>
          </div>
        </div>
      </section>

      {/* 4. Voice Options (real Web Speech API capability check) */}
      <section className={cardClass} aria-labelledby="voice-options-heading">
        <SectionHeader
          id="voice-options-heading"
          icon={Mic}
          accentHex="#7957D5"
          title={copy.profile.voiceOptionsTitle}
          subtitle={
            speechSupported ? copy.profile.voiceOptionsDesc : 'Speech synthesis unavailable in this browser.'
          }
        />

        <div className="divide-y divide-slate-200/80 dark:divide-white/10">
          <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#101B3D] dark:text-white">
                Voice Guidance
              </p>
              <p className="text-[11px] text-[#52627E] dark:text-slate-400">
                Announces start cues, rest intervals, and exercise transitions.
              </p>
            </div>
            <ToggleSwitch
              label="Voice guidance"
              checked={settings.voiceEnabled && speechSupported}
              disabled={!speechSupported}
              onChange={(next) => updateSettings({ voiceEnabled: next })}
            />
          </div>

          <div className="px-4 sm:px-5 py-3.5 space-y-2.5">
            <p className="text-xs font-semibold text-[#101B3D] dark:text-white">Voice Engine</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                disabled={!speechSupported || !voices.hasNaturalVoice}
                aria-pressed={effectiveEngine === 'natural' && voices.hasNaturalVoice}
                onClick={() => updateSettings({ voiceEngine: 'natural', voiceURI: null })}
                className={`p-3 rounded-xl border text-left transition-colors ${
                  !speechSupported || !voices.hasNaturalVoice
                    ? 'opacity-55 cursor-not-allowed bg-[#F4F7FA] dark:bg-[#16233D]/50 border-[#101B3D]/10 dark:border-white/10'
                    : effectiveEngine === 'natural'
                      ? 'bg-[#7957D5]/12 border-[#7957D5] cursor-pointer'
                      : 'bg-[#F4F7FA] dark:bg-[#16233D] border-[#101B3D]/10 dark:border-white/10 cursor-pointer'
                }`}
              >
                <p className="text-xs font-bold text-[#101B3D] dark:text-white">Natural Voice</p>
                <p className="mt-0.5 text-[11px] text-[#52627E] dark:text-slate-400">
                  {voices.hasNaturalVoice
                    ? `${voices.naturalVoices.length} enhanced voice(s) available`
                    : 'Not installed on this browser / device'}
                </p>
              </button>

              <button
                type="button"
                disabled={!speechSupported}
                aria-pressed={effectiveEngine === 'device' && speechSupported}
                onClick={() => updateSettings({ voiceEngine: 'device', voiceURI: null })}
                className={`p-3 rounded-xl border text-left transition-colors ${
                  !speechSupported
                    ? 'opacity-55 cursor-not-allowed bg-[#F4F7FA] dark:bg-[#16233D]/50 border-[#101B3D]/10 dark:border-white/10'
                    : effectiveEngine === 'device'
                      ? 'bg-[#7957D5]/12 border-[#7957D5] cursor-pointer'
                      : 'bg-[#F4F7FA] dark:bg-[#16233D] border-[#101B3D]/10 dark:border-white/10 cursor-pointer'
                }`}
              >
                <p className="text-xs font-bold text-[#101B3D] dark:text-white">
                  Device Text-to-Speech
                </p>
                <p className="mt-0.5 text-[11px] text-[#52627E] dark:text-slate-400">
                  {speechSupported
                    ? 'Uses your system’s built-in speech engine'
                    : 'Unavailable in this browser'}
                </p>
              </button>
            </div>
          </div>

          {speechSupported && engineVoiceList.length > 0 && (
            <div className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <label
                htmlFor="profile-voice-select"
                className="text-xs font-semibold text-[#101B3D] dark:text-white"
              >
                System Voice
              </label>
              <select
                id="profile-voice-select"
                value={settings.voiceURI || ''}
                onChange={(e) => updateSettings({ voiceURI: e.target.value || null })}
                className="w-full sm:w-auto sm:min-w-[220px] min-h-[40px] px-3 rounded-xl bg-[#F4F7FA] dark:bg-[#16233D] border border-[#101B3D]/12 dark:border-white/12 text-xs sm:text-sm text-[#101B3D] dark:text-white"
              >
                <option value="">Automatic default</option>
                {engineVoiceList.slice(0, 12).map((v) => (
                  <option key={v.voiceURI} value={v.voiceURI}>
                    {v.name} ({v.lang})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-2.5">
            <p className="text-[11px] text-[#52627E] dark:text-slate-400">
              {voiceNotice || 'Tap to preview your current coaching voice.'}
            </p>
            <button
              type="button"
              disabled={!speechSupported}
              onClick={handleTestVoice}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-semibold transition-colors ${
                speechSupported
                  ? 'bg-[#7957D5] hover:bg-[#6645BE] text-white cursor-pointer'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-500 cursor-not-allowed'
              }`}
            >
              Test Voice
            </button>
          </div>
        </div>
      </section>

      {/* 5. General Settings */}
      <section className={cardClass} aria-labelledby="general-settings-heading">
        <SectionHeader
          id="general-settings-heading"
          icon={Ruler}
          accentHex="#16A6A0"
          title={copy.profile.generalSettingsTitle}
          subtitle={copy.profile.generalSettingsDesc}
        />

        <div className="divide-y divide-slate-200/80 dark:divide-white/10">
          {/* Daily Workout Reminders */}
          <div className="px-4 sm:px-5 py-3.5 space-y-2.5">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Bell className="w-4 h-4 text-[#16A6A0] shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#101B3D] dark:text-white">
                    {copy.profile.remindersLabel}
                  </p>
                  <p className="text-[11px] text-[#52627E] dark:text-slate-400">
                    Permission:{' '}
                    <span className="font-semibold capitalize">
                      {notifPerm === 'default' ? 'Not requested' : notifPerm}
                    </span>
                  </p>
                </div>
              </div>
              <ToggleSwitch
                label={copy.profile.remindersLabel}
                checked={settings.dailyReminderEnabled && notifPerm === 'granted'}
                disabled={notifPerm === 'unsupported'}
                onChange={(next) => void handleToggleReminder(next)}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <label
                htmlFor="reminder-time"
                className="inline-flex items-center gap-2 text-xs text-[#4A5A78] dark:text-slate-300"
              >
                <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Time</span>
                <input
                  id="reminder-time"
                  type="time"
                  value={settings.dailyReminderTime}
                  onChange={(e) =>
                    updateSettings({
                      dailyReminderTime: e.target.value,
                      lastReminderDate: null,
                    })
                  }
                  className="min-h-[38px] px-2.5 rounded-xl bg-[#F4F7FA] dark:bg-[#16233D] border border-[#101B3D]/12 dark:border-white/12 text-xs font-mono text-[#101B3D] dark:text-white"
                />
              </label>

              {notifPerm === 'granted' && (
                <button
                  type="button"
                  onClick={handleTestReminder}
                  className="min-h-[36px] px-3 rounded-xl bg-[#16A6A0]/15 text-[#0E7470] dark:text-[#5EEAD4] text-xs font-semibold cursor-pointer"
                >
                  Send Test
                </button>
              )}
            </div>

            <p className="text-[11px] text-[#52627E] dark:text-slate-400 leading-relaxed">
              {reminderNotice ||
                'Browser limitation: reminders fire while Kinetic Coach is open or returned to the foreground (background alarms require a native push server).'}
            </p>
          </div>

          {/* Units */}
          <div className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <p className="text-sm font-semibold text-[#101B3D] dark:text-white">
              {copy.profile.unitsLabel}
            </p>
            <div
              className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#E9EEF2] dark:bg-[#192845] sm:min-w-[200px]"
              role="group"
              aria-label="Unit preference"
            >
              {(['metric', 'imperial'] as UnitPreference[]).map((u) => {
                const active = profile.units === u;
                return (
                  <button
                    key={u}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void updateProfile({ units: u })}
                    className={`min-h-[38px] rounded-lg text-xs font-semibold capitalize transition-all cursor-pointer ${
                      active
                        ? 'bg-[#087F73] text-white shadow-sm'
                        : 'text-[#334361] dark:text-slate-300'
                    }`}
                  >
                    {u === 'metric' ? 'Metric (kg/cm)' : 'Imperial (lb/ft)'}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Keep Screen On */}
          <div className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Watch className="w-4 h-4 text-[#16A6A0] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#101B3D] dark:text-white">
                  {copy.profile.keepScreenOnLabel}
                </p>
                <p className="text-[11px] text-[#52627E] dark:text-slate-400">
                  {wakeLockSupported
                    ? 'Uses Screen Wake Lock during active workouts.'
                    : 'Not supported by this browser.'}
                </p>
              </div>
            </div>
            <ToggleSwitch
              label={copy.profile.keepScreenOnLabel}
              checked={settings.keepScreenOn && wakeLockSupported}
              disabled={!wakeLockSupported}
              onChange={(next) => updateSettings({ keepScreenOn: next })}
            />
          </div>

          {/* Theme */}
          <div className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <p className="text-sm font-semibold text-[#101B3D] dark:text-white">
              {copy.profile.themeLabel}
            </p>
            <div
              className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[#E9EEF2] dark:bg-[#192845] sm:min-w-[240px]"
              role="group"
              aria-label="Theme preference"
            >
              {THEME_OPTIONS.map((opt) => {
                const Icon = opt.icon;
                const active = profile.theme === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() => void updateProfile({ theme: opt.id })}
                    className={`min-h-[38px] px-2.5 rounded-lg text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                      active
                        ? 'bg-[#087F73] text-white shadow-sm'
                        : 'text-[#334361] dark:text-slate-300'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Language (only supported locales that actually update app text) */}
          <div className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-start gap-2.5 min-w-0">
              <Globe className="w-4 h-4 text-[#16A6A0] shrink-0 mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <label
                  htmlFor="profile-language"
                  className="text-sm font-semibold text-[#101B3D] dark:text-white block"
                >
                  {copy.profile.languageLabel}
                </label>
                <p className="text-[11px] text-[#52627E] dark:text-slate-400">
                  {copy.profile.languageNote}
                </p>
              </div>
            </div>
            <select
              id="profile-language"
              value={profile.language}
              onChange={(e) => void updateProfile({ language: e.target.value })}
              className="w-full sm:w-auto sm:min-w-[180px] min-h-[42px] px-3 rounded-xl bg-[#F4F7FA] dark:bg-[#16233D] border border-[#101B3D]/12 dark:border-white/12 text-sm text-[#101B3D] dark:text-white shrink-0"
            >
              <option value="English">English (US)</option>
              <option value="English (UK)">English (UK)</option>
            </select>
          </div>
        </div>
      </section>

      {/* 6. Backup & Restore */}
      <section className={cardClass} aria-labelledby="backup-restore-heading">
        <SectionHeader
          id="backup-restore-heading"
          icon={HardDrive}
          accentHex="#E5A52B"
          title={copy.profile.backupTitle}
          subtitle={copy.profile.backupDesc}
        />

        <div className="divide-y divide-slate-200/80 dark:divide-white/10">
          {/* Cloud Sync Row */}
          <div className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#101B3D] dark:text-white flex items-center gap-1.5">
                {user ? (
                  <CheckCircle2 className="w-4 h-4 text-[#087F73] dark:text-[#5EEAD4]" aria-hidden="true" />
                ) : (
                  <CloudOff className="w-4 h-4 text-[#52627E] dark:text-slate-400" aria-hidden="true" />
                )}
                <span>{user ? user.email || 'Google Account Connected' : 'Local Device Only'}</span>
              </p>
              <p className="text-[11px] text-[#52627E] dark:text-slate-400 mt-0.5">
                {syncSubtitle}
              </p>
            </div>
            {user ? (
              <button
                type="button"
                onClick={() => void retrySyncNow()}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[#F4F7FA] dark:bg-[#16233D] border border-[#101B3D]/10 dark:border-white/10 text-xs font-semibold text-[#101B3D] dark:text-white cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{copy.profile.syncWord}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSignIn()}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[#087F73] hover:bg-[#06695F] text-white text-xs font-semibold cursor-pointer"
              >
                <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Connect Google</span>
              </button>
            )}
          </div>

          {/* Export / Import Controls */}
          <div className="px-4 sm:px-5 py-3.5 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExport}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-[#087F73] hover:bg-[#06695F] text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Export JSON Backup</span>
              </button>

              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleSelectImportFile(e)}
                className="hidden"
                aria-label="Import backup JSON file"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 min-h-[42px] px-4 rounded-xl bg-[#F4F7FA] dark:bg-[#16233D] border border-[#101B3D]/12 dark:border-white/12 text-xs font-semibold text-[#101B3D] dark:text-white hover:bg-[#E9EEF2] dark:hover:bg-[#1C2D4D] transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Import JSON</span>
              </button>
            </div>

            {pendingImport && (
              <div
                role="region"
                aria-label="Backup import preview"
                className="rounded-2xl bg-[#E5A52B]/12 dark:bg-[#E5A52B]/15 border border-[#E5A52B]/40 p-3.5 space-y-2.5"
              >
                <p className="text-xs font-bold text-[#101B3D] dark:text-white">
                  Validated backup ready to merge
                </p>
                <p className="text-[11px] text-[#334361] dark:text-slate-200 leading-relaxed">
                  {pendingImport.summary.exportedAt
                    ? `Exported ${formatShortDate(pendingImport.summary.exportedAt, profile.language)} · `
                    : ''}
                  {pendingImport.summary.plansCount} {copy.profile.programsLabel.toLowerCase()},{' '}
                  {pendingImport.summary.workoutsCount} workouts,{' '}
                  {pendingImport.summary.assessmentsCount} assessments
                  {pendingImport.summary.hasProfile ? ', profile' : ''}
                  {pendingImport.summary.hasSettings ? ', settings' : ''}. Existing records will not
                  be overwritten.
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={importBusy}
                    onClick={() => void handleConfirmImport()}
                    className="min-h-[38px] px-4 rounded-xl bg-[#087F73] hover:bg-[#06695F] text-white text-xs font-semibold cursor-pointer disabled:opacity-60"
                  >
                    {importBusy ? 'Merging…' : 'Merge Safely'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPendingImport(null)}
                    className="min-h-[38px] px-3 text-xs font-medium text-[#4A5A78] dark:text-slate-300 cursor-pointer"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}

            {backupNotice && (
              <p
                role="status"
                className={`text-xs flex items-start gap-1.5 ${
                  backupNotice.tone === 'err'
                    ? 'text-red-700 dark:text-red-400'
                    : 'text-[#087F73] dark:text-[#5EEAD4]'
                }`}
              >
                {backupNotice.tone === 'err' ? (
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{backupNotice.text}</span>
              </p>
            )}
          </div>
        </div>
      </section>

      {/* 7. Privacy & Data */}
      <section className={cardClass} aria-labelledby="privacy-data-heading">
        <SectionHeader
          id="privacy-data-heading"
          icon={ShieldCheck}
          accentHex="#F07859"
          title={copy.profile.privacyTitle}
          subtitle={copy.profile.privacyDesc}
        />

        <div className="divide-y divide-slate-200/80 dark:divide-white/10">
          <div className="px-4 sm:px-5 py-3.5">
            <p className="text-xs text-[#4A5A78] dark:text-slate-300 leading-relaxed">
              {copy.profile.privacyBody}
            </p>
          </div>

          <div className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Smartphone className="w-4 h-4 text-[#087F73] dark:text-[#5EEAD4] shrink-0" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-[#101B3D] dark:text-white">Install App</p>
                <p className="text-[11px] text-[#52627E] dark:text-slate-400">
                  Add to your home screen for quick offline access.
                </p>
              </div>
            </div>
            <PWAInstallButton />
          </div>

          <button
            type="button"
            onClick={handleExport}
            className="w-full px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[#F4F7FA] dark:hover:bg-[#16233D] transition-colors cursor-pointer"
          >
            <span className="text-sm font-medium text-[#101B3D] dark:text-white">
              Download a copy of my data (JSON)
            </span>
            <ChevronRight className="w-4 h-4 text-[#52627E] dark:text-slate-400 shrink-0" aria-hidden="true" />
          </button>

          <details className="group">
            <summary className="px-4 sm:px-5 py-3.5 flex items-center justify-between gap-2 cursor-pointer text-xs font-medium text-[#52627E] dark:text-slate-400">
              <span>Android app packaging details</span>
              <ChevronDown
                className="w-4 h-4 transition-transform group-open:rotate-180 shrink-0"
                aria-hidden="true"
              />
            </summary>
            <p className="px-4 sm:px-5 pb-4 text-xs text-[#52627E] dark:text-slate-400 leading-relaxed">
              This installable web app manifest is ready for Trusted Web Activity (TWA) or Capacitor
              packaging.
            </p>
          </details>

          <div className="px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-red-700 dark:text-red-400">
                {copy.profile.clearDataLabel}
              </p>
              <p className="text-[11px] text-[#52627E] dark:text-slate-400">
                Permanently removes saved details, plans, and workouts on this scope.
              </p>
            </div>
            {confirmClear ? (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    void clearAllData();
                    setConfirmClear(false);
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Confirm Reset
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[38px] px-3 text-xs font-medium text-[#52627E] dark:text-slate-300 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-red-200 dark:border-red-900/60 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 transition-colors cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Clear Data</span>
              </button>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
