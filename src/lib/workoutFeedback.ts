const SOUND_PREF_KEY = 'kinetic_workout_sound_v1';

let sharedAudioCtx: AudioContext | null = null;

function getAudioContextClass(): (typeof AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext || w.webkitAudioContext || null;
}

export function getWorkoutSoundEnabled(): boolean {
  try {
    const raw = localStorage.getItem(SOUND_PREF_KEY);
    if (raw === '0') return false;
    return true;
  } catch {
    return true;
  }
}

export function setWorkoutSoundEnabled(enabled: boolean): void {
  try {
    localStorage.setItem(SOUND_PREF_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore storage failures
  }
}

/**
 * Unlocks Web Audio on an explicit user gesture (Start Workout / toggle) so
 * rest-end chimes can play reliably on mobile browsers. Safe no-op if unsupported.
 */
export function unlockWorkoutAudio(): void {
  try {
    const Ctx = getAudioContextClass();
    if (!Ctx) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new Ctx();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {
        // Autoplay policy blocked resume — degrade silently
      });
    }
  } catch {
    // Ignore audio initialization failures
  }
}

function playTones(tones: { freq: number; start: number; dur: number; peak?: number }[]): void {
  try {
    const Ctx = getAudioContextClass();
    if (!Ctx) return;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new Ctx();
    }
    const ctx = sharedAudioCtx;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    for (const tone of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(tone.freq, now + tone.start);
      gain.gain.setValueAtTime(0.0001, now + tone.start);
      gain.gain.exponentialRampToValueAtTime(tone.peak ?? 0.11, now + tone.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + tone.start + tone.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + tone.start);
      osc.stop(now + tone.start + tone.dur + 0.02);
    }
  } catch {
    // Gracefully fall back to visual banner only
  }
}

/**
 * Plays a gentle two-tone chime and optional haptic pulse when a rest timer completes.
 * Never throws and degrades silently when permissions or APIs are unavailable.
 */
export function triggerRestCompleteFeedback(soundEnabled: boolean): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([120, 60, 160]);
    }
  } catch {
    // Vibration not permitted or unavailable
  }

  if (!soundEnabled) return;
  playTones([
    { freq: 587.33, start: 0, dur: 0.14 }, // D5
    { freq: 880, start: 0.16, dur: 0.22 }, // A5
  ]);
}

export function playTestChime(): void {
  unlockWorkoutAudio();
  playTones([
    { freq: 587.33, start: 0, dur: 0.14, peak: 0.12 },
    { freq: 880, start: 0.16, dur: 0.24, peak: 0.12 },
  ]);
}

export function playPrepTick(isGo: boolean, soundEnabled: boolean): void {
  if (!soundEnabled) return;
  if (isGo) {
    playTones([
      { freq: 659.25, start: 0, dur: 0.12, peak: 0.1 },
      { freq: 987.77, start: 0.13, dur: 0.22, peak: 0.12 },
    ]);
  } else {
    playTones([{ freq: 523.25, start: 0, dur: 0.09, peak: 0.08 }]);
  }
}

export interface VoiceCueOptions {
  enabled: boolean;
  engine: 'device' | 'natural';
  voiceURI?: string | null;
  lang?: string;
}

const NATURAL_VOICE_RE =
  /natural|neural|enhanced|premium|wavenet|online \(natural\)|samantha|aria|jenny|ava|andrew|emma|google us english|google uk english/i;

export function stopSpeech(): void {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore errors
  }
}

export function speakCoachingCue(text: string, opts: VoiceCueOptions): boolean {
  if (!opts.enabled || !text.trim()) return false;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;

  try {
    const synth = window.speechSynthesis;
    synth.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    const voices = synth.getVoices();
    const targetLang = opts.lang || 'en-US';
    utterance.lang = targetLang;
    utterance.rate = 0.98;
    utterance.pitch = 1.0;

    if (voices.length > 0) {
      let chosen: SpeechSynthesisVoice | undefined;
      if (opts.voiceURI) {
        chosen = voices.find((v) => v.voiceURI === opts.voiceURI);
      }
      if (!chosen && opts.engine === 'natural') {
        chosen = voices.find(
          (v) => v.lang.toLowerCase().startsWith(targetLang.slice(0, 2).toLowerCase()) && NATURAL_VOICE_RE.test(v.name),
        );
      }
      if (!chosen) {
        chosen =
          voices.find((v) => v.lang.toLowerCase() === targetLang.toLowerCase()) ||
          voices.find((v) => /^en\b/i.test(v.lang));
      }
      if (chosen) utterance.voice = chosen;
    }

    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}
