// Startvragen. In /beheer → Vragen (of /redactie) kun je alles aanpassen.
// Vragen met "concept" of zonder alle gegevens komen niet in de quiz tot ze compleet zijn.

const film = (id, text, answers) => ({ id, type: 'open', time: 45, points: 1, text, answers });
// scène uit een kerstfilm: zelf een screenshot uploaden en dan het concept-vinkje uitzetten
const scene = (id, answers, note) => ({ id, type: 'open', time: 30, points: 1, text: 'Welke kerstfilm is dit?', image: '', answers, note, draft: true });
// wie is ouder: twee kerstnummers tegen elkaar (in het beheer kan B ook een persoon met geboortedatum zijn)
const song = (title, artist, date) => ({ title, artist, date });
// tip: upload in het beheer een mp3 met eerst een stukje van A en dan van B, en zet de tijd op 45 s
const duel = (id, a, b, note = '') => ({
  id, type: 'older', time: 20, points: 1, text: 'Wie is ouder?', note, vs: 'song',
  song: a, song2: b, person: { name: '', birthdate: '', photo: '' }, showYear: false,
});
// persoonsvraag: foto + naam invullen (bijvoorbeeld een AI-plaatje van een collega vol hints); zonder foto en naam doet de vraag nog niet mee.
// Met man/vrouw ('m'/'v') en een team wordt de vraag automatisch "Welke mannelijke collega zoeken we? (Team)".
const who = (id, team, name = '', sex = '', image = '') => {
  const parts = name.split(' ');
  // goed: volledige naam, voornaam, achternaam (en bij een tussenvoegsel ook het laatste woord)
  const answers = name ? [name, parts[0], parts.slice(1).join(' '), ...(/^(van|de|ter|ten|den|der)$/i.test(parts[1] || '') ? [parts.at(-1)] : [])].filter((a, i, l) => a && l.indexOf(a) === i) : [];
  const kind = sex === 'v' ? 'vrouwelijke ' : sex === 'm' ? 'mannelijke ' : '';
  return { id, type: 'open', time: 30, points: 1, text: `Welke ${kind}collega zoeken we? (${team})`, group: team, ...(sex ? { sex } : {}), image, answers, note: name ? '' : 'Kies in de redactie man/vrouw en het team; zet de volledige naam, de voornaam en de achternaam als goed antwoord.' };
};
// de songtekst zelf invullen (begin van de regel in de vraag, de rest als antwoord); fragment eventueel met mp3 + stopmoment
const lyric = (id, title, artist, note) => ({ id, type: 'open', time: 30, points: 1, text: `Maak de songtekst af – ${title} (${artist})`, answers: [], note });
// welk kerstnummer zoeken we: een omschrijving van waar het nummer over gaat, plus een paar feitjes
const story = (id, desc, facts, answers, note) => ({ id, type: 'open', time: 45, points: 1, text: `Welk kerstnummer zoeken we?\n${desc}\n${facts.map(f => `• ${f}`).join('\n')}`, answers, note });
const mc = (id, text, options, correct, note = '') => ({ id, type: 'mc', time: 20, points: 1, text, options, correct, note });
const est = (id, text, number, unit, note = '') => ({ id, type: 'estimate', time: 30, points: 1, text, number, unit, note });

export const DEMO_QUIZ = {
  title: 'Kerstpubquiz',
  rounds: [
    {
      id: 'r1',
      title: 'Kerstfilms in tendertaal',
      description: 'Bekende kerstfilms, beschreven in aanbestedings- en consultancyjargon, en een paar scènes. Welke film zoeken we?',
      questions: [
        film('r1q1', 'Een kleine opdrachtgever wordt bij de gunning over het hoofd gezien en besluit het volledige kerstproces te verstoren.',
          ['The Grinch', 'Grinch', 'How the Grinch Stole Christmas', 'De Grinch']),
        film('r1q2', 'Een kind wordt vergeten in de scope en verzorgt zelfstandig de beveiliging van het object.',
          ['Home Alone', 'Thuis alleen']),
        film('r1q3', 'Een ondernemer krijgt drie externe auditors op bezoek die zijn verleden, heden en toekomst doorlichten.',
          ['A Christmas Carol', 'Christmas Carol', 'Scrooge', 'The Muppet Christmas Carol']),
        film('r1q4', 'Een portfolio van negen parallelle trajecten zonder gezamenlijke stuurgroep, die bij de oplevering toch allemaal samenkomen op het vliegveld.',
          ['Love Actually']),
        film('r1q5', 'Een medewerker van de vestiging op de Noordpool blijkt na dertig jaar niet in het functieprofiel te passen en gaat in New York op zoek naar zijn biologische opdrachtgever.',
          ['Elf']),
        film('r1q6', 'Twee professionals ruilen voor twee weken van huisvesting tussen Surrey en Los Angeles; beide pilots lopen onverwacht uit op een langdurige samenwerking.',
          ['The Holiday', 'Holiday']),
        film('r1q7', 'Een twijfelende stakeholder wordt midden in de nacht door een railvervoerder opgehaald voor een sitebezoek aan het hoofdkantoor op de Noordpool. Enige tastbare deliverable: een belletje.',
          ['The Polar Express', 'Polar Express']),
        film('r1q8', 'Een vader wil de perfecte familiekerst opleveren, maar het project eindigt met 25.000 lampjes die niet branden, een eindejaarsbonus die een abonnement blijkt en een neef met een camper op de oprit.',
          ["National Lampoon's Christmas Vacation", 'Christmas Vacation', 'National Lampoons Christmas Vacation']),
        film('r1q9', 'Na een incident op het dak neemt een gescheiden marketingmanager per direct de functie van de vorige bekleder over. In de kleine lettertjes stond een overnameclausule.',
          ['The Santa Clause', 'Santa Clause']),
        film('r1q10', 'Een vader heeft het populairste product van het jaar te laat ingekocht en strijdt op kerstavond met een concurrerende postbode om de laatste voorraad.',
          ['Jingle All the Way']),
        scene('r1s1', ['The Nightmare Before Christmas', 'Nightmare Before Christmas'], '1993: Jack Skellington ontdekt Christmas Town.'),
        scene('r1s2', ["It's a Wonderful Life", 'Its a Wonderful Life'], '1946, met James Stewart.'),
        scene('r1s3', ['Gremlins'], '1984. Regel één: nooit nat laten worden.'),
        scene('r1s4', ['Miracle on 34th Street'], '1947, met een remake in 1994.'),
        scene('r1s5', ['Bad Santa'], '2003, met Billy Bob Thornton.'),
      ],
    },
    {
      id: 'rw',
      title: 'Wie zoeken we?',
      description: 'Wie staat er op de foto? Tip: laat een AI-tool een plaatje maken van een collega, vol hints over hobby\'s en werk.',
      questions: [
        // voorbeeld dat meteen werkt (een getekende kerstman); vervang hem door je eigen collega's
        who('rw0', 'Noordpool', 'Kerstman', 'm', '/img/voorbeeld/kerstman.svg'),
        who('rw1', 'Team 1'), who('rw2', 'Team 2'), who('rw3', 'Team 3'),
        who('rw4', 'Team 1'), who('rw5', 'Team 2'), who('rw6', 'Team 3'),
      ],
    },
    {
      id: 'r2',
      title: 'Muziek',
      description: 'Maak de songtekst af, welk kerstnummer is ouder? En tot slot: welk nummer zoeken we?',
      questions: [
        lyric('r2l1', 'All I Want for Christmas Is You', 'Mariah Carey', '1994. Elk jaar weer terug in de hitlijsten.'),
        lyric('r2l2', 'Last Christmas', 'Wham!', '1984. Pas in 2023, bijna veertig jaar later, werd het de Britse kerst-nummer-1.'),
        lyric('r2l3', 'Feliz Navidad', 'José Feliciano', '1970.'),
        lyric('r2l4', 'Wonderful Dream (Holidays Are Coming)', 'Melanie Thornton', 'Bekend van de kerstreclame van Coca-Cola.'),
        lyric('r2l5', 'Do They Know It\'s Christmas?', 'Band Aid', '1984, opgenomen voor de hongersnood in Ethiopië.'),
        duel('r2d1', song('Schlittenfahrt', 'Frans Bauer', '2001-11-12'), song('Kerstmis', 'Marco Borsato', '2010-12-10'),
          'Schlittenfahrt is de Duitse versie van Jingle Bells: Frans Bauer was ook in Duitsland populair. Kerstmis staat op Dromen durven delen, het laatste nummer 1-album van 2010.'),
        duel('r2d2', song('Niets is cooler dan kerstmis', 'Kinderen voor Kinderen', '2016-12-10'), song('Snowman', 'Sia', '2017-11-09'),
          'Kinderen voor Kinderen maakte het als kerstclip voor Zapp. Snowman werd pas in 2020 een hit, door een TikTok-challenge: 40 seconden van het nummer zingen in één adem.'),
        duel('r2d3', song('Wonderful Christmastime', 'Paul McCartney', '1979-11-16'), song('Happy Xmas (War Is Over)', 'John Lennon', '1971-12-01'),
          'Beatle tegen Beatle. Lennon kwam in 1971 uit in Amerika; in Engeland pas in november 1972 door een ruzie met een muziekuitgever. McCartney nam zijn nummer midden in de zomer op.'),
        duel('r2d4', song('Underneath the Tree', 'Kelly Clarkson', '2013-11-05'), song('Christmas Lights', 'Coldplay', '2010-12-01'),
          'Chris Martin schreef Christmas Lights al in december 2008. Underneath the Tree schreef Kelly Clarkson met Greg Kurstin, die ook Snowman van Sia mede schreef.'),
        duel('r2d5', song('Fairytale of New York', 'The Pogues & Kirsty MacColl', '1987-11-23'), song('Mistletoe and Wine', 'Cliff Richard', '1988-11-21'),
          'Fairytale werd in 1987 nummer 2, achter Always On My Mind van de Pet Shop Boys. Cliff Richard pakte een jaar later wél de kerst-nummer-1: zijn 99ste single en 12de nummer 1.'),
        duel('r2d6', song('Best Time of the Year', 'Nick & Simon', '2013-11-29'), song('Een vrolijk kerstfeest', 'René Schuurmans', '2019-12-13'),
          'Best Time of the Year schreef Simon Keizer met producer Gordon Groothedde; het haalde plek 14 in de Tipparade. René Schuurmans kwam zes jaar later.'),
        story('r2z6', 'Een man staat muurvast in de file op weg naar huis. Hij kijkt naar de chauffeurs om hem heen, die er net zo chagrijnig bij zitten, en zingt zichzelf moed in: nog even en hij is thuis.',
          ['De zanger schreef het in 1978 in de Mini van zijn vrouw: zijn platenmaatschappij wilde zijn treinkaartje niet meer betalen.', 'Het verscheen pas acht jaar later, als B-kant van een andere single.'],
          ['Driving Home for Christmas', 'Driving Home', "Drivin' Home for Christmas"], 'Chris Rea, op weg van Abbey Road Studios in Londen naar Middlesbrough. Ook The Road to Hell schreef hij in de file, op de M25.'),
        story('r2z7', "Een kind sluipt 's avonds naar beneden en ziet zijn moeder onder de maretak zoenen met de kerstman. Als papa dat eens wist…",
          ['De eerste versie werd in 1952 gezongen door een jongen van 13.', 'De katholieke kerk in Boston vond het ongepast; de jonge zanger ging persoonlijk aan de kerkleiders uitleggen dat het onschuldig was.'],
          ['I Saw Mommy Kissing Santa Claus', 'I Saw Mummy Kissing Santa Claus', 'I Saw Mommy Kissing Santa'], 'Jimmy Boyd (1952), geschreven door de Brit Tommie Connor. Later gecoverd door onder meer The Ronettes en de Jackson 5. De grap: de kerstman is papa zelf.'),
        story('r2z8', 'Buiten is het noodweer, binnen knappert het haardvuur en staat de popcorn klaar. Hij moet straks nog naar huis, maar zolang ze samen zijn mag het van hen blijven sneeuwen.',
          ['Geschreven in juli 1945, tijdens een hittegolf in Hollywood.', 'Het woord kerst komt er niet één keer in voor.', 'De titel is drie keer dezelfde oproep aan het weer.'],
          ['Let It Snow', 'Let It Snow! Let It Snow! Let It Snow!', 'Let It Snow Let It Snow Let It Snow'], 'Sammy Cahn en Jule Styne. Eerste hit voor Vaughn Monroe; later o.a. Frank Sinatra, Dean Martin en Michael Bublé.'),
      ],
    },
    {
      id: 'rk',
      title: 'Kerst',
      description: 'Cadeaus, gekke kerstgewoontes uit andere landen, en kerstweetjes die je niet zomaar weet.',
      questions: [
        mc('rkq1', 'Wat gaven Nederlanders vorig jaar het vaakst cadeau met kerst?', ['Speelgoed', 'Boeken', 'Cadeaubonnen', 'Parfum'], 0,
          'Onderzoek van NielsenIQ naar kerst 2025: speelgoed 33%, boeken 31%, daarna parfum, cadeaubonnen en krasloten.'),
        est('rkq2', 'Hoeveel euro gaf een Nederlander die kerstcadeaus kocht vorig jaar gemiddeld uit?', 325, 'euro',
          'Volgens het Hart van Nederland-panel. Een derde gaf meer uit dan het jaar ervoor.'),
        mc('rkq3', 'Wat verstoppen veel Noren op kerstavond, voor ze naar bed gaan?', ['Alle bezems', 'De autosleutels', 'Hun schoenen', 'De messen'], 0,
          'Volgens oud bijgeloof komen er op kerstavond heksen en boze geesten op zoek naar een bezem om op te vliegen.'),
        mc('rkq4', 'Waar kijkt half Zweden elk jaar op kerstavond om 15.00 uur naar?', ['Donald Duck-tekenfilms', 'De toespraak van de koning', 'Schansspringen', 'Een Astrid Lindgren-film'], 0,
          '"Kalle Anka och hans vänner önskar god jul": al sinds 1959 op televisie, elk jaar met miljoenen kijkers.'),
        mc('rkq5', 'In Catalonië slaan kinderen met kerst met een stok op een houtblok met een gezichtje, tot het cadeautjes "poept". Hoe heet dat blok?',
          ['Caga Tió', 'Caganer', 'Olentzero', 'El Gordo'], 0,
          'De Caganer bestaat ook: het poepende poppetje in de Catalaanse kerststal. Olentzero is de Baskische kolenbrander, El Gordo de kerstloterij.'),
        mc('rkq6', 'Wat ligt er in veel Poolse huizen in de dagen voor kerst in de badkuip?', ['Een levende karper', 'De kerstboom', 'Het bier', 'Een gans'], 0,
          'Karper is het hoofdgerecht op kerstavond (Wigilia). Veel gezinnen kopen hem levend en houden hem tot dan in bad.'),
        mc('rkq7', 'Wie brengt in Italië traditioneel de cadeaus op 6 januari?', ['La Befana, een heks', 'Babbo Natale', 'Een ezel', 'Sint-Nicolaas'], 0,
          'Ze vliegt op een bezem; brave kinderen krijgen snoep, stoute kinderen een stukje steenkool.'),
        mc('rkq8', 'Welk ding hangen veel Amerikanen in de kerstboom omdat het "een oude Duitse traditie" zou zijn? De meeste Duitsers kennen het niet.',
          ['Een augurk', 'Een braadworst', 'Een bierpul', 'Een krakeling'], 0,
          'Wie de glazen augurk in de boom vindt, krijgt een extra cadeautje. De "Weihnachtsgurke" is vooral in de VS bekend.'),
        est('rkq9', 'Hoeveel desserts staan er in de Provence traditioneel op tafel na het kerstavondmaal?', 13, 'desserts',
          'De "treize desserts": voor Jezus en de twaalf apostelen.'),
        mc('rkq10', 'Welke stad krijgt al sinds 1947 elk jaar een kerstboom cadeau van Oslo?', ['Londen', 'Washington', 'Brussel', 'Kopenhagen'], 0,
          'Een bedankje voor de Britse steun in de Tweede Wereldoorlog. De boom staat op Trafalgar Square.'),
        est('rkq11', 'In "The Twelve Days of Christmas" krijgt de zanger elke dag alle eerdere cadeaus opnieuw. Hoeveel cadeaus zijn dat bij elkaar?', 364, 'cadeaus',
          '1 + 3 + 6 + … + 78 = 364: bijna één voor elke dag van het jaar.'),
        mc('rkq12', 'Welk nummer werd als eerste in de ruimte gespeeld?', ['Jingle Bells', 'Silent Night', 'White Christmas', 'Space Oddity'], 0,
          'December 1965: de astronauten van Gemini 6 speelden het op een mondharmonica en belletjes.'),
      ],
    },
  ],
};
