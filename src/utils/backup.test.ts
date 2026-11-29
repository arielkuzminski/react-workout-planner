import { describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '../constants/storage';
import { ExerciseDefinition, WorkoutPlan, WorkoutSession } from '../types';
import {
  buildBackupPayload,
  createEmergencyDump,
  mergeBackupIntoState,
  mergeSessionsLocalFirst,
  parseBackup,
} from './backup';
import { mergeExerciseLibraryWithSeeds } from './exerciseUtils';
import { mergePlansWithSeeds } from './templateUtils';

const session = (id: string, completedAt: string, weight = 40): WorkoutSession => ({
  id,
  startedAt: completedAt,
  completedAt,
  status: 'completed',
  notes: '',
  entries: [
    {
      id: `${id}_entry`,
      exerciseId: 'ex_custom',
      exerciseName: 'Moje wiosłowanie',
      exerciseNameSnapshot: 'Moje wiosłowanie',
      exerciseType: 'weight',
      targetSets: 1,
      repRange: { min: 8, max: 12 },
      unit: 'kg',
      notes: '',
      sets: [{ id: `${id}_set`, setNumber: 1, weight, reps: 10, completed: true }],
    },
  ],
});

const customExercise: ExerciseDefinition = {
  id: 'ex_custom',
  name: 'Moje wiosłowanie',
  type: 'weight',
  movementGroup: 'pull',
  targetSets: 3,
  repRange: { min: 8, max: 12 },
  defaultWeight: 30,
  unit: 'kg',
  source: 'custom',
  isHidden: false,
};

const customPlan: WorkoutPlan = {
  id: 'plan_custom',
  name: 'Mój plan',
  description: 'opis',
  exerciseIds: ['ex_custom', 'A1'],
  source: 'custom',
  isActive: true,
};

const emptyLocalState = () => ({
  completedSessions: [] as WorkoutSession[],
  plans: mergePlansWithSeeds(undefined),
  exerciseLibrary: mergeExerciseLibraryWithSeeds(undefined),
});

describe('full backup round trip', () => {
  it('restores sessions, custom plans, custom exercises and preferences on a fresh device', () => {
    const payload = buildBackupPayload({
      activeSession: null,
      completedSessions: [session('s1', '2026-03-01T10:00:00.000Z')],
      plans: mergePlansWithSeeds([customPlan]),
      exerciseLibrary: mergeExerciseLibraryWithSeeds([customExercise]),
      preferences: {
        restTimerSeconds: 120,
        restTimerSoundEnabled: false,
        restTimerVibrationEnabled: true,
        restTimerNotificationsEnabled: true,
        weightIncrementKg: 1.25,
      },
    });

    const parsed = parseBackup(JSON.parse(JSON.stringify(payload)));
    expect(parsed?.format).toBe('full');

    const { state, summary } = mergeBackupIntoState(emptyLocalState(), parsed!);

    expect(state.completedSessions.map((item) => item.id)).toEqual(['s1']);
    expect(state.exerciseLibrary.some((exercise) => exercise.id === 'ex_custom')).toBe(true);
    expect(state.plans.find((plan) => plan.id === 'plan_custom')?.exerciseIds).toEqual(['ex_custom', 'A1']);
    expect(parsed?.preferences?.weightIncrementKg).toBe(1.25);
    expect(summary).toMatchObject({ sessionsAdded: 1, sessionsDuplicate: 0, plansAdded: 1, exercisesAdded: 1 });
  });
});

describe('parseBackup', () => {
  it('reads an old sessions-only export', () => {
    const parsed = parseBackup({
      schemaVersion: 2,
      exportedAt: '2026-01-01T00:00:00.000Z',
      activeSession: null,
      completedSessions: [session('s1', '2026-01-01T10:00:00.000Z')],
    });

    expect(parsed?.format).toBe('sessions-only');
    expect(parsed?.plans).toBeUndefined();
    expect(parsed?.completedSessions).toHaveLength(1);
  });

  it('reads legacy sessions and skips broken ones without throwing', () => {
    const parsed = parseBackup({
      sessions: [
        { id: 'legacy_1', date: '2025-05-01', workoutType: 'A', exercises: [{ exerciseId: 'A1', weight: 40, sets: [{ setNumber: 1, reps: 8 }] }] },
        { id: 'legacy_2', date: 'nie-data', exercises: [] },
        { id: 'legacy_3', date: '2025-05-02' },
      ],
    });

    expect(parsed?.format).toBe('legacy');
    expect(parsed?.completedSessions.map((item) => item.id)).toEqual(['legacy_1']);
    expect(parsed?.skippedSessions).toBe(2);
  });

  it('counts broken sessions in a v2 file as skipped', () => {
    const parsed = parseBackup({
      schemaVersion: 2,
      completedSessions: [session('s1', '2026-01-01T10:00:00.000Z'), { id: 's2', startedAt: '2026-01-02', entries: [{ sets: null }] }],
    });

    expect(parsed?.completedSessions).toHaveLength(1);
    expect(parsed?.skippedSessions).toBe(1);
  });

  it('rejects files that are not backups', () => {
    expect(parseBackup(null)).toBeNull();
    expect(parseBackup('tekst')).toBeNull();
    expect(parseBackup({ foo: 'bar' })).toBeNull();
  });

  it('reads an emergency dump of raw storage', () => {
    const storage = new Map<string, string>([
      [
        STORAGE_KEYS.workoutStore,
        JSON.stringify({
          state: {
            activeSession: null,
            completedSessions: [session('s1', '2026-01-01T10:00:00.000Z')],
            plans: [customPlan],
            exerciseLibrary: [customExercise],
          },
          version: 5,
        }),
      ],
      [STORAGE_KEYS.autoBackup, '{ to nie jest json'],
    ]);

    const dump = createEmergencyDump({ getItem: (key) => storage.get(key) ?? null });
    const parsed = parseBackup(JSON.parse(JSON.stringify(dump)));

    expect(parsed?.format).toBe('emergency');
    expect(parsed?.completedSessions.map((item) => item.id)).toEqual(['s1']);
    expect(parsed?.plans?.map((plan) => plan.id)).toEqual(['plan_custom']);
  });
});

describe('mergeSessionsLocalFirst', () => {
  it('keeps the local version when ids collide and sorts newest first', () => {
    const localEdited = session('s1', '2026-01-01T10:00:00.000Z', 100);
    const importedStale = session('s1', '2026-01-01T10:00:00.000Z', 40);
    const importedNew = session('s2', '2026-02-01T10:00:00.000Z');

    const { sessions, added, duplicates } = mergeSessionsLocalFirst([localEdited], [importedStale, importedNew]);

    expect(sessions.map((item) => item.id)).toEqual(['s2', 's1']);
    expect(sessions.find((item) => item.id === 's1')?.entries[0].sets[0].weight).toBe(100);
    expect(added).toBe(1);
    expect(duplicates).toBe(1);
  });
});

describe('mergeBackupIntoState', () => {
  it('does not overwrite local plans or exercises with imported ones', () => {
    const local = {
      ...emptyLocalState(),
      plans: mergePlansWithSeeds([{ ...customPlan, name: 'Lokalna nazwa' }]),
      exerciseLibrary: mergeExerciseLibraryWithSeeds([{ ...customExercise, name: 'Lokalna nazwa' }]),
    };

    const parsed = parseBackup(
      buildBackupPayload({
        activeSession: null,
        completedSessions: [],
        plans: mergePlansWithSeeds([customPlan]),
        exerciseLibrary: mergeExerciseLibraryWithSeeds([customExercise]),
      }),
    );

    const { state, summary } = mergeBackupIntoState(local, parsed!);

    expect(state.plans.find((plan) => plan.id === 'plan_custom')?.name).toBe('Lokalna nazwa');
    expect(state.exerciseLibrary.find((exercise) => exercise.id === 'ex_custom')?.name).toBe('Lokalna nazwa');
    expect(summary).toMatchObject({ plansAdded: 0, exercisesAdded: 0 });
  });

  it('drops imported plan exercises that do not exist in the library', () => {
    const parsed = parseBackup(
      buildBackupPayload({
        activeSession: null,
        completedSessions: [],
        plans: mergePlansWithSeeds([{ ...customPlan, exerciseIds: ['missing', 'A1'] }]),
        exerciseLibrary: mergeExerciseLibraryWithSeeds(undefined),
      }),
    );

    const { state } = mergeBackupIntoState(emptyLocalState(), parsed!);
    expect(state.plans.find((plan) => plan.id === 'plan_custom')?.exerciseIds).toEqual(['A1']);
  });
});
