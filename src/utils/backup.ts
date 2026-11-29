import { STORAGE_KEYS } from '../constants/storage';
import {
  BackupPayload,
  BackupPreferences,
  ExerciseDefinition,
  LegacyWorkoutSession,
  WorkoutPlan,
  WorkoutSession,
} from '../types';
import { mergeExerciseLibraryWithSeeds } from './exerciseUtils';
import {
  isRecord,
  sanitizeExerciseLibrary,
  sanitizePlans,
  sanitizeSession,
  sanitizeSessions,
} from './sanitize';
import { legacySessionToV2 } from './sessionUtils';

/*
 * Pure backup format helpers (no store access, so they are unit-testable).
 * Store-bound wrappers live in autoBackup.ts.
 */

export const BACKUP_SCHEMA_VERSION = 2;

export interface BackupSource {
  activeSession: WorkoutSession | null;
  completedSessions: WorkoutSession[];
  plans: WorkoutPlan[];
  exerciseLibrary: ExerciseDefinition[];
  preferences?: BackupPreferences;
  backupEnabled?: boolean;
}

export const buildBackupPayload = (
  source: BackupSource,
  exportedAt = new Date().toISOString(),
): BackupPayload => ({
  // schemaVersion stays 2 so older app versions can still read the sessions.
  schemaVersion: BACKUP_SCHEMA_VERSION,
  exportedAt,
  activeSession: source.activeSession,
  completedSessions: source.completedSessions,
  plans: source.plans,
  exerciseLibrary: source.exerciseLibrary,
  preferences: source.preferences,
  backupSettings: source.backupEnabled === undefined ? undefined : { enabled: source.backupEnabled },
});

export type BackupFormat = 'full' | 'sessions-only' | 'legacy' | 'emergency' | 'csv';

export interface ParsedBackup {
  format: BackupFormat;
  exportedAt?: string;
  activeSession: WorkoutSession | null;
  completedSessions: WorkoutSession[];
  skippedSessions: number;
  /** undefined = the file did not contain plans (older export), not "no plans". */
  plans?: WorkoutPlan[];
  exerciseLibrary?: ExerciseDefinition[];
  preferences?: Partial<BackupPreferences>;
  backupEnabled?: boolean;
}

const sanitizePreferences = (value: unknown): Partial<BackupPreferences> | undefined => {
  if (!isRecord(value)) {
    return undefined;
  }

  const preferences: Partial<BackupPreferences> = {};
  if (typeof value.restTimerSeconds === 'number' && Number.isFinite(value.restTimerSeconds)) {
    preferences.restTimerSeconds = value.restTimerSeconds;
  }
  if (typeof value.weightIncrementKg === 'number' && Number.isFinite(value.weightIncrementKg)) {
    preferences.weightIncrementKg = value.weightIncrementKg;
  }
  if (typeof value.restTimerSoundEnabled === 'boolean') {
    preferences.restTimerSoundEnabled = value.restTimerSoundEnabled;
  }
  if (typeof value.restTimerVibrationEnabled === 'boolean') {
    preferences.restTimerVibrationEnabled = value.restTimerVibrationEnabled;
  }
  if (typeof value.restTimerNotificationsEnabled === 'boolean') {
    preferences.restTimerNotificationsEnabled = value.restTimerNotificationsEnabled;
  }

  return Object.keys(preferences).length > 0 ? preferences : undefined;
};

const convertLegacySession = (value: unknown): WorkoutSession | null => {
  if (isRecord(value) && Array.isArray(value.entries)) {
    return sanitizeSession(value);
  }

  try {
    return sanitizeSession(legacySessionToV2(value as LegacyWorkoutSession));
  } catch {
    return null;
  }
};

const splitCompleted = (sessions: WorkoutSession[], alreadySkipped: number) => {
  const completedSessions = sessions.filter((session) => session.status === 'completed');
  return {
    completedSessions,
    skippedSessions: alreadySkipped + (sessions.length - completedSessions.length),
  };
};

const parseLegacyList = (list: unknown[]): ParsedBackup => {
  const converted = list
    .map(convertLegacySession)
    .filter((session): session is WorkoutSession => session !== null);

  return {
    format: 'legacy',
    activeSession: null,
    ...splitCompleted(converted, list.length - converted.length),
  };
};

const parseStateLike = (value: Record<string, unknown>, format: BackupFormat): ParsedBackup => {
  const { sessions, skipped } = sanitizeSessions(value.completedSessions);
  const activeSession = sanitizeSession(value.activeSession);

  return {
    format,
    exportedAt: typeof value.exportedAt === 'string' ? value.exportedAt : undefined,
    activeSession: activeSession?.status === 'active' ? activeSession : null,
    ...splitCompleted(sessions, skipped),
    plans: Array.isArray(value.plans) ? sanitizePlans(value.plans) : undefined,
    exerciseLibrary: Array.isArray(value.exerciseLibrary) ? sanitizeExerciseLibrary(value.exerciseLibrary) : undefined,
    preferences: sanitizePreferences(value.preferences),
    backupEnabled: isRecord(value.backupSettings) ? value.backupSettings.enabled === true : undefined,
  };
};

const parseJsonSafely = (raw: unknown): unknown => {
  if (typeof raw !== 'string') {
    return undefined;
  }
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
};

const parseEmergencyDump = (rawStorage: Record<string, unknown>): ParsedBackup | null => {
  const storeEnvelope = parseJsonSafely(rawStorage[STORAGE_KEYS.workoutStore]);
  const state = isRecord(storeEnvelope) && isRecord(storeEnvelope.state) ? storeEnvelope.state : null;
  if (!state) {
    // The store itself is unreadable: fall back to the auto-backup copy in the dump.
    const autoBackup = parseJsonSafely(rawStorage[STORAGE_KEYS.autoBackup]);
    return isRecord(autoBackup) ? parseBackup(autoBackup) : null;
  }

  const preferencesEnvelope = parseJsonSafely(rawStorage[STORAGE_KEYS.userPreferences]);
  const parsed = Array.isArray(state.completedSessions)
    ? parseStateLike(state, 'emergency')
    : { ...parseLegacyList(Array.isArray(state.sessions) ? state.sessions : []), format: 'emergency' as const };

  return {
    ...parsed,
    preferences: isRecord(preferencesEnvelope) ? sanitizePreferences(preferencesEnvelope.state) : undefined,
  };
};

/**
 * Understands every format the app has ever written: the current full backup,
 * the older sessions-only v2 export, legacy JSON, and the emergency dump from
 * the error screen. Returns null when the value is not a backup at all.
 */
export const parseBackup = (parsed: unknown): ParsedBackup | null => {
  if (Array.isArray(parsed)) {
    return parseLegacyList(parsed);
  }

  if (!isRecord(parsed)) {
    return null;
  }

  if (isRecord(parsed.rawStorage)) {
    return parseEmergencyDump(parsed.rawStorage);
  }

  if (Array.isArray(parsed.completedSessions)) {
    const isFull = Array.isArray(parsed.plans) || Array.isArray(parsed.exerciseLibrary);
    return parseStateLike(parsed, isFull ? 'full' : 'sessions-only');
  }

  if (Array.isArray(parsed.sessions)) {
    return parseLegacyList(parsed.sessions);
  }

  return null;
};

const sessionTime = (session: WorkoutSession) =>
  new Date(session.completedAt ?? session.startedAt).getTime();

export const sortSessionsNewestFirst = (sessions: WorkoutSession[]) =>
  [...sessions].sort((left, right) => sessionTime(right) - sessionTime(left));

const timestampKey = (value: string | undefined) => {
  const time = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? time : null;
};

/**
 * Adds incoming sessions; an existing session always wins. A session counts as
 * already present when its id matches, or when it starts at exactly the moment
 * a local session started or finished. CSV files carry no ids, and older CSV
 * exports were dated by the finish time.
 */
export const mergeSessionsLocalFirst = (local: WorkoutSession[], incoming: WorkoutSession[]) => {
  const seenIds = new Set(local.map((session) => session.id));
  const seenTimes = new Set<number>();
  local.forEach((session) => {
    [session.startedAt, session.completedAt].forEach((value) => {
      const key = timestampKey(value);
      if (key !== null) {
        seenTimes.add(key);
      }
    });
  });
  const added: WorkoutSession[] = [];

  incoming.forEach((session) => {
    const startKey = timestampKey(session.startedAt);
    if (seenIds.has(session.id) || (startKey !== null && seenTimes.has(startKey))) {
      return;
    }
    seenIds.add(session.id);
    if (startKey !== null) {
      seenTimes.add(startKey);
    }
    added.push(session);
  });

  return {
    sessions: sortSessionsNewestFirst([...local, ...added]),
    added: added.length,
    duplicates: incoming.length - added.length,
  };
};

export interface MergeableState {
  completedSessions: WorkoutSession[];
  plans: WorkoutPlan[];
  exerciseLibrary: ExerciseDefinition[];
}

export interface ImportSummary {
  sessionsAdded: number;
  sessionsDuplicate: number;
  sessionsSkipped: number;
  plansAdded: number;
  exercisesAdded: number;
}

/** Import from a file: only adds what is missing, never overwrites local data. */
export const mergeBackupIntoState = (
  local: MergeableState,
  incoming: ParsedBackup,
): { state: MergeableState; summary: ImportSummary } => {
  const localExerciseIds = new Set(local.exerciseLibrary.map((exercise) => exercise.id));
  const newExercises = (incoming.exerciseLibrary ?? []).filter(
    (exercise) => exercise.source === 'custom' && !localExerciseIds.has(exercise.id),
  );
  const exerciseLibrary = newExercises.length > 0
    ? mergeExerciseLibraryWithSeeds([...local.exerciseLibrary, ...newExercises])
    : local.exerciseLibrary;

  const availableExerciseIds = new Set(exerciseLibrary.map((exercise) => exercise.id));
  const localPlanIds = new Set(local.plans.map((plan) => plan.id));
  const newPlans = (incoming.plans ?? [])
    .filter((plan) => plan.source === 'custom' && !localPlanIds.has(plan.id))
    .map((plan) => ({
      ...plan,
      exerciseIds: Array.from(new Set(plan.exerciseIds.filter((id) => availableExerciseIds.has(id)))),
    }))
    .filter((plan) => plan.exerciseIds.length > 0);

  const merged = mergeSessionsLocalFirst(local.completedSessions, incoming.completedSessions);

  return {
    state: {
      completedSessions: merged.sessions,
      plans: [...local.plans, ...newPlans],
      exerciseLibrary,
    },
    summary: {
      sessionsAdded: merged.added,
      sessionsDuplicate: merged.duplicates,
      sessionsSkipped: incoming.skippedSessions,
      plansAdded: newPlans.length,
      exercisesAdded: newExercises.length,
    },
  };
};

/**
 * Raw copy of everything the app keeps in storage, for the error screen.
 * Values stay as raw strings so even unparsable data is preserved.
 */
export const createEmergencyDump = (storage: Pick<Storage, 'getItem'>) => {
  const rawStorage: Record<string, string | null> = {};
  Object.values(STORAGE_KEYS).forEach((key) => {
    try {
      rawStorage[key] = storage.getItem(key);
    } catch {
      rawStorage[key] = null;
    }
  });

  return {
    kind: 'silka-emergency-dump',
    exportedAt: new Date().toISOString(),
    rawStorage,
  };
};
