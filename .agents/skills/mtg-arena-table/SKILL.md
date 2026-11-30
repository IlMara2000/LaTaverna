---
name: mtg-arena-table
description: Costruisce o corregge il tavolo di Magic della Taverna con le similitudini di MTG Arena — centro del campo vuoto, vita in un medaglione sul bordo, comandi solo sui fianchi, nessuna barra che taglia il tavolo. Usare quando il tavolo Magic sembra una pagina web appoggiata sopra le carte, quando una fascia di comandi attraversa il centro, o quando si vuole che il tavolo somigli a quello che i giocatori conoscono da Arena.
---

# Tavolo Magic con le similitudini di Arena

Riferimento guardato davvero (non a memoria): Delmo, *«MYTHIC iniziando DA ZERO
con un ACCOUNT NUOVO FREE TO PLAY»*, YouTube `youtu.be/hy1wSx1BR2s`, fotogrammi
estratti a 6:40, 23:20 e 41:40 con `yt-dlp` + `ffmpeg`, letti a immagine.

Quello che si vede in Arena, in cinque righe:

1. **Il centro del tavolo è vuoto.** Nessuna fascia, nessun pannello, nessun
   titolo: solo le carte, appoggiate sul terreno. Il 60% dello schermo non ha
   interfaccia. È il tratto che rende Arena un tavolo e non una dashboard.
2. **La vita è un medaglione.** Un cerchio con il numero, addosso al giocatore
   (in basso per te, in alto per l'avversario), non una riga di testo in una
   barra.
3. **I comandi stanno sui fianchi.** Priorità e «passa» sul bordo destro, mazzo,
   cimitero ed esilio in una striscia d'angolo, impostazioni in alto a destra.
   Niente menu al centro: quello che non è una carta vive sul bordo.
4. **L'interfaccia è piccola e si accende quando serve.** Del chrome restano
   icone e pillole da 30-40 px; l'unico elemento acceso è la carta giocabile,
   che prende un alone. Il resto è spento.
5. **La mano è una striscia bassa**, larga quanto lo schermo, e le carte in
   campo restano il contenuto principale.

## Come si applica alla Taverna

Il tavolo vero è `src/match/table.js` + `src/match/table.css` (non il legacy
`mp-board`). I comandi arrivano da `magicPlay.js` come `state.commands` dentro
`.mt-commands`, che è una riga della griglia di `.mt-board`.

Regole che hanno funzionato (vedi il blocco `tavolo senza barra` in coda a
`table.css`):

- `.mt-commands` diventa `position: absolute; inset: 0` con
  `pointer-events: none`, e i figli `pointer-events: auto`: il velo non ruba i
  click alle carte.
- La riga della griglia va portata a `0` e le righe dei figli assegnate a mano
  (`grid-row: 1..5`), altrimenti resta una banda vuota sopra la mano.
- `flex-wrap: nowrap` sui contenitori a colonna: con `wrap` la riga si
  restringe al contenuto e `align-items: flex-end` non sposta niente.
- Corsia di rispetto a destra (`padding-inline-end` sul board) **più larga**
  della colonna comandi, e i pulsanti con `max-inline-size: 100%` +
  `text-overflow: ellipsis`: senza, i nomi lunghi (comandante, bersaglio)
  sfondano il bordo.
- La vita resta un medaglione anche quando si riduce a icona, e non deve
  coprire la prima carta della mano.
- Con una scelta in corso (blocchi, mulligan, risultato) la fascia **torna
  centrata**: sono domande, non comandi, e hanno bisogno di tutta la larghezza.
- Solo sopra 521 px di altezza in orizzontale: su telefono il tavolo resta
  quello di prima, che è già ottimizzato per il pollice.

## Da non fare

- Non aggiungere nuove tinte: la palette della Taverna resta quella. Arena si
  cita per **impianto**, non per colori.
- Non spostare nel bordo controlli che servono *durante* la scelta (blocchi,
  ordine del danno): lì la fascia centrata è la scelta giusta.
- Non togliere il medaglione senza rimettere la vita da un'altra parte: il
  numero deve restare leggibile a colpo d'occhio.
- Non copiare l'arte di Arena, i suoi font o i suoi simboli: si prendono le
  regole di impaginazione.

## Verifica

1. `npm run lint`.
2. `BASE=http://127.0.0.1:5173 npm run test:table`: le misure di layout devono
   restare sopra soglia ai quattro formati (i 4 errori `blocco/ingresso` sono
   preesistenti).
3. In partita vera, a 1280×720 e 1440×900: il centro del tavolo non ha barre,
   la vita è un cerchio sul bordo, nessun pulsante esce dal bordo destro, e una
   scelta (blocchi o mulligan) riporta la fascia al centro.
