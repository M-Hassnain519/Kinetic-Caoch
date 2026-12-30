export type SupportedLanguage = 'English' | 'English (UK)';

export function resolveLocale(language?: string): 'en-US' | 'en-GB' {
  return language === 'English (UK)' ? 'en-GB' : 'en-US';
}

export interface AppCopy {
  isUK: boolean;
  locale: 'en-US' | 'en-GB';
  nav: {
    home: string;
    progress: string;
    profile: string;
  };
  profile: {
    eyebrow: string;
    title: string;
    editDetails: string;
    doneEditing: string;
    personalDetails: string;
    programsLabel: string;
    workoutsLabel: string;
    bmiLabel: string;
    bmiHint: string;
    bmiEmpty: string;
    workoutSettingsTitle: string;
    workoutSettingsDesc: string;
    voiceOptionsTitle: string;
    voiceOptionsDesc: string;
    generalSettingsTitle: string;
    generalSettingsDesc: string;
    backupTitle: string;
    backupDesc: string;
    privacyTitle: string;
    privacyDesc: string;
    syncWord: string;
    syncedWord: string;
    customizeWord: string;
    remindersLabel: string;
    keepScreenOnLabel: string;
    languageLabel: string;
    languageNote: string;
    themeLabel: string;
    unitsLabel: string;
    equipmentLabel: string;
    privacyBody: string;
    clearDataLabel: string;
  };
}

export function getAppCopy(language?: string): AppCopy {
  const isUK = language === 'English (UK)';
  return {
    isUK,
    locale: isUK ? 'en-GB' : 'en-US',
    nav: {
      home: 'Home',
      progress: 'Progress',
      profile: 'Profile',
    },
    profile: {
      eyebrow: isUK ? 'Account & Preferences' : 'Account & Preferences',
      title: isUK ? 'Profile & Settings' : 'Profile & Settings',
      editDetails: 'Edit',
      doneEditing: 'Done',
      personalDetails: isUK ? 'Personal Details' : 'Personal Details',
      programsLabel: isUK ? 'Programmes' : 'Programs',
      workoutsLabel: 'Workouts',
      bmiLabel: 'BMI Estimate',
      bmiHint: isUK
        ? 'Calculated from your height and weight · Reference estimate only.'
        : 'Calculated from your height and weight · Reference estimate only.',
      bmiEmpty: 'Add height and weight to estimate BMI.',
      workoutSettingsTitle: 'Workout Settings',
      workoutSettingsDesc: isUK
        ? 'Applies directly to your Workout Player timers and audio.'
        : 'Applies directly to your Workout Player timers and audio.',
      voiceOptionsTitle: 'Voice Options',
      voiceOptionsDesc: isUK
        ? 'Live spoken cues powered by your device speech engine.'
        : 'Live spoken cues powered by your device speech engine.',
      generalSettingsTitle: 'General Settings',
      generalSettingsDesc: isUK
        ? 'Reminders, units, screen wake lock, appearance and language.'
        : 'Reminders, units, screen wake lock, appearance, and language.',
      backupTitle: isUK ? 'Backup & Restore' : 'Backup & Restore',
      backupDesc: isUK
        ? 'Cloud synchronisation and validated local JSON backups.'
        : 'Cloud synchronization and validated local JSON backups.',
      privacyTitle: 'Privacy & Data',
      privacyDesc: isUK
        ? 'Transparent storage, export and account controls.'
        : 'Transparent storage, export, and account controls.',
      syncWord: isUK ? 'Synchronise' : 'Synchronize',
      syncedWord: isUK ? 'Cloud synchronised' : 'Cloud synchronized',
      customizeWord: isUK ? 'Customise' : 'Customize',
      remindersLabel: 'Daily Workout Reminders',
      keepScreenOnLabel: 'Keep Screen On',
      languageLabel: 'Language',
      languageNote: isUK
        ? 'Uses British spelling (e.g. Programmes, Synchronised) and UK date format.'
        : 'Uses American spelling (e.g. Programs, Synchronized) and US date format.',
      themeLabel: 'Theme',
      unitsLabel: 'Units',
      equipmentLabel: 'Available Equipment',
      privacyBody: isUK
        ? 'Guest Mode stores everything exclusively on this device. Signing in with Google enables owner-only cloud synchronisation via Firestore. Kinetic Coach shows no advertisements and uses no third-party tracking or Health Connect integration.'
        : 'Guest Mode stores everything exclusively on this device. Signing in with Google enables owner-only cloud synchronization via Firestore. Kinetic Coach shows no advertisements and uses no third-party tracking or Health Connect integration.',
      clearDataLabel: 'Clear All Data',
    },
  };
}

export function formatShortDate(iso: string, language?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString(resolveLocale(language), {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatShortTime(iso: string, language?: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString(resolveLocale(language), {
    hour: '2-digit',
    minute: '2-digit',
  });
}
