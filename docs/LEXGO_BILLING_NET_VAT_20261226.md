# LEXGO – netto i VAT w ręcznych rozliczeniach

Aktualizacja: 26.12.2026.

- Przycisk zmieniono z „Wpisz istniejącą” na **„Wpisz rozliczenie”**.
- W formularzu ewidencji wpisuje się **kwotę netto**, wybiera **VAT 23%, 8%, 5%, 0% lub zw.**, a pod polami w czasie rzeczywistym pojawiają się **netto, VAT i brutto**.
- Kwota wpłacona pozostaje **kwotą brutto** (faktyczna wartość przelewu), a wpisanie kwoty przekraczającej brutto jest niedozwolone.
- Kwoty są liczone bez błędów binarnych liczb zmiennoprzecinkowych: frontend używa arytmetyki groszowej, a PostgreSQL wykonuje ponowne przeliczenie w triggerze BEFORE INSERT/UPDATE. Różnice wynikające z niespójnego klienta nie zmieniają kwoty brutto w bazie.
- Zapisywane kolumny: net_amount, vat_rate, vat_amount, gross_amount. Widok tabeli pokazuje brutto oraz mniejsze objaśnienie netto i VAT. Historia edycji rejestru pokazuje również te pola.
- Historyczne wpisy brutto bez danych o VAT pozostają niezmienione; podczas edycji wymagają jawnego uzupełnienia kwoty netto i stawki. Nie wprowadzamy fikcyjnej stawki na podstawie dawnego brutto.
- W przypadku stawki 0% lub zwolnienia formularz przypomina o sprawdzeniu podstawy prawnej. Nie wybiera stawek automatycznie.
- Projekty faktur i KSeF nie są zmieniane przez tę aktualizację. Sam wpis rozliczenia nie wystawia faktury VAT.
- Rozliczenia nadal pozostają dostępne wyłącznie administratorowi, z dotychczasową ochroną RLS i historią zmian.

Test SQL w Supabase w transakcji ROLLBACK potwierdził: 1000 zł netto, 23% VAT = 230 zł VAT i 1230 zł brutto. Testy JS w tests/billing-manual-net-vat.test.mjs sprawdzają stawki, zaokrąglenia, formularz, kompatybilność starych danych i przeliczanie po stronie serwera. 
