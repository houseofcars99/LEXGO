# LEXGO — Zespół i rozliczenia (2026-12-25)

## Funkcje
- Nowa zakładka Zespół: lista osób, stanowiska, edycja profili, zaproszenia i usuwanie pracowników przez administratora.
- Role uprawnień: admin (szef kancelarii) oraz member (pracownik). Stanowiska zawodowe nie nadają automatycznie uprawnień.
- Zaproszenia: jednorazowy 64-znakowy losowy token, w bazie przechowywany jedynie skrót SHA256; adres zaproszenia jest weryfikowany z potwierdzonym adresem e-mail konta Supabase Auth; ważność 7 dni.
- Link zaproszenia administrator kopiuje i przekazuje osobiście. Nie ma jeszcze automatycznej wysyłki maili.
- Każdy pracownik ma osobne konto i pulpit. Widzi tylko własne zadania, może zmieniać ich status.
- Administrator przydziela zadania, zmienia przypisania i widzi wszystkie zadania kancelarii.
- Dostęp pracownika do konkretnej sprawy nadawany przez przydział jest automatycznie odbierany przy jego cofnięciu, jeśli nie istnieją inne przydziały. Ręczne nadania dostępu pozostają.
- Administrator widzi prywatny rejestr numerów faktur i rozliczonych wpłat; pracownicy nie mają dostępu do tabeli nawet przez API.

## Ograniczenia
- Moduł rozliczeń jest ręczną ewidencją. Nie wystawia faktur, nie generuje faktur PDF, nie sprawdza poprawności VAT ani nie integruje się z KSeF.
- Usunięcie z zespołu unieważnia członkostwo i odłącza zadania, ale nie usuwa indywidualnego konta Auth.
- Dotychczasowy LEXGO jest środowiskiem testowym; nie wprowadzaj rzeczywistych danych klientów przed audytem bezpieczeństwa, retencji, dostępu i MFA.
- Dalszy rozwój: automatyczne wiadomości e-mail, powiadomienia, raporty zadań, wielopoziomowe uprawnienia, wystawianie faktur.

## Testy
Test SQL z transakcyjnym ROLLBACK potwierdził: tworzenie zaproszeń przez administratora, akceptację przez użytkownika z potwierdzonym adresem, przydział zadań, odczyt wyłącznie własnych zadań, ograniczoną zmianę statusu, blokadę finansów, wycofanie dostępu do sprawy po przeniesieniu zadania i usunięcie członka zespołu. Dane próbne nie pozostały w bazie.