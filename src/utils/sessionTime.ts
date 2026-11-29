import { WorkoutSession } from '../types';

/** Longer than this is not a real workout: the session was left open and finished later. */
export const MAX_PLAUSIBLE_SESSION_MINUTES = 240;

/**
 * When the workout happened. `completedAt` is when "Zakończ sesję" was tapped,
 * which in real data is sometimes days later.
 */
export const getSessionDate = (session: Pick<WorkoutSession, 'startedAt'>) => new Date(session.startedAt);

const getLastSetTime = (session: Pick<WorkoutSession, 'entries'>): number | null => {
  let latest: number | null = null;
  session.entries.forEach((entry) =>
    entry.sets.forEach((set) => {
      const time = set.completedAt ? Date.parse(set.completedAt) : Number.NaN;
      if (Number.isFinite(time) && (latest === null || time > latest)) {
        latest = time;
      }
    }),
  );
  return latest;
};

/**
 * Minutes from the start to the last logged set (or to "finish" for sessions
 * recorded before sets had timestamps). Returns null when the result is not
 * plausible, e.g. a session that was left open and finished days later.
 */
export const getSessionDurationMinutes = (
  session: Pick<WorkoutSession, 'startedAt' | 'completedAt' | 'endedAt' | 'entries'>,
): number | null => {
  const start = Date.parse(session.startedAt);
  const end = getLastSetTime(session) ?? Date.parse(session.completedAt ?? session.endedAt ?? '');
  if (!Number.isFinite(start) || !Number.isFinite(end)) {
    return null;
  }

  const minutes = Math.round((end - start) / 60000);
  return minutes >= 0 && minutes <= MAX_PLAUSIBLE_SESSION_MINUTES ? minutes : null;
};

export const isStaleActiveSession = (session: Pick<WorkoutSession, 'startedAt' | 'status'>, now: number) =>
  session.status === 'active' && now - Date.parse(session.startedAt) > MAX_PLAUSIBLE_SESSION_MINUTES * 60000;
