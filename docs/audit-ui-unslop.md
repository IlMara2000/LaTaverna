# Audit UI con unslop — avvio

29 novembre 2026 · area Magic (lobby, mulligan, tavolo, collezione)
Skill: `unslop` di Damir Sokolovsky (CC BY 4.0), installata in `skills/unslop`.

## Perimetro e metodo

Guardate davvero, con una partita vera contro il Bot:

- `/magic/partita` — lobby ("Partita in solitaria", "Collegati al tavolo");
- mulligan londinese, prima schermata della partita;
- tavolo in immersiva, con una terra giocata e una creatura evocate;
- `/magic` — collezione (tema chiaro "clay");
- `/` — home, presa come riferimento di cosa la Taverna sa già fare.

Metodo: dev server Vite su `127.0.0.1:5173`, mazzo di prova valido (100 carte)
scritto in `localStorage`, partita contro il Bot, misure DOM (posizione e
larghezza delle tre corsie) e lettura del CSS che produce ciò che si vede.

**Vincolo dichiarato:** la palette resta quella di oggi (ametista, ottone,
legno). Questo audit non propone colori nuovi: propone di usarli in un modo
solo, invece di cinque.

## Esito in una riga

Il tavolo è **slop leggero** (è un'interfaccia vera, con gerarchia e
animazioni che spiegano qualcosa); la lobby e la collezione sono **slop
medio** (superfici traslucide, gradienti viola, etichette maiuscole
spaziate, tre raggi diversi per la stessa famiglia di controlli).

## Segni trovati

### Superfici e colore

- Gradiente viola sui pulsanti primari: `.mp-button` e `.mp-start` in
  `src/dashboards/magicPlay.css:47-54` (`linear-gradient(135deg,#8b5cf6,#4c1d95)`,
  `letter-spacing:.1em`). È il segno più visibile della lobby: "AVVIA CONTRO IL
  BOT" è una barra viola luminosa larga tutta la scheda.
  → superficie piena di un solo neutro della palette; l'accento resta sul
  bordo o sul testo.
- Lavaggio viola sul tavolo: `.mt-board` in `src/match/table.css:72`
  (`radial-gradient(90% 62% at 50% 46%, rgb(120 92 180 / 14%) …)` più un
  secondo alone in basso). Il colore dovrebbe venire dalle carte, non dal
  tavolo. → tinta unica, nessun alone dietro il contenuto.
- Pannelli traslucidi sopra la locanda: `.mp-panel` / `.mp-panel-soft`
  (`magicPlay.css:24-25`, `rgba(24,15,38,.86)`), con lo sfondo della locanda
  che passa sotto il testo. → una superficie opaca, bordo capello al 6-10%.
- Bordi colorati ad alta presenza: `--mp-line` è `rgba(196,164,255,.22)`, usato
  su ogni riquadro (pannelli, carte, pulsanti, select). Ogni elemento è
  evidenziato, quindi niente si distingue. → capello più tenue, uno solo per
  livello.
- Due mondi nella stessa sezione: la collezione è chiara, di carta
  (`src/dashboards/magic-clay.css`, pannello bianco su `/magic`), il tavolo è
  ametista scuro (`magicPlay.css`). Passando da "Collezione" a "Partita" si
  cambia universo. → decidere quale dei due è la Taverna e allineare l'altro,
  senza cambiare i colori: solo quale superficie li porta.

### Tipografia

- Etichette maiuscole con tracking largo: `.mp-overline`
  (`magicPlay.css:23`, `.18em`), `.mt-lane__label` (`table.css:150`, `.14em`),
  più `TAVOLO · MAGIC`, `CONTRO IL BOT`, `MULTIPLAYER`, `TERRE`, `CREATURE`.
  → frase normale, tracking normale; la gerarchia la fanno dimensione e colore.
- Tre famiglie nello stesso percorso: Bangers (display, titoli urlati in
  corsivo obliquo), Manrope per il corpo, e cifre senza `tabular-nums` in
  alcuni punti. → una famiglia per l'interfaccia più una display, e numeri
  tabulari.
- Pavimento tipografico basso: `magic.css` scende a `9px` (`magic-owned-info
  small`, `magic-deck-row small`), `table.css` usa `max(10px, …)` per le
  etichette di corsia. → minimo 11-12px; le etichette di corsia possono
  sparire del tutto quando la corsia ha le carte.

### Spazi

- Valori fuori dalla griglia da 4px mescolati a raggi tutti diversi:
  `.mp-small` `padding: 6px 12px` + `border-radius: 9px`, select `10px`,
  pulsanti `12px`, pannelli `16px`/`18px`, carte `12px`, mano `14px`.
  → padding 8/12/16/24, tre raggi (controllo 8-10, carta 12-16, pannello 16-20)
  e raggi annidati = raggio esterno meno il padding.
- La stessa informazione è vestita in tre modi: contatore "45 carte" in
  pillola lilla, `CMD 6/21` in pillola rossa (`table.css:228`), "in campo · in
  mano · al cimitero" in testo semplice (`mt-opponent-head__count`).
  → un solo modo, testo mono quieto, tranne il numero che conta.

### Icone

- Glifi mescolati a icone SVG: `←`, `☰`, `✕`, `♥`, `◆`, `⬅` come testo, e in
  `src/dashboards/magic.js:493` due SVG disegnati a mano per fotocamera e
  galleria. → un set solo, 16 o 18px, stroke 1.5, colore del ruolo di testo
  (le SVG della fotocamera sono già nello stile giusto: diventano il
  riferimento).
- Il `♥` accanto alle vite e il `◆` della lealtà sono semantici, non
  decorativi: restano, ma come icona del set, non come carattere.

### Testi

- La stessa cosa detta tre volte nella lobby: "Gioca la tua partita",
  "Partita in solitaria", "AVVIA CONTRO IL BOT", più "Sfida il Bot della
  Taverna: stesso mazzo per entrambi, nessun collegamento richiesto."
  → un titolo, una riga, un pulsante.
- Etichette lunghe dove basterebbe la parola: "Tocca una terra o una fonte con
  Mana per aggiungere mana" occupa una riga intera sotto la riserva.
- `AVVIA CONTRO IL BOT` è maiuscolo con tracking: è un'etichetta, non un
  comando. → "Avvia la partita".

### Dettagli e movimento

- Le animazioni hanno uno scopo e rispettano `prefers-reduced-motion`
  (`table.css:328-1400`: entrata carta, tap, pesca, cambio turno). **Niente da
  togliere**: è la parte già fatta bene.
- Manca però una curva e una durata uniche: convivono `ease-out`,
  `cubic-bezier(.22,1,.36,1)` e durate da 120 a 320ms. → una curva, due
  durate (feedback breve, entrata più lunga).
- Disegno del campo: le tre corsie sono ora **terre | creature | permanenti**
  (`src/match/table.js:94-98`), misurate a 1440×900: corsie larghe 374px,
  creature al centro. Da guardare ancora sul telefono in orizzontale, dove le
  corsie tornano fasce sovrapposte.

## Verifiche fatte in questo giro

- Campo a tre corsie: misurato a 1440×900 con una partita vera, `flex-direction:
  row`, corsie larghe 374px in ordine terre (x 13) → creature (x 393) →
  permanenti (x 772); una terra giocata e una creatura evocate finiscono nelle
  corsie giuste.
- `npm run lint`: sintassi ok su 101 file.
- `npm run test:table` (quattro misure, 32 controlli): 28 ok, 4 errori, tutti
  nello scenario `blocco/ingresso` ("schermata non raggiunta"). Gli stessi 4
  errori compaiono con la modifica messa da parte (`git stash`), quindi sono
  precedenti al cambio di ordine delle corsie e non dipendono da questo
  lavoro.

## Direzione (proposta, da confermare)

- **Prodotto.** Un tavolo da gioco per chi ha una collezione Magic e vuole
  giocarla contro il Bot o con gli amici, senza montare nulla.
- **Carattere.** Notturno, preciso, un po' solenne.
- **Mondo.** La locanda a lume di candela: legno scuro, ottone, feltro verde.
- **Momenti.** L'arte delle carte e il campo: l'unica zona ricca di colore. Il
  resto (hud, corsie, comandi, mano) è quinta quieta.
- **Firma.** La pallina d'ottone della priorità: un solo punto acceso che dice
  di chi è la parola, e si sposta. Esiste già; diventa l'unico punto acceso
  dello schermo.

## Cosa resta fuori

- Palette: nessun colore nuovo, nessuna tinta cambiata.
- Regole, motore, struttura delle sezioni: intatti.
- Home e minigiochi: visti solo come riferimento, non audited.

## Prossimi passi (ordine unslop)

1. **Fatto** — Spazi (8/12/16 sui 4px, raggi controllo 8 / carta 12 / pannello
   16, un solo modo per i contatori) e superfici: i gradienti viola sono
   appiattiti dentro la palette. Dettaglio in fondo.
2. Testi (lobby in tre righe, etichette corte, via il maiuscolo spaziato).
3. Tipografia (una display + una UI, pavimento 11-12px, numeri tabulari).
4. Dettagli (icone da un set solo, bordi capello, pillole → testo).
5. Superfici rimaste (il tema chiaro della collezione contro il tavolo scuro:
   serve decidere quale dei due è la Taverna).

## Passo 1 — cosa è cambiato

- `magicPlay.css`: scala di spazi e raggi come variabili
  (`--mp-s2/s3/s4`, `--mp-r-control/card/panel`); tutti i `border-radius`
  9/10/14/18 portati ai tre valori; padding dei pannelli sulla griglia;
  select e pulsanti a 44px di altezza minima.
- Pulsanti: via il `linear-gradient` viola, dentro `#4a2c78` (uno degli stop
  che c'erano) e via l'ombra colorata e il gradiente d'alone della card
  d'avvio in `arena.css`.
- `table.css`: `.mt-board` senza i due aloni viola (passa il fondo del
  tavolo), ombra del campo neutra, `CMD n/21` non più pillola rossa ma testo
  con cifre tabulari, come gli altri contatori della testata.
- Palette intatta: nessuna tinta nuova, solo toni già presenti usati in
  pieno invece che in gradiente.

Verifica: `npm run lint` ok; `npm run test:table` con gli stessi 4 errori
preesistenti di `blocco/ingresso` e nessuna misura di layout fuori soglia;
lobby e tavolo guardati a 1280×800 e 1440×900.
