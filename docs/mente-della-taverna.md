# La mente della Taverna

Briefing del fondatore raccolto il 17 ottobre 2026, aggiornato alla direzione attuale del progetto. Documento di visione e pianificazione, non descrizione di funzionalità già pubblicate. Le decisioni del fondatore sono distinte dalle raccomandazioni da validare.

Nota di allineamento: La Taverna è open source (GPL v3) e senza scopo di lucro, come dichiarato in `NOTICE.md` e nell'informativa privacy. Le ipotesi di merchandise, partner commerciali, sponsorizzazioni e cessione dell'asset presenti nelle versioni precedenti di questo documento sono superate e non fanno parte della direzione del progetto.

## Identità e risultato desiderato

La Taverna è un luogo online gratuito in cui passare tempo da soli o insieme: giochi, carte, avventure, lettura e community. La Bottega è stata ritirata: il progetto è open source e senza scopo di lucro, quindi non c'è una sezione commerciale.

Obiettivo del fondatore: una piattaforma gratuita e sostenibile nei costi, con gestione progressivamente delegata a persone e AI. Non è prevista una cessione dell'asset né un'attività commerciale collegata al servizio. L'indipendenza dal fondatore resta un requisito operativo da misurare, non una conseguenza automatica dell'uso dell'AI.

Posizionamento proposto: «Entra in Taverna: trovi sempre qualcosa da giocare e qualcuno con cui condividerlo». Brand di community, con estetica fantasy e materiali utilizzabili anche fuori dalla piattaforma. La varietà da sola non dimostra un vantaggio competitivo.

## Decisioni espresse dal fondatore

- Accesso gratuito all'hub e ai giochi come principio; nessun piano premium previsto.
- Ritirare la Bottega: l'offerta legata a bocchini e fumo esce dal progetto e non viene sostituita da un catalogo commerciale.
- Ritirare le ipotesi commerciali: brand partner, sponsorizzazioni, merchandise e cessione dell'asset non fanno parte del progetto, coerentemente con la scelta open source e senza scopo di lucro.
- Unificare le carte collezionabili sotto Carte: Magic/MTG, Pokémon, Yu-Gi-Oh! e One Piece.
- Classificare le carte caricate per gioco; mostrare le proprie carte e filtri attivi solo per i giochi posseduti. I filtri senza carte restano riconoscibili ma disabilitati, con spiegazione e possibilità di caricare nuove carte.
- Collocare anche Solitario, Scopa e Scala quaranta nella sezione Carte, distinguendo chiaramente giochi classici e collezioni.
- Migliorare i minigiochi e ampliare Lettura.
- Inserire D&D dentro Giochi di ruolo. Preparare campagne avviabili da soli con AI come master e compagni.
- Creare L'Oracolo, assistente inizialmente richiesto su Grok/xAI, poi integrato con la chiave Groq fornita per carte, effetti, immagini, regolamenti e videogiochi, con ricerca quando servono informazioni aggiornate.
- Costruire un sistema di misurazione dell'utenza e dei costi di gestione.

## Stato realizzato e limiti (19 ottobre 2026)

Implementazione locale, con migrazioni già applicate al database LaTaverna; la pubblicazione va verificata separatamente.

- Carte riunisce MTG, Pokémon, Yu-Gi-Oh! e One Piece come collezioni personali. I filtri vuoti sono disabilitati. Foto analizzata dal gateway FreeLLMAPI con conferma prima del salvataggio; MTG verificato per nome su Scryfall, gli altri giochi conservano metadati confermati dall’utente. Non sono implementati motori di partita o cataloghi ufficiali degli altri tre TCG; riconoscimento della stampa esatta e relative icone restano da integrare.
- Solitario e Scopa conservati; aggiunta Scala quaranta contro computer, singola smazzata. Nessun multiplayer Scala quaranta ancora.
- Giochi di ruolo contiene D&D e due scenari originali pronti. L’Oracolo usa scena, iniziativa, token e chat; narra e interpreta un compagno. Schede, tiri, inventario e token restano gestiti dai controlli della board, non aggiornati automaticamente dall’AI. Le campagne sono riprendibili dalle sessioni D&D.
- Il fondatore ha fornito una chiave **Groq**, servizio diverso da **Grok/xAI**. Dal 5 novembre 2026 l’integrazione effettiva passa dal gateway **FreeLLMAPI** (API OpenAI-compatibile con failover sui provider gratuiti), descritto in `docs/oracolo-freellmapi.md`. Chat dedicata, immagini, ricerca esplicita e Oracolo sulla board condividono autenticazione e quote server: 5 richieste giornaliere per ospite, 30 per registrato, 300 globali. Sono limiti di richieste, non un tetto monetario garantito; anche i tentativi falliti consumano quota. Le quote per ospite non impediscono creazione di nuovi account, mentre il tetto globale limita il consumo totale.
- La Bottega è stata ritirata insieme ai quattro vecchi prodotti: catalogo, ordini e ruolo di gestione sono eliminati dalla migrazione `20261205190000_remove_shop_section.sql`, e il bucket delle immagini prodotto non esiste più.
- Le metriche riservate ai gestori Bottega e la funzione `community_metrics` sono state rimosse con la sezione: non resta alcuna dashboard commerciale né simulatore di commissioni.
- Lettura conserva la libreria PDF e ora registra l’apertura; guide, racconti, eventi e nuovi minigiochi non di carte restano in roadmap.

## Pubblico, esperienza e differenziazione da validare

Pubblico iniziale consigliato: piccoli gruppi italiani e appassionati di carte e GDR, inclusi principianti che vogliono iniziare senza organizzazione complessa. Il pubblico potenziale può essere più ampio; acquisire tutti contemporaneamente disperderebbe lo sviluppo.

La home deve rispondere a tre intenzioni: gioco subito, trovo/invito compagnia, riprendo ciò che stavo facendo. Percorsi principali: Carte, Minigiochi, Giochi di ruolo, Lettura; l'Oracolo è trasversale. Eventi e community diventano una destinazione dedicata quando hanno attività sufficiente.

Vantaggio proposto: continuità fra collezione, spiegazione di una carta, partita, gruppo, evento e contenuto pertinente, con un'identità unica. Da provare con comportamento degli utenti, non da dichiarare già acquisito. Board Game Arena offre già gioco gratuito e vantaggi Premium: la gratuità isolata non basta a distinguersi.

Viralità utile: invito a una partita, ripresa di una campagna con amici, sfida condivisa, evento ricorrente. Premiare partecipazione reale; misurare quante persone invitate completano una prima attività e ritornano. Giveaway possono essere esperimenti di acquisizione, non il motore principale: valutare il costo per nuovo utente trattenuto.

Lettura: sperimentare guide originali ai giochi, racconti della community, diari di campagna, gruppi di lettura e incontri con autori. Selezionare contenuti pubblicabili e autorizzati prima di ampliarli.

Minigiochi candidati da confrontare: sfida logica giornaliera per il ritorno individuale, quiz cooperativo e gioco di disegno/indovinelli per inviti di gruppo. Scegliere un esperimento per volta in base a tempo necessario per iniziare, completamento, ritorno e costo di manutenzione.

## Ipotesi commerciali superate

Le versioni precedenti di questo briefing proponevano un modello economico con merchandise proprio, partner commerciali, sponsorizzazioni, abbonamento fornitori, membership utenti e crediti AI, oltre alla preparazione di una possibile cessione dell'asset. Queste ipotesi sono superate e non vanno trattate come proposte in attesa di approvazione: La Taverna è open source e senza scopo di lucro, non vende prodotti, abbonamenti o pubblicità e non ha un valore di cessione da costruire (vedi `NOTICE.md` e `/privacy`).

Restano validi solo gli obiettivi non commerciali: un'esperienza che genera ritorno, eventi con organizzatori e sedi ospiti quando ci sarà attività sufficiente, campagne originali e strumenti per collezionisti. Sono opzioni di prodotto, non impegni dell'attuale roadmap, e non devono introdurre prezzi, sponsor o ricavi.

## Misurazione di utenza e costi

Registrazioni, pubblico attivo e utenti trattenuti sono grandezze diverse e vanno tenute separate. Nessun dato attuale di traffico o costo è stato verificato per questo briefing.

Cruscotto mensile proposto:

- Registrati cumulativi e nuovi registrati, senza confonderli con gli attivi.
- WAU/MAU: utenti unici che completano un'attività significativa negli ultimi 7/30 giorni; definire gli eventi per gioco, lettura e collezioni ed escludere bot/account interni.
- Attivazione: quota dei nuovi utenti che completa la prima attività entro 7 giorni.
- Ritorno per coorte: quota attiva nei giorni 7–13 e 28–34 dalla prima attività, calcolata solo per coorti mature. Mantenere identiche finestre nei confronti.
- Sessioni concluse, gruppi che ritornano, inviti inviati/accettati e invitati poi attivati.
- Costi AI, hosting, assistenza e acquisizione organica; costo del lavoro delegato e ore del fondatore.
- Quota di operazioni risolte senza fondatore, interventi urgenti e incidenti.

Formula di gestione:

```
attivi_finali = attivi_mantenuti + riattivati + nuovi_attivati
costo_operativo_norm = costi_variabili + costi_fissi + costo_di_sostituzione_del_lavoro_del_fondatore
```

Il costo di sostituzione del lavoro del fondatore serve a capire quanto costerebbe la delega, non a stimare un prezzo di vendita. Le voci di ricavo, CAC e valore di coorte non si applicano a un progetto gratuito e senza attività commerciale.

## Specifiche essenziali da conservare

### Carte multigioco

Separare il catalogo delle carte dalle copie possedute. Ogni riferimento deve avere gioco, identificativo della fonte, espansione, numero, lingua e variante; ogni copia posseduta deve mantenere proprietario e quantità. Non confondere riconoscimento del gioco con identificazione esatta della stampa.

Flusso: caricamento → candidati di riconoscimento → validazione con catalogo del gioco → conferma/correzione → salvataggio → filtro aggiornato. Se ambiguo, chiedere conferma senza assegnare silenziosamente il gioco sbagliato. Conservare tutte le collezioni Magic esistenti durante l'estensione. Verificare disponibilità e termini delle fonti per ciascun gioco prima dell'integrazione.

Criterio di accettazione: chi possiede solo One Piece vede le sue carte e il filtro One Piece attivo; gli altri filtri sono disabilitati ma comprensibili. Rimuovendo l'ultima carta, lo stato si aggiorna senza perdere l'accesso al caricamento.

### Giochi di ruolo e campagne autonome

D&D è una sottosezione di Giochi di ruolo. Primo esperimento: una breve avventura originale guidata, personaggio pronto, un compagno AI, salvataggio e ripresa. Separare narratore AI, regole/risoluzione dei tiri e stato persistente della campagna. Aggiungere più compagni solo dopo aver verificato coerenza, latenza e costi.

Criterio di accettazione: un nuovo utente può iniziare e concludere una sessione senza master umano, riprenderla senza perdere inventario e progressi e capire quando il servizio AI è indisponibile. Usare materiali compatibili con i diritti di utilizzo verificati per il progetto.

### L'Oracolo

Nome pubblico: L'Oracolo. Provider inizialmente richiesto: Grok/xAI; provider effettivamente collegato: gateway FreeLLMAPI. Accesso tramite chat autonoma e contesti carta/campagna. Distinguere spiegazioni, ruling ufficiali, suggerimenti e informazioni di mercato. Per informazioni correnti usare ricerca esplicita e citare fonte/data; il modello da solo non equivale a una ricerca aggiornata. Non presentare un prezzo di carta senza stampa, lingua, condizione e data della fonte.

Requisiti operativi: credenziale server, modello configurabile, quote per utente, limiti di costo, monitoraggio della spesa, gestione degli errori, sessioni private e conferma per azioni che modificano dati. La chiave non va nel browser o nel repository. Verificare account API e disponibilità di fatturazione; l'accesso alla chat Grok non prova che l'API sia configurata. Se necessario chiedere al fondatore di accedere all'account, senza inviare segreti in chat.

Test di accettazione: domanda su un effetto con fonte, immagine ambigua con richiesta di conferma, informazione recente con ricerca, quota esaurita con messaggio comprensibile, nessuna chiave nel bundle. Il collegamento via FreeLLMAPI è stato verificato con risposte reali; Grok/xAI non è configurato.

## Roadmap proposta per risultati, senza scadenze inventate

1. **Fondamenta:** ritirare la Bottega, definire navigazione unificata e misurazione, collaudare i giochi esistenti. Risultato: percorsi coerenti e dati di riferimento affidabili.
2. **Carte:** consolidare Magic, creare modello multigioco e aggiungere progressivamente gli altri tre TCG; ricollocare Scopa e Solitario e implementare Scala quaranta. Risultato: caricamento, filtro e partita verificati sui flussi richiesti.
3. **Oracolo:** consolidare il gateway FreeLLMAPI, chat contestuale e budget; la ricerca con fonti richiede un servizio di search dedicato. Risultato: assistente utilizzabile con qualità e costo misurati.
4. **GDR:** riunire D&D nella sezione, pubblicare una campagna autonoma breve. Risultato: sessione completa e riprendibile senza intervento umano.
5. **Ritorno:** eventi ricorrenti e un esperimento minigioco/lettura. Risultato: dati sul ritorno e sul costo di gestione per decidere cosa ampliare.
6. **Delega:** procedure, ruoli, automazioni e responsabili. Risultato: operatività ordinaria sostenuta senza interventi quotidiani del fondatore.

AI e automazioni possono assistere supporto, catalogazione, report e moderazione preliminare. Assegnare responsabilità umane per controversie, sicurezza e decisioni di progetto; registrare le azioni e prevedere escalation. Valutare con continuità i diritti su contenuti, l'adeguatezza per utenti minorenni e le condizioni di eventi/premi al momento di progettare le relative funzioni.

## Domande ancora aperte

- Quale pubblico deve trovare per primo un'esperienza completa: collezionisti TCG, gruppi GDR o giocatori occasionali?
- Quale budget mensile e quale disponibilità del fondatore sono sostenibili fino alla copertura dei costi?
- Per accesso gratuito si intende anche AI illimitata o è compatibile una quota gratuita con uso aggiuntivo a pagamento?
- Come si documenta la sostenibilità dei costi in assenza di ricavi?

## Fonti consultate il 17 ottobre 2026

- Board Game Arena, FAQ: https://en.boardgamearena.com/faq — confronto circoscritto su accesso gratuito e Premium; non analisi completa dei competitor.
- xAI, Web Search: https://docs.x.ai/developers/tools/web-search — ricerca esplicita per dati aggiornati.
- xAI, Pricing: https://docs.x.ai/developers/pricing — costi di modello e strumenti da verificare quando si seleziona la configurazione.

Le scelte di business e le priorità di questo documento sono proposte progettuali, non risultati di una ricerca di mercato o di una valutazione aziendale.
