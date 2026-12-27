# LEXGO AI — zasady zabezpieczenia kosztów (2026-12-27)

## Status
- Budżet każdej kancelarii jest domyślnie **0 USD i nieaktywny**; żaden model nie uruchomi się bez serwerowej rezerwacji.
- Wszystkie wywołania etapów FAST / STANDARD / DEEP i poprawki fragmentów przechodzą przez `meteredCall` w `supabase/functions/lexgo-ai/index.ts`.
- Kancelarie nie mogą tworzyć kredytów ani modyfikować sald. RPC finansowe są wykonywalne wyłącznie dla `service_role`.
- Klient widzi kwotę pozostałego budżetu; budżet jest wspólny dla zespołu kancelarii.
- Dostępny budżet jest w **mikrodolarach USA (micro-USD)**: 1 USD = 1 000 000 jednostek. To koszt dostawcy, nie cena sprzedaży kredytów w PLN.
- `monthly_limit_micro_usd` ogranicza łączne rezerwacje i koszty w bieżącym miesiącu UTC, a `available_micro_usd` to pozostały portfel przedpłaconych środków.
- Doładowania nie wygasają automatycznie; miesięczny limit odnawia się co miesiąc (UTC).

## Przepływ
1. Serwer wyznacza pesymistyczny koszt wywołania na podstawie bajtów wejścia, limitu wyjścia i zatwierdzonego cennika modelu.
2. Funkcja `ai_budget_reserve` blokuje wiersz portfela, atomowo rezerwuje środki i sprawdza limit miesięczny.
3. Brak salda, nieaktywny portfel albo przekroczenie limitu powoduje `AI_BUDGET_EXHAUSTED`; OpenAI API NIE jest wywoływane.
4. Po udanym wywołaniu `ai_budget_capture` rozlicza koszt według tokenów i zwraca nadwyżkę rezerwacji. Przekroczenie rezerwacji jest zapisywane jako `overrun_micro_usd` do audytu.
5. Przy jednoznacznej odmowie dostawcy bez naliczenia tokenów `ai_budget_cancel` zwalnia rezerwację.
6. Przy timeoutach i niepewnym stanie naliczenia `ai_budget_mark_uncertain` pozostawia środki zablokowane; operator rozlicza takie pozycje `ai_budget_reconcile_uncertain` po weryfikacji kosztów u dostawcy.

## Przyznawanie budżetu
- `ai_budget_credit(org, amount, external_ref, monthly_limit, note)` można wywołać WYŁĄCZNIE po zweryfikowaniu płatności przez zaufany webhook/serwis; nie wystawiać tej operacji użytkownikom.
- `external_ref` musi być unikalnym identyfikatorem potwierdzonej transakcji; powtórzenie nie może drugi raz zwiększyć salda.
- Kwoty pakietów w PLN, przeliczanie waluty, VAT, webhooks Stripe, anulowania i zwroty: **niezaimplementowane**. Przed produkcyjną sprzedażą potrzebna jest integracja rozliczeniowa.
- Bez wdrożenia systemu płatności nie kredytować automatycznie kont nowych kancelarii.

## Monitorowanie
- Regularnie przeglądać `ai_budget_reservations` w stanie `uncertain` i z `overrun_micro_usd > 0`.
- Kontrolować sumę `ai_usage_events.estimated_cost_usd` vs faktyczne rachunki OpenAI; aktualizować stałe `PRICING` przy zmianach stawek/modeli.
- Ustawić niezależny limit wydatków projektu OpenAI jako drugi bezpiecznik — sama rezerwacja to nie gwarancja zerowego ryzyka, np. przy zmianie stawek, timeoutach lub różnicy w rozliczeniu.
- Przed użyciem prawdziwych materiałów spraw poddać moduł niezależnej kontroli bezpieczeństwa i prywatności.

## Tabele
- `ai_budget_wallets`: saldo i limit kancelarii
- `ai_budget_reservations`: rezerwacje, zużycie, stany niepewne
- `ai_budget_grants`: niezmienny rejestr przyznanych środków
- `ai_usage_events`: rejestr tokenów i szacowanych kosztów z AI
