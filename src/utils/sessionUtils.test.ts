import { describe, expect, it } from 'vitest';
import { SessionEntry } from '../types';
import { getLastCompletedEntry, normalizeCompletedEntry } from './sessionUtils';
import { mergePlansWithSeeds } from './templateUtils';
import { mergeExerciseLibraryWithSeeds } from './exerciseUtils';

const weightEntry = (sets: Array<{ weight?: number; reps?: number }>): SessionEntry => ({
  id: 'entry_1',
  exerciseId: 'squat',
  exerciseName: 'Przysiad',
  exerciseNameSnapshot: 'Przysiad',
  exerciseType: 'weight',
  targetSets: sets.length,
  repRange: { min: 6, max: 10 },
  unit: 'kg',
  notes: '',
  sets: sets.map((set, index) => ({
    id: `set_${index}`,
    setNumber: index + 1,
    completed: false,
    ...set,
  })),
});

describe('normalizeCompletedEntry', () => {
  it('drops sets without reps and renumbers the rest', () => {
    const result = normalizeCompletedEntry(
      weightEntry([{ weight: 50, reps: 8 }, { weight: 50 }, { weight: 55, reps: 6 }]),
    );

    expect(result?.sets.map((set) => [set.setNumber, set.weight, set.reps, set.completed])).toEqual([
      [1, 50, 8, true],
      [2, 55, 6, true],
    ]);
  });

  it('returns null when nothing was recorded', () => {
    expect(normalizeCompletedEntry(weightEntry([{ weight: 50 }]))).toBeNull();
  });
});

describe('getLastCompletedEntry', () => {
  it('picks the entry from the most recently completed session', () => {
    const older = weightEntry([{ weight: 40, reps: 8 }]);
    const newer = weightEntry([{ weight: 60, reps: 8 }]);

    const result = getLastCompletedEntry(
      [
        { id: 'a', startedAt: '2026-01-01T10:00:00Z', completedAt: '2026-01-01T11:00:00Z', status: 'completed', notes: '', entries: [older] },
        { id: 'b', startedAt: '2026-02-01T10:00:00Z', completedAt: '2026-02-01T11:00:00Z', status: 'completed', notes: '', entries: [newer] },
      ],
      'squat',
    );

    expect(result?.sets[0].weight).toBe(60);
  });
});

describe('seed merging', () => {
  it('keeps custom plans and restores system plan definitions', () => {
    const merged = mergePlansWithSeeds([
      { id: 'A', name: 'zmieniona nazwa', description: '', exerciseIds: [], source: 'system', isActive: false },
      { id: 'plan_x', name: 'Mój plan', description: '', exerciseIds: ['squat'], source: 'custom', isActive: true },
    ]);

    const systemA = merged.find((plan) => plan.id === 'A');
    expect(systemA?.name).not.toBe('zmieniona nazwa');
    expect(systemA?.isActive).toBe(false);
    expect(merged.some((plan) => plan.id === 'plan_x')).toBe(true);
  });

  it('keeps custom exercises and the hidden flag of system exercises', () => {
    const seeds = mergeExerciseLibraryWithSeeds(undefined);
    const firstSystem = seeds[0];
    const merged = mergeExerciseLibraryWithSeeds([
      { ...firstSystem, isHidden: true },
      {
        id: 'ex_custom',
        name: 'Moje ćwiczenie',
        type: 'weight',
        movementGroup: 'push',
        targetSets: 3,
        repRange: { min: 8, max: 12 },
        defaultWeight: 10,
        unit: 'kg',
        source: 'custom',
        isHidden: false,
      },
    ]);

    expect(merged.find((exercise) => exercise.id === firstSystem.id)?.isHidden).toBe(true);
    expect(merged.some((exercise) => exercise.id === 'ex_custom')).toBe(true);
  });
});
