import {
  ExerciseDefinition,
  ExerciseType,
  MovementGroup,
  SessionEntry,
  SessionSet,
  SessionStatus,
  WorkoutPlan,
  WorkoutSession,
} from '../types';
import { mergeExerciseLibraryWithSeeds } from './exerciseUtils';
import { createId } from './sessionUtils';
import { mergePlansWithSeeds } from './templateUtils';

/*
 * Everything that enters the store from outside (imported files, the auto-backup
 * snapshot, and the persisted state itself) goes through these functions. They
 * never throw: invalid fragments are dropped or replaced with safe defaults, so
 * a bad file cannot leave data behind that crashes the app on every start.
 */

const MAX_WEIGHT = 9999;
const MAX_REPS = 9999;
const MAX_DURATION_SEC = 99999;

const SESSION_STATUSES: SessionStatus[] = ['active', 'completed', 'abandoned'];
const MOVEMENT_GROUPS: MovementGroup[] = ['legs', 'push', 'pull'];

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isNonEmptyString = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0;

const isValidDateString = (value: unknown): value is string =>
  typeof value === 'string' && Number.isFinite(Date.parse(value));

const toBoundedNumber = (value: unknown, max: number): number | undefined => {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && value.trim() !== ''
        ? Number(value.replace(',', '.'))
        : Number.NaN;

  if (!Number.isFinite(parsed) || parsed < 0 || parsed > max) {
    return undefined;
  }

  return parsed;
};

const toPositiveInt = (value: unknown, fallback: number) => {
  const parsed = toBoundedNumber(value, 1000);
  return parsed !== undefined && parsed >= 1 ? Math.floor(parsed) : fallback;
};

const sanitizeRepRange = (value: unknown) => {
  if (!isRecord(value)) {
    return { min: 0, max: 0 };
  }

  const min = toBoundedNumber(value.min, MAX_DURATION_SEC) ?? 0;
  const max = toBoundedNumber(value.max, MAX_DURATION_SEC) ?? min;
  return { min, max: Math.max(min, max) };
};

const sanitizeSet = (value: unknown, index: number, exerciseType: ExerciseType): SessionSet | null => {
  if (!isRecord(value)) {
    return null;
  }

  const weight = toBoundedNumber(value.weight, MAX_WEIGHT);
  const reps = toBoundedNumber(value.reps, MAX_REPS);
  const durationSec = toBoundedNumber(value.durationSec, MAX_DURATION_SEC);
  const recorded = exerciseType === 'time' ? (durationSec ?? 0) > 0 : (reps ?? 0) > 0;

  return {
    id: isNonEmptyString(value.id) ? value.id : createId('set'),
    setNumber: index + 1,
    weight,
    reps: reps === undefined ? undefined : Math.round(reps),
    durationSec: durationSec === undefined ? undefined : Math.round(durationSec),
    completed: typeof value.completed === 'boolean' ? value.completed : recorded,
    completedAt: isValidDateString(value.completedAt) ? value.completedAt : undefined,
  };
};

const sanitizeEntry = (value: unknown): SessionEntry | null => {
  if (!isRecord(value) || !isNonEmptyString(value.exerciseId) || !Array.isArray(value.sets)) {
    return null;
  }

  const exerciseType: ExerciseType =
    value.exerciseType === 'time' || value.exerciseType === 'weight'
      ? value.exerciseType
      : value.unit === 'sec'
        ? 'time'
        : 'weight';

  const sets = value.sets
    .map((set, index) => sanitizeSet(set, index, exerciseType))
    .filter((set): set is SessionSet => set !== null)
    .map((set, index) => ({ ...set, setNumber: index + 1 }));

  if (sets.length === 0) {
    return null;
  }

  const exerciseName = isNonEmptyString(value.exerciseName)
    ? value.exerciseName
    : isNonEmptyString(value.exerciseNameSnapshot)
      ? value.exerciseNameSnapshot
      : value.exerciseId;

  return {
    id: isNonEmptyString(value.id) ? value.id : createId('entry'),
    exerciseId: value.exerciseId,
    exerciseName,
    exerciseNameSnapshot: isNonEmptyString(value.exerciseNameSnapshot) ? value.exerciseNameSnapshot : exerciseName,
    exerciseType,
    targetSets: toPositiveInt(value.targetSets, sets.length),
    repRange: sanitizeRepRange(value.repRange),
    unit: exerciseType === 'time' ? 'sec' : 'kg',
    sets,
    notes: typeof value.notes === 'string' ? value.notes : '',
  };
};

export const sanitizeSession = (value: unknown): WorkoutSession | null => {
  if (
    !isRecord(value) ||
    !isNonEmptyString(value.id) ||
    !isValidDateString(value.startedAt) ||
    !Array.isArray(value.entries)
  ) {
    return null;
  }

  const completedAt = isValidDateString(value.completedAt) ? value.completedAt : undefined;
  const status: SessionStatus = SESSION_STATUSES.includes(value.status as SessionStatus)
    ? (value.status as SessionStatus)
    : completedAt
      ? 'completed'
      : 'active';

  const entries = value.entries
    .map(sanitizeEntry)
    .filter((entry): entry is SessionEntry => entry !== null);

  if (status === 'completed' && entries.length === 0) {
    return null;
  }

  return {
    id: value.id,
    startedAt: value.startedAt,
    completedAt,
    endedAt: isValidDateString(value.endedAt) ? value.endedAt : undefined,
    status,
    // Early v2 data called this field templateId.
    planId: isNonEmptyString(value.planId)
      ? value.planId
      : isNonEmptyString(value.templateId)
        ? value.templateId
        : undefined,
    planName: isNonEmptyString(value.planName) ? value.planName : undefined,
    notes: typeof value.notes === 'string' ? value.notes : '',
    entries,
  };
};

export const sanitizeSessions = (value: unknown): { sessions: WorkoutSession[]; skipped: number } => {
  if (!Array.isArray(value)) {
    return { sessions: [], skipped: 0 };
  }

  const sessions = value
    .map(sanitizeSession)
    .filter((session): session is WorkoutSession => session !== null);

  return { sessions, skipped: value.length - sessions.length };
};

const sanitizePlan = (value: unknown): WorkoutPlan | null => {
  if (!isRecord(value) || !isNonEmptyString(value.id) || !isNonEmptyString(value.name) || !Array.isArray(value.exerciseIds)) {
    return null;
  }

  return {
    id: value.id,
    name: value.name,
    description: typeof value.description === 'string' ? value.description : '',
    exerciseIds: value.exerciseIds.filter(isNonEmptyString),
    source: value.source === 'system' ? 'system' : 'custom',
    isActive: typeof value.isActive === 'boolean' ? value.isActive : true,
    createdAt: isValidDateString(value.createdAt) ? value.createdAt : undefined,
  };
};

export const sanitizePlans = (value: unknown): WorkoutPlan[] =>
  Array.isArray(value)
    ? value.map(sanitizePlan).filter((plan): plan is WorkoutPlan => plan !== null)
    : [];

const sanitizeExercise = (value: unknown): ExerciseDefinition | null => {
  if (
    !isRecord(value) ||
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.name) ||
    (value.type !== 'weight' && value.type !== 'time') ||
    !MOVEMENT_GROUPS.includes(value.movementGroup as MovementGroup)
  ) {
    return null;
  }

  const type: ExerciseType = value.type;

  return {
    id: value.id,
    name: value.name,
    type,
    movementGroup: value.movementGroup as MovementGroup,
    targetSets: toPositiveInt(value.targetSets, 3),
    repRange: sanitizeRepRange(value.repRange),
    defaultWeight: type === 'time' ? 0 : toBoundedNumber(value.defaultWeight, MAX_WEIGHT) ?? 0,
    unit: type === 'time' ? 'sec' : 'kg',
    source: value.source === 'system' ? 'system' : 'custom',
    isHidden: value.isHidden === true,
  };
};

export const sanitizeExerciseLibrary = (value: unknown): ExerciseDefinition[] =>
  Array.isArray(value)
    ? value.map(sanitizeExercise).filter((exercise): exercise is ExerciseDefinition => exercise !== null)
    : [];

export interface PersistedWorkoutState {
  activeSession: WorkoutSession | null;
  completedSessions: WorkoutSession[];
  exerciseLibrary: ExerciseDefinition[];
  plans: WorkoutPlan[];
}

/**
 * Used as the persist `merge` step: the stored state is repaired before it
 * reaches the UI. Valid data passes through unchanged (same ids and values).
 */
export const sanitizePersistedWorkoutState = (value: unknown): Partial<PersistedWorkoutState> => {
  if (!isRecord(value)) {
    return {};
  }

  const activeSession = sanitizeSession(value.activeSession);
  const { sessions, skipped } = sanitizeSessions(value.completedSessions);

  if (skipped > 0) {
    console.warn(`[Siłka] Pominięto ${skipped} uszkodzonych sesji podczas wczytywania danych.`);
  }

  return {
    activeSession: activeSession?.status === 'active' ? activeSession : null,
    completedSessions: sessions.filter((session) => session.status === 'completed'),
    exerciseLibrary: mergeExerciseLibraryWithSeeds(sanitizeExerciseLibrary(value.exerciseLibrary)),
    plans: mergePlansWithSeeds(sanitizePlans(value.plans)),
  };
};
