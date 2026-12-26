# LEXGO — Kalendarz i terminy reakcji na dokumenty (26.12.2026)

## Moduł „Kalendarz”
Dotychczasowe „Terminy” zastąpiono miesięcznym kalendarzem. Zaznaczone są:
- data zadania przypisanego użytkownikowi (administrator widzi zadania zespołu),
- daty procesowe z istniejącej tabeli deadlines,
- daty reakcji na dokumenty; pojawiają się automatycznie po przesłaniu dokumentu z uzupełnionym terminem,
- dodatkowe terminy i wydarzenia zespołu oraz prywatne wydarzenia użytkownika.

Można przełączać miesiące i filtrować wydarzenia, wybrać dzień, przeglądać przypisane pozycje, dodawać własne wydarzenia i edytować lub usuwać zapisane wydarzenia. Prywatne wydarzenia widzi tylko autor, termin zespołu widzą wszyscy pracownicy kancelarii. Reakcje na dokumenty są udostępniane w kalendarzu zespołu. Zastrzeżone finansowo rozliczenia nie są uwzględniane.

Przypomnienia są podglądem w aplikacji (bez e-mail i powiadomień push). Termin procesowy nadal wymaga weryfikacji osoby odpowiedzialnej i zachowuje istniejącą historię zmian.

## Dodawanie dokumentu
Przy wgrywaniu PDF/DOCX w „Dokumentach” można zaznaczyć „Dokument wymaga reakcji”. Pola:
- wymagana czynność (np. odpowiedź na pozew),
- faktyczna data doręczenia (opcjonalna),
- data wymaganej reakcji,
- źródło/uwagi.

Wysłanie i finalizacja przesyłki aktywuje trigger, który zapisuje odpowiadające wydarzenie w kalendarzu. Zmiana daty reakcji przy zapisanym pliku aktualizuje istniejące wydarzenie, bez duplikatów. Wyczyść datę, aby usunąć wydarzenie. Administrator może jawnie potwierdzić zweryfikowaną datę.

## Asystent terminu — ograniczona analiza tekstowa, bez OCR
Dostępna jest opcja wklejenia **fragmentu pouczenia lub zarządzenia** do lokalnego analizatora. Rozpoznaje wyraźne wskazania: „w terminie 14 dni od doręczenia”, „w terminie dwóch tygodni od otrzymania” oraz datę „do dnia DD.MM.RRRR”. Wylicza *wstępną* datę od podanej przez użytkownika daty rzeczywistego doręczenia, pokazuje cytowany fragment i listę zastrzeżeń.

- Nie odczytuje automatycznie treści całych PDF/DOCX ani skanów (OCR niedostępne).
- Nie wykorzystuje zewnętrznego modelu AI ani nie wysyła tekstu z pola do AI API.
- Nie rozstrzyga kwestii prawnych, nie uwzględnia wszystkich dni ustawowo wolnych, odmiennych zasad liczenia terminów, fikcji doręczenia i postępowań szczególnych.
- Nie wyznacza daty bez dowodu jawnego pouczenia albo daty doręczenia.
- Proponowana data wymaga zatwierdzenia przez prawnika; nie jest automatycznie uznawana za prawomocny termin.
- Do weryfikacji całych dokumentów można załączyć PDF/DOCX bezpośrednio w rozmowie z ChatGPT i podać datę doręczenia, tryb oraz zarządzenie sądu.

## Bezpieczeństwo
Migracja \`20261226134500_calendar_document_actions.sql\`:
- tabela \`calendar_events\` ze szczegółowym RLS dla własnych i zespołowych wydarzeń; termin związany z dokumentem nie może być bezpośrednio zmieniany przez klienta,
- dodatkowe kolumny \`case_documents.action_*\` bez ingerowania w treść plików,
- synchronizacja dokumentu i kalendarza przez transakcyjny trigger,
- edycja metadanych dokumentu tylko przez autora przesyłki lub administratora; zachowane niezmienne metadane plików,
- brak dostępu między kancelariami.

Test SQL w transakcji ROLLBACK potwierdził: tworzenie prywatnego wydarzenia przez pracownika, synchronizację dokumentu i terminu po finalizacji, aktualizację bez duplikacji, niewidoczność prywatnego wydarzenia dla administratora i brak dostępu do kalendarza osoby spoza kancelarii. W testach nie użyto prawdziwych danych klientów.
