import { describe, expect, it } from 'vitest';
import { ExerciseDefinition, SessionEntry, WorkoutSession } from '../types';
import { calculateSessionStats } from './analyticsUtils';
import { calculateProgressionSuggestion } from './progressionLogic';
import { buildSessionShareText } from './sessionShareText';
import { getSessionDate, getSessionDurationMinutes, isStaleActiveSession } from './sessionTime';
import { applySetPatch } from './sessionUtils';
import { getPlanLabelBySession } from './templateUtils';

const benchEntry: SessionEntry = {
  id: 'e1',
  exerciseId: 'A1',
  exerciseName: 'Chest Press',
  exerciseNameSnapshot: 'Chest Press',
  exerciseType: 'weight',
  targetSets: 2,
  repRange: { min: 6, max: 10 },
  unit: 'kg',
  notes: '',
  sets: [
    { id: 's1', setNumber: 1, weight: 50, reps: 10, completed: true },
    { id: 's2', setNumber: 2, weight: 50, reps: 10, completed: true },
  ],
};

const plankEntry: SessionEntry = {
  ...benchEntry,
  id: 'e2',
  exerciseId: 'C6',
  exerciseName: 'Plank',
  exerciseNameSnapshot: 'Plank',
  exerciseType: 'time',
  repRange: { min: 45, max: 60 },
  unit: 'sec',
  sets: [
    { id: 's3', setNumber: 1, weight: 0, durationSec: 60, completed: true },
    { id: 's4', setNumber: 2, weight: 0, durationSec: 60, completed: true },
  ],
};

const session = (overrides: Partial<WorkoutSession> = {}): WorkoutSession => ({
  id: 'session_1',
  startedAt: '2026-11-07T18:00:00.000Z',
  completedAt: '2026-11-07T19:10:00.000Z',
  status: 'completed',
  notes: '',
  entries: [benchEntry, plankEntry],
  ...overrides,
});

describe('session stats', () => {
  it('does not count plank seconds as kilograms of volume', () => {
    expect(calculateSessionStats(session(), []).totalVolume).toBe(1000);
  });

  it('reports the real duration of a normal session', () => {
    expect(calculateSessionStats(session(), []).durationMinutes).toBe(70);
  });

  it('reports unknown duration for a session finished days later', () => {
    const forgotten = session({ completedAt: '2026-11-15T10:29:00.000Z' });
    expect(calculateSessionStats(forgotten, []).durationMinutes).toBeNull();
  });

  it('uses the last set timestamp when available, even if finished days later', () => {
    const forgotten = session({
      completedAt: '2026-11-15T10:29:00.000Z',
      entries: [
        {
          ...benchEntry,
          sets: [
            { ...benchEntry.sets[0], completedAt: '2026-11-07T18:10:00.000Z' },
            { ...benchEntry.sets[1], completedAt: '2026-11-07T18:55:00.000Z' },
          ],
        },
      ],
    });
    expect(getSessionDurationMinutes(forgotten)).toBe(55);
  });
});

describe('session date', () => {
  it('is the day the workout started, not the day "finish" was tapped', () => {
    const forgotten = session({ completedAt: '2026-11-15T10:29:00.000Z', endedAt: '2026-11-15T10:29:00.000Z' });
    expect(getSessionDate(forgotten).toISOString()).toBe('2026-11-07T18:00:00.000Z');
  });

  it('share text shows the start date and skips an unknown duration', () => {
    const forgotten = session({ completedAt: '2026-11-15T10:29:00.000Z' });
    const text = buildSessionShareText(forgotten, calculateSessionStats(forgotten, []), 'Trening A');
    expect(text).toContain(new Date('2026-11-07T18:00:00.000Z').toLocaleDateString('pl-PL'));
    expect(text).not.toContain('⏱');
  });

  it('flags an active session that has been open for hours', () => {
    const now = new Date('2026-11-08T09:00:00.000Z').getTime();
    expect(isStaleActiveSession(session({ status: 'active' }), now)).toBe(true);
    expect(isStaleActiveSession(session({ status: 'active', startedAt: '2026-11-08T08:00:00.000Z' }), now)).toBe(false);
  });
});

describe('progression suggestion for time exercises', () => {
  const plank: ExerciseDefinition = {
    id: 'C6',
    name: 'Plank',
    type: 'time',
    movementGroup: 'legs',
    targetSets: 2,
    repRange: { min: 45, max: 60 },
    defaultWeight: 0,
    unit: 'sec',
    source: 'system',
    isHidden: false,
  };

  it('suggests 5 more seconds, not "5 sec" from a zero weight', () => {
    const suggestion = calculateProgressionSuggestion(plank, plankEntry);
    expect(suggestion.suggestion).toBe('increase');
    expect(suggestion.newWeight).toBe(65);
  });
});

describe('set timestamps', () => {
  const emptySet = { id: 's', setNumber: 1, weight: 40, completed: false };

  it('stamps the moment a set becomes completed', () => {
    const next = applySetPatch('weight', emptySet, { reps: 8 }, '2026-11-07T18:10:00.000Z');
    expect(next).toMatchObject({ reps: 8, completed: true, completedAt: '2026-11-07T18:10:00.000Z' });
  });

  it('keeps the original timestamp when a completed set is corrected', () => {
    const done = applySetPatch('weight', emptySet, { reps: 8 }, '2026-11-07T18:10:00.000Z');
    const corrected = applySetPatch('weight', done, { weight: 42.5 }, '2026-11-07T18:30:00.000Z');
    expect(corrected.completedAt).toBe('2026-11-07T18:10:00.000Z');
  });

  it('clears the timestamp when the result is removed', () => {
    const done = applySetPatch('weight', emptySet, { reps: 8 }, '2026-11-07T18:10:00.000Z');
    const cleared = applySetPatch('weight', done, { reps: undefined }, '2026-11-07T18:30:00.000Z');
    expect(cleared.completed).toBe(false);
    expect(cleared.completedAt).toBeUndefined();
  });
});

describe('plan label', () => {
  it('falls back to the name stored in the session when the plan was deleted', () => {
    expect(getPlanLabelBySession([], session({ planId: 'plan_x', planName: 'Push dzień' }))).toBe('Push dzień');
  });

  it('never shows a raw plan id', () => {
    expect(getPlanLabelBySession([], session({ planId: 'plan_1775759563605_m2vowf' }))).toBe('Usunięty plan');
  });
});
