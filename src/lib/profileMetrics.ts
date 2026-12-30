import type { GenderOption, UnitPreference } from '../types/fitness';

export const GENDER_OPTIONS: { value: GenderOption; label: string }[] = [
  { value: 'female', label: 'Female' },
  { value: 'male', label: 'Male' },
  { value: 'non_binary', label: 'Non-binary' },
  { value: 'prefer_not_to_say', label: 'Prefer not to say' },
];

export const VALID_GENDERS = new Set<string>(GENDER_OPTIONS.map((o) => o.value));

export function kgToLb(kg: number): number {
  return Math.round(kg * 2.20462262 * 10) / 10;
}

export function lbToKg(lb: number): number {
  return Math.round((lb / 2.20462262) * 10) / 10;
}

export function cmToFtIn(cm: number): { ft: number; inches: number } {
  const totalInches = cm / 2.54;
  let ft = Math.floor(totalInches / 12);
  let inches = Math.round((totalInches - ft * 12) * 10) / 10;
  if (inches >= 12) {
    ft += 1;
    inches = 0;
  }
  return { ft, inches };
}

export function ftInToCm(ft: number, inches: number): number {
  return Math.round((ft * 12 + inches) * 2.54 * 10) / 10;
}

export function validateAgeString(raw: string): { value: number | null; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { value: null, error: 'Enter your age (13–100).' };
  if (!/^\d+$/.test(trimmed)) {
    return { value: null, error: 'Enter age as a whole number.' };
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 13 || parsed > 100) {
    return { value: null, error: 'Age must be between 13 and 100.' };
  }
  return { value: parsed, error: null };
}

export function validateWeightString(
  raw: string,
  units: UnitPreference,
): { kg: number | null; empty: boolean; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { kg: null, empty: true, error: null };
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return { kg: null, empty: false, error: 'Enter a valid number.' };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return { kg: null, empty: false, error: 'Enter a valid number.' };
  }
  if (units === 'imperial') {
    if (parsed < 44 || parsed > 770) {
      return { kg: null, empty: false, error: 'Weight must be between 44 and 770 lb.' };
    }
    const kg = lbToKg(parsed);
    return { kg: Math.min(350, Math.max(20, kg)), empty: false, error: null };
  }
  if (parsed < 20 || parsed > 350) {
    return { kg: null, empty: false, error: 'Weight must be between 20 and 350 kg.' };
  }
  return { kg: Math.round(parsed * 10) / 10, empty: false, error: null };
}

export function validateHeightCmString(
  raw: string,
): { cm: number | null; empty: boolean; error: string | null } {
  const trimmed = raw.trim();
  if (!trimmed) return { cm: null, empty: true, error: null };
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    return { cm: null, empty: false, error: 'Enter a valid number in cm.' };
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed < 80 || parsed > 260) {
    return { cm: null, empty: false, error: 'Height must be between 80 and 260 cm.' };
  }
  return { cm: Math.round(parsed * 10) / 10, empty: false, error: null };
}

export function validateHeightImperialStrings(
  ftRaw: string,
  inRaw: string,
): { cm: number | null; empty: boolean; error: string | null } {
  const ftTrim = ftRaw.trim();
  const inTrim = inRaw.trim();
  if (!ftTrim && !inTrim) return { cm: null, empty: true, error: null };
  if (!ftTrim) {
    return { cm: null, empty: false, error: 'Enter feet alongside inches.' };
  }
  if (!/^\d+$/.test(ftTrim)) {
    return { cm: null, empty: false, error: 'Enter feet as a whole number.' };
  }
  const ft = Number(ftTrim);
  if (ft < 2 || ft > 8) {
    return { cm: null, empty: false, error: 'Feet must be between 2 and 8.' };
  }
  let inches = 0;
  if (inTrim) {
    if (!/^\d+(\.\d{1,2})?$/.test(inTrim)) {
      return { cm: null, empty: false, error: 'Enter a valid inches value.' };
    }
    inches = Number(inTrim);
    if (!Number.isFinite(inches) || inches < 0 || inches >= 12) {
      return { cm: null, empty: false, error: 'Inches must be between 0 and 11.9.' };
    }
  }
  const cm = ftInToCm(ft, inches);
  if (cm < 80 || cm > 260) {
    return { cm: null, empty: false, error: 'Height must be between 2 ft 8 in and 8 ft 6 in.' };
  }
  return { cm, empty: false, error: null };
}

export interface BmiEstimate {
  value: number;
  category: string;
}

/**
 * Calculates BMI strictly as an informational reference estimate (not a medical diagnosis).
 */
export function calculateBmi(weightKg?: number, heightCm?: number): BmiEstimate | null {
  if (
    typeof weightKg !== 'number' ||
    typeof heightCm !== 'number' ||
    !Number.isFinite(weightKg) ||
    !Number.isFinite(heightCm) ||
    weightKg < 20 ||
    weightKg > 350 ||
    heightCm < 80 ||
    heightCm > 260
  ) {
    return null;
  }
  const heightM = heightCm / 100;
  const raw = weightKg / (heightM * heightM);
  if (!Number.isFinite(raw) || raw <= 0) return null;
  const value = Math.round(raw * 10) / 10;

  let category = 'Normal range';
  if (value < 18.5) category = 'Below 18.5';
  else if (value < 25) category = 'Normal range';
  else if (value < 30) category = 'Above 25';
  else category = '30 or above';

  return { value, category };
}
