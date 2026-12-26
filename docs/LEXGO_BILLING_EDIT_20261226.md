# LEXGO — Edycja rozliczeń i projektów faktur

Data aktualizacji: 2026-12-26.

## Edycja

W zakładce Rozliczenia administrator ma przy każdym wpisie przyciski **Edytuj** i **Historia**.

- Rejestr faktur wystawionych poza LEXGO (typ manual): można skorygować numer w *ewidencji*, nazwę kontrahenta, datę, termin zapłaty, walutę, kwotę brutto, kwotę wpłaconą i notatki. Zmiana wpisu w ewidencji NIE zmienia faktycznie wystawionej faktury ani jej statusu w KSeF. Korektę wystawionego dokumentu trzeba wykonać we właściwym trybie poza LEXGO.
- Projekty faktur (typ draft): można edytować dane nabywcy, numer NIP, daty, termin płatności, sposób płatności, uwagi, usługi, ilości, ceny netto, stawki VAT i podstawy zwolnienia / 0%. Przy zapisie serwer przelicza netto, VAT i brutto. Numer referencyjny PROJ/ROK/NNNNN pozostaje niezmienny. Projekt nie jest wystawiony w KSeF.
- Dane sprzedawcy nadal można zmienić przez przycisk **Dane sprzedawcy**. Podczas ponownego zapisywania projektu pobierany jest aktualny profil sprzedawcy.
- Można zmienić wysokość wpłaty bez przechodzenia do formularza edycji całego wpisu.

## Historia zmian i ochrona

Każda aktualizacja wpisu lub projektu tworzy w tabeli billing_invoice_change_log zapis z datą, identyfikatorem użytkownika oraz całymi migawkami wartości przed i po zmianie. Historia nie jest dostępna pracownikom kancelarii.

- RLS tabeli billing_invoices pozwala administratorowi na zwykłą edycję tylko wpisów manualnych.
- Edycja projektu przechodzi wyłącznie przez osobną funkcję update_billing_invoice_draft z autoryzacją is_admin, walidacją i ponownym przeliczeniem.
- Triggery zabraniają zmiany organizacji, autora, tożsamości wpisu, typu dokumentu i numeru projektu.
- Edycja posiada kontrolę współbieżności: porównanie updated_at zapobiega nadpisaniu zmian z innej sesji.
- Numery projektów pozostają referencyjne, bez wydawania faktury i bez integracji KSeF.
- Usunięcia i zmiany w innych modułach pozostają poza zakresem aktualizacji.

## Weryfikacja

Migracja w Supabase: billing_edit_audit_20261226. Baza potwierdziła istnienie dedykowanej polityki RLS, triggera audytowego i funkcji aktualizacji projektów. Testy regresji frontendu i mechanizmów edycji są w tests/billing-edits.test.mjs. Test end-to-end poprzez interfejs zalogowanego administratora pozostaje do weryfikacji po wdrożeniu. Nie używano prawdziwych danych klientów.
