import { describe, expect, it } from 'vitest';
import {
  sanitizeExerciseLibrary,
  sanitizePersistedWorkoutState,
  sanitizePlans,
  sanitizeSession,
  sanitizeSessions,
} from './sanitize';

const validSession = {
  id: 'session_1',
  startedAt: '2026-03-01T10:00:00.000Z',
  completedAt: '2026-03-01T11:00:00.000Z',
  status: 'completed',
  planId: 'A',
  planName: 'Trening A',
  notes: '',
  entries: [
    {
      id: 'entry_1',
      exerciseId: 'A1',
      exerciseName: 'Chest Press',
      exerciseNameSnapshot: 'Chest Press',
      exerciseType: 'weight',
      targetSets: 2,
      repRange: { min: 6, max: 10 },
      unit: 'kg',
      notes: '',
      sets: [
        { id: 'set_1', setNumber: 1, weight: 40, reps: 8, completed: true, completedAt: '2026-03-01T10:12:00.000Z' },
        { id: 'set_2', setNumber: 2, weight: 40, reps: 7, completed: true },
      ],
    },
  ],
};

describe('sanitizeSession', () => {
  it('keeps a valid session unchanged', () => {
    expect(sanitizeSession(validSession)).toEqual(validSession);
  });

  it('rejects values that are not sessions', () => {
    expect(sanitizeSession(null)).toBeNull();
    expect(sanitizeSession('tekst')).toBeNull();
    expect(sanitizeSession({ ...validSession, id: 42 })).toBeNull();
    expect(sanitizeSession({ ...validSession, startedAt: 'nie-data' })).toBeNull();
    expect(sanitizeSession({ ...validSession, entries: 'brak' })).toBeNull();
  });

  it('drops entries without a sets array instead of crashing later', () => {
    const result = sanitizeSession({
      ...validSession,
      entries: [{ ...validSession.entries[0], sets: undefined }, validSession.entries[0]],
    });

    expect(result?.entries).toHaveLength(1);
  });

  it('skips completed sessions with no usable entries', () => {
    expect(sanitizeSession({ ...validSession, entries: [{ exerciseId: 'A1' }] })).toBeNull();
  });

  it('keeps an active session with no entries (fresh draft)', () => {
    const draft = { ...validSession, status: 'active', completedAt: undefined, entries: [] };
    expect(sanitizeSession(draft)?.entries).toEqual([]);
  });

  it('coerces numeric strings and discards garbage numbers', () => {
    const result = sanitizeSession({
      ...validSession,
      entries: [
        {
          ...validSession.entries[0],
          sets: [
            { id: 's1', setNumber: 1, weight: '42.5', reps: '8', completed: true },
            { id: 's2', setNumber: 2, weight: 'ciężko', reps: Number.NaN, completed: false },
            { id: 's3', setNumber: 3, weight: -5, reps: 1e9, completed: true },
          ],
        },
      ],
    });

    const sets = result?.entries[0].sets ?? [];
    expect(sets[0]).toMatchObject({ weight: 42.5, reps: 8 });
    expect(sets[1].weight).toBeUndefined();
    expect(sets[1].reps).toBeUndefined();
    expect(sets[2].weight).toBeUndefined();
    expect(sets[2].reps).toBeUndefined();
  });

  it('fills in missing optional fields and renumbers sets', () => {
    const result = sanitizeSession({
      id: 'session_2',
      startedAt: '2026-03-02T10:00:00.000Z',
      status: 'completed',
      entries: [
        {
          exerciseId: 'C6',
          exerciseName: 'Plank',
          exerciseType: 'time',
          sets: [{ durationSec: 45 }, { durationSec: 50 }],
        },
      ],
    });

    const entry = result?.entries[0];
    expect(result?.notes).toBe('');
    expect(entry?.unit).toBe('sec');
    expect(entry?.exerciseNameSnapshot).toBe('Plank');
    expect(entry?.id).toMatch(/^entry_/);
    expect(entry?.sets.map((set) => set.setNumber)).toEqual([1, 2]);
    expect(entry?.sets.every((set) => set.completed)).toBe(true);
  });
});

describe('sanitizeSessions', () => {
  it('counts skipped items', () => {
    const { sessions, skipped } = sanitizeSessions([validSession, { foo: 'bar' }, null]);
    expect(sessions).toHaveLength(1);
    expect(skipped).toBe(2);
  });

  it('returns nothing for non-arrays', () => {
    expect(sanitizeSessions(undefined)).toEqual({ sessions: [], skipped: 0 });
  });
});

describe('plans and exercises', () => {
  it('keeps valid plans and drops broken ones', () => {
    const plans = sanitizePlans([
      { id: 'plan_1', name: 'Mój', exerciseIds: ['A1', 5, 'A2'], source: 'custom', isActive: true },
      { id: 'plan_2', name: 7, exerciseIds: [] },
      'zły',
    ]);

    expect(plans).toEqual([
      { id: 'plan_1', name: 'Mój', description: '', exerciseIds: ['A1', 'A2'], source: 'custom', isActive: true },
    ]);
  });

  it('keeps valid custom exercises', () => {
    const exercises = sanitizeExerciseLibrary([
      {
        id: 'ex_1',
        name: 'Wiosłowanie',
        type: 'weight',
        movementGroup: 'pull',
        targetSets: 3,
        repRange: { min: 8, max: 12 },
        defaultWeight: 20,
        unit: 'kg',
        source: 'custom',
        isHidden: false,
      },
      { id: 'ex_2', name: 'Bez typu' },
    ]);

    expect(exercises.map((exercise) => exercise.id)).toEqual(['ex_1']);
  });
});

describe('sanitizePersistedWorkoutState', () => {
  it('repairs a corrupted persisted state instead of crashing the app', () => {
    const state = sanitizePersistedWorkoutState({
      activeSession: { id: 'x', startedAt: 'zła data', entries: [] },
      completedSessions: [validSession, { id: 'broken', startedAt: '2026-01-01', entries: [{ sets: 'nope' }] }],
      plans: 'zepsute',
      exerciseLibrary: null,
    });

    expect(state.activeSession).toBeNull();
    expect(state.completedSessions?.map((session) => session.id)).toEqual(['session_1']);
    expect(state.plans?.some((plan) => plan.id === 'A')).toBe(true);
    expect(state.exerciseLibrary?.some((exercise) => exercise.id === 'A1')).toBe(true);
  });

  it('returns an empty patch for non-objects', () => {
    expect(sanitizePersistedWorkoutState(undefined)).toEqual({});
  });
});
