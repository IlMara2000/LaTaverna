// Contenuti originali del Party Game de La Taverna.
// Nessun account, nessun audio: bandiere, canzoni (titolo/artista), carte per
// le quattro categorie di Quattro Arti (stile Cranium).

const flagEmoji = code => String.fromCodePoint(
    ...code.toUpperCase().split('').map(letter => 0x1f1e6 + letter.charCodeAt(0) - 65)
);

// [codice ISO, nome italiano]
const FLAG_ROWS = [
    ['IT', 'Italia'], ['FR', 'Francia'], ['DE', 'Germania'], ['ES', 'Spagna'], ['PT', 'Portogallo'],
    ['GB', 'Regno Unito'], ['IE', 'Irlanda'], ['NL', 'Paesi Bassi'], ['BE', 'Belgio'], ['LU', 'Lussemburgo'],
    ['CH', 'Svizzera'], ['AT', 'Austria'], ['DK', 'Danimarca'], ['SE', 'Svezia'], ['NO', 'Norvegia'],
    ['FI', 'Finlandia'], ['IS', 'Islanda'], ['PL', 'Polonia'], ['CZ', 'Repubblica Ceca'], ['SK', 'Slovacchia'],
    ['HU', 'Ungheria'], ['RO', 'Romania'], ['BG', 'Bulgaria'], ['GR', 'Grecia'], ['HR', 'Croazia'],
    ['SI', 'Slovenia'], ['RS', 'Serbia'], ['BA', 'Bosnia ed Erzegovina'], ['ME', 'Montenegro'], ['MK', 'Macedonia del Nord'],
    ['AL', 'Albania'], ['UA', 'Ucraina'], ['BY', 'Bielorussia'], ['RU', 'Russia'], ['LT', 'Lituania'],
    ['LV', 'Lettonia'], ['EE', 'Estonia'], ['MD', 'Moldavia'], ['MT', 'Malta'], ['CY', 'Cipro'],
    ['TR', 'Turchia'], ['MC', 'Principato di Monaco'], ['AD', 'Andorra'], ['SM', 'San Marino'], ['LI', 'Liechtenstein'],
    ['CN', 'Cina'], ['JP', 'Giappone'], ['KR', 'Corea del Sud'], ['KP', 'Corea del Nord'], ['IN', 'India'],
    ['PK', 'Pakistan'], ['BD', 'Bangladesh'], ['LK', 'Sri Lanka'], ['NP', 'Nepal'], ['BT', 'Bhutan'],
    ['TH', 'Thailandia'], ['VN', 'Vietnam'], ['LA', 'Laos'], ['KH', 'Cambogia'], ['MM', 'Myanmar'],
    ['MY', 'Malaysia'], ['SG', 'Singapore'], ['ID', 'Indonesia'], ['PH', 'Filippine'], ['BN', 'Brunei'],
    ['MN', 'Mongolia'], ['KZ', 'Kazakistan'], ['UZ', 'Uzbekistan'], ['TM', 'Turkmenistan'], ['KG', 'Kirghizistan'],
    ['TJ', 'Tagikistan'], ['AF', 'Afghanistan'], ['IR', 'Iran'], ['IQ', 'Iraq'], ['SY', 'Siria'],
    ['LB', 'Libano'], ['JO', 'Giordania'], ['IL', 'Israele'], ['SA', 'Arabia Saudita'], ['AE', 'Emirati Arabi Uniti'],
    ['QA', 'Qatar'], ['KW', 'Kuwait'], ['BH', 'Bahrein'], ['OM', 'Oman'], ['YE', 'Yemen'],
    ['AM', 'Armenia'], ['AZ', 'Azerbaigian'], ['EG', 'Egitto'], ['MA', 'Marocco'], ['DZ', 'Algeria'],
    ['TN', 'Tunisia'], ['LY', 'Libia'], ['SD', 'Sudan'], ['ET', 'Etiopia'], ['KE', 'Kenya'],
    ['TZ', 'Tanzania'], ['UG', 'Uganda'], ['RW', 'Ruanda'], ['NG', 'Nigeria'], ['GH', 'Ghana'],
    ['CI', 'Costa d’Avorio'], ['SN', 'Senegal'], ['ML', 'Mali'], ['CM', 'Camerun'], ['CD', 'Repubblica Democratica del Congo'],
    ['AO', 'Angola'], ['ZM', 'Zambia'], ['ZW', 'Zimbabwe'], ['MZ', 'Mozambico'], ['MG', 'Madagascar'],
    ['ZA', 'Sudafrica'], ['NA', 'Namibia'], ['BW', 'Botswana'], ['MU', 'Mauritius'], ['SC', 'Seychelles'],
    ['CV', 'Capo Verde'], ['SO', 'Somalia'], ['DJ', 'Gibuti'], ['US', 'Stati Uniti'], ['CA', 'Canada'],
    ['MX', 'Messico'], ['GT', 'Guatemala'], ['BZ', 'Belize'], ['HN', 'Honduras'], ['SV', 'El Salvador'],
    ['NI', 'Nicaragua'], ['CR', 'Costa Rica'], ['PA', 'Panama'], ['CU', 'Cuba'], ['JM', 'Giamaica'],
    ['HT', 'Haiti'], ['DO', 'Repubblica Dominicana'], ['BS', 'Bahamas'], ['TT', 'Trinidad e Tobago'], ['BB', 'Barbados'],
    ['CO', 'Colombia'], ['VE', 'Venezuela'], ['EC', 'Ecuador'], ['PE', 'Perù'], ['BO', 'Bolivia'],
    ['CL', 'Cile'], ['AR', 'Argentina'], ['UY', 'Uruguay'], ['PY', 'Paraguay'], ['BR', 'Brasile'],
    ['GY', 'Guyana'], ['SR', 'Suriname'], ['AU', 'Australia'], ['NZ', 'Nuova Zelanda'], ['FJ', 'Figi'],
    ['PG', 'Papua Nuova Guinea'], ['WS', 'Samoa'], ['TO', 'Tonga'], ['VU', 'Vanuatu'], ['SB', 'Isole Salomone'],
    ['PW', 'Palau'], ['NR', 'Nauru'], ['KI', 'Kiribati'], ['TV', 'Tuvalu'], ['MH', 'Isole Marshall']
];

export const FLAGS = FLAG_ROWS.map(([code, name]) => ({
    code,
    name,
    flag: flagEmoji(code)
}));

// Canzoni: [titolo, artista]
const SONG_ROWS = [
    ['La canzone del sole', 'Lucio Battisti'], ['Emozioni', 'Lucio Battisti'], ['Acqua azzurra, acqua chiara', 'Lucio Battisti'],
    ['Un’avventura', 'Lucio Battisti'], ['Pensieri e parole', 'Lucio Battisti'], ['Io vorrei... non vorrei... ma se vuoi', 'Lucio Battisti'],
    ['Azzurro', 'Adriano Celentano'], ['Il ragazzo della via Gluck', 'Adriano Celentano'], ['Acqua e sale', 'Mina'],
    ['Se telefonando', 'Mina'], ['Ancora, ancora, ancora', 'Mina'], ['Grande grande grande', 'Mina'],
    ['Tintarella di luna', 'Mina'], ['Volare (Nel blu dipinto di blu)', 'Domenico Modugno'], ['Tu vuò fà l’americano', 'Renato Carosone'],
    ['Caruso', 'Lucio Dalla'], ['L’anno che verrà', 'Lucio Dalla'], ['4/3/1943', 'Lucio Dalla'],
    ['Piazza Grande', 'Lucio Dalla'], ['La cura', 'Franco Battiato'], ['Centro di gravità permanente', 'Franco Battiato'],
    ['E ti vengo a cercare', 'Franco Battiato'], ['Bocca di rosa', 'Fabrizio De André'], ['La canzone di Marinella', 'Fabrizio De André'],
    ['Creuza de mä', 'Fabrizio De André'], ['La donna cannone', 'Francesco De Gregori'], ['Generale', 'Francesco De Gregori'],
    ['Rimmel', 'Francesco De Gregori'], ['Alice', 'Francesco De Gregori'], ['Notte prima degli esami', 'Antonello Venditti'],
    ['Roma capoccia', 'Antonello Venditti'], ['Ricordati di me', 'Antonello Venditti'], ['Margherita', 'Riccardo Cocciante'],
    ['Io canto', 'Riccardo Cocciante'], ['Gianna', 'Rino Gaetano'], ['Ma il cielo è sempre più blu', 'Rino Gaetano'],
    ['Mio fratello è figlio unico', 'Rino Gaetano'], ['L’italiano', 'Toto Cutugno'], ['Gloria', 'Umberto Tozzi'],
    ['Ti amo', 'Umberto Tozzi'], ['Tu', 'Umberto Tozzi'], ['Sarà perché ti amo', 'Ricchi e Poveri'],
    ['Felicità', 'Al Bano e Romina Power'], ['Io vagabondo', 'Nomadi'], ['50 Special', 'Lùnapop'],
    ['La donna è mobile', 'Giuseppe Verdi'], ['Almeno tu nell’universo', 'Mia Martini'], ['Minuetto', 'Mia Martini'],
    ['Senza una donna', 'Zucchero'], ['Diamante', 'Zucchero'], ['Il volo', 'Zucchero'], ['Blu (Da Ba Dee)', 'Eiffel 65'],
    ['Dragostea Din Tei', 'O-Zone'], ['Soldi', 'Mahmood'], ['Zitti e buoni', 'Måneskin'], ['Brividi', 'Mahmood e Blanco'],
    ['Il cielo in una stanza', 'Gino Paoli'], ['Sapore di sale', 'Gino Paoli'], ['Una lacrima sul viso', 'Bobby Solo'],
    ['Quando, quando, quando', 'Tony Renis'], ['Io che amo solo te', 'Sergio Endrigo'], ['La bambola', 'Patty Pravo'],
    ['In ginocchio da te', 'Gianni Morandi'], ['C’era un ragazzo che come me amava i Beatles e i Rolling Stones', 'Gianni Morandi'],
    ['Bohemian Rhapsody', 'Queen'], ['We Will Rock You', 'Queen'], ['Don’t Stop Me Now', 'Queen'],
    ['Imagine', 'John Lennon'], ['Hey Jude', 'The Beatles'], ['Let It Be', 'The Beatles'],
    ['Yesterday', 'The Beatles'], ['Hotel California', 'Eagles'], ['Billie Jean', 'Michael Jackson'],
    ['Thriller', 'Michael Jackson'], ['Beat It', 'Michael Jackson'], ['Like a Prayer', 'Madonna'],
    ['Material Girl', 'Madonna'], ['Rolling in the Deep', 'Adele'], ['Someone Like You', 'Adele'],
    ['Hello', 'Adele'], ['Shape of You', 'Ed Sheeran'], ['Perfect', 'Ed Sheeran'],
    ['Blinding Lights', 'The Weeknd'], ['Uptown Funk', 'Mark Ronson'], ['Happy', 'Pharrell Williams'],
    ['Get Lucky', 'Daft Punk'], ['Smells Like Teen Spirit', 'Nirvana'], ['Sweet Child O’ Mine', 'Guns N’ Roses'],
    ['November Rain', 'Guns N’ Roses'], ['Wonderwall', 'Oasis'], ['Every Breath You Take', 'The Police'],
    ['Roxanne', 'The Police'], ['Purple Rain', 'Prince'], ['Dancing Queen', 'ABBA'],
    ['Mamma Mia', 'ABBA'], ['Waterloo', 'ABBA'], ['Y.M.C.A.', 'Village People'],
    ['Stayin’ Alive', 'Bee Gees'], ['I Will Survive', 'Gloria Gaynor'], ['Sweet Dreams', 'Eurythmics'],
    ['Girls Just Want to Have Fun', 'Cyndi Lauper'], ['Livin’ on a Prayer', 'Bon Jovi'], ['It’s My Life', 'Bon Jovi'],
    ['Nothing Else Matters', 'Metallica'], ['Enter Sandman', 'Metallica'], ['Zombie', 'The Cranberries'],
    ['Losing My Religion', 'R.E.M.'], ['In the End', 'Linkin Park'], ['Numb', 'Linkin Park'],
    ['Despacito', 'Luis Fonsi'], ['Waka Waka', 'Shakira'], ['Hips Don’t Lie', 'Shakira'],
    ['La Camisa Negra', 'Juanes'], ['Macarena', 'Los del Río'], ['Lambada', 'Kaoma'],
    ['Gangnam Style', 'PSY'], ['As It Was', 'Harry Styles'], ['Bad Guy', 'Billie Eilish'],
    ['Flowers', 'Miley Cyrus'], ['Anti-Hero', 'Taylor Swift'], ['Shake It Off', 'Taylor Swift']
];

export const SONGS = SONG_ROWS.map(([title, artist]) => ({ title, artist }));

export const QUIZ_DECKS = {
    flags: {
        id: 'flags',
        name: 'Bandiere del mondo',
        short: 'Bandiere',
        description: `${FLAGS.length} bandiere: indovina il Paese tra 4 opzioni.`,
        rounds: 10,
        seconds: 20
    },
    songs: {
        id: 'songs',
        name: 'Canzoni e artisti',
        short: 'Canzoni',
        description: `${SONGS.length} brani: titolo o artista, sempre tra 4 opzioni.`,
        rounds: 10,
        seconds: 20
    },
    mixed: {
        id: 'mixed',
        name: 'Misto: bandiere e canzoni',
        short: 'Misto',
        description: 'Bandiere e canzoni mescolate: 5 + 5 domande a sorpresa.',
        rounds: 10,
        seconds: 20
    }
};

// ---------------------------------------------------------------- Quattro Arti

export const CRANIUM_CATEGORIES = [
    { id: 'trivia', name: 'Cultura', verb: 'Rispondi', mark: '?', seconds: 30, points: 2, description: 'Domanda di cultura generale: la squadra discute, risponde chi ha il compito.' },
    { id: 'mimo', name: 'Mimo', verb: 'Mima', mark: '≈', seconds: 60, points: 2, description: 'Fai indovinare la parola alla tua squadra solo con gesti e espressioni.' },
    { id: 'disegno', name: 'Disegno', verb: 'Disegna', mark: '✎', seconds: 60, points: 2, description: 'Disegna con il dito sul telefono: la TV mostra il tuo tratto a tutti.' },
    { id: 'parola', name: 'Parola', verb: 'Svela', mark: 'ABC', seconds: 60, points: 2, description: 'Anagramma o parola vietata: fai indovinare senza dire le parole proibite.' }
];

const TRIVIA = [
    ['Qual è il pianeta più vicino al Sole?', ['Mercurio', 'Venere', 'Terra', 'Marte'], 0],
    ['In quale città si trova il Colosseo?', ['Atene', 'Roma', 'Madrid', 'Parigi'], 1],
    ['Quante corde ha una chitarra classica?', ['4', '5', '6', '7'], 2],
    ['Chi ha dipinto la Gioconda?', ['Michelangelo', 'Raffaello', 'Van Gogh', 'Leonardo da Vinci'], 3],
    ['Qual è il fiume più lungo d’Italia?', ['Po', 'Tevere', 'Adige', 'Arno'], 0],
    ['Quale animale è il simbolo dell’Australia?', ['Orso polare', 'Canguro', 'Panda', 'Lama'], 1],
    ['Quanti sono i colori dell’arcobaleno?', ['5', '6', '7', '8'], 2],
    ['Qual è la capitale del Giappone?', ['Pechino', 'Seul', 'Bangkok', 'Tokyo'], 3],
    ['Quale metallo è liquido a temperatura ambiente?', ['Mercurio', 'Ferro', 'Rame', 'Piombo'], 0],
    ['In che anno l’uomo è sbarcato sulla Luna?', ['1959', '1969', '1979', '1989'], 1],
    ['Qual è il mare più salato d’Italia?', ['Tirreno', 'Adriatico', 'Mare Morto', 'Mar Ionio'], -1],
    ['Chi ha scritto la Divina Commedia?', ['Petrarca', 'Boccaccio', 'Dante Alighieri', 'Manzoni'], 2],
    ['Qual è l’osso più lungo del corpo umano?', ['Omero', 'Tibia', 'Perone', 'Femore'], 3],
    ['Quale alimento è fatto con farina, acqua e lievito?', ['Pane', 'Riso', 'Pasta', 'Patate'], 0],
    ['Qual è la capitale dell’Australia?', ['Sydney', 'Canberra', 'Melbourne', 'Perth'], 1],
    ['Quante facce ha un cubo?', ['4', '5', '6', '8'], 2],
    ['Quale strumento musicale ha 88 tasti?', ['Violino', 'Flauto', 'Arpa', 'Pianoforte'], 3],
    ['Quale nazione ha la forma di uno stivale?', ['Italia', 'Spagna', 'Grecia', 'Turchia'], 0],
    ['Qual è il colore che si ottiene mescolando blu e giallo?', ['Rosso', 'Verde', 'Viola', 'Arancione'], 1],
    ['Quanti giorni ha un anno bisestile?', ['364', '365', '366', '367'], 2],
    ['Qual è il monte più alto del mondo?', ['K2', 'Monte Bianco', 'Kilimangiaro', 'Everest'], 3],
    ['Quale animale produce il miele?', ['Ape', 'Formica', 'Vespa', 'Farfalla'], 0],
    ['In quale continente si trova l’Egitto?', ['Asia', 'Africa', 'Europa', 'Oceania'], 1],
    ['Quante sono le regioni italiane?', ['18', '19', '20', '21'], 2],
    ['Qual è il metallo usato per i fili elettrici?', ['Oro', 'Ferro', 'Alluminio', 'Rame'], 3],
    ['Qual è il nome del cane di Topolino?', ['Pluto', 'Pippo', 'Paperino', 'Gaston'], 0],
    ['Quale pianeta ha gli anelli più famosi?', ['Marte', 'Saturno', 'Giove', 'Nettuno'], 1],
    ['Quante carte ci sono in un mazzo italiano da 40?', ['20', '30', '40', '52'], 2],
    ['Qual è la lingua ufficiale del Brasile?', ['Spagnolo', 'Inglese', 'Francese', 'Portoghese'], 3],
    ['Quale di questi è un mammifero?', ['Delfino', 'Squalo', 'Polpo', 'Gambero'], 0],
    ['Chi ha inventato la lampadina a incandescenza commerciale?', ['Nikola Tesla', 'Thomas Edison', 'Galileo Galilei', 'Isaac Newton'], 1],
    ['Quanto fa 12 × 12?', ['124', '132', '144', '154'], 2],
    ['Qual è la capitale della Francia?', ['Lione', 'Marsiglia', 'Nizza', 'Parigi'], 3],
    ['Quale vitamine contiene soprattutto l’arancia?', ['Vitamina C', 'Vitamina D', 'Vitamina K', 'Vitamina B12'], 0],
    ['Quale città è famosa per i canali e le gondole?', ['Firenze', 'Venezia', 'Napoli', 'Bologna'], 1],
    ['Quale sport si gioca con una racchetta e un volano?', ['Tennis', 'Squash', 'Badminton', 'Padel'], 2],
    ['Quale è il numero di cromosomi in una cellula umana?', ['23', '38', '44', '46'], 3],
    ['Qual è il lago più grande d’Italia?', ['Garda', 'Maggiore', 'Como', 'Trasimeno'], 0],
    ['Quale pittore si è tagliato parte di un orecchio?', ['Picasso', 'Van Gogh', 'Monet', 'Dalì'], 1],
    ['Quale unità misura la temperatura in Italia?', ['Calorie', 'Newton', 'Gradi Celsius', 'Watt'], 2],
    ['Quale pianeta è conosciuto come il pianeta rosso?', ['Venere', 'Saturno', 'Nettuno', 'Marte'], 3]
].filter(row => row[2] >= 0).map(([q, options, answer]) => ({ q, options, answer }));

const MIMO = [
    'Fare il caffè', 'Guidare un’auto', 'Un pinguino', 'Il direttore d’orchestra', 'Un robot che si scarica',
    'Zumba', 'Pescare un pesce enorme', 'Fare la spesa', 'Un vampiro che si brucia al sole', 'Un supereroe in ritardo',
    'Un elefante che starnutisce', 'Togliersi una scarpa troppo stretta', 'Un gatto che vede un cetriolo', 'Il vento che porta via il cappello',
    'Un turista che chiede una foto', 'Un cane che fa le feste', 'Un cameriere che porta un vassoio pieno', 'Suonare la batteria in un concerto rock',
    'Un atleta che taglia il traguardo', 'Gelare in inverno', 'Un attore drammatico', 'Un robot che balla la macarena',
    'Scalare una montagna invisibile', 'Un poliziotto che dirige il traffico', 'Un topo che ruba il formaggio', 'Fare il pane a mano',
    'Un meccanico sotto la macchina', 'Una nonna che lavora a maglia', 'Un pugile che vince il titolo', 'Un apostrofo gigante',
    'Fare una foto con il telefono' , 'Un cuoco che assaggia la zuppa', 'Pattinare sul ghiaccio', 'Un fantasma che spaventa qualcuno',
    'Un orso che cerca il miele', 'Chi dorme in classe', 'Un aereo che decolla', 'Un nuotatore stanco',
    'Un gallo al mattino', 'Un tennista che serve', 'Un ladro silenzioso', 'Un bambino davanti a una torta'
].map(word => ({ word }));

const DISEGNO = [
    'Un faro', 'Una pizza', 'Un drago', 'La Torre di Pisa', 'Un gatto che dorme',
    'Un gelato', 'Un castello', 'Un razzo spaziale', 'Un albero di Natale', 'Una bicicletta',
    'Una tazza di caffè', 'Un pesce rosso', 'Un cappello da cowboy', 'Un robot', 'Una barca a vela',
    'Un palloncino', 'Una chitarra', 'Un fiocco di neve', 'Un vulcano', 'Una sirena',
    'Un trattore', 'Una luna con la faccia', 'Un mostro marino', 'Un elmo da cavaliere', 'Una chiave gigante',
    'Un cavalletto da pittore', 'Una corona', 'Uno scudo con uno stemma', 'Un ponte', 'Un mulino a vento',
    'Una lanterna magica', 'Un grappolo d’uva', 'Un guscio di lumaca', 'Un aquilone', 'Un igloo',
    'Una spada nella roccia', 'Un occhio gigante', 'Un fungo tappo', 'Una bottiglia con un messaggio', 'Un pettirosso su un ramo'
].map(word => ({ word }));

const ANAGRAMS = [
    ['TAVERNA', 'Dove si gioca e si raccontano storie'], ['DRAGO', 'Creatura che sputa fuoco'], ['CASTELLO', 'Dimora con torri e mura'],
    ['AMETISTA', 'La pietra viola della Taverna'], ['BUSSOLA', 'Serve a trovare il nord'], ['TELESCOPIO', 'Serve a guardare le stelle'],
    ['CALAMARO', 'Mollusco con le tentacoli'], ['PIRATA', 'Solca i mari in cerca di tesori'], ['CORONA', 'La porta un re'],
    ['SPADA', 'Arma del cavaliere'], ['SCUDO', 'Protegge dai colpi'], ['POZIONE', 'Bevanda magica in una boccetta'],
    ['CAVALIERE', 'Cavalca in armatura'], ['TESORO', 'Lo cerca chi segue una mappa'], ['MAPPA', 'Disegno di un territorio'],
    ['BOTTIGLIA', 'Contiene un messaggio o una pozione'], ['LANTERNA', 'Fa luce al buio'], ['CARROZZA', 'La trainano i cavalli'],
    ['ARCIERE', 'Scaglia frecce'], ['STREGA', 'Prepara filtri nella caldaia'], ['FORESTA', 'Tanti alberi insieme'],
    ['VULCANO', 'Montagna che erutta'], ['DESERTO', 'Mare di sabbia'], ['OCEANO', 'Il mare più grande'],
    ['MONTAGNA', 'Cima da scalare'], ['PONTE', 'Unisce due rive'], ['MERCATO', 'Dove si compra e si vende'],
    ['OCCHIALI', 'Si portano sul naso'], ['GIARDINO', 'Spazio verde con i fiori'], ['TROMBA', 'Strumento a fiato'],
    ['STIVALE', 'Calzatura alta'], ['BANDIERA', 'Sventola su un’asta'], ['CHIAVE', 'Apre una porta'],
    ['FORZIERE', 'Cassaforte dei pirati'], ['FANTASMA', 'Apparizione che fa spavento']
].map(([answer, hint]) => ({ kind: 'anagram', answer, hint }));

const TABOO = [
    ['Pizza', ['Margherita', 'Forno', 'Pomodoro']], ['Gatto', ['Miagola', 'Topo', 'Felino']],
    ['Sole', ['Giorno', 'Caldo', 'Stella']], ['Mare', ['Acqua', 'Onda', 'Spiaggia']],
    ['Scuola', ['Alunni', 'Insegnante', 'Compiti']], ['Automobile', ['Ruote', 'Motore', 'Guidare']],
    ['Caffè', ['Tazzina', 'Mattina', 'Caffeina']], ['Telefono', ['Chiamare', 'Schermo', 'Numero']],
    ['Neve', ['Freddo', 'Bianca', 'Inverno']], ['Luna', ['Notte', 'Satellite', 'Piena']],
    ['Calcio', ['Pallone', 'Gol', 'Partita']], ['Libro', ['Leggere', 'Pagine', 'Storia']],
    ['Bicicletta', ['Pedali', 'Ruote', 'Catena']], ['Montagna', ['Vetta', 'Salire', 'Neve']],
    ['Compleanno', ['Torta', 'Candeline', 'Regali']], ['Orologio', ['Ore', 'Lancette', 'Tempo']],
    ['Pesce', ['Pinne', 'Squame', 'Acqua']], ['Fuoco', ['Fiamma', 'Bruciare', 'Caldo']],
    ['Treno', ['Binari', 'Stazione', 'Vagone']], ['Aereo', ['Volare', 'Ali', 'Aeroporto']],
    ['Chitarra', ['Corde', 'Suonare', 'Musica']], ['Cane', ['Abbaia', 'Coda', 'Osso']],
    ['Pioggia', ['Gocce', 'Ombrello', 'Bagnato']], ['Festa', ['Ballare', 'Musica', 'Invitati']],
    ['Panino', ['Pane', 'Farcito', 'Pranzo']], ['Letto', ['Dormire', 'Cuscino', 'Materasso']],
    ['Specchio', ['Riflesso', 'Vetro', 'Guardarsi']], ['Ombrello', ['Pioggia', 'Aprire', 'Manico']],
    ['Gelato', ['Freddo', 'Cono', 'Dolce']], ['Farfalla', ['Ali', 'Bruco', 'Volare']]
].map(([word, banned]) => ({ kind: 'taboo', word, banned }));

const PAROLA = [];
// Alterna anagrammi e parole vietate per mescolare le due varianti.
const maxParola = Math.max(ANAGRAMS.length, TABOO.length);
for (let i = 0; i < maxParola; i += 1) {
    if (ANAGRAMS[i]) PAROLA.push(ANAGRAMS[i]);
    if (TABOO[i]) PAROLA.push(TABOO[i]);
}

export const CRANIUM_CARDS = {
    trivia: TRIVIA,
    mimo: MIMO,
    disegno: DISEGNO,
    parola: PAROLA
};

export const CRANIUM_MAX_PLAYS = 4; // turni per squadra
