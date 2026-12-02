# FuelLog PWA – wersja 1.0

Prosta aplikacja PWA do rodzinnej ewidencji paragonów paliwowych.

## Co działa w tej wersji
- zdjęcie z aparatu lub galerii i lokalny OCR (Tesseract.js, języki polski + angielski);
- wstępne rozpoznawanie daty, rodzaju paliwa, litrów, ceny/l, kwoty, przebiegu, nazwy sieci i pozycji dodatkowych;
- formularz korekty przed zapisem;
- wspólny arkusz Google Sheets przez Google Apps Script;
- historia i podsumowanie wydatków;
- podstawowa obsługa PWA/offline dla plików interfejsu.

**Ważne:** OCR paragonów jest heurystyczny. Różne stacje drukują paragony w różny sposób. Zawsze sprawdź dane przed zapisem. Zdjęcie nie jest przechowywane ani wysyłane do Apps Script.

## A. Przygotowanie Google Sheets
1. Zaloguj się na konto Google, które będzie właścicielem arkusza.
2. Utwórz nowy arkusz, np. `FuelLog – tankowania rodzinne`.
3. Z menu `Rozszerzenia` wybierz `Apps Script`.
4. Otwórz plik `gas/Code.gs` z paczki i skopiuj całą jego zawartość do edytora Apps Script (zastępując przykładowy kod).
5. Zapisz projekt, np. jako `FuelLog`.
6. Wybierz funkcję `setup` z listy u góry i kliknij `Uruchom`. Za pierwszym razem Google poprosi o autoryzację. Zaakceptuj uprawnienia do arkusza.
7. Wróć do arkusza. Powinna pojawić się karta `Tankowania` z nagłówkami.

## B. Udostępnienie arkusza rodzinie
1. W arkuszu kliknij `Udostępnij`.
2. Dodaj adresy Google członków rodziny jako `Edytujący`.
3. W Apps Script wejdź w `Ustawienia projektu` → `Właściwości skryptu`.
4. Dodaj właściwość `ALLOWED_EMAILS`, a jako wartość wpisz dozwolone adresy oddzielone przecinkami, np. `osoba1@gmail.com,osoba2@gmail.com`.
5. Jeśli nie chcesz ograniczać listy e-maili, pomiń tę właściwość. Zalecane jest jej ustawienie.

## C. Wdrożenie Apps Script
1. W edytorze Apps Script kliknij `Wdróż` → `Nowe wdrożenie`.
2. Typ wdrożenia: `Aplikacja internetowa`.
3. **Wykonuj jako:** `Użytkownik uzyskujący dostęp do aplikacji internetowej` (ważne – nie wybieraj właściciela).
4. **Kto ma dostęp:** `Każdy użytkownik mający konto Google` (nazwy opcji mogą się nieznacznie różnić).
5. Kliknij `Wdróż`, przejdź proces autoryzacji i skopiuj adres kończący się na `/exec`.
6. Każdy członek rodziny musi być zalogowany na swoim koncie Google, mieć uprawnienia do arkusza i zaakceptować autoryzację przy pierwszym użyciu.
7. Jeśli zmienisz kod Apps Script, wybierz `Wdróż` → `Zarządzaj wdrożeniami` → edytuj wdrożenie i utwórz nową wersję.

**Uwaga dotycząca prywatności:** ta konfiguracja opiera dostęp do danych na kontach Google, uprawnieniach do arkusza i opcjonalnej allowliście. Nie publikuj arkusza jako publicznego. Nie wybieraj opcji „Każdy” bez logowania.

## D. Publikacja PWA na GitHub Pages
1. Zaloguj się na GitHub i utwórz nowe repozytorium, np. `fuellog-pwa`.
2. Ustaw repozytorium jako `Private` lub `Public`. Dla GitHub Pages dostępność zależy od planu i ustawień repozytorium; najprościej użyć repozytorium Public.
3. Wgraj wszystkie pliki z paczki, zachowując strukturę katalogów:
   - `index.html`, `app.js`, `style.css`
   - `manifest.webmanifest`, `service-worker.js`
   - katalog `icons`
4. Otwórz `Settings` → `Pages`.
5. W sekcji `Build and deployment` wybierz `Deploy from a branch`.
6. Wybierz gałąź `main` oraz folder `/ (root)`, następnie `Save`.
7. Po chwili GitHub pokaże adres strony, zwykle `https://TWOJ_LOGIN.github.io/fuellog-pwa/`.

## E. Pierwsze uruchomienie na iPhonie
1. Otwórz adres GitHub Pages w Safari.
2. Przewiń do sekcji `Ustawienia`.
3. Wklej adres `/exec` wdrożenia Apps Script.
4. Wpisz swój adres e-mail Google i kliknij `Zapisz ustawienia`.
5. Kliknij `Odśwież`. Zaloguj się na konto Google, jeśli pojawi się taka prośba, i zaakceptuj autoryzację.
6. W Safari kliknij `Udostępnij` → `Dodaj do ekranu początkowego` → `Dodaj`.
7. Na pozostałych iPhone'ach powtórz konfigurację, wpisując ten sam adres Apps Script i własny adres e-mail.

## F. Test
1. Zrób zdjęcie testowego paragonu (najlepiej z dobrym światłem i bez perspektywicznego przekrzywienia).
2. Sprawdź pola w formularzu. Popraw datę, paliwo, litry, cenę i kwotę.
3. Jeśli przebieg nie został odczytany, wpisz go ręcznie.
4. Kliknij `Zapisz w Google Sheets`.
5. Po chwili kliknij `Odśwież` i sprawdź, czy rekord pojawił się w historii i arkuszu.

## Ograniczenia pierwszej wersji
- Rozpoznawanie jest oparte na prostych regułach tekstowych; dokładność będzie zależała od układu paragonu i jakości zdjęcia.
- W tej wersji nie ma edycji ani usuwania już zapisanych rekordów.
- Przycisk zapisu wysyła żądanie do Apps Script, a następnie odświeża arkusz. Przy wolnym połączeniu daj mu kilka sekund i sprawdź arkusz, zanim ponowisz zapis, aby uniknąć duplikatu.
- Biblioteka Tesseract.js jest pobierana z CDN, więc pierwsze skanowanie wymaga internetu. Połączenie z arkuszem również wymaga internetu.
- Nie przechowujemy obrazu paragonu, tylko odczytane i zatwierdzone dane.
- Wartości OCR nigdy nie są pewne: przed zapisem sprawdzaj kwoty i ilość litrów.

## Struktura
- `index.html` – ekran aplikacji
- `style.css` – wygląd
- `app.js` – logika, OCR, formularz, komunikacja
- `manifest.webmanifest` – instalacja PWA
- `service-worker.js` – cache aplikacji
- `gas/Code.gs` – backend Google Apps Script
