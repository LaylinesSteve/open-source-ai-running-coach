import type { LoadSnapshot } from '@/lib/load-types';
import type { RecoveryLevel } from '@/lib/recovery-types';

/** The limits for the one-word state of form. Heuristics for the page, not a medical measure. */
export const FORM_LIMITS = { fresh: 5, loaded: -10, veryLoaded: -25 } as const;

export type FormState = 'fresh' | 'balanced' | 'loaded' | 'very loaded';

export function formState(form: number): FormState {
  if (form > FORM_LIMITS.fresh) return 'fresh';
  if (form < FORM_LIMITS.veryLoaded) return 'very loaded';
  if (form < FORM_LIMITS.loaded) return 'loaded';
  return 'balanced';
}

/** The color level of a form value: the same scale as the recovery chips. */
export function formLevel(form: number): RecoveryLevel {
  if (!Number.isFinite(form)) return 'unknown';
  if (form < FORM_LIMITS.veryLoaded) return 'red';
  if (form < FORM_LIMITS.loaded) return 'amber';
  return 'green';
}

/** True when the model has numbers that mean something: a snapshot, and enough history. */
export function loadReady(training: LoadSnapshot | null | undefined): boolean {
  return !!training && training.verdict !== 'warmup' && Number.isFinite(training.form);
}
