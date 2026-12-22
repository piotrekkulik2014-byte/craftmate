'use strict'
// Domyślne ustawienia (aplikacja zapisuje własne w ~/Library/Application Support/Craftmate/settings.json).
module.exports = () => ({
  server: { host: '', port: 25565, version: 'auto', lan: false, viewDistance: 12 },   // host: IP albo domena; lan: szukaj otwartego świata LAN (port sam); viewDistance: 12 | 8 | 6 chunków
  bot: { username: 'Craftmate', owner: '', obeyOthers: true, auth: 'offline', aliases: [] }, // auth: offline | microsoft
  // 3.5 drużyna: dodatkowe boty [{ username, mode: 'razem'|'osobno', auth, enabled, aliases, settings: { ai, behavior } }]
  skin: { mode: 'ai', variant: 'classic' }, // 3.6.7: skin bota z kontem Microsoft: 'ai' (robot Craftmate), 'plik' (data: base64 PNG), 'brak'
  legal: {}, // 3.6.4: { accepted: wersja dokumentów, at } – ustawia okno po akceptacji regulaminu i polityki prywatności
  privacy: { share: false }, // 3.6.4: udostępnianie danych o błędach – opcjonalne, domyślnie wyłączone (na razie nic nie wysyła)
  team: { sameSettings: true, greet: false, swarm: false, joinDelay: 5, bots: [] }, // 3.6.3: rój (do 20 botów w osobnych wątkach) tylko po włączeniu; // 3.5: powitanie na czacie publicznym tylko na życzenie (na cudzych serwerach wygląda jak spam)
  ai: {
    enabled: true,
    provider: 'ollama',          // ollama | openai | anthropic | claude-app (Claude w czacie przez folder-most)
    ollamaUrl: 'http://localhost:11434',
    localPower: 'balanced', // low | balanced | high – moc komputera dla modelu lokalnego
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    bridgeDir: '~/CraftmateBridge',
    model: 'gemma4:12b',
    maxRounds: 6,
    temperature: 0.3,
    thinking: { enabled: false, level: 'medium' }, // low | medium | high
    customPrompt: '',                              // własne instrukcje / charakter bota
    sessionNote: '',                               // doklejane do każdej rozmowy w tej sesji
    fallback: { enabled: false, provider: 'ollama', model: '' }
  },
  behavior: { statusMessages: true,
    noPrefixOwner: true,     // właściciel może pisać bez imienia bota
    whisper: false,          // odpowiadaj szeptem (/msg) temu, kto pisał
    alertsPublic: true,      // ostrzeżenia i tak na czat publiczny
    antiIdle: false,         // 3.5: po wyrzuceniu za bezczynność ruszaj się co kilka minut – obchodzi zasady serwera, więc tylko na życzenie
    idleWork: true,          // bez zadań: rób coś pożytecznego (lista, jedzenie, farma, drewno)
    replant: true,           // sadzonka w miejsce ściętego drzewa
    selfDefense: true,       // broni się przed graczem, który bije go drugi raz (właściciela nigdy); wyłączone = odchodzi i ostrzega
    itemMessages: true,      // „+10 białej wełny”, „o, dzięki!” za rzeczy od gracza
    checkpointEvery: 1,      // budowa: zapis postępu na dysk co tyle bloków (1 = najdokładniej, wolniej)
    leashFar: 100, leashNear: 60,
    ignorePlayers: [], chatPrefix: ['!']  // + nazwa bota i przezwiska
  },
  // Alfa: eksperymenty włączane niezależnie w aplikacji.
  lab: { v3: true, ollamaTools: false, pvp2: false, build2: false, instinct2: false, commands: false, goals29: true, channels29: true, kernel30: true, instinctpp: true }, // 3.0: nowe jądro (planer, kanały, trasy) domyślnie włączone
  app: { autoJoin: true, configured: false, devMode: false, webView: true, viewPort: 3007, viewRefreshMs: 3000, lang: 'auto', theme: 'auto', accent: 'grass', accentColor: '#46822d', motion: true, scale: 'm', density: 'normal', corners: 'normal', surface: 'soft', slimSide: false, tintSide: false, autoUpdate: true, updateRepo: 'piotrekkulik2014-byte/craftmate', updateChannel: 'main' }
})

// Katalog przełączników w zakładce Alfa + droga do 4.0 (odliczanie w aplikacji; pełny plan: PLAN-4.0.md)
module.exports.LAB = {
  // status: done (wydane) · next (następna – potwierdzona) · planned (planowane – może się zmienić)
  roadmap: { target: '4.0.0', steps: [
    { v: '3.0', what: 'Nowe jądro: planer celów, kanały akcji, trasy; walka, obrona, mapa wiedzy, miejsca głosem', status: 'done' },
    { v: '3.1', what: 'Bot uczy się w grze (umiejętności, lekcje, dziennik decyzji) + pierwszy nowy wygląd', status: 'done' },
    { v: '3.2', what: 'Craftmate: nowa nazwa, nowy wygląd, zakładki ułożone wg testu, motywy, języki (PL/EN/DE/ES), nowy kreator', status: 'done' },
    { v: '3.2.1', what: 'Koniec starej nazwy, nowa ikona, ładny instalator .dmg, więcej personalizacji, nowy podgląd', status: 'done' },
    { v: '3.2.5', what: 'Pełne tłumaczenie (PL/EN/DE/ES), moc komputera dla lokalnego AI, większy tekst bez przybliżania, porządki w pamięci świata', status: 'done' },
    // ideas = SUGESTIE do rozważenia, nic nie jest zatwierdzone (w aplikacji oznaczone „sugestia”)
    { v: '3.3', what: 'Optymalizacja: pomiary każdego modułu, jeden wspólny tick, szybsze szukanie bloków, rzadsze skany (cel: −40% CPU)', status: 'done',
      ideas: ['Szybki podgląd na localhoście: mapa rysowana w osobnym wątku, bez przycinania bota', 'Zakładka „Wydajność” w Alfie: ile ms zjada każdy moduł', 'Krótsze podpowiedzi dla modelu lokalnego (szybsze odpowiedzi)', 'Szybszy start aplikacji i mniejszy instalator'] },
    // 3.4.0 (kanał jasdeverp): poprawki zamiast nowości – plan przesunięty o jedną wersję, 4.0.0 bez zmian
    { v: '3.4', what: 'Poprawki: 18 zgłoszonych błędów (czat i polecenia, kanał aktualizacji, „Zatrzymaj”, rozłączenia po uśpieniu Maca, drzwi, okna, ucieczka, drzewa)', status: 'done' },
    // 3.5.0 (kanał jasdeverp): niezawodność + kilka botów w jednej aplikacji (prośba Jasia)
    { v: '3.5', what: 'Niezawodność i drużyna: test na prawdziwym serwerze przy każdym wydaniu, „Zgłoś problem” z paczką, kilka botów w jednej aplikacji i współpraca z botami innych graczy', status: 'done',
      ideas: ['Ucieczka z pułapek (zamknięcie w ziemi, woda przy nogach) – test w CI', 'Mniej rozłączeń: powód rozłączenia w zgłoszeniu i automatyczna naprawa znanych przyczyn', 'Status zawsze zgodny z tym, co bot naprawdę robi', 'Sprzątanie po budowie usuwa wszystkie bloki robocze'] },
    // 3.5.0 (main, 20.12): plan Piotrka – 3.6 strona, 3.6.5 Instinct++, 3.7 Windows, 3.9 koniec nowości, 4.0 publiczna beta
    { v: '3.6', what: 'Strona Craftmate na GitHubie: pobieranie (main – zalecane, jasdeverp – nightly, wersja deweloperska), regulamin i prywatność', status: 'done',
      ideas: ['Pobieranie zwykłymi plikami, starsze wersje na GitHubie', 'Regulamin i polityka prywatności w aplikacji', 'Sprawdzanie tłumaczeń przy każdym wydaniu'] },
    { v: '3.6.3', what: 'Rój: do 20 botów naraz, każdy w osobnym wątku, wchodzą na serwer po kolei', status: 'done',
      ideas: ['Limit botów zależny od pamięci Maca', '„Dodaj tyle botów” – kilka naraz z gotowymi nickami', 'Wspólne zajmowanie drzew i rud między wątkami'] },
    { v: '3.6.14', what: 'Instinct++: nauczony instynkt – znane prośby od razu, bez pytania modelu', status: 'done',
      ideas: ['Uczy się tylko z próśb, które naprawdę się udały', 'Szybsze jądro przy wielu botach naraz', 'Przyciski funkcji, które dopiero nadejdą'] },
    { v: '3.7', what: 'Wersja na Windowsa (potem Linux)', status: 'next',
      ideas: ['Instalator .exe z tym samym wyglądem', 'Wspólne ustawienia i pamięć świata między komputerami', 'Linux (AppImage) po Windowsie'] },
    // 22.12: plan Piotrka – ostatnie funkcje przechodzą do 3.8, 3.9 to nowe jądro, 3.9.1 zapomniane funkcje, potem tylko poprawki
    { v: '3.8', what: 'Tryb prosty i tryb eksperta w ustawieniach, zgłaszanie błędów za zgodą, ostatnie nowe funkcje', status: 'planned',
      ideas: ['Tryb prosty domyślnie – wszystkie ustawienia po włączeniu trybu eksperta', 'Rój: lekkie boty bez AI na jedno zadanie, rzeczy zawsze do skrzyni', 'Kody błędów i zgłaszanie błędów (także z pomocą AI) – tylko za zgodą', 'Instinct++ 2: własny mały model do grania – „Pobierz dodatkowy model”', 'Ostatnie nowe funkcje przed nowym jądrem'] },
    { v: '3.9', what: 'Nowe jądro od zera: szybsze, z mniejszą liczbą błędów i z nowymi funkcjami', status: 'planned',
      ideas: ['3.9.0: przepisane całe jądro – optymalizacja, usunięcie jak najwięcej błędów, nowe funkcje', '3.9.1: zapomniane funkcje', '3.9.x: potem już tylko poprawki, aż błędy znikną'] },
    { v: '4.0.0', what: 'Pierwsze publiczne wydanie (beta) dla wszystkich', status: 'planned',
      ideas: ['Własny silnik – nowe wersje Minecrafta bez czekania na Mineflayera', 'Menu tylko z gotowymi, sprawdzonymi funkcjami', 'Nazwa silnika do wybrania (np. Mindwalker / Cubemind)'] }
  ] },
  experiments: [
    { id: 'ollamaTools', name: 'Narzędzia modelu Ollama', desc: 'Ollama może przekazać botowi wywołania craftingu, ruchu i kopania jako funkcje. Zgodność zależy od wybranego modelu.', howto: 'Wybierz model Qwen3 i poproś o kilka pochodni. Sprawdź operację craft w podglądzie myślenia.' },
    { group: 'core', id: 'kernel30', name: 'Jądro 3.0: krótkie trasy i wyjście na powierzchnię (domyślnie wł.)', desc: 'Wyznacza krótkie trasy z wejściem i zejściem o blok. Jeśli zgubi drogę pod ziemią, może wykopać schody na powierzchnię.',
      howto: 'Wskaż cel za stopniem albo niską rampą. Zablokuj przejście podczas marszu i sprawdź, czy bot wyznaczy je ponownie.' },
    { group: 'core', id: 'instinctpp', name: 'Instinct++: nauczony instynkt (domyślnie wł.)', desc: 'Bot zapamiętuje prośby, które AI już raz rozwiązało i które naprawdę się udały. Gdy taka prośba wraca, robi ją od razu, bez pytania modelu – szybciej i bez zużywania limitu AI. Liczby z nowej prośby podmienia. Gdy coś nie wyjdzie, wraca do modelu.',
      howto: 'Poproś dwa razy o to samo, np. „zbierz 16 drewna” (AI musi być włączone). Za trzecim razem napisz „zbierz 8 drewna” i sprawdź w podglądzie myślenia, że odpowiedział Instinct++, a nie model.' },
    { group: 'core', id: 'goals29', name: 'Planer celów (domyślnie wł.)', desc: 'Po rozpoznaniu braku materiału, narzędzia, jedzenia, paliwa, podparcia lub drogi próbuje rozwiązać brak i wznawia ten sam krok. Zatrzymuje powtarzające się próby.',
      howto: 'Zleć plan ze sprawdzeniem materiału, którego bot nie ma, i kolejnym krokiem. Sprawdź, czy zdobędzie materiał przed wznowieniem.' },
    { group: 'core', id: 'channels29', name: 'Harmonogram akcji: je w marszu, tarcza (domyślnie wł.)', desc: 'Rozdziela nogi, ręce, patrzenie i czat. Niezależne akcje mogą działać naraz, a akcje używające tego samego kanału czekają na siebie. Odruch ma pierwszeństwo.',
      howto: 'Poproś o marsz z meldunkiem na czacie albo wskaż odległy cel głodnemu botowi z chlebem w ekwipunku. Sprawdź stan kanałów w podglądzie.' },
    { id: 'pvp2', name: 'Nowe PvP (walka z potworami)', desc: 'Łuk z wyprzedzeniem celu na dystans (creepery i szkielety z daleka), wybór celu po zagrożeniu (kto bije ciebie, creeper obok, łucznicy), odwrót, gdy wrogów jest za dużo jak na jego sprzęt. Graczy nadal nie atakuje.',
      howto: 'Daj botowi łuk i strzały, wieczorem stań przy nim i poczekaj na potwory. Patrz, czy strzela do creeperów z daleka i czy wybiera groźniejszy cel.' },
    { id: 'build2', name: 'Automatyczny wybór stylu i ulepszenia budowy', desc: 'Losuje styl i wymiary, gdy gracz nie poda stylu. Uzupełnia fundament i ponawia brakujące bloki.',
      howto: 'Napisz „zbuduj duży dom” na nierównym terenie. Sprawdź dobrany styl, fundament i uzupełnianie braków.' },
    { id: 'instinct2', name: 'Nowe instynkty', desc: 'Gdy grupa odcina odwrót i jest wolne miejsce nad głową, może zbudować słup do obrony; płonąc biegnie do wody obok; spadając z wysokości z wiadrem wody – ląduje w wodzie (MLG) i zabiera ją z powrotem.',
      howto: 'Noc na otwartym terenie z kilkoma zombie wokół (bot ma bloki ziemi/bruku); skok z wysokości z wiadrem wody w ekwipunku.' },
    { group: 'server', id: 'commands', name: 'Tryb kreatywny i komendy', desc: 'W trybie kreatywnym bierze bloki prosto z ekwipunku kreatywnego (nie zbiera materiałów). Gdy ma uprawnienia do komend (OP), buduje dom komendami /fill i /setblock – w kilka sekund, a potem sprawdza każdy blok i poprawia braki. Właściciel może też kazać mu użyć komendy (np. /summon, /time). Tylko na Twoim świecie: inni gracze komend przez bota nie wydają.',
      howto: 'Świat w trybie kreatywnym z kodami: /gamemode creative ' + '<nick bota> i /op <nick bota> (w LAN: „Zezwól na kody”). Napisz „zbuduj duży dom” i patrz, jak szybko stawia i czy niczego nie brakuje.' }
  ]
}
