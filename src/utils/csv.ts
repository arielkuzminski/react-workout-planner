import Papa from 'papaparse';
import { ExerciseDefinition, SessionEntry, WorkoutSession } from '../types';
import { sanitizeSession } from './sanitize';
import { createId } from './sessionUtils';

/*
 * CSV is the "open in a spreadsheet" format: one row per set. The full backup
 * is the JSON export; CSV import exists so a spreadsheet round trip works too.
 */

const CSV_FIELDS = ['date', 'workoutType', 'exerciseId', 'exerciseName', 'exerciseType', 'setNumber', 'weight', 'reps'];

export const buildCsv = (sessions: WorkoutSession[]): string =>
  Papa.unparse(
    {
      fields: CSV_FIELDS,
      data: sessions.flatMap((session) =>
        session.entries.flatMap((entry) =>
          entry.sets.map((set) => [
            // The workout start: "finish" can be tapped days later.
            session.startedAt,
            session.planId ?? '',
            entry.exerciseId,
            entry.exerciseNameSnapshot || entry.exerciseName,
            entry.exerciseType,
            set.setNumber,
            set.weight ?? 0,
            entry.exerciseType === 'time' ? set.durationSec ?? 0 : set.reps ?? 0,
          ]),
        ),
      ),
    },
    // Names are user text: prefix =, +, -, @ so a spreadsheet does not run them as formulas.
    { escapeFormulae: true },
  );

const unescapeFormula = (value: string) => (/^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value);

const toNumber = (value: string | undefined, max: number): number | undefined => {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  const parsed = Number(value.replace(',', '.'));
  return Number.isFinite(parsed) && parsed >= 0 && parsed <= max ? parsed : undefined;
};

// Stable id per CSV session, so importing the same file twice does not duplicate it.
const hashKey = (key: string) => {
  let hash = 5381;
  for (let index = 0; index < key.length; index += 1) {
    hash = (hash * 33) ^ key.charCodeAt(index);
  }
  return (hash >>> 0).toString(36);
};

export interface CsvImportResult {
  sessions: WorkoutSession[];
  skippedRows: number;
}

/**
 * Reads both the current CSV export and the older one (date, workoutType,
 * exerciseId, weight, reps). Returns null when the file is not a Siłka CSV.
 * Never throws: rows that cannot be used are counted in `skippedRows`.
 */
export const parseCsv = (text: string, library: ExerciseDefinition[]): CsvImportResult | null => {
  let parsed: Papa.ParseResult<Record<string, string | undefined>>;
  try {
    parsed = Papa.parse<Record<string, string | undefined>>(text, {
      header: true,
      skipEmptyLines: true,
      transformHeader: (header) => header.trim(),
    });
  } catch {
    return null;
  }

  const fields = parsed.meta.fields ?? [];
  if (!['date', 'exerciseId', 'weight', 'reps'].every((field) => fields.includes(field))) {
    return null;
  }

  const libraryById = new Map(library.map((exercise) => [exercise.id, exercise]));
  const sessionsByKey = new Map<string, WorkoutSession>();
  let skippedRows = 0;

  parsed.data.forEach((row) => {
    const dateMs = Date.parse(row.date?.trim() ?? '');
    const exerciseId = row.exerciseId?.trim();
    const weight = toNumber(row.weight, 9999);
    const value = toNumber(row.reps, 99999);

    if (!Number.isFinite(dateMs) || !exerciseId || weight === undefined || !value) {
      skippedRows += 1;
      return;
    }

    const definition = libraryById.get(exerciseId);
    const exerciseType =
      row.exerciseType === 'time' || row.exerciseType === 'weight'
        ? row.exerciseType
        : definition?.type ?? 'weight';
    const name = unescapeFormula(row.exerciseName?.trim() ?? '') || definition?.name || exerciseId;
    const planId = row.workoutType?.trim() || undefined;
    const startedAt = new Date(dateMs).toISOString();
    const key = `${startedAt}|${planId ?? ''}`;

    let session = sessionsByKey.get(key);
    if (!session) {
      session = {
        id: `csv_${hashKey(key)}`,
        startedAt,
        completedAt: startedAt,
        status: 'completed',
        planId,
        notes: '',
        entries: [],
      };
      sessionsByKey.set(key, session);
    }

    let entry: SessionEntry | undefined = session.entries.find((candidate) => candidate.exerciseId === exerciseId);
    if (!entry) {
      entry = {
        id: createId('entry'),
        exerciseId,
        exerciseName: name,
        exerciseNameSnapshot: name,
        exerciseType,
        targetSets: definition?.targetSets ?? 0,
        repRange: definition?.repRange ?? { min: 0, max: 0 },
        unit: exerciseType === 'time' ? 'sec' : 'kg',
        notes: '',
        sets: [],
      };
      session.entries.push(entry);
    }

    entry.sets.push({
      id: createId('set'),
      setNumber: entry.sets.length + 1,
      weight: exerciseType === 'time' ? 0 : weight,
      reps: exerciseType === 'time' ? undefined : Math.round(value),
      durationSec: exerciseType === 'time' ? Math.round(value) : undefined,
      completed: true,
    });
  });

  const sessions = Array.from(sessionsByKey.values())
    .map((session) => ({
      ...session,
      entries: session.entries.map((entry) => ({
        ...entry,
        targetSets: entry.targetSets || entry.sets.length,
      })),
    }))
    .map(sanitizeSession)
    .filter((session): session is WorkoutSession => session !== null);

  return { sessions, skippedRows };
};
