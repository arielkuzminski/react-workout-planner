import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { STORAGE_KEYS } from '../constants/storage';

export type RestTimerStatus = 'idle' | 'running' | 'paused' | 'finished';

interface RestTimerState {
  status: RestTimerStatus;
  endTimeMs: number | null;
  pausedRemainingSec: number | null;
  configuredSeconds: number;
  startTimer: (configuredSeconds: number) => void;
  pauseTimer: (remainingSec: number) => void;
  finishTimer: () => void;
  resetTimer: (defaultSeconds: number) => void;
}

export const useRestTimerStore = create<RestTimerState>()(
  persist(
    (set) => ({
      status: 'idle',
      endTimeMs: null,
      pausedRemainingSec: null,
      configuredSeconds: 90,
      startTimer: (configuredSeconds) =>
        set({
          status: 'running',
          endTimeMs: Date.now() + configuredSeconds * 1000,
          pausedRemainingSec: null,
          configuredSeconds,
        }),
      pauseTimer: (remainingSec) =>
        set({
          status: 'paused',
          endTimeMs: null,
          pausedRemainingSec: Math.max(0, Math.ceil(remainingSec)),
        }),
      finishTimer: () =>
        set({
          status: 'finished',
          endTimeMs: null,
          pausedRemainingSec: null,
        }),
      resetTimer: (defaultSeconds) =>
        set({
          status: 'idle',
          endTimeMs: null,
          pausedRemainingSec: null,
          configuredSeconds: defaultSeconds,
        }),
    }),
    {
      name: STORAGE_KEYS.restTimer,
      storage: createJSONStorage(() => localStorage),
      version: 1,
    }
  )
);
