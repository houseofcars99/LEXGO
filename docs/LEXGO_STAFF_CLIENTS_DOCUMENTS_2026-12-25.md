# LEXGO — współdzieleni klienci i dokumenty dla pracowników

Wdrożenie 2026-12-25. Zakres w obrębie jednej kancelarii (organization_id):

- Każdy członek zespołu (admin i member) widzi wszystkie kartoteki klientów i ich dane kontaktowe.
- Każdy członek zespołu może utworzyć i edytować kartotekę klienta; istniejący trigger blokuje zmianę organization_id, id i autora.
- Każdy członek zespołu widzi listę spraw kancelarii na potrzeby wyboru dokumentów.
- Każdy członek zespołu może przeglądać, pobierać i dodawać PDF/DOCX do dowolnej sprawy własnej kancelarii. Pliki nadal pozostają w prywatnym bucket Supabase Storage. Wpisy dokumentów i pliki należące do innych kancelarii pozostają odizolowane przez RLS.
- Uprawnienia zadań **nie zostały poszerzone**: pracownik nadal widzi i oznacza własne zadania, przydzielanie pozostaje dla administratora.
- Wydatki oraz faktury: RLS tabeli billing_invoices niezmienny i nadal tylko dla administratora; nawigacja pracownika ukrywa Rozliczenia.
- Brak uprawnienia do usuwania klientów lub dokumentów z UI; wersja nie wprowadza masowego kasowania plików.
- System pozostaje w trybie Alpha — wyłącznie fikcyjne dane do czasu audytu poufności i zgodności z RODO oraz obowiązkami tajemnicy zawodowej.

Weryfikacja: test SQL w transakcji ROLLBACK jako aktualny członek zespołu. Członek widzi wszystkich klientów, wszystkie sprawy i gotowe dokumenty kancelarii, może utworzyć/edytować klienta, utworzyć/dokończyć rekord dokumentu, ale nie odczytuje ani nie tworzy faktury testowej. Obcy użytkownik nie ma dostępu do klientów ani metadanych i plików Storage. Po teście nie pozostały żadne nowe dane.

Aktualizacja interfejsu: ClientsWorkspace pokazuje pełną kartotekę i edycję dla pracownika; DocumentsWorkspace widzi wszystkie sprawy dzięki nowemu RLS, nie wymaga przydziału zadania.
