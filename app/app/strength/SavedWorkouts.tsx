'use client';

import type { CSSProperties } from 'react';
import { RememberRecord, SavedRecordLink, StartRecordButton } from '../SavedRecord';

/** Controls for strength workouts kept without a running plan. See app/app/SavedRecord.tsx. */
const RECORD_KEY = 'strength-record';
const BASE_PATH = '/app/strength';

/** Remembers the record on this device when its page opens. */
export function RememberWorkouts({ id }: { id: string }) {
  return <RememberRecord storageKey={RECORD_KEY} id={id} />;
}

/** A link to the workouts this device remembers. Shows nothing when there are none. */
export function SavedWorkoutsLink({ style }: { style?: CSSProperties }) {
  return <SavedRecordLink storageKey={RECORD_KEY} basePath={BASE_PATH} label="Open my saved workouts" style={style} />;
}

/** Makes a new record and opens the workout builder in it. */
export function StartWorkoutsButton({ label = 'Start building' }: { label?: string }) {
  return (
    <StartRecordButton
      storageKey={RECORD_KEY}
      apiUrl="/api/strength"
      basePath={BASE_PATH}
      suffix="/edit"
      label={label}
      failure="Could not start a workout page. Try again."
    />
  );
}
