# LEXGO

Pierwszy etap systemu dla kancelarii: oddzielne przestrzenie kancelarii, sprawy, zadania i terminy do zatwierdzenia.

## Uruchomienie

1. W osobnym projekcie Supabase LEXGO (`owuniutwaqevwbzjcqls`) uruchom `supabase/schema.sql` w SQL Editor. Wykonaj to tylko raz w pustym projekcie.
2. Skopiuj `.env.example` do `.env` i wpisz klucz publikowalny (`anon`/publishable). Adres projektu jest już uzupełniony. Nigdy nie umieszczaj klucza `service_role` w aplikacji lub repozytorium.
3. `npm install`, następnie `npm run dev`.
4. Załóż konto przez formularz, potwierdź e-mail, jeśli projekt tego wymaga, i utwórz kancelarię.

Migrację bazy uruchom przed pierwszym logowaniem.
Przy standardowym buildzie produkcyjnym Vite odczytuje też `.env.production`, które zawiera tylko adres projektu i klucz **publikowalny**. Są to wartości widoczne w aplikacji przeglądarkowej. Kluczy `secret` i `service_role` nie wolno tam umieszczać.

## Terminy

Termin jest zapisany razem z datą doręczenia, podstawą, fragmentem źródła, autorem i statusem weryfikacji. Obecny etap **nie ustala terminu automatycznie na podstawie AI ani przepisów**. Dopóki ten moduł nie zostanie zbudowany i sprawdzony, prawnik wprowadza datę ręcznie. Zatwierdzenie i korekta są odnotowywane. Terminy procesowe pozostają oddzielne od wewnętrznych dat wykonania zadań.

## Bezpieczeństwo

Każda tabela danych kancelarii ma RLS. Dostęp wymaga członkostwa w kancelarii, a dostęp do spraw i zadań zależy od przydziału lub roli administratora. To podstawa prototypu, wymagająca audytu bezpieczeństwa przed użyciem rzeczywistych akt klientów. Nie umieszczaj prawdziwych danych w tym etapie.

## Akceptacja zadań i kolory kalendarza

Rozszerzenie schematu: `supabase/task_reviews_calendar_preferences.sql`. W istniejącym projekcie LEXGO zostało już zastosowane. W nowych instalacjach uruchom je **po** głównym schemacie i modułach zespołu. Nie uruchamiaj go ponownie w tym samym projekcie.

Pracownik przydzielony do zadania może przekazać je do akceptacji wraz z notatką. Administrator zatwierdza lub zwraca do poprawy (z obowiązkowymi uwagami). Powrót do pracownika umożliwia ponowne przekazanie, a historia zdarzeń zachowuje każdą decyzję. Samo oddanie nie zmienia statusu na wykonane; robi to dopiero zatwierdzenie. Bezpośrednie aktualizowanie tabeli zadań zostało wyłączone dla klienta przeglądarkowego.

Każdy użytkownik kancelarii może ustawić w Ustawieniach indywidualne kolory ważności terminów. Domyślne: dziś/przekroczone #DC3545, 1–3 dni #FF6A00, 4–7 dni #EAB308, ponad 7 dni #3B82F6, wykonane #16A34A. Preferencje przechowuje Supabase, nie lokalna przeglądarka.

Wybór terminu reakcji na dokument jest ręczny; moduł nie korzysta z zewnętrznego API AI ani z automatycznych podpowiedzi dat.
