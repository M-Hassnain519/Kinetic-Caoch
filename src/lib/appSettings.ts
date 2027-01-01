import { useCallback, useEffect, useState } from 'react';
import { getWorkoutSoundEnabled, setWorkoutSoundEnabled } from './workoutFeedback';

export type WorkoutMode = 'reps' | 'time';
export type VoiceEngine = 'device' | 'natural';
export type PrepTimerSeconds = 0 | 5 | 10 | 15 | 20 | 30;
export type RestTimerPreset = number | null; // null = follow plan prescription

export interface AppSettings {
  workoutMode: WorkoutMode;
  restTimerSeconds: RestTimerPreset;
  prepTimerSeconds: PrepTimerSeconds;
  soundEnabled: boolean;
  voiceEnabled: boolean;
  audioVolume: number; // 0..1 master volume for chimes & voice guidance
  voiceEngine: VoiceEngine;
  voiceURI: string | null;
  keepScreenOn: boolean;
  dailyReminderEnabled: boolean;
  dailyReminderTime: string; // HH:MM
  lastReminderDate: string | null; // YYYY-MM-DD
}

const SETTINGS_KEY = 'kinetic_app_settings_v1';
const SETTINGS_EVENT = 'kinetic:settings-changed';

export const REST_TIMER_OPTIONS: { value: RestTimerPreset; label: string }[] = [
  { value: null, label: 'Plan' },
  { value: 30, label: '30s' },
  { value: 45, label: '45s' },
  { value: 60, label: '60s' },
  { value: 90, label: '90s' },
  { value: 120, label: '120s' },
];

export const PREP_TIMER_OPTIONS: { value: PrepTimerSeconds; label: string }[] = [
  { value: 0, label: 'Off' },
  { value: 5, label: '5s' },
  { value: 10, label: '10s' },
  { value: 15, label: '15s' },
  { value: 20, label: '20s' },
  { value: 30, label: '30s' },
];

export function clampAudioVolume(val: unknown): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return 0.85;
  return Math.min(1, Math.max(0, Math.round(val * 100) / 100));
}

export function getDefaultAppSettings(): AppSettings {
  return {
    workoutMode: 'reps',
    restTimerSeconds: null,
    prepTimerSeconds: 15,
    soundEnabled: getWorkoutSoundEnabled(),
    voiceEnabled: false,
    audioVolume: 0.85,
    voiceEngine: 'device',
    voiceURI: null,
    keepScreenOn: false,
    dailyReminderEnabled: false,
    dailyReminderTime: '08:30',
    lastReminderDate: null,
  };
}

function sanitizeTimeString(val: unknown): string {
  if (typeof val === 'string' && /^\d{2}:\d{2}$/.test(val)) {
    const [h, m] = val.split(':').map(Number);
    if (h >= 0 && h <= 23 && m >= 0 && m <= 59) return val;
  }
  return '08:30';
}

export function sanitizeAppSettings(raw: unknown): AppSettings {
  const defaults = getDefaultAppSettings();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;

  const workoutMode: WorkoutMode = obj.workoutMode === 'time' ? 'time' : 'reps';
  const restTimerSeconds: RestTimerPreset =
    typeof obj.restTimerSeconds === 'number' &&
    Number.isFinite(obj.restTimerSeconds) &&
    obj.restTimerSeconds >= 15 &&
    obj.restTimerSeconds <= 300
      ? Math.round(obj.restTimerSeconds)
      : null;

  const prepTimerSeconds: PrepTimerSeconds =
    obj.prepTimerSeconds === 0 ||
    obj.prepTimerSeconds === 5 ||
    obj.prepTimerSeconds === 10 ||
    obj.prepTimerSeconds === 15 ||
    obj.prepTimerSeconds === 20 ||
    obj.prepTimerSeconds === 30
      ? obj.prepTimerSeconds
      : defaults.prepTimerSeconds;

  const soundEnabled =
    typeof obj.soundEnabled === 'boolean' ? obj.soundEnabled : defaults.soundEnabled;
  const voiceEnabled = typeof obj.voiceEnabled === 'boolean' ? obj.voiceEnabled : false;
  const audioVolume = clampAudioVolume(obj.audioVolume);
  const voiceEngine: VoiceEngine = obj.voiceEngine === 'natural' ? 'natural' : 'device';
  const voiceURI =
    typeof obj.voiceURI === 'string' && obj.voiceURI.trim().length > 0
      ? obj.voiceURI.slice(0, 200)
      : null;
  const keepScreenOn = typeof obj.keepScreenOn === 'boolean' ? obj.keepScreenOn : false;
  const dailyReminderEnabled =
    typeof obj.dailyReminderEnabled === 'boolean' ? obj.dailyReminderEnabled : false;
  const dailyReminderTime = sanitizeTimeString(obj.dailyReminderTime);
  const lastReminderDate =
    typeof obj.lastReminderDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obj.lastReminderDate)
      ? obj.lastReminderDate
      : null;

  return {
    workoutMode,
    restTimerSeconds,
    prepTimerSeconds,
    soundEnabled,
    voiceEnabled,
    audioVolume,
    voiceEngine,
    voiceURI,
    keepScreenOn,
    dailyReminderEnabled,
    dailyReminderTime,
    lastReminderDate,
  };
}

export function loadAppSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return getDefaultAppSettings();
    const parsed = JSON.parse(raw) as unknown;
    const sanitized = sanitizeAppSettings(parsed);
    // Keep legacy sound key synchronized
    return {
      ...sanitized,
      soundEnabled:
        typeof (parsed as Record<string, unknown>)?.soundEnabled === 'boolean'
          ? sanitized.soundEnabled
          : getWorkoutSoundEnabled(),
    };
  } catch {
    return getDefaultAppSettings();
  }
}

export function saveAppSettings(next: AppSettings): AppSettings {
  const clean = sanitizeAppSettings(next);
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(clean));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
  setWorkoutSoundEnabled(clean.soundEnabled);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent<AppSettings>(SETTINGS_EVENT, { detail: clean }));
  }
  return clean;
}

export function updateAppSettings(patch: Partial<AppSettings>): AppSettings {
  return saveAppSettings({ ...loadAppSettings(), ...patch });
}

export function useAppSettings(): {
  settings: AppSettings;
  updateSettings: (patch: Partial<AppSettings>) => void;
} {
  const [settings, setSettings] = useState<AppSettings>(() => loadAppSettings());

  useEffect(() => {
    const handleCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<AppSettings>).detail;
      setSettings(detail ? sanitizeAppSettings(detail) : loadAppSettings());
    };
    const handleStorage = (ev: StorageEvent) => {
      if (ev.key === SETTINGS_KEY || ev.key === 'kinetic_workout_sound_v1') {
        setSettings(loadAppSettings());
      }
    };
    window.addEventListener(SETTINGS_EVENT, handleCustom);
    window.addEventListener('storage', handleStorage);
    return () => {
      window.removeEventListener(SETTINGS_EVENT, handleCustom);
      window.removeEventListener('storage', handleStorage);
    };
  }, []);

  const updateSettings = useCallback((patch: Partial<AppSettings>) => {
    const updated = updateAppSettings(patch);
    setSettings(updated);
  }, []);

  return { settings, updateSettings };
}

export function isWakeLockSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    'wakeLock' in navigator &&
    typeof (navigator as Navigator & { wakeLock?: { request?: unknown } }).wakeLock?.request ===
      'function'
  );
}

export function isSpeechSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.speechSynthesis?.speak === 'function'
  );
}

export type NotificationPermissionState = 'unsupported' | 'default' | 'granted' | 'denied';

export function getNotificationPermissionState(): NotificationPermissionState {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return window.Notification.permission;
}

const NATURAL_VOICE_PATTERN =
  /natural|neural|enhanced|premium|wavenet|online \(natural\)|samantha|aria|jenny|ava|andrew|emma|google us english|google uk english/i;

export interface ClassifiedVoices {
  naturalVoices: SpeechSynthesisVoice[];
  deviceVoices: SpeechSynthesisVoice[];
  hasNaturalVoice: boolean;
  allEnglishVoices: SpeechSynthesisVoice[];
}

export function classifySpeechVoices(voices: SpeechSynthesisVoice[]): ClassifiedVoices {
  const english = voices.filter((v) => /^en\b/i.test(v.lang));
  const pool = english.length > 0 ? english : voices;
  const naturalVoices = pool.filter((v) => NATURAL_VOICE_PATTERN.test(v.name));
  const deviceVoices = pool.filter((v) => !NATURAL_VOICE_PATTERN.test(v.name));
  return {
    naturalVoices,
    deviceVoices: deviceVoices.length > 0 ? deviceVoices : pool,
    hasNaturalVoice: naturalVoices.length > 0,
    allEnglishVoices: pool,
  };
}

export function useAvailableVoices(): {
  supported: boolean;
  classified: ClassifiedVoices;
  voicesLoaded: boolean;
} {
  const supported = isSpeechSupported();
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => {
    if (!supported) return [];
    try {
      return window.speechSynthesis.getVoices();
    } catch {
      return [];
    }
  });
  const [voicesLoaded, setVoicesLoaded] = useState<boolean>(() => voices.length > 0);

  useEffect(() => {
    if (!supported) return;
    const load = () => {
      try {
        const list = window.speechSynthesis.getVoices();
        setVoices(list);
        setVoicesLoaded(true);
      } catch {
        setVoicesLoaded(true);
      }
    };
    load();
    window.speechSynthesis.addEventListener?.('voiceschanged', load);
    return () => {
      window.speechSynthesis.removeEventListener?.('voiceschanged', load);
    };
  }, [supported]);

  return {
    supported,
    classified: classifySpeechVoices(voices),
    voicesLoaded,
  };
}

export function getTodayDateString(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function isReminderDueNow(timeHHMM: string): boolean {
  const [targetH, targetM] = sanitizeTimeString(timeHHMM).split(':').map(Number);
  const now = new Date();
  const nowMins = now.getHours() * 60 + now.getMinutes();
  const targetMins = targetH * 60 + targetM;
  return nowMins >= targetMins;
}
