import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseBackup } from './backup';
import { parseCsv } from './csv';
import { mergeExerciseLibraryWithSeeds } from './exerciseUtils';

// Files written by earlier versions of the app: they must keep importing.
const fixture = (name: string) => readFileSync(new URL(`../__fixtures__/${name}`, import.meta.url), 'utf-8');

describe('exports from older app versions', () => {
  it('legacy JSON (date/workoutType/exercises)', () => {
    const parsed = parseBackup(JSON.parse(fixture('legacy-export.json')));
    expect(parsed?.format).toBe('legacy');
    expect(parsed?.completedSessions).toHaveLength(2);
    expect(parsed?.skippedSessions).toBe(0);
    expect(parsed?.completedSessions.map((session) => session.planId)).toEqual(['A', 'B']);
  });

  it('early v2 JSON that used templateId instead of planId', () => {
    const parsed = parseBackup(JSON.parse(fixture('early-v2-export.json')));
    expect(parsed?.completedSessions).toHaveLength(4);
    expect(parsed?.skippedSessions).toBe(0);
    expect(parsed?.completedSessions.every((session) => Boolean(session.planId))).toBe(true);
  });

  it('old CSV export', () => {
    const result = parseCsv(fixture('old-export.csv'), mergeExerciseLibraryWithSeeds(undefined));
    expect(result?.sessions).toHaveLength(4);
    expect(result?.skippedRows).toBe(0);
    expect(result?.sessions.reduce((sum, session) => sum + session.entries.reduce((n, entry) => n + entry.sets.length, 0), 0)).toBe(96);
  });
});
