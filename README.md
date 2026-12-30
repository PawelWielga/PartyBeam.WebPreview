# PartyBeam.WebPreview

Jeden tester PC dla gier PartyBeam. Strona uruchamia komponent TV i osobny kontroler każdego gracza. Gra komunikuje się przez przeglądarkowy most Game Contract v1. Tester nie ma listy obsługiwanych tytułów ani własnej kopii zasad którejkolwiek gry.

## Biblioteka online

Na [GitHub Pages](https://pawelwielga.github.io/PartyBeam.WebPreview/) domyślnie widzisz ostatnie udane buildy z main. Karta pokazuje wersję i skrót commita. Przycisk **GitHub Releases** przełącza na kanał testowy PartyBeam.GameCatalog. Jeśli brakuje poprawnego wpisu z main, tester pokazuje ostatnie zweryfikowane wydanie tej samej gry z kanału Test. Jeśli pobranie, weryfikacja lub start gry się nie powiedzie, tester próbuje kolejnych zweryfikowanych wydań tej gry od najnowszego do najstarszego. W widoku GitHub Releases pomija main. Każdą paczkę pobiera na żądanie. Start wymaga sygnału gotowości TV i wszystkich kontrolerów w ciągu 20 sekund. Po wyczerpaniu listy tester zgłasza błąd tej gry. Pozostałe gry nadal korzystają z main. Źródło widać na karcie i w selektorze gry. Tester zapamiętuje zastępstwo do odświeżenia strony lub pojawienia się nowego buildu. Po rozpoczęciu rozgrywki błąd nie przełącza wersji. Lokalna paczka o tym samym numerze wersji ma osobną pozycję.

Dla widoku GitHub Releases GitHub Actions sprawdza katalog w 17. i 47. minucie godziny oraz po zmianach testera. Skrypt sync.mjs pobiera tylko publiczne wydania wskazane przez kanał testowy, sprawdza ich długość, SHA-256, identyfikator i wersję. Synchronizacja sprawdza wszystkie wydania w kolejności indeksu Test i publikuje na Pages każdą poprawną paczkę. Pierwsza trafia na kartę gry, a pozostałe tworzą listę starszych wersji. Pomija wydania wycofane i wersje o niejednoznacznej tożsamości. Brak poprawnej wersji wyklucza tylko daną grę. Jeśli nie uda się zweryfikować żadnej gry lub uszkodzony jest cały katalog, dotychczasowe wdrożenie pozostaje dostępne. Wymuszenie aktualizacji jest możliwe przez ręczne uruchomienie workflow. Gry pozostają poza historią Git.

## Automatyczne buildy z main

W każdym repozytorium gry jeden plik `.github/workflows/preview.yml` wywołuje wspólny [workflow](.github/workflows/game-preview.yml) po pushu na main lub ręcznym uruchomieniu. Pierwsze zadanie buduje wskazany commit, testuje go i przekazuje artefakt przez GitHub Actions. Drugie uruchamia się na osobnym runnerze, sprawdza tożsamość gry, SHA-256, wersję i strukturę paczki. Tylko ten etap używa klucza publikacji. Błąd zatrzymuje aktualizację.

Gałąź [current](https://github.com/PawelWielga/PartyBeam.PreviewBuilds/tree/current) zawiera wyłącznie bieżące paczki i games.json. Każda publikacja zastępuje migawkę bez powiększania historii o binaria. Git sprawdza poprzedni identyfikator gałęzi, a równoległe aktualizacje ponawiają zapis. Numer uruchomienia danego workflow chroni przed nadpisaniem nowego buildu starszym. Zachowaj nazwę workflow i ciągłość numeracji. Po aktualizacji odśwież bibliotekę, trwająca gra nie jest przerywana. Oficjalne wydania są niezależne.

Nowa gra powinna używać nazwy repozytorium PartyBeam.Game.Nazwa i identyfikatora partybeam.nazwa zapisanego małymi literami. Skopiuj wyłącznie plik wywołujący z jednej z gier. Ustaw osobny klucz wdrożeniowy z prawem zapisu do PartyBeam.PreviewBuilds, a jego część prywatną umieść w sekrecie PREVIEW_DEPLOY_KEY gry. Klucz pozwala zmieniać wszystkie testowe paczki w tym repozytorium. Nie udostępniaj go kodowi budującemu. Repozytorium paczek ma wyłączone Actions. Do pierwszego uruchomienia wystarczy push na main. Nie trzeba dodawać wpisu w testerze.

## Uruchomienie lokalne

1. Otwórz `site/index.html` w aktualnym Chrome lub Edge. Nie potrzebujesz lokalnego serwera.
2. Przeciągnij własną niepodpisaną paczkę `.pbg` lub `.partybeam` z katalogu `artifacts` gry. Możesz zaznaczyć kilka paczek i potem przełączać je z listy.
3. Ustaw liczbę graczy. Zmiana liczby graczy lub gry rozpoczyna nową sesję. Numer nad kontrolerem wybiera gracza bez restartu.
4. Klikaj oryginalny kontroler gry. W grach z obsługą pada możesz też użyć klawiatury lub standardowych padów USB/Bluetooth. Pełny ekran obejmuje TV. Wyjdź klawiszem Esc.

Aby przetestować kolejną wersję, ponownie przeciągnij paczkę. Ta sama para identyfikatora i wersji zastępuje poprzednią paczkę w pamięci. Odświeżenie strony usuwa listę. Tester czyta pliki lokalnie i nie wysyła ich do GitHub Pages.

## Sterowanie

Klawiatura steruje wybranym graczem. Fizyczne pady są przypisywane według kolejności podłączonych standardowych urządzeń widocznych w przeglądarce. Naciśnij przycisk na padzie, aby przeglądarka go wykryła.

| Klawisze | Funkcja pada |
| --- | --- |
| Strzałki | Lewy drążek |
| Z lub spacja, X, C, V | A, B, X, Y |
| S, W | LT, RT |
| Q, E | LB, RB |
| Enter | Start |

Znaczenie przycisków określa gra. Sekcja **Jak grać** pobiera instrukcję z manifestu.

## Dodawanie gier

Korzystaj ze zwykłego procesu budowania i sprawdzania paczki w GameSdk. Nie dodawaj do gry kodu testera, osobnej strony startowej ani workflow dla Pages. Wszystkie zmiany hosta trafiają do tego projektu.

- Obsługiwany profil to niepodpisana paczka deweloperska v1, archiwa STORED tworzone przez GameSdk, kontrakt od 1.0.0 do wersji poniżej 2.0.0 i `onePhonePerPlayer`. Limit wynosi 128 MiB na paczkę, 64 MiB na plik i 256 MiB łącznie z zawartością komponentów.
- Tester obsługuje od 1 do 4 graczy w granicach manifestu. Wybiera `browserController`, gdy jest dostępny, w przeciwnym razie `androidController`. Bez deklaracji orientacji używa pionu.
- Obsługiwane są lokalne komponenty HTML z JS, CSS i plikami statycznymi wskazanymi ścieżkami w kodzie wynikowym, w tym typowy build Vite. Dynamiczne ścieżki, żądania sieciowe, workery, natywne API i zależności od konkretnego adresu strony mogą wymagać rozszerzenia testera.
- Host emuluje sesję, obecność połączonych graczy, czas lokalny, wejścia, projekcje i pamięć na czas sesji. Brak parowania telefonów, usług .NET, rzeczywistych opóźnień sieci i pomiaru wydajności TV. Wymagany żyroskop jest symulowany strzałkami lewo i prawo w kontrolerze. Czas i parametry łącza są symulowane.
- Otwieraj wyłącznie własne, zaufane paczki. Komponenty wykonują kod w osobnych ramkach z ograniczeniami sandbox i CSP. Kontrola struktury, CRC i SHA-256 nie potwierdza autora. Przed dystrybucją użyj pełnego sprawdzenia GameSdk i podpisów właściwych dla platformy.

## GitHub Pages

W osobnym repozytorium wybierz **Settings → Pages → Build and deployment → GitHub Actions**. Uruchom **Publish WebPreview** ręcznie lub wypchnij zmianę plików strony na `main`. Workflow publikuje sześć plików strony oraz zweryfikowane publiczne wydania i indeks. Nie umieszczaj w nim paczek, kluczy ani materiałów gier. Wszystkie ścieżki są względne, więc działa także adres z nazwą repozytorium w ścieżce.

## Testy i wersja przenośna

W katalogu projektu uruchom `node --test tests/*.test.cjs`. Testy korzystają z wbudowanych modułów Node.js. Polecenie `node portable.cjs` tworzy opcjonalny plik `PartyBeam-PC.html` do otwierania offline. Nie wymaga instalacji zależności.

Po zmianach w imporcie sprawdź na dwóch różnych paczkach wczytanie, prywatne widoki graczy, wejście z kontrolera, restart oraz ponowne wczytanie. Uszkodzony plik powinien zostać odrzucony bez zastępowania aktywnej sesji.

## Budowanie wersji z konkretnych commitów

W katalogu WebPreview uruchom poniższe polecenia w PowerShell. Potrzebne są Git, tar, Node.js 24 i npm. Buduj tylko zaufane rewizje, bo polecenia wykonują kod z repozytorium gry.

```powershell
node build-preview.mjs ../PartyBeam.Game.RacingLab artifacts HEAD
node build-preview.mjs ../PartyBeam.Game.Reflex artifacts HEAD
node build-preview.mjs ../PartyBeam.Game.Grimcellar artifacts HEAD
$builds = Get-ChildItem artifacts/*/*/preview.json | Select-Object -ExpandProperty FullName
node stage-previews.mjs artifacts/site $builds
```

Skrypt buduje wskazany commit w osobnym katalogu. Zamiast HEAD można podać pełny SHA z pusha. Gra udostępnia standardowe skrypty npm test, package i check:package oraz generuje jeden plik .pbg w dist lub artifacts. Etap składania strony wymaga nowego katalogu i dokładnie jednego preview.json na grę. Jeśli zgromadzisz kilka wersji, wybierz konkretne pliki. Udostępnij wyłącznie powstały katalog strony przez lokalny serwer HTTP. Żaden z tych skryptów nie wysyła plików do GitHub ani nie zmienia oficjalnych wydań.

