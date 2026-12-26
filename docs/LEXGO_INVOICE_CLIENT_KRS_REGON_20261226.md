# LEXGO — KRS, REGON i kontrahenci z kartoteki w projektach faktur

Data: 26.12.2026.

- W **Klienci** dodano opcjonalny adres, KRS (10 cyfr) i REGON (9 lub 14 cyfr). Dane dostępne z dotychczasowymi uprawnieniami zespołu. NIP/identyfikator pozostawiono bez zmian.
- W **Rozliczenia → Dane sprzedawcy** dodano opcjonalne KRS i REGON. Są zapisywane w profilach sprzedawcy.
- W **Nowy projekt faktury** i **Edytuj projekt** dodano wybór klienta z kartoteki kancelarii. Po wyborze uzupełniają się nazwa, adres, prawidłowy NIP (gdy kartoteka zawiera NIP), KRS i REGON. Wszystkie pola można poprawić dla konkretnego projektu bez zmieniania kartoteki.
- KRS/REGON sprzedawcy i nabywcy są umieszczane na **podglądzie PDF**. Snapshot zapisany z projektem zachowuje dane stron. Ponowna edycja projektu zachowuje powiązanie z klientem, umożliwia zmianę identyfikatorów i ponownie pobiera profil sprzedawcy.
- W **Wpisz rozliczenie** również można wybrać istniejącego klienta, uzupełnić dane oraz powiązać wpis z jego kartoteką. Widok tabeli pokazuje KRS i REGON przy kontrahencie, gdy występują.
- Powiązanie z klientem jest opcjonalne. Ręczne wprowadzanie kontrahenta nadal działa bez konta w kartotece.
- W SQL dodano zabezpieczenie: client_id musi wskazywać klienta **tej samej kancelarii**. Pracownicy nadal nie mogą odczytywać ani edytować rozliczeń i faktur. Kartoteka Klienci nadal jest wspólna dla zespołu.
- KRS oraz REGON są przechowywane jako tekst, co chroni początkowe zera; sprawdzany jest format liczbowy i długość. System nie pobiera jeszcze danych z KRS/GUS i nie potwierdza ich poprawności w rejestrach państwowych.
- Projekty faktur nadal pozostają **niewystawionymi dokumentami roboczymi**, bez wysyłania do KSeF; wydruk PDF tego nie zmienia.

## Testy

Próba SQL dla zalogowanego administratora w transakcji ROLLBACK potwierdziła utworzenie i edycję projektu z wybranym klientem, utrwalenie danych nabywcy i sprzedawcy oraz brak dostępu pracownika do billing_invoices. Druga próba potwierdziła powiązanie rozliczenia ręcznego, zapis historii i zablokowanie obcego lub nieistniejącego client_id. Testy JS znajdują się w tests/invoice-contractors-registry.test.mjs. Nie zapisano żadnych rzeczywistych danych klientów w testach.
