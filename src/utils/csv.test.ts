import { describe, expect, it } from 'vitest';
import { WorkoutSession } from '../types';
import { mergeSessionsLocalFirst } from './backup';
import { buildCsv, parseCsv } from './csv';
import { mergeExerciseLibraryWithSeeds } from './exerciseUtils';

const library = mergeExerciseLibraryWithSeeds(undefined);

const sessions: WorkoutSession[] = [
  {
    id: 'session_freestyle',
    startedAt: '2026-01-10T17:00:00.000Z',
    completedAt: '2026-01-10T18:10:00.000Z',
    status: 'completed',
    notes: '',
    entries: [
      {
        id: 'e1',
        exerciseId: 'ex_custom_lunge',
        exerciseName: 'Moje wykroki',
        exerciseNameSnapshot: 'Moje wykroki',
        exerciseType: 'weight',
        targetSets: 3,
        repRange: { min: 6, max: 10 },
        unit: 'kg',
        notes: '',
        sets: [
          { id: 's1', setNumber: 1, weight: 0, reps: 10, completed: true },
          { id: 's2', setNumber: 2, weight: 12, reps: 8, completed: true },
          { id: 's3', setNumber: 3, weight: 12, reps: 8, completed: true },
        ],
      },
    ],
  },
  {
    id: 'session_plan_c',
    startedAt: '2026-01-05T08:00:00.000Z',
    completedAt: '2026-01-07T08:00:00.000Z',
    status: 'completed',
    planId: 'C',
    notes: '',
    entries: [
      {
        id: 'e2',
        exerciseId: 'A3',
        exerciseName: 'Leg Press',
        exerciseNameSnapshot: 'Leg Press',
        exerciseType: 'weight',
        targetSets: 2,
        repRange: { min: 8, max: 12 },
        unit: 'kg',
        notes: '',
        sets: [
          { id: 's4', setNumber: 1, weight: 100, reps: 12, completed: true },
          { id: 's5', setNumber: 2, weight: 110, reps: 10, completed: true },
        ],
      },
      {
        id: 'e3',
        exerciseId: 'C6',
        exerciseName: 'Plank',
        exerciseNameSnapshot: 'Plank',
        exerciseType: 'time',
        targetSets: 1,
        repRange: { min: 45, max: 60 },
        unit: 'sec',
        notes: '',
        sets: [{ id: 's6', setNumber: 1, weight: 0, durationSec: 55, completed: true }],
      },
    ],
  },
];

describe('CSV export and import', () => {
  it('round-trips sessions without losing freestyle sessions, per-set weights or names', () => {
    const result = parseCsv(buildCsv(sessions), library);

    expect(result?.skippedRows).toBe(0);
    const imported = result!.sessions;
    expect(imported).toHaveLength(2);

    const freestyle = imported.find((session) => session.startedAt === '2026-01-10T17:00:00.000Z');
    expect(freestyle?.planId).toBeUndefined();
    expect(freestyle?.entries[0].exerciseName).toBe('Moje wykroki');
    expect(freestyle?.entries[0].sets.map((set) => [set.weight, set.reps])).toEqual([[0, 10], [12, 8], [12, 8]]);

    const planC = imported.find((session) => session.planId === 'C');
    expect(planC?.entries[0].sets.map((set) => set.weight)).toEqual([100, 110]);
    expect(planC?.entries[1]).toMatchObject({ exerciseType: 'time', unit: 'sec' });
    expect(planC?.entries[1].sets[0].durationSec).toBe(55);
  });

  it('dates rows by the workout start, so a session finished days later keeps its day', () => {
    expect(buildCsv(sessions)).toContain('2026-01-05T08:00:00.000Z');
    expect(buildCsv(sessions)).not.toContain('2026-01-07T08:00:00.000Z');
  });

  it('reads the old CSV format (no names, freestyle rows with empty workoutType)', () => {
    const oldCsv = [
      'date,workoutType,exerciseId,weight,reps',
      '2026-01-10T18:10:00.000Z,,ex_custom_lunge,0,10',
      '2026-01-10T18:10:00.000Z,,ex_custom_lunge,12,8',
      '2026-01-07T08:00:00.000Z,C,A3,100,12',
      '2026-01-07T08:00:00.000Z,C,A3,110,10',
    ].join('\n');

    const result = parseCsv(oldCsv, library);
    expect(result?.sessions).toHaveLength(2);
    const legPress = result!.sessions.find((session) => session.planId === 'C')!.entries[0];
    expect(legPress.exerciseName).toBe('Leg Press');
    expect(legPress.sets.map((set) => set.weight)).toEqual([100, 110]);
    const custom = result!.sessions.find((session) => !session.planId)!.entries[0];
    expect(custom.exerciseType).toBe('weight');
    expect(custom.sets.map((set) => set.weight)).toEqual([0, 12]);
  });

  it('skips broken rows instead of failing the whole import', () => {
    const broken = [
      'date,workoutType,exerciseId,weight,reps',
      'wczoraj,A,A3,100,10',
      '2026-01-07T08:00:00.000Z,A,,100,10',
      '2026-01-07T08:00:00.000Z,A,A3,100,abc',
      '2026-01-07T08:00:00.000Z,A,A3,100,10',
    ].join('\n');

    const result = parseCsv(broken, library);
    expect(result?.sessions).toHaveLength(1);
    expect(result?.skippedRows).toBe(3);
  });

  it('rejects files that are not Siłka CSV exports', () => {
    expect(parseCsv('name,email\nJan,jan@example.com', library)).toBeNull();
    expect(parseCsv('', library)).toBeNull();
  });

  it('neutralizes spreadsheet formulas in exported names and restores them on import', () => {
    const evil: WorkoutSession[] = [
      {
        ...sessions[0],
        entries: [{ ...sessions[0].entries[0], exerciseName: '=HYPERLINK("x")', exerciseNameSnapshot: '=HYPERLINK("x")' }],
      },
    ];
    const csv = buildCsv(evil);
    expect(csv).not.toMatch(/,=HYPERLINK/);
    expect(parseCsv(csv, library)?.sessions[0].entries[0].exerciseName).toBe('=HYPERLINK("x")');
  });

  it('does not duplicate sessions that are already in the app (old CSV dated by finish time)', () => {
    const oldCsv = 'date,workoutType,exerciseId,weight,reps\n2026-01-07T08:00:00.000Z,C,A3,100,12';
    const fromCsv = parseCsv(oldCsv, library)!.sessions;
    const { added, duplicates } = mergeSessionsLocalFirst(sessions, fromCsv);
    expect(added).toBe(0);
    expect(duplicates).toBe(1);
  });

  it('does not duplicate sessions when the same CSV is imported twice', () => {
    const first = parseCsv(buildCsv(sessions), library)!.sessions;
    const second = parseCsv(buildCsv(sessions), library)!.sessions;
    expect(mergeSessionsLocalFirst(first, second).added).toBe(0);
  });
});
