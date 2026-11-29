import { APP_EVENTS, STORAGE_KEYS } from '../constants/storage';
import { useWorkoutStore } from '../store';
import { useBackupStore } from '../store/backupStore';
import { usePreferencesStore } from '../store/preferencesStore';
import { BackupPayload, BackupPreferences } from '../types';
import { buildBackupPayload, parseBackup, ParsedBackup } from './backup';

let initialized = false;
let backupTimer: ReturnType<typeof setTimeout> | null = null;

const getBackupPreferences = (): BackupPreferences => {
  const preferences = usePreferencesStore.getState();
  return {
    restTimerSeconds: preferences.restTimerSeconds,
    restTimerSoundEnabled: preferences.restTimerSoundEnabled,
    restTimerVibrationEnabled: preferences.restTimerVibrationEnabled,
    restTimerNotificationsEnabled: preferences.restTimerNotificationsEnabled,
    weightIncrementKg: preferences.weightIncrementKg,
  };
};

/** Full snapshot of the app: used for the auto-backup and for the exported JSON file. */
export const createBackupPayloadFromStores = (): BackupPayload => {
  const state = useWorkoutStore.getState();

  return buildBackupPayload({
    activeSession: state.activeSession,
    completedSessions: state.completedSessions,
    plans: state.plans,
    exerciseLibrary: state.exerciseLibrary,
    preferences: getBackupPreferences(),
    backupEnabled: useBackupStore.getState().enabled,
  });
};

export const applyBackupPreferences = (preferences: Partial<BackupPreferences> | undefined) => {
  if (!preferences) {
    return;
  }

  const store = usePreferencesStore.getState();
  if (preferences.restTimerSeconds !== undefined) store.setRestTimerSeconds(preferences.restTimerSeconds);
  if (preferences.weightIncrementKg !== undefined) store.setWeightIncrementKg(preferences.weightIncrementKg);
  if (preferences.restTimerSoundEnabled !== undefined) store.setRestTimerSoundEnabled(preferences.restTimerSoundEnabled);
  if (preferences.restTimerVibrationEnabled !== undefined) store.setRestTimerVibrationEnabled(preferences.restTimerVibrationEnabled);
  if (preferences.restTimerNotificationsEnabled !== undefined) {
    store.setRestTimerNotificationsEnabled(preferences.restTimerNotificationsEnabled);
  }
};

export const saveAutoBackupSnapshot = () => {
  const payload = createBackupPayloadFromStores();
  try {
    localStorage.setItem(STORAGE_KEYS.autoBackup, JSON.stringify(payload));
  } catch (e) {
    if (e instanceof DOMException && (e.name === 'QuotaExceededError' || e.code === 22)) {
      window.dispatchEvent(new CustomEvent(APP_EVENTS.storageFull));
    } else {
      throw e;
    }
  }
  return payload;
};

export const readAutoBackupSnapshot = (): ParsedBackup | null => {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.autoBackup);
    return raw ? parseBackup(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
};

const scheduleBackup = () => {
  if (backupTimer) {
    clearTimeout(backupTimer);
  }

  backupTimer = setTimeout(() => {
    backupTimer = null;

    if (!useBackupStore.getState().enabled) {
      return;
    }

    const payload = saveAutoBackupSnapshot();
    useBackupStore.getState().setLastBackupAt(payload.exportedAt);
  }, 800);
};

export const initializeAutoBackup = () => {
  if (initialized) {
    return;
  }

  initialized = true;

  // Store updates are immutable, so a changed reference means changed data.
  useWorkoutStore.subscribe((state, previous) => {
    if (
      state.activeSession === previous.activeSession &&
      state.completedSessions === previous.completedSessions &&
      state.plans === previous.plans &&
      state.exerciseLibrary === previous.exerciseLibrary
    ) {
      return;
    }

    scheduleBackup();
  });

  usePreferencesStore.subscribe(scheduleBackup);

  useBackupStore.subscribe((state, previousState) => {
    if (state.enabled && !previousState.enabled) {
      scheduleBackup();
    }
  });
};
