# LEXGO AI — OCR, etapowa analiza wszystkich stron oraz pełny indeks ELI
Stan: 2026-12-28

## OCR — jak działa
- `src/AiDocumentImporter.jsx` korzysta z PDF.js, a jeśli strona ma mało rozpoznawalnego tekstu, uruchamia w przeglądarce `tesseract.js` (polski i angielski).
- Rozpoznawanie OCR i rasteryzacja odbywają się na komputerze użytkownika. Przy pierwszym OCR biblioteka może pobrać z CDN pliki wykonywalne i modele językowe; nie wysyła tam obrazu dokumentu.
- W Supabase `ai_case_source_pages` zachowujemy tekst, numer strony, `ocr_method` i `ocr_confidence`. Nieczytelne strony dostają jawne oznaczenie, nie są pomijane.
- OCR nie rozumie automatycznie treści tabel, pieczątek i odręcznych notatek; kwoty, daty i nazwiska trzeba sprawdzić. Bardzo duże skany obciążają pamięć komputera.
- Nie ograniczamy importu PDF do 160 stron ani łącznej treści akt do 120 tys. znaków. Techniczne limity bazy, pamięci i pojedynczego dokumentu nadal obowiązują.

## Audyt wszystkich stron
- `ai_case_audit_jobs`, `ai_case_audit_entries`, `ai_case_audit_batches`: prywatny indeks audytu kancelarii z RLS. Każda strona PDF ma wpis; wyjątkowo długie strony są dzielone na kolejne, nieucięte segmenty po 12 tys. znaków.
- Przez `ai_begin_full_case_audit` użytkownik tworzy audyt po wyraźnej zgodzie na przesłanie danych do modelu.
- `audit-next` w `lexgo-ai` pobiera do 4 stron/segmentów, korzysta z serwerowej rezerwacji budżetu i zapisuje osobny raport z odsyłaczami do dokumentów. Po awarii można wznowić nieprzetworzone segmenty.
- W interfejsie `AiFullCaseAudit.jsx` jest postęp, lista raportów i przycisk zatrzymania po bieżącej partii. Pętla działa **tylko przy otwartej karcie użytkownika**; po 60 partiach zatrzymuje się i można ją wznowić. Nie ma ukrytej pracy w tle.
- Po zakończeniu pełnego audytu podczas sporządzania pisma funkcja `ai_retrieve_audit_findings` wyszukuje istotne raporty, razem z `ai_retrieve_case_pages`. To ułatwia wykorzystanie dowodów, ale generowany projekt nadal musi być zweryfikowany przez prawnika.
- Audyt nie daje gwarancji odnalezienia wszystkich sprzeczności ani że każdy fragment raportu znajdzie się w finalnym piśmie.
- System nie uruchamia płatnych wywołań, jeżeli portfel kancelarii nie ma wystarczających środków.

## ELI — faktycznie przeprowadzona synchronizacja
- Oficjalne API: `https://api.sejm.gov.pl/eli/acts/{DU|MP}/{rok}`.
- Synchronizator `app_private.lexgo_sync_eli_year` używa **kanonicznego identyfikatora ELI** (istotnego dla historycznych duplikatów numerów Monitora Polskiego) i aktualizuje publiczną tabelę `legal_source_index`.
- Jednorazowo zsynchronizowano **wszystkie roczniki dostępne w katalogu API**. Po zakończeniu początkowej synchronizacji indeks zawierał 165 356 rekordów: DU 98 363 (1918–2026) i MP 66 993 (1930–2026).
- Dwa aktywne zadania `pg_cron`: `lexgo-eli-current` codziennie aktualizuje bieżący rok; `lexgo-eli-maintenance` codziennie odświeża partię historycznych roczników (i dopisuje nowe, jeśli się pojawią). Oba nie wymagają sekretów GitHub Actions.
- Index zawiera metadane, tytuł, datę, status, identyfikator i link do publikatora. **Nie zawiera pełnych historycznych ani aktualizowanych wersji wszystkich artykułów ustaw.** Automatyczna konsolidacja nowelizacji i pełnotekstowe wyszukiwanie przepisów nadal wymagają osobnego etapu.
- Kodeksy i ustawy w rzeczywistych sprawach należy sprawdzić na właściwy dzień, a orzecznictwo zweryfikować u źródła.

## Testy i ograniczenia
- Zweryfikowano instalację schematu OCR/audytowego, skuteczne wdrożenie funkcji `lexgo-ai` oraz poprawny build na Vercel.
- Zweryfikowano realny HTTP 200 na API ELI, roczniki, wpisy, listy synchronizacji i funkcję rotacyjnego odświeżania.
- Nie przeprowadzono end-to-end OCR na skanach reprezentatywnego pozwu ani pełnego, płatnego audytu kilkuset stron. Nie należy traktować modułu jako już prawnie zweryfikowanego narzędzia do przetwarzania tajemnicy zawodowej. Przed produkcyjnym wykorzystaniem rzeczywistych akt trzeba przeprowadzić testy jakości, bezpieczeństwa, retencji i powierzenia przetwarzania danych.

## Gdzie w aplikacji
LEXGO AI → wybrana sprawa → **Zaindeksuj akta PDF/DOCX** (OCR włączone) → **Pełny audyt wszystkich stron akt** → wygeneruj pismo (FAST/STANDARD/DEEP), używając ustaleń z audytu.
