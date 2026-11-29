# Siłka — audyt (faza 1)

**Data:** 2026-11-29 · **Wersja po naprawach:** 1.0.15
**Zakres:** cały kod aplikacji, zależności, konfiguracja PWA/Vercel oraz analiza struktury prawdziwych eksportów danych (kilkadziesiąt sesji na osobę).

Ten raport zastępuje przegląd z 2026-04-05, który odnosił się do plików, których już nie ma.

## Podsumowanie

**Krytycznych podatności nie było.** Aplikacja nie ma backendu, logowania ani sekretów, nie używa `dangerouslySetInnerHTML`, a React escapuje cały tekst. Jedyne dane z zewnątrz to pliki, które użytkownik sam importuje.

Realne ryzyko stanowiła **utrata danych treningowych**. Były też błędy, przez które aktualizacja wywracała otwartą aplikację, a daty i statystyki się nie zgadzały.

## Bezpieczeństwo

| # | Problem | Status |
|---|---|---|
| S1 | `npm audit`: 27 alertów (12 high). Do przeglądarki trafiał tylko `react-router`; jego CVE dotyczą trybów SSR/RSC, których aplikacja nie używa. Reszta to narzędzia buildu. | ✅ 0 alertów produkcyjnych. Zostały 4 „moderate” w `glob`/`minimatch` w `workbox-build`, uruchamiane tylko przy buildzie na własnych plikach. |
| S2 | Narzędzia buildu w `dependencies`; `react`/`react-dom`/`workbox-*` niezadeklarowane. | ✅ |
| S3 | Brak nagłówków bezpieczeństwa. | ✅ CSP (`script-src 'self'`), `nosniff`, `Referrer-Policy`, `Permissions-Policy`, `X-Frame-Options` w `vercel.json`. `vite preview` serwuje te same nagłówki. |
| S4 | Płytka walidacja importu: zepsuty plik zapisywał się w localStorage i wywracał aplikację przy każdym starcie, a ekran błędu nie dawał wyjścia. | ✅ `utils/sanitize.ts` przy imporcie i przy wczytywaniu stanu. Ekran błędu pozwala pobrać kopię awaryjną. |
| S5 | `.claude/settings.local.json` w repo. | ✅ usunięty z repo, dopisany do `.gitignore`. |

## Utrata danych

| # | Problem | Status |
|---|---|---|
| D1 | Usuwanie sesji i planu bez potwierdzenia i bez cofnięcia. | ✅ Okno potwierdzenia; w niebezpiecznych oknach fokus startuje na „Anuluj”. |
| D2 | Eksport JSON zawierał tylko sesje, bez planów, własnych ćwiczeń i ustawień. W analizowanych danych większość używanych planów i ćwiczeń była własna. | ✅ Pełna kopia. Stare eksporty nadal się importują. |
| D3 | Auto-backup w tym samym localStorage; „Odzyskaj” zastępowało dane bez pytania. | ✅ Potwierdzenie z datą i liczbą sesji, przypomnienie o eksporcie do pliku. |
| D4 | Brak `navigator.storage.persist()` (Safari kasuje dane po 7 dniach bez wizyty). | ✅ Prośba o trwałe przechowywanie i status w Konfiguracji. |
| D5 | Import nadpisywał lokalne sesje o tym samym id. | ✅ Wygrywa wersja lokalna, a duplikaty wykrywane są też po czasie rozpoczęcia. |

## Błędy

| # | Problem | Status |
|---|---|---|
| B1 | SW wywoływał `skipWaiting()` natychmiast przy `registerType: 'prompt'`: komunikat o aktualizacji się nie pokazywał, a po deployu otwarta aplikacja przy wejściu w Historię/Progres/Konfigurację pokazywała „Coś poszło nie tak”. Odtworzone w przeglądarce. | ✅ `SKIP_WAITING` z przycisku, sprawdzanie aktualizacji przy powrocie do aplikacji, przeładowanie na `vite:preloadError`, brak rewrite `/assets/*`. |
| B2 | Wolumen doliczał sekundy planka jako kilogramy. | ✅ |
| B3 | Progresja ćwiczeń na czas: „Następny target: 5sec”. | ✅ czas + 5 s |
| B4 | Ćwiczenie usunięte z biblioteki znikało z widoku aktywnej sesji. | ✅ |
| B5 | Wake Lock nie wracał po przełączeniu aplikacji. | ✅ |
| B6 | Zawodne pobieranie pliku na Safari/iOS PWA. | ✅ |
| B7 | CSV: import gubił sesje bez planu i zwijał różne ciężary w seriach jednego ćwiczenia do jednej wartości (dotyczyło to istotnej części prawdziwych danych). | ✅ |
| B8 | 20–38% sesji w analizowanych danych zakończono godziny lub dni po treningu → zła data w Historii/na wykresach, bezsensowny czas trwania. | ✅ Data = początek treningu, czas do ostatniej serii (znacznik czasu przy serii), czas nieprawdopodobny pokazywany jako nieznany, ostrzeżenie przy długo otwartej sesji. |
| B9 | Progres pokazywał tylko ćwiczenia z biblioteki. | ✅ Lista z historii. |
| B10 | Sesja z usuniętego planu pokazywała surowe `Plan plan_17…`. | ✅ Nazwa planu zapisana w sesji / „Usunięty plan”. |

## Jakość

- Dodane testy jednostkowe (Vitest) dla logiki danych, w CI. Importy formatów z poprzednich wersji sprawdzane na plikach w `src/__fixtures__/`.
- Usunięty martwy kod: aliasy typów, nieużywane gettery store'a, stare helpery migracji, resztki push-backendu.
- Auto-backup porównuje referencje zamiast serializować cały stan przy każdym naciśnięciu klawisza.

## Znane ograniczenia (poza fazą 1)

- **Powiadomienie timera w tle** zależy od `setTimeout` na stronie. Gdy telefon uśpi PWA, przychodzi późno albo wcale. Niezawodna wersja wymaga serwera push.
- **Brak synchronizacji między urządzeniami.** Dane każdej osoby żyją tylko na jej telefonie.
- localStorage ma limit ~5 MB. Przy typowym tempie logowania to lata, ale docelowo IndexedDB.
- Eksporty JSON sprzed 1.0.15 nie zawierają planów ani własnych ćwiczeń. Po aktualizacji warto zrobić nową „Pełną kopię (JSON)”.
