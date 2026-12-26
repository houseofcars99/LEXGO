# LEXGO — struktura adresów i identyfikatory podmiotów prawnych

Data: 26.12.2026.

**Nowe pola adresowe:** ulica i numer, kod pocztowy (00-000), miejscowość.

- Klienci: osobne pola `street`, `postal_code`, `city`. Dotychczasowy `address` pozostaje zachowany, a nowe zapisy aktualizują także tekstowy adres łączony dla kompatybilności.
- Billing: osobne pola adresowe sprzedawcy (`billing_seller_profiles.street/postal_code/city`) i nabywcy (`billing_invoices.buyer_street/buyer_postal_code/buyer_city`).
- Nowy projekt faktury i edycja projektu: wybranie klienta w zakładce Rozliczenia wypełnia z jego kartoteki **ulicę, kod pocztowy i miejscowość**, wraz z nazwą, poprawnym NIP oraz KRS/REGON tylko dla spółki.
- Wpisz rozliczenie i edycja: ten sam wybór klienta oraz oddzielne pola ulicy, kodu i miejscowości.
- Sprzedawca, nabywca i klient: przełącznik **Osoba fizyczna** / **Spółka / osoba prawna**. Pola KRS i REGON pozostają widoczne, ale są wyłączone dla osoby fizycznej. Zmiana na osobę fizyczną czyści identyfikatory w formularzu. Zapis do bazy zabezpieczają również reguły CHECK i walidacja w triggerze.
- Podgląd A4 PDF: drukuje skomponowany adres stron z trzech pól, a KRS/REGON dla podmiotów mających te dane.
- Stare wartości `address` i stare migawki faktur nie zostały usunięte. Interfejs próbuje rozpoznać wyłącznie czytelne wzorce, nie zgaduje brakującego kodu pocztowego. Przy edycji starej kartoteki lub faktury brakujące elementy można dopisać.
- KRS i REGON nie są obecnie automatycznie weryfikowane w rejestrach urzędowych. Pozostają opcjonalne.
- Uwaga: projekty faktur **nie są wystawieniem w KSeF**. Moduł nadal służy wyłącznie do testów i wymaga audytu przed wprowadzaniem danych rzeczywistych.

**Weryfikacja:** Supabase migracja `structured_billing_addresses_20261226`; integracyjny test SQL z transakcyjnym ROLLBACK potwierdził przepisanie adresu i numerów na projekt, ich zachowanie przy edycji, serwerowy zakaz KRS u osoby fizycznej oraz izolację finansów od pracownika. Testy JS `tests/structured-company-billing.test.mjs` oraz istniejące regresje wykonywane przez CI.
