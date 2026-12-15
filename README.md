# 🎄 Pubquiz

Een live pubquiz voor op een groot scherm. Teams scannen een QR-code en spelen mee op hun telefoon; jij bedient alles vanaf je laptop of je eigen telefoon. Gemaakt voor een kerstquiz, maar met eigen vragen, thema's en een eigen logo geschikt voor elke quizavond: bedrijfsuitje, vereniging, familie of kroeg.

*A live pub quiz app (Dutch interface): big screen + team phones + quizmaster controls, running on Cloudflare Workers. Deploy your own copy with the button below.*

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/Maxvdburg/pubquiz)

![Aanmelden met de QR-code](docs/join.jpg)

| Meerkeuzevraag | Open vraag met omschrijving |
|---|---|
| ![Meerkeuzevraag op het grote scherm](docs/mc.jpg) | ![Open vraag op het grote scherm](docs/story.jpg) |

| Beheer op de laptop | Teamtelefoon en beheer op je telefoon |
|---|---|
| ![Beheerscherm](docs/beheer.jpg) | ![Telefoons](docs/telefoons.jpg) |

## Wat kan het?

- **Groot scherm** (`/scherm`): openhaard, QR-code om aan te melden, een spelregels-slide, vragen met timer, muziek, foto's, antwoorden bespreken, tussenstanden en een eindstand met podium.
- **Teams** (`/`): één telefoon per team, teamnaam kiezen en antwoorden. Valt een telefoon uit, dan komt het team na herladen gewoon terug.
- **Quizmaster** (`/beheer` op de laptop, `/mobiel` op je telefoon): vragen doorklikken, timer, volume van radio en fragmenten, antwoorden goed- of afkeuren (ook op mobiel direct onder de vraag), een antwoord groot uitlichten, bonuspunten en opnieuw beginnen.
- **Jury** (`/jury`) en **redactie** (`/redactie`): helpers die antwoorden beoordelen of samen met jou vragen maken, elk met een eigen pincode.
- **Vraagtypes**: open vraag, meerkeuze, schatting, twee antwoorden, en *wie is ouder?* (twee nummers of een nummer tegen een persoon; de app rekent zelf).
- **Slim nakijken**: kleine typfouten worden goedgekeurd, twijfelgevallen krijgen een ⚠️ en keur je met één tik goed.
- **Muziek**: mp3 of YouTube per vraag met start- en stopseconde, plus achtergrondmuziek (kerstradio, YouTube-mix of eigen mp3's) die stil blijft zolang er een vraag met muziek op het scherm staat. Het volume van de radio (vanaf 1%) en van de fragmenten regel je los, vanaf de laptop of je telefoon.
- **Foto's groot op het scherm**: een vraag met afbeelding krijgt een compacte kop en de foto vult de rest van het scherm. De foto staat ook in het beheer, op `/mobiel` en bij de jury.
- **Wie zoeken we?**: persoonsvragen met foto. Kies in de redactie man of vrouw en een team, dan wordt de vraag vanzelf *Welke mannelijke collega zoeken we? (Finance)*. Met een schakelaar per team zet je het team achter de vraag aan of uit.
- **Testmodus**: één venster met het grote scherm, twee telefoons en nep-teams, in een aparte testkamer. Getest met 40 teams tegelijk.
- **Thema's**: Klassiek, Kerstnacht, Noorderlicht en Neon disco, plus een **eigen logo** dat je zelf uploadt.
- **Altijd een winnaar**: bij gelijke punten wint het team dat in totaal het snelst antwoordde.
- Er zit een complete **kerstquiz** in om mee te beginnen (films, muziek, kerstweetjes). Alles is aan te passen.

## Live zetten

Je zet een eigen exemplaar op je eigen (gratis) Cloudflare-account. Jouw vragen, foto's en teams blijven daar; er gaat niets naar mij of naar iemand anders.

### Optie 1: met de knop (± 5 minuten)

1. Klik op **Deploy to Cloudflare** hierboven.
2. Log in bij Cloudflare of maak gratis een account aan, en koppel je GitHub-account. Cloudflare zet een kopie van deze code in je eigen GitHub.
3. Vul bij **ADMIN_PIN** een pincode in. Daarmee log je in op `/beheer` en `/mobiel`. Kies iets dat niet makkelijk te raden is.
4. Klik op **Deploy**. Na een minuutje krijg je een adres zoals `https://pubquiz.<jouw-naam>.workers.dev`.
5. Open dat adres + `/beheer`, log in met je pincode en kijk rond. Begin met de 🧪 **Testmodus**.

### Optie 2: laat Claude het doen

Heb je [Claude Code](https://claude.com/claude-code) of een Claude-omgeving met toegang tot een terminal? Plak dan bijvoorbeeld:

> Zet de pubquiz-app van https://github.com/Maxvdburg/pubquiz live op mijn Cloudflare-account. Clone de repo, installeer de afhankelijkheden, log in met `npx wrangler login`, vraag mij om een beheerpincode en zet die als geheim `ADMIN_PIN`, deploy met `npx wrangler deploy` en geef me daarna de links naar `/scherm`, `/beheer` en `/mobiel`.

Claude kan daarna ook je vragen invullen, een eigen thema maken of de app aanpassen.

### Optie 3: zelf met de terminal

Je hebt [Node.js](https://nodejs.org) (versie 22 of nieuwer) en een Cloudflare-account nodig.

```bash
git clone https://github.com/Maxvdburg/pubquiz.git
cd pubquiz
npm install
npx wrangler login              # opent de browser om in te loggen bij Cloudflare
npx wrangler secret put ADMIN_PIN   # kies je beheerpincode
npx wrangler deploy
```

Lokaal proberen kan ook: maak een bestand `.dev.vars` met `ADMIN_PIN=1234` en start `npm run dev`. De app draait dan op `http://localhost:8787`.

### Goed om te weten

- **Kosten**: de app gebruikt Cloudflare Workers met één Durable Object (met ingebouwde SQLite-opslag). Voor een quizavond is het gratis plan normaal ruim voldoende; bekijk de actuele limieten op [cloudflare.com](https://www.cloudflare.com/plans/developer-platform/).
- **Pincode wijzigen**: Cloudflare-dashboard → *Workers & Pages* → jouw worker → *Settings* → *Variables and Secrets* → `ADMIN_PIN`. Zonder `ADMIN_PIN` kan niemand inloggen op het beheer.
- **Eigen domein**: dat koppel je in Cloudflare bij je worker onder *Settings* → *Domains & Routes*.
- **Bijwerken**: met de knop of optie 2 heb je een eigen kopie van de code. Nieuwe versies van deze repo haal je op met `git pull https://github.com/Maxvdburg/pubquiz main` in je kopie; Cloudflare zet ze daarna automatisch live.

## De quizavond

1. Sluit een laptop aan op het grote scherm of de beamer en kies **beeldscherm uitbreiden**.
2. Open `/beheer` op je laptop en klik **Scherm-venster openen**. Sleep dat venster naar het grote scherm en druk op **F** (volledig scherm).
3. Volgorde: 🔥 **Openhaard** → 📱 **QR-code / aanmelden** (teams van maximaal 4 personen) → ❓ **Quiz**, die opent met de **spelregels**. Daarna steeds **Volgende** (of pijltje rechts / spatie).

Per ronde: intro → alle vragen → antwoorden bespreken (eerst de teamantwoorden, dan het juiste antwoord) → tussenstand. Aan het eind volgt de eindstand met podium.

- **Timer**: per vraag in te stellen; als de tijd om is, sluit de vraag vanzelf. Pauzeren met **P**, +15 s met de knop.
- **Iedereen heeft geantwoord**: je krijgt een melding met een geluidje (en op `/mobiel` trilt je telefoon).
- **Teams**: hernoemen, bonuspunten (+/−) of verwijderen in de rechterkolom van het beheer.
- **Antwoord uitlichten**: klik op ★ naast een teamantwoord en het komt groot midden op het scherm.
- **Opnieuw beginnen vanaf je telefoon**: op `/mobiel` (tabblad Teams, of Nu zolang de quiz nog niet loopt) wis je met twee tikken alle antwoorden, scores en gesloten vragen van een proefronde, met of zonder teams. Zijn er nog restanten van een eerdere sessie, dan zie je daar een waarschuwing. Doe dit vlak voor de start, anders kan een vraag direct op *Tijd is om!* staan.
- **Spelregels**: staan in `RULES` bovenin [`src/worker.js`](src/worker.js); pas ze daar aan.

### Geluid op het grote scherm

Browsers spelen pas geluid af na een klik in het venster. Klik dus één keer in het scherm-venster (of druk op **F**). Wil je dat het scherm altijd met geluid opstart, zet dat dan één keer aan in de browser van de schermcomputer:

- **Safari (Mac)**: menu Safari → *Instellingen voor deze website…* → *Automatisch afspelen* → *Sta alle automatische weergave toe*.
- **Edge**: `edge://settings/content/mediaAutoplay` → *Toestaan*.
- **Firefox**: slot-icoon in de adresbalk → *Automatisch afspelen* → *Audio en video toestaan*.
- **Chrome**: sluit Chrome helemaal af en start het met `--autoplay-policy=no-user-gesture-required`.

In het beheer en op `/mobiel` zie je live of het scherm geluid afspeelt, op een klik wacht of de stream niet kan laden.

## Vragen maken

Bewerken doe je in `/beheer` → **Vragen**, of samen met anderen via `/redactie`. Per vraag stel je punten, tijd, een toelichting, een afbeelding en muziek in. Exporteren en importeren als JSON kan in het beheer.

- **Concept** aanvinken houdt een vraag buiten de quiz. Onvolledige vragen (bijvoorbeeld een open vraag zonder goed antwoord) blijven ook automatisch buiten de quiz, en een ronde zonder speelbare vragen wordt overgeslagen.
- **Open vragen**: zet alle goede varianten als losse regel (bijvoorbeeld volledige naam, voornaam en achternaam).
- **Omschrijving met feitjes**: begin de vraag met een kopje op de eerste regel, daarna de omschrijving, en zet feitjes op regels die beginnen met `• `. Het scherm maakt er een leesbaar blok van.
- **Wie is ouder?**: vul titel, artiest en releasedatum in (alleen `1978` of `1975-12` mag ook) of een persoon met geboortedatum. De app rekent zelf uit wie ouder is.
- **Muziek**: een mp3 uploaden werkt het best (geen reclame, ook als YouTube geblokkeerd is). Met de stopseconde laat je een fragment ophouden net voor de regel die teams moeten aanvullen. Bij *wie is ouder?* werkt één mp3 met eerst een stukje van nummer A en dan van nummer B goed.
- Foto's en geluid worden in de app zelf opgeslagen (max 25 MB per bestand).

### De voorbeeldquiz

De startvragen staan in [`src/demo.js`](src/demo.js) en verschijnen bij de eerste start:

1. **Kerstfilms in tendertaal**: tien bekende kerstfilms beschreven in vergader- en aanbestedingsjargon, plus vijf scènes waar je zelf een screenshot bij uploadt.
2. **Wie zoeken we?**: één voorbeeld dat meteen werkt (een getekende kerstman) en lege plekken voor je eigen foto's. Tip: laat een AI-tool een plaatje maken van een collega of familielid, vol hints over hobby's en werk.
3. **Muziek**: *maak de songtekst af* (zelf invullen), *wie is ouder?* met kerstnummers, en *welk kerstnummer zoeken we?* met een omschrijving en feitjes.
4. **Kerst**: cadeaus, gekke kerstgewoontes uit andere landen en lastige kerstweetjes.

Songteksten en muziek zitten er bewust niet in: die zijn auteursrechtelijk beschermd. Upload zelf fragmenten voor gebruik op je eigen avond.

## Instellingen

In `/beheer` → **Instellingen**:

- **Thema** en **eigen logo** (png, svg of jpg; komt op een wit vlakje rechtsboven)
- Titel en ondertitel van het aanmeldscherm, sneeuw aan/uit, optioneel een YouTube-link voor een echte openhaardvideo
- **Achtergrondmuziek**: kerstradio (standaard Sky Radio Christmas), een YouTube-link of -playlist, of eigen mp3's
- **Jury-** en **redactiepincode** (leegmaken of wijzigen logt iedereen met die rol direct uit)
- **Opnieuw beginnen**: alleen antwoorden en scores wissen, of alles inclusief teams

## Hoe het werkt

Eén Cloudflare Worker serveert de pagina's uit `public/` en stuurt alles door naar één Durable Object (`QuizRoom` in `src/worker.js`). Dat houdt de quiz, teams en antwoorden bij in zijn eigen SQLite-opslag en verstuurt elke wijziging direct via WebSockets naar alle schermen. Er is geen aparte database en geen build-stap; de pagina's zijn gewone HTML, CSS en JavaScript.

```
public/      scherm, teamtelefoon, beheer, mobiel, jury, redactie, testmodus
src/worker.js   de Worker en de QuizRoom (spelregels, scores, opslag)
src/demo.js     de voorbeeldquiz
```

## Licentie

[PolyForm Noncommercial 1.0.0](LICENSE): je mag de app gratis gebruiken, aanpassen en delen voor niet-commerciële doelen, zoals een quiz op je werk, bij je vereniging of met familie. Wil je hem commercieel gebruiken, bijvoorbeeld als betaalde dienst of als onderdeel van een product dat je verkoopt? Neem dan contact op via [GitHub](https://github.com/Maxvdburg).

Je bent zelf verantwoordelijk voor wat je in je quiz zet, zoals foto's van mensen (vraag even of het mag) en muziekfragmenten.
