import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import Papa from 'papaparse';
import { ChevronRight, ClipboardList, Download, Dumbbell, Loader, PlayCircle, RefreshCw, ShieldCheck, Upload } from 'lucide-react';
import AppDialog from '../components/AppDialog';
import NumberField from '../components/NumberField';
import PwaInstallCard from '../components/PwaInstallCard';
import ThemeSwitcher from '../components/ThemeSwitcher';
import { generateSampleData } from '../data/sampleData';
import { useWorkoutStore } from '../store';
import { useBackupStore } from '../store/backupStore';
import { usePreferencesStore } from '../store/preferencesStore';
import { LegacyWorkoutSession, PlanId } from '../types';
import {
  applyBackupPreferences,
  createBackupPayloadFromStores,
  readAutoBackupSnapshot,
} from '../utils/autoBackup';
import { ImportSummary, ParsedBackup, parseBackup } from '../utils/backup';
import { downloadTextFile } from '../utils/download';
import { isIosDevice, isStandaloneMode } from '../utils/pwa';
import {
  getRestTimerNotificationPermission,
  isRestTimerNotificationSupported,
  requestRestTimerNotificationPermission,
  requiresInstalledPwaForReliableNotifications,
} from '../utils/restTimerAlerts';
import { createId, legacySessionToV2 } from '../utils/sessionUtils';
import {
  StoragePersistence,
  getStoragePersistence,
  requestStoragePersistence,
} from '../utils/storagePersistence';

const EXPORT_REMINDER_DAYS = 14;

type Message = { text: string; tone: 'success' | 'error' };

const formatDateTime = (value: string) => new Date(value).toLocaleString('pl-PL');

const describeImport = (summary: ImportSummary) => {
  const parts = [`nowe sesje: ${summary.sessionsAdded}`];
  if (summary.sessionsDuplicate > 0) {
    parts.push(`już istniejące (bez zmian): ${summary.sessionsDuplicate}`);
  }
  if (summary.plansAdded > 0) {
    parts.push(`nowe plany: ${summary.plansAdded}`);
  }
  if (summary.exercisesAdded > 0) {
    parts.push(`nowe ćwiczenia: ${summary.exercisesAdded}`);
  }
  if (summary.sessionsSkipped > 0) {
    parts.push(`pominięte (uszkodzone): ${summary.sessionsSkipped}`);
  }
  return `Import zakończony — ${parts.join(', ')}.`;
};

const hasImportableData = (backup: ParsedBackup) =>
  backup.completedSessions.length > 0 ||
  (backup.plans ?? []).some((plan) => plan.source === 'custom') ||
  (backup.exerciseLibrary ?? []).some((exercise) => exercise.source === 'custom');

export default function Settings() {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const completedSessions = useWorkoutStore((state) => state.completedSessions);
  const importCompletedSessions = useWorkoutStore((state) => state.importCompletedSessions);
  const importBackup = useWorkoutStore((state) => state.importBackup);
  const restoreFromBackup = useWorkoutStore((state) => state.restoreFromBackup);
  const backupEnabled = useBackupStore((state) => state.enabled);
  const lastBackupAt = useBackupStore((state) => state.lastBackupAt);
  const lastFileExportAt = useBackupStore((state) => state.lastFileExportAt);
  const setBackupEnabled = useBackupStore((state) => state.setEnabled);
  const setLastFileExportAt = useBackupStore((state) => state.setLastFileExportAt);
  const restTimerSeconds = usePreferencesStore((state) => state.restTimerSeconds);
  const restTimerSoundEnabled = usePreferencesStore((state) => state.restTimerSoundEnabled);
  const restTimerVibrationEnabled = usePreferencesStore((state) => state.restTimerVibrationEnabled);
  const restTimerNotificationsEnabled = usePreferencesStore((state) => state.restTimerNotificationsEnabled);
  const restTimerNotificationPermission = usePreferencesStore((state) => state.restTimerNotificationPermission);
  const weightIncrementKg = usePreferencesStore((state) => state.weightIncrementKg);
  const setRestTimerSeconds = usePreferencesStore((state) => state.setRestTimerSeconds);
  const setRestTimerSoundEnabled = usePreferencesStore((state) => state.setRestTimerSoundEnabled);
  const setRestTimerVibrationEnabled = usePreferencesStore((state) => state.setRestTimerVibrationEnabled);
  const setRestTimerNotificationsEnabled = usePreferencesStore((state) => state.setRestTimerNotificationsEnabled);
  const setRestTimerNotificationPermission = usePreferencesStore((state) => state.setRestTimerNotificationPermission);
  const setWeightIncrementKg = usePreferencesStore((state) => state.setWeightIncrementKg);
  const [message, setMessageState] = useState<Message | null>(null);
  const [isLoadingSample, setIsLoadingSample] = useState(false);
  const [restoreCandidate, setRestoreCandidate] = useState<ParsedBackup | null>(null);
  const [storagePersistence, setStoragePersistence] = useState<StoragePersistence | null>(null);
  const [mountedAt] = useState(() => Date.now());
  const notificationSupported = isRestTimerNotificationSupported();
  const iosDevice = isIosDevice();
  const standaloneMode = isStandaloneMode();

  useEffect(() => {
    setRestTimerNotificationPermission(getRestTimerNotificationPermission());
  }, [setRestTimerNotificationPermission]);

  useEffect(() => {
    let cancelled = false;
    void getStoragePersistence().then((status) => {
      if (!cancelled) {
        setStoragePersistence(status);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const setMessage = (text: string, tone: Message['tone'] = 'success') => {
    setMessageState(text ? { text, tone } : null);
  };

  const exportIsStale =
    completedSessions.length > 0 &&
    (!lastFileExportAt ||
      mountedAt - new Date(lastFileExportAt).getTime() > EXPORT_REMINDER_DAYS * 24 * 60 * 60 * 1000);

  const handleRequestPersistence = async () => {
    const status = await requestStoragePersistence();
    setStoragePersistence(status);
    if (status === 'not-persisted') {
      setMessage('Przeglądarka odmówiła trwałego przechowywania. Regularny eksport do pliku jest tym ważniejszy.', 'error');
    }
  };

  const handleLoadSample = async () => {
    setMessage('');
    setIsLoadingSample(true);
    await new Promise((resolve) => setTimeout(resolve, 500));
    importCompletedSessions(generateSampleData());
    setIsLoadingSample(false);
    setMessage('Załadowano przykładowe sesje.');
  };

  const handleExportJson = async () => {
    const payload = createBackupPayloadFromStores();
    const result = await downloadTextFile(
      `silka-kopia-${new Date().toISOString().slice(0, 10)}.json`,
      JSON.stringify(payload, null, 2),
      'application/json'
    );
    if (result === 'cancelled') {
      return;
    }

    setLastFileExportAt(payload.exportedAt);
    const customPlans = payload.plans.filter((plan) => plan.source === 'custom').length;
    const customExercises = payload.exerciseLibrary.filter((exercise) => exercise.source === 'custom').length;
    setMessage(
      `Wyeksportowano pełną kopię — sesje: ${payload.completedSessions.length}, własne plany: ${customPlans}, własne ćwiczenia: ${customExercises}, ustawienia.`
    );
  };

  const handleExportCsv = () => {
    const rows = completedSessions.flatMap((session) =>
      session.entries.flatMap((entry) =>
        entry.sets.map((set) => ({
          date: session.completedAt ?? session.startedAt,
          workoutType: session.planId ?? '',
          exerciseId: entry.exerciseId,
          weight: set.weight ?? 0,
          reps: entry.exerciseType === 'time' ? set.durationSec ?? 0 : set.reps ?? 0,
        }))
      )
    );

    void downloadTextFile(
      `silka-export-${new Date().toISOString().slice(0, 10)}.csv`,
      Papa.unparse(rows),
      'text/csv'
    );
    setMessage('Wyeksportowano CSV (do analizy w arkuszu — pełną kopię zapisuje eksport JSON).');
  };

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 MB
    if (file.size > MAX_FILE_SIZE) {
      setMessage('Plik jest za duży (maks. 10 MB).', 'error');
      return;
    }

    setMessage('');

    if (file.name.endsWith('.json')) {
      const reader = new FileReader();
      reader.onerror = () => {
        setMessage('Nie udało się odczytać pliku.', 'error');
      };
      reader.onload = (loadEvent) => {
        let parsed: unknown;
        try {
          parsed = JSON.parse(String(loadEvent.target?.result || ''));
        } catch {
          setMessage('Błąd importu: plik nie jest poprawnym plikiem JSON.', 'error');
          return;
        }

        const backup = parseBackup(parsed);
        if (!backup) {
          setMessage('Błąd importu: ten plik nie wygląda na kopię danych Siłki.', 'error');
          return;
        }

        if (!hasImportableData(backup)) {
          setMessage(
            backup.skippedSessions > 0
              ? `Plik nie zawiera poprawnych danych do importu (uszkodzone sesje: ${backup.skippedSessions}).`
              : 'Plik nie zawiera sesji, planów ani ćwiczeń do importu.',
            'error'
          );
          return;
        }

        const summary = importBackup(backup);
        if (backup.format === 'full' || backup.format === 'emergency') {
          applyBackupPreferences(backup.preferences);
        }
        setMessage(describeImport(summary));
      };
      reader.readAsText(file);
    } else {
      Papa.parse(file, {
        header: true,
        complete: (results) => {
          const rows = results.data as Array<Record<string, string>>;
          const sessionsMap = new Map<string, LegacyWorkoutSession>();

          rows.forEach((row) => {
            if (!row.date || !row.workoutType) {
              return;
            }
            const weight = Number(row.weight || 0);
            const reps = Number(row.reps || 0);
            if (weight < 0 || weight > 9999 || reps < 0 || reps > 9999) {
              return;
            }
            const key = `${row.date}-${row.workoutType}`;
            if (!sessionsMap.has(key)) {
              sessionsMap.set(key, {
                id: createId('legacy'),
                date: row.date,
                workoutType: row.workoutType as PlanId,
                exercises: [],
              });
            }
            const session = sessionsMap.get(key)!;
            const existingExercise = session.exercises.find((e) => e.exerciseId === row.exerciseId);
            if (existingExercise) {
              if (row.reps) {
                existingExercise.sets.push({
                  setNumber: existingExercise.sets.length + 1,
                  reps,
                });
              }
            } else {
              session.exercises.push({
                exerciseId: row.exerciseId || '',
                weight,
                sets: row.reps ? [{ setNumber: 1, reps }] : [],
              });
            }
          });

          if (sessionsMap.size === 0) {
            setMessage('Plik CSV nie zawiera prawidłowych danych.', 'error');
            return;
          }

          importCompletedSessions(
            Array.from(sessionsMap.values()).map((session) => legacySessionToV2(session))
          );
          setMessage('Zaimportowano dane z CSV.');
        },
      });
    }

    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleRestoreFromAutoBackup = () => {
    const snapshot = readAutoBackupSnapshot();
    if (!snapshot) {
      setMessage('Brak poprawnego automatycznego backupu do odzyskania.', 'error');
      return;
    }

    setRestoreCandidate(snapshot);
  };

  const handleConfirmRestore = () => {
    if (!restoreCandidate) {
      return;
    }

    restoreFromBackup(restoreCandidate);
    if (restoreCandidate.backupEnabled !== undefined) {
      setBackupEnabled(restoreCandidate.backupEnabled);
    }
    applyBackupPreferences(restoreCandidate.preferences);
    setRestoreCandidate(null);
    setMessage('Przywrócono dane z automatycznego backupu.');
  };

  const handleEnableNotifications = async () => {
    const permission = await requestRestTimerNotificationPermission();
    setRestTimerNotificationPermission(permission);
  };

  const notificationStatusLabel = (() => {
    if (!notificationSupported) {
      return 'Ta przeglądarka nie wspiera powiadomień systemowych dla timera.';
    }

    if (requiresInstalledPwaForReliableNotifications()) {
      return 'Na iPhonie/iPadzie niezawodne powiadomienia działają po instalacji aplikacji na ekranie głównym.';
    }

    if (restTimerNotificationPermission === 'granted') {
      return 'Powiadomienia systemowe są włączone.';
    }

    if (restTimerNotificationPermission === 'denied') {
      return 'Powiadomienia są zablokowane w ustawieniach przeglądarki lub systemu.';
    }

    return 'Powiadomienia nie są jeszcze autoryzowane.';
  })();

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl sm:text-3xl font-bold tracking-tight leading-tight text-text-primary">Konfiguracja</h2>
        <p className="mt-1 text-text-secondary">Zarządzaj planami treningowymi, danymi pomocniczymi, backupem i importem aplikacji.</p>
      </div>

      <section className="rounded-[2rem] border border-border bg-surface-card p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-lg font-semibold text-text-primary">Motyw aplikacji</h3>
            <p className="mt-1 text-sm text-text-secondary">
              Wybierz wygląd interfejsu. Ustawienie zapisuje się lokalnie na tym urządzeniu.
            </p>
          </div>
          <ThemeSwitcher />
        </div>
      </section>

      <PwaInstallCard />

      <section className="rounded-[2rem] border border-border bg-surface-card p-4 sm:p-5 shadow-sm space-y-4">
        <div>
          <h3 className="text-lg font-semibold text-text-primary">Preferencje treningu</h3>
          <p className="mt-1 text-sm text-text-secondary">
            Ustaw domyślny czas przerwy, sygnał zakończenia timera i krok zmiany ciężaru.
          </p>
        </div>

        <div className="grid gap-4 xl:grid-cols-4">
          <label className="space-y-2">
            <span className="text-sm font-semibold text-text-primary">Timer przerwy (sekundy)</span>
            <NumberField
              min={5}
              max={3600}
              step={5}
              value={restTimerSeconds}
              onCommit={(value) => setRestTimerSeconds(value ?? 90)}
              inputMode="numeric"
              normalize={(value) => Math.round(value)}
              fallbackValue={90}
              className="w-full rounded-xl border border-border bg-surface px-3 py-3 text-text-primary focus-visible:ring-2 focus-visible:ring-brand-ring focus-visible:outline-none"
            />
          </label>

          <label className="space-y-2">
            <span className="text-sm font-semibold text-text-primary">Krok ciężaru (kg)</span>
            <NumberField
              min={0.25}
              max={20}
              step={0.25}
              value={weightIncrementKg}
              onCommit={(value) => setWeightIncrementKg(value ?? 2.5)}
              inputMode="decimal"
              normalize={(value) => Number(value.toFixed(2))}
              fallbackValue={2.5}
              className="w-full rounded-xl border border-border bg-surface px-3 py-3 text-text-primary focus-visible:ring-2 focus-visible:ring-brand-ring focus-visible:outline-none"
            />
          </label>

          <label className="flex items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 text-sm font-medium text-text-primary">
            <input
              type="checkbox"
              checked={restTimerSoundEnabled}
              onChange={(event) => setRestTimerSoundEnabled(event.target.checked)}
              className="h-4 w-4 rounded border-border text-brand focus:ring-brand-ring"
            />
            Włącz dźwięk timera
          </label>

          <label className="flex items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 text-sm font-medium text-text-primary">
            <input
              type="checkbox"
              checked={restTimerVibrationEnabled}
              onChange={(event) => setRestTimerVibrationEnabled(event.target.checked)}
              className="h-4 w-4 rounded border-border text-brand focus:ring-brand-ring"
            />
            Włącz wibrację timera
          </label>

          <label className="flex items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 text-sm font-medium text-text-primary">
            <input
              type="checkbox"
              checked={restTimerNotificationsEnabled}
              onChange={(event) => setRestTimerNotificationsEnabled(event.target.checked)}
              className="h-4 w-4 rounded border-border text-brand focus:ring-brand-ring"
            />
            Włącz powiadomienia systemowe
          </label>
        </div>

        <div className="rounded-2xl border border-border bg-surface p-4">
          <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
            <div>
              <h4 className="text-sm font-semibold text-text-primary">Status powiadomień timera</h4>
              <p className="mt-1 text-sm text-text-secondary">{notificationStatusLabel}</p>
              {restTimerNotificationsEnabled && restTimerNotificationPermission === 'granted' && (
                <p className="mt-2 text-xs text-text-tertiary">
                  Gdy wyjdziesz do innej karty lub aplikacji, Siłka spróbuje pokazać systemową notyfikację po końcu przerwy.
                </p>
              )}
              {iosDevice && !standaloneMode && (
                <p className="mt-2 text-xs text-text-tertiary">
                  Safari w zwykłej karcie nie daje niezawodnych background notifications. Dodaj aplikację do ekranu głównego.
                </p>
              )}
              {restTimerNotificationPermission === 'denied' && (
                <p className="mt-2 text-xs text-text-tertiary">
                  Odblokuj powiadomienia w ustawieniach przeglądarki/systemu, a potem wróć tutaj.
                </p>
              )}
            </div>

            {notificationSupported && !requiresInstalledPwaForReliableNotifications() && restTimerNotificationPermission !== 'granted' && (
              <button
                type="button"
                onClick={() => void handleEnableNotifications()}
                className="inline-flex w-full md:w-auto items-center justify-center gap-2 rounded-2xl bg-brand px-4 py-3 font-semibold text-text-inverted transition-colors hover:bg-brand-hover active:bg-brand-active focus-visible:ring-2 focus-visible:ring-brand-ring focus-visible:ring-offset-2 focus-visible:outline-none"
              >
                Włącz powiadomienia
              </button>
            )}
          </div>
        </div>
      </section>

      <section className="rounded-[2rem] border border-brand-border bg-brand-soft p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3">
            <div className="rounded-2xl bg-brand p-3 text-text-inverted shadow-sm">
              <ClipboardList className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-brand-text">Plany treningowe</h3>
              <p className="mt-1 text-sm text-brand-text">
                Twórz własne splity, zapisuj aktywną sesję jako plan i ustawiaj, które plany mają być aktywne.
              </p>
            </div>
          </div>
          <Link
            to="/plans"
            className="inline-flex w-full md:w-auto items-center justify-center gap-2 rounded-2xl bg-brand px-4 py-3 font-semibold text-text-inverted transition-colors hover:bg-brand-hover active:bg-brand-active focus-visible:ring-2 focus-visible:ring-brand-ring focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            Otwórz plany
            <ChevronRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <section className="rounded-[2rem] border border-brand-border bg-brand-soft p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-start gap-3">
            <div className="rounded-2xl bg-brand p-3 text-text-inverted shadow-sm">
              <Dumbbell className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-brand-text">Biblioteka ćwiczeń</h3>
              <p className="mt-1 text-sm text-brand-text">
                Twórz, edytuj i ukrywaj ćwiczenia dostępne w planach i sesjach treningowych.
              </p>
            </div>
          </div>
          <Link
            to="/exercises"
            className="inline-flex w-full md:w-auto items-center justify-center gap-2 rounded-2xl bg-brand px-4 py-3 font-semibold text-text-inverted transition-colors hover:bg-brand-hover active:bg-brand-active focus-visible:ring-2 focus-visible:ring-brand-ring focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            Otwórz bibliotekę
            <ChevronRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <section className="rounded-[2rem] border border-success-border bg-success-soft p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
          <div>
            <h3 className="text-lg font-semibold text-success-text">Dane przykładowe</h3>
            <p className="mt-1 text-sm text-success-text">
              Załaduj przykładowe sesje, jeśli chcesz szybko zobaczyć historię i progres bez ręcznego logowania.
            </p>
          </div>
          <button
            onClick={handleLoadSample}
            disabled={isLoadingSample}
            className="inline-flex w-full md:w-auto items-center justify-center gap-2 rounded-2xl bg-success px-4 py-3 font-semibold text-text-inverted transition-colors hover:bg-success-hover active:bg-success-active disabled:cursor-not-allowed disabled:bg-success-border focus-visible:ring-2 focus-visible:ring-success-ring focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            {isLoadingSample ? <Loader className="h-4 w-4 animate-spin" /> : <PlayCircle className="h-4 w-4" />}
            {isLoadingSample ? 'Ładowanie...' : 'Załaduj przykładowe sesje'}
          </button>
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <h3 className="text-2xl font-bold tracking-tight text-text-primary">Backup i import</h3>
          <p className="mt-1 text-text-secondary">Local-first znaczy, że backup musi być prosty i szybki.</p>
        </div>

        <div
          className={`rounded-[2rem] border p-4 sm:p-5 shadow-sm ${
            exportIsStale ? 'border-warning-border bg-warning-soft' : 'border-border bg-surface-card'
          }`}
        >
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex items-start gap-3">
              <div className="rounded-2xl bg-brand p-3 text-text-inverted shadow-sm">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div className="space-y-2">
                <h4 className="text-lg font-semibold text-text-primary">Ochrona danych</h4>
                <p className="text-sm text-text-secondary">
                  {storagePersistence === 'persisted'
                    ? 'Przeglądarka nie usunie danych Siłki automatycznie.'
                    : storagePersistence === 'not-persisted'
                      ? 'Przeglądarka może usunąć dane przy braku miejsca lub po dłuższym nieużywaniu (Safari: 7 dni bez wizyty, chyba że Siłka jest na ekranie głównym).'
                      : storagePersistence === 'unsupported'
                        ? 'Ta przeglądarka nie pozwala sprawdzić, czy dane są chronione przed usunięciem.'
                        : 'Sprawdzanie ochrony danych...'}
                </p>
                <p className={`text-sm ${exportIsStale ? 'font-semibold text-warning-text' : 'text-text-secondary'}`}>
                  {lastFileExportAt
                    ? `Ostatni eksport do pliku: ${formatDateTime(lastFileExportAt)}.`
                    : 'Dane nie były jeszcze eksportowane do pliku.'}
                  {exportIsStale &&
                    ` Zrób eksport JSON co najmniej raz na ${EXPORT_REMINDER_DAYS} dni — kopia w pliku to jedyna ochrona przed wyczyszczeniem danych przeglądarki lub zmianą telefonu.`}
                </p>
              </div>
            </div>
            {storagePersistence === 'not-persisted' && (
              <button
                type="button"
                onClick={() => void handleRequestPersistence()}
                className="inline-flex w-full lg:w-auto shrink-0 items-center justify-center gap-2 rounded-2xl bg-brand px-4 py-3 font-semibold text-text-inverted transition-colors hover:bg-brand-hover active:bg-brand-active focus-visible:ring-2 focus-visible:ring-brand-ring focus-visible:ring-offset-2 focus-visible:outline-none"
              >
                <ShieldCheck className="h-4 w-4" />
                Chroń dane
              </button>
            )}
          </div>
        </div>

        <div className="rounded-[2rem] border border-border bg-surface-card p-4 sm:p-5 shadow-sm">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <h4 className="text-lg font-semibold text-text-primary">Automatyczny backup lokalny</h4>
              <p className="mt-1 text-sm text-text-secondary">
                Zapisuje pełny snapshot aplikacji w tej przeglądarce po zmianach danych treningowych.
              </p>
              <p className="mt-2 text-xs text-text-tertiary">
                Zakres: aktywna sesja, historia, plany, ćwiczenia i ustawienia. Kopia leży w tej samej
                przeglądarce, więc nie zastąpi eksportu do pliku.
              </p>
            </div>
            <label className="inline-flex items-center gap-3 rounded-2xl border border-border bg-surface px-4 py-3 text-sm font-medium text-text-primary">
              <input
                type="checkbox"
                checked={backupEnabled}
                onChange={(event) => setBackupEnabled(event.target.checked)}
                className="h-4 w-4 rounded border-border text-brand focus:ring-brand-ring"
              />
              Włącz auto-backup
            </label>
          </div>
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-sm text-text-secondary">
              {lastBackupAt
                ? `Ostatni backup: ${new Date(lastBackupAt).toLocaleString('pl-PL')}`
                : 'Backup nie został jeszcze zapisany.'}
            </p>
            <button
              type="button"
              onClick={handleRestoreFromAutoBackup}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-2xl bg-surface-raised px-4 py-3 font-semibold text-text-primary transition-colors hover:bg-surface-inset active:bg-surface-inset focus-visible:ring-2 focus-visible:ring-brand-ring focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              <RefreshCw className="h-4 w-4" />
              Odzyskaj z backupu
            </button>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="rounded-[2rem] border border-border bg-surface-card p-4 sm:p-5 shadow-sm">
            <h4 className="text-lg font-semibold text-text-primary">Eksport</h4>
            <p className="mt-1 text-sm text-text-secondary">
              JSON zawiera wszystko: historię, własne plany, własne ćwiczenia i ustawienia. CSV służy do analizy w arkuszu.
            </p>
            <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
              <button
                onClick={() => void handleExportJson()}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-2xl bg-btn-dark px-4 py-3 font-semibold text-text-inverted transition-colors hover:bg-btn-dark-hover active:bg-btn-dark-active focus-visible:ring-2 focus-visible:ring-brand-ring focus-visible:ring-offset-2 focus-visible:outline-none"
              >
                <Download className="h-4 w-4" />
                Pełna kopia (JSON)
              </button>
              <button
                onClick={handleExportCsv}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-2xl bg-surface-raised px-4 py-3 font-semibold text-text-primary transition-colors hover:bg-surface-inset active:bg-surface-inset focus-visible:ring-2 focus-visible:ring-brand-ring focus-visible:ring-offset-2 focus-visible:outline-none"
              >
                <Download className="h-4 w-4" />
                Export CSV
              </button>
            </div>
          </div>

          <div className="rounded-[2rem] border border-border bg-surface-card p-4 sm:p-5 shadow-sm">
            <h4 className="text-lg font-semibold text-text-primary">Import</h4>
            <button
              onClick={() => fileInputRef.current?.click()}
              className="mt-4 inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-2xl bg-success px-4 py-3 font-semibold text-text-inverted transition-colors hover:bg-success-hover active:bg-success-active focus-visible:ring-2 focus-visible:ring-success-ring focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              <Upload className="h-4 w-4" />
              Wybierz plik
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.csv"
              onChange={handleFileChange}
              className="hidden"
            />
            <p className="mt-3 text-sm text-text-secondary">
              Obsługiwane: pełna kopia JSON, starsze eksporty JSON, kopia awaryjna, CSV. Import tylko dodaje
              brakujące dane — niczego nie nadpisuje.
            </p>
          </div>
        </div>
      </section>

      {message && (
        <div
          role="status"
          className={`rounded-[2rem] border px-4 py-4 text-sm font-medium break-words sm:px-5 ${
            message.tone === 'error'
              ? 'border-danger-border bg-danger-soft text-danger-text'
              : 'border-success-border bg-success-soft text-success-text'
          }`}
        >
          {message.text}
        </div>
      )}

      <AppDialog
        open={restoreCandidate !== null}
        variant="warning"
        confirmTone="danger"
        title="Przywrócić dane z backupu?"
        description={
          restoreCandidate
            ? `Kopia${restoreCandidate.exportedAt ? ` z ${formatDateTime(restoreCandidate.exportedAt)}` : ''} zastąpi obecne dane. Sesje w kopii: ${restoreCandidate.completedSessions.length}, sesje teraz: ${completedSessions.length}. Dane, których nie ma w kopii, zostaną utracone.`
            : undefined
        }
        confirmLabel="Przywróć"
        cancelLabel="Anuluj"
        onConfirm={handleConfirmRestore}
        onClose={() => setRestoreCandidate(null)}
      />
    </div>
  );
}
