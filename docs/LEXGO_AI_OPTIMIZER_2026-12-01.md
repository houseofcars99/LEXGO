# LEXGO AI Optimizer — wdrożenie 2026-12-01

## Co zmieniono

- **Nowe opracowania v2:** tryby FAST (jeden agent Legal Expert), STANDARD (Legal Expert + niezależny Legal Reviewer) oraz DEEP (także dwa wywołania, szersza analiza i większy budżet rozumowania).
- **Zgodność wsteczna:** wszystkie wcześniej utworzone opracowania `workflow_version=1` pozostają na pięciu etapach; migracja nie usuwa tekstu ani wyników.
- **Dobór modeli na serwerze:** FAST `gpt-6.1-terra`, STANDARD `gpt-6.2-sol` + recenzent `gpt-6.1-terra`, DEEP `gpt-6.2-sol` + `gpt-6.2-sol`. Nie wystawiono klientowi możliwości przesyłania własnego `model`; override wymaga osobnego sekretu serwera.
- **Telemetria** każdego pomyślnego modelowego wywołania (nawet jeśli wynik strukturalny jest uszkodzony, o ile dostawca zwrócił `usage`): input/output/cached/reasoning tokens, szacunkowe wydatki USD, model, etap i przypisanie do kancelarii/sprawy/użytkownika.
- **Ponowne użycie opisu sprawy:** `ai_case_context` to opis FIKCYJNEJ sprawy zapisany ręcznie przez admina; członek sprawy może go przeczytać i jawnie wstawić do formularza. Nic nie jest automatycznie pobierane z Storage.
- **Selektywna redakcja:** tabela `ai_draft_revisions` zapisuje oddzielne propozycje poprawek 30–3000 znaków; poprzedni projekt pozostaje niezmienny. Użytkownik może wybrać propozycje do podglądu/eksportu TXT. Gdy fragment występuje wielokrotnie, poprawka nie jest stosowana automatycznie.
- **Kontrola dostępu:** nowe tabele mają RLS. Przeglądarka nie może zapisywać wyników agentów, tokenów ani propozycji redakcji; robi to wyłącznie funkcja Edge po sprawdzeniu RLS użytkownika i sesji.
- **Lepszy błąd 429:** `insufficient_quota` jest odróżniane od `rate_limit`; klient nie musi zgadywać, czy doładować konto.

## Faktycznie wdrożone / niewdrożone

Wdrożono: trzy tryby pracy, rozdzielenie autora i recenzenta, dobór modeli, telemetrię, zapis ręcznego opisu fikcyjnej sprawy, wybiórcze poprawki, RLS i testy regresji.

Jeszcze **nie wdrożono**: OCR i czytania plików PDF/DOCX przez AI, automatycznej budowy bazy dowodowej, wyszukiwania prawnego ELI/SAOS, twardych limitów budżetu kancelarii, eksportu DOCX ani rzeczywistego "LEXGO Private" bez zewnętrznego API.

Nie ma zaimplementowanego modelu klasyfikacji dokumentów `gpt-6-luna`; będzie potrzebny przy odczycie/importowaniu akt. W bieżącej wersji FAST używa Terra, żeby ograniczyć ryzyko słabej jakości opracowania prawniczego.

## Szacunkowe ceny i telemetryka

Wartości `ai_usage_events.estimated_cost_usd` stanowią **szacunkowy koszt obliczony na podstawie zwróconych przez dostawcę tokenów**, a nie oficjalne rozliczenie.

Kalkulacja (ceny USD / 1 mln tokenów; Standard, bez długiego kontekstu, dodatkowych narzędzi, cache-write, regionalnych opłat, kosztów infrastruktury i podatków):

| Model | Input | Cached input | Output |
|---|---:|---:|---:|
| gpt-6-luna | $0.20 | $0.02 | $1.00 |
| gpt-6.1-terra | $1.00 | $0.05 | $5.00 |
| gpt-6.2-sol | $2.00 | $0.10 | $10.00 |

Cena źródłowa: https://developers.openai.com/api/docs/pricing (stan w dniu 2026-12-01).
**Cache-write** wymaga dodatkowego naliczania w przyszłości; obecny moduł zakłada brak dopłat i może niedoszacować kosztów w niektórych trybach. Jeśli provider nie zwróci `usage`, `estimate_available=false`.

Statystyki wyświetlane są za bieżący miesiąc z dostępnych dla konta spraw, a nie globalnie dla niewidocznych rekordów kancelarii; widok nie jest oficjalną fakturą ani panelem salda API OpenAI.

## Bezpieczeństwo i prywatność

- Obowiązuje **Alpha: tylko fikcyjne kazusy**. Nie wgrywaj rzeczywistych akt objętych tajemnicą zawodową.
- Zewnętrzny model zostaje włączany poprzez istniejące sekrety Edge `LEXGO_OPENAI_API_KEY` i `LEXGO_AI_ENABLE_EXTERNAL=true`. Nie wysyłaj ich do przeglądarki/repozytorium.
- `store:false` nie zapewnia automatycznie Zero Data Retention. Niezbędne niezależne warunki przetwarzania danych i audyt przed materiałami prawdziwymi.
- Backend nie ma narzędzi do wyszukiwania w sieci ani dostępu do plików Storage; wszelkie przepisy, sygnatury i tezy muszą zostać zweryfikowane.
- Poprawki pojedynczego fragmentu nie są objęte ponownym automatycznym audytem Legal Reviewer. Prawnik musi skontrolować zmienioną wersję.
- Testy SQL z rolą `authenticated` i transakcyjnym ROLLBACK potwierdziły brak zapisu telemetrii i poprawek przez klienta oraz izolację kontekstu sprawy przed użytkownikiem spoza sprawy.

## Testy

`npm test`: 7 jednostkowych testów dla modeli workflow, sumowania tokenów i bezpiecznego stosowania wybranych poprawek.

`npm run build`: kontrola poprawności frontendu.

**Ważne:** bez dostępu do aktywnego klucza API i próbnego fikcyjnego kazusu nie możemy potwierdzić realnego kosztu ani jakości odpowiedzi OpenAI. Backend wymaga testu integracyjnego z opłaconym API; dostępność modeli zależy od projektu API.
