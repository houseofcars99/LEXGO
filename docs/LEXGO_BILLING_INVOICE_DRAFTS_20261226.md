# LEXGO — Generator projektów faktur (2026-12-26)

## Cel i zakres
Administrator kancelarii w zakładce Rozliczenia może:

1. Uzupełnić dane sprzedawcy (nazwa, adres, NIP, konto bankowe).
2. Zbudować projekt dokumentu: nabywca, adres, NIP opcjonalny, daty, termin zapłaty, sposób zapłaty, wiele pozycji usług, ilości z dokładnością do 3 miejsc, ceny netto z dokładnością do 2 miejsc, VAT 23/8/5/0/zw. Dla 0/zw wymagana jest podstawa prawna (do ręcznej weryfikacji).
3. Zobaczyć wartości netto, VAT i brutto oraz podział VAT według stawek. Obliczenia wykonuje frontend bez błędów float (jednostki groszy, arytmetyka BigInt), a backend ponownie przelicza wartości z użyciem PostgreSQL numeric.
4. Zapisać projekt w dotychczasowym, prywatnym rejestrze faktur. Serwer atomowo nadaje **numer referencyjny** PROJ/ROK/NNNNN. Numer ten NIE jest numerem faktury wystawionej.
5. Otworzyć podgląd A4 i użyć systemowego okna drukowania Safari/Chrome → „Zapisz jako PDF”. Dokument ma widoczny znak **PROJEKT · NIE WYSTAWIONO · NIE WYSŁANO DO KSeF**.
6. Nadal ręcznie rejestrować faktury wystawione w innym systemie (bez zmian). Tylko te rzeczywiście wystawione faktury są uwzględniane w saldzie należności. Projekty nie są należnościami.
7. Tylko administrator może widzieć lub generować projekty i edytować profil sprzedawcy (Postgres RLS i kontrola w RPC).

## Ważne ograniczenia (prawo i produkt)
- **Brak integracji z KSeF 2.0**. Obecny generator NIE wystawia prawnie faktur ustrukturyzowanych. W Polsce obowiązek stosowania KSeF dotyczy większości podatników od 2026 r., z wyjątkami; szczegóły: https://ksef.podatki.gov.pl/informacje-ogolne-ksef-20/zakres-obowiazkowego-ksef/
- Numery PROJ/... służą wyłącznie do identyfikacji projektu. Przekazanie do właściwego systemu wystawienia (KSeF lub przewidziana prawem alternatywa) należy do osoby uprawnionej.
- Weryfikacji przez człowieka wymagają: podmiot wystawiający, obowiązki podatkowe, reżim VAT, stawki i podstawy stawki 0/zw, poprawność nabywcy, data sprzedaży, metody płatności, szczególne rodzaje faktur, KSeF i prawa klienta.
- Wersja Alpha: nie wprowadzaj rzeczywistych danych klientów, dopóki nie skończymy audytu ochrony danych i tajemnicy zawodowej.
- Drukowanie jest realizowane przez przeglądarkę, nie przez zewnętrzną bibliotekę PDF; w Safari wybierz Drukuj → PDF → Zapisz jako PDF.
- W tej iteracji projekty są tylko w PLN. Istniejący rejestr manualny nadal wspiera PLN/EUR/USD.
- Zapisane projekty mają nieredagowalny w UI snapshot treści. Po korekcie przygotuj nowy projekt; po wdrożeniu KSeF będą potrzebne właściwe procedury korekt.
- System nie obsługuje jeszcze pełnego wystawiania dokumentów, faktur zaliczkowych/korygujących, XML FA(3), podpisów, nadawania uprawnień, certyfikatów ani numeru KSeF.

## Bezpieczeństwo i testy
- Tabela billing_seller_profiles i tabela billing_invoices mają RLS admin-only. RPC create_billing_invoice_draft wymaga auth.uid() administratora, działa na serwerze, zamyka transakcję atomowo, weryfikuje liczbę pozycji, zakresy, stawki, daty i NIP nabywcy w formacie cyfr.
- Tabela liczników nie jest dostępna poprzez klienta.
- SQL test w transakcji i ROLLBACK potwierdził: 144,58 PLN dla pozycji (100 PLN × 23% + 2 × 9,99 PLN × 8%); dane sprzedawcy są utrwalane w projekcie; pracownik i osoba spoza kancelarii nie mogą odczytać ani tworzyć projektów.
- Testy jednostkowe arytmetyki groszowej i NIP w Node.js (npm test) oraz testy budowy frontendu (npm run build).
- Żadne fikcyjne dane z testu nie pozostają w bazie.
