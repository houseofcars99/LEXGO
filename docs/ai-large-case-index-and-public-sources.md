# LEXGO AI — indeks pełnych akt i publicznych źródeł (2026-12-28)

## Dlaczego usunięto 160 stron / 120 tys. znaków?
Pierwotna wersja odczytywała PDF i wklejała tekst do jednego pola, ograniczając go do 160 stron i 120 tys. znaków. Obecnie załączniki są indeksowane osobno w Supabase: `ai_case_source_documents` (dokumenty) i `ai_case_source_pages` (każda strona PDF / fragment DOCX). Importer nie ma stałego limitu stron, liczby plików ani łącznej liczby znaków w indeksie. Wysyła strony partiami (8), więc już indeksowane strony nie są tracone, jeśli przeglądarka przerwie import.

Pliki źródłowe nie są jeszcze zapisywane w tym importerze jako oryginalne binaria — przechowujemy ich odczytany tekst, nazwę pliku i numer strony. Oryginał może zostać osobno dołączony w module Dokumenty. Nie utożsamiać kopii tekstowej z kompletnym obrazem akt.

Niezależne ograniczenia infrastruktury nadal istnieją: pamięć RAM urządzenia, limity pojedynczego wpisu Postgres, uprawnienia RLS, pojemność i transfer projektu, koszt AI. Przykładowo jeden ekstremalny PDF może nie przejść parsowania w danej przeglądarce; awaria pozostaje widoczna w UI.

## Jak AI wykorzystuje pełne akta?
Wszystkie odczytane strony są zapisywane (bez ucinania dokumentu). Przed każdym płatnym etapem AI `ai_retrieve_case_pages` wybiera maksymalnie 28 stron/fragmentów o tematyce zbliżonej do zlecenia. W promptach występują nazwy dokumentów i numery stron. Nie oznacza to przeczytania KAŻDEJ strony ani wykrycia każdej sprzeczności. Dokładna, kompletna analiza 500–1000 stron wymaga odrębnego, etapowego audytu wszystkich stron, OCR i weryfikacji wyników z testami prawniczymi. **Taka kompletna analiza wszystkich stron nie została jeszcze wdrożona.**

`ai_draft_runs.source_text` zachowuje limit 120 tys. znaków dla RĘCZNIE WPROWADZONEGO materiału, aby uniemożliwić przypadkowe, bardzo kosztowne jednorazowe żądania. Dla dowolnie obszernych akt używać indeksu dokumentów, a nie tego pola.

## OCR
OCR (Optical Character Recognition) zamienia obraz zeskanowanej strony w tekst. Obecny importer PDF analizuje warstwę tekstową; skany bez tekstu są oznaczane jako wymagające OCR. OCR (Tesseract.js, język polski i angielski) jest już wdrożony w przeglądarce; dokumenty wymagają kontroli jakości odczytu. Nie wolno przedstawiać strony skanowanej jako poprawnie odczytanej.

## Publiczne akty prawne i orzeczenia
- `legal_source_index` to wspólny dla kancelarii indeks PUBLICZNYCH metadanych z ELI i SAOS. Nie przechowuje komentarzy prawnoautorskich, danych klientów ani akt poszczególnych kancelarii.
- `lexgo-legal` dodaje metadane do indeksu po uwierzytelnionym wyszukiwaniu użytkownika.
- W UI pojawiła się zakładka „Indeks LEXGO”, bazująca na `legal_search_index` i pokazująca datę ostatniej kontroli metadanych.
- `scripts/sync-legal-index.mjs` umożliwia administratorowi partiami pobierać metadane `eli DU YEAR OFFSET PAGES`, `eli MP YEAR OFFSET PAGES`, `saos PAGE PAGES` z ich oficjalnych API. Skrypt jest idempotentny.
- `.github/workflows/legal-index-sync.yml` deklaruje codzienną synchronizację aktualnego roku ELI i początkowej partii SAOS. Aby działała, należy skonfigurować sekrety repozytorium: `LEXGO_SYNC_SUPABASE_URL`, `LEXGO_SYNC_SERVICE_ROLE_KEY`. Sekret service-role nigdy nie trafia do kodu klienta. Do pełnej kolekcji historycznej wymagane są dalsze kontrolowane przebiegi `scripts/sync-legal-index.mjs` z odpowiednimi numerami stron/lat. Niezależna synchronizacja ELI działa w bazie Supabase przez rozszerzenie HTTP i pg_cron, bez sekretów GitHub. GitHub Actions pozostaje opcjonalną alternatywą.
- Index metadata to NIE kompletna baza pełnych wersji prawnych, wykładni i komentarzy. Brak automatycznej konsolidacji wszystkich nowelizacji, orzeczeń NSA/WSA i CBOSA.
- Oficjalne źródła należy zweryfikować przed wykorzystaniem w piśmie. Potwierdzenie identyfikatora orzeczenia nie potwierdza prawdziwości cytowanej tezy prawnej.

## Bezpieczeństwo i prywatność
- `ai_case_source_documents`, `ai_case_source_pages` chronione przez RLS i `can_access_case`.
- Zwykli użytkownicy nie mogą modyfikować już zapisanych stron; importer może je usuwać kaskadowo wraz z dokumentem.
- Uwierzytelnione `ai_finalize_case_source` oznacza plik jako gotowy dopiero po zapisaniu wszystkich stron.
- Płatne żądania AI nadal korzystają z wcześniejszej rezerwacji budżetu; brak salda oznacza blokadę modelu.
- Produkcyjne przetwarzanie prawdziwych danych klientów wymaga wcześniejszego audytu poufności, polityki retencji, zabezpieczeń i testu izolacji kancelarii.


## Aktualizacja 2026-12-28
Wdrożono OCR (PL/EN), audyt każdej strony/segmentu z budżetem AI i wznowieniami oraz rzeczywistą synchronizację całego udostępnionego katalogu ELI (165 356 rekordów). Aktualny opis i ograniczenia: [OCR, pełny audyt i ELI](./ai-ocr-full-audit-eli-sync.md).
