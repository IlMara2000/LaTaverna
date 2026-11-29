# Leggere una carta da una foto: cosa è stato provato

Registro delle prove fatte (novembre 2026) sul riconoscimento automatico di una carta MTG da una foto, con i numeri misurati. Serve a non ripercorrere le stesse strade: **nessuna delle quattro ha superato la soglia di accettabilità sulle foto reali**, quindi nell'app non c'è rilevamento automatico della carta. Al suo posto c'è la guida all'inquadratura descritta in fondo.

## Come si misura

- **4 compositi**: la carta vera (Sol Ring, scansione Scryfall) proiettata con omografia su tavoli veri fotografati, sfocatura e JPEG come una foto da telefono. Due su tavolo scuro (`Magic the Gathering - Deck.jpg`), due su tavolo chiaro a quadri (`Campo de juego Magic.jpg`). Proporzioni della carta vere (0,716), inclinazioni 3–20°, una prospettiva lieve.
- **5 foto vere**: una carta tenuta in mano (Unsplash, inclinata ~10°, dita sul bordo) e quattro da Wikimedia Commons (carte sul tavolo, partite, mazzo).
- OCR: tesseract.js 7, `eng`, `langPath public/ocr`, `gzip: true` — la stessa configurazione dell'app. La prova della guida (sezione sotto) usa la finta camera a 1280×720 e legge i candidati dal DOM dell'overlay vero; la stessa catena è ripetibile da riga di comando con `node scripts/test-camera-band.mjs` (tre carte da Scryfall, la stessa fascia con l'8% di respiro e la stessa sequenza di query di `riconosciNomi`).
- Un caso conta come **riconosciuto** solo se il testo letto, passato a `api.scryfall.com/cards/named?fuzzy=`, restituisce il nome giusto. Le confidenze sono quelle di tesseract.

## Risultati

| Strada | Compositi | Foto vere |
|---|---|---|
| Rette di Hough → 4 angoli → omografia → OCR | 1/4 | 0/5 |
| Contorni chiusi: Canny → componenti → inviluppo → fit a 4 vertici (solidità ≥ 0,8, rapporto 0,716) | 3/4 | 0/5 |
| Come sopra + rifinitura dei lati sul gradiente | 3/4 | 0/5 |
| Barra del titolo a più scale, senza raddrizzamento | 0/4 | 0/5 |

Dettaglio della strada migliore (contorni), compositi: caso‑1 «Sol Ring» 81%, caso‑3 91%, caso‑4 80%; caso‑2 nessuna lettura. Con la rifinitura: 86%, 70%, 67% e caso‑2 ancora escluso.

Foto vere, con e senza rifinitura: foto in mano → 0 contorni (le dita aprono il bordo); tre foto → nessun contorno; due foto → un quadrilatero ma letture inutilizzabili («Sidon Lip ccc», «anil», «a bog»). La rifinitura sposta i lati di 8–13 px su 800 (2–3% della carta) ma non cambia nessun esito.

Senza raddrizzamento: 0 letture utili su tutte e nove le immagini; raddoppiando il fotogramma escono solo frammenti («neo Heron Onn», «witcon Onn», «Mogg Wry»).

## La catena della guida, misurata

Prova del percorso vero, senza webcam: una finta camera 1280×720 con dentro la carta proiettata dove la vede l'overlay (carta larga 227 px sullo schermo = 475 px nei pixel della camera), l'overlay della collezione aperto `getUserMedia` sostituito dallo stream, il worker dell'app e `riconosciNomi` veri, i candidati letti dal DOM. Tre carte Scryfall: Sol Ring, Swords to Plowshares, Counterspell.

| | Sol Ring | Swords to Plowshares | Counterspell |
|---|---|---|---|
| fascia esatta, tela 4×, «una riga» | niente (conf 0) | `ore to Powshares` (38) → fuzzy a vuoto | `ETT` (32) → 5 carte sbagliate |
| +8% di margine e tela ≤900 | `hr` | `Swords to Plowshares` ✓ | `CT` |
| sopra + «blocco di testo» e riga più sicura | `Sol Ring J` (86) ✓ | `Swords to Plowshares *` (75) ✓ | `Counterspell G&` (59) ✓ |

Prima: 0/3 — nessun candidato giusto, e una lettura che mostra cinque carte a caso. Dopo il margine e la tela: 1/3. Dopo anche il cambio di segmentazione: 3/3.

Cosa hanno insegnato i numeri:

- **Non è la larghezza a schermo.** L'OCR non vede i 227 px dell'overlay: con un flusso 720p la fascia arriva già a 497 px di camera. Anche ritagliando dalla scansione a piena risoluzione (488 px di carta) il testo si legge male allo stesso modo.
- **Otto per cento di respiro aiuta.** Senza margine Swords resta a confidenza 38 («ore to Powshares», che il fuzzy non recupera); con il margine sale a 82.
- **Il 4× va limitato.** A dimensione camera i glifi arrivano a ~190 px e peggiorano: la tela buona è 800–900 px, non 2000.
- **La modalità «una riga» non regge il margine.** Con l'8% in più entra un filo di artwork, quindi la fascia ha due righe: `pageseg 7` sceglie quella sbagliata (`CT` per «Counterspell»), `pageseg 6` le trova tutte e due.
- **La riga giusta non è la prima.** Su Sol Ring l'artwork produce una riga inventata a confidenza 12 e «Sol Ring J» è la seconda, a 86: vale la riga più sicura fra quelle con almeno quattro lettere.
- **L'inversione non serve.** Con la riga più sicura il titolo si legge in entrambe le polarità (Sol Ring 86 normale, 88 invertito), e la luminanza media dell'intera fascia non distingue comunque le barre scure: l'artwork chiaro sotto la barra la porta a 147, sopra la soglia di 128. Invertire costava una lettura dei pixel per fotogramma senza cambiare la lettura, quindi non c'è.

## Perché non funziona

1. **Il titolo è troppo piccolo.** Su una carta MTG occupa ~3% dell'altezza: se la carta è 630 px nel fotogramma, il titolo è 19 px. Il raddrizzamento aiuta soprattutto perché **ingrandisce** la carta a ~900 px, non perché la raddrizza.
2. **Canny spezza gli angoli.** A 400 px i quattro lati arrivano come componenti separate; servono mediana 3×3 prima di Canny, soglie relative al picco del gradiente, ispessimento dei bordi e rilevamento a 800 px perché il contorno si chiuda.
3. **La carta ha tre rettangoli annidati** (bordo esterno, cornice, riquadro artwork): entrambi i metodi si agganciano a quello con i bordi più netti, spesso l'artwork, e la testata resta fuori dal taglio.
4. **Serve un contorno chiuso.** Con le dita sul bordo o su sfondi a basso contrasto non c'è contorno: la rifinitura dei lati lavora dopo il fit, quindi non ha nulla su cui lavorare.
5. **Oggetti carta‑simili vincono.** Sul tavolo scuro il coperchio del porta‑mazzo è un quadrilatero più grande e contrastato: nei candidati la carta non c'è proprio.

## Se si riprende in mano

Solo tre strade hanno una possibilità concreta, in ordine di costo:

1. **Guidare l'inquadratura — fatta.** La fotocamera della collezione (`src/dashboards/magic.js`, stili in `src/dashboards/magic-viewer.css`) non cerca più la carta: mostra un riquadro tratteggiato con le proporzioni della carta (63:88) da riempire, con dentro la fascia verde del titolo (3–16% dell'altezza), e manda all'OCR **solo quella fascia**. Il nome letto non viene aggiunto da solo: si interroga il catalogo (nome esatto, poi `name:`, poi stampa italiana, poi fuzzy di Scryfall) e si mostrano fino a 5 candidati da confermare col tocco. Layout misurato a 390×844 e 844×390: guida 258×360 e 229×320 (rapporto 0,72), fascia al 3,4–3,6% della carta, alta il 12,8% e larga il 90%, nessuna sovrapposizione fra etichetta, riga delle lettere e suggerimento. In orizzontale il pannello passa a **due colonne** (video a tutta altezza a sinistra, lettere/suggerimento/candidati/pulsanti a destra): impilati, con 390 px di altezza la carta restava larga 87 px, troppo stretta per inquadrare.
2. **Ritaglio manuale**: l'utente trascina i quattro angoli, poi vale la stessa pipeline del punto 1 (l'omografia e il raddrizzamento sono già scritti e funzionano).
3. **Rilevatore addestrato** per bordo carta: è l'unico che regge dita, ombre e oggetti carta‑simili, ma richiede un modello e un dataset di foto scattate col telefono.

Il codice dei prototipi (Canny, componenti, inviluppo, fit, rifinitura, omografia, raggruppamento righe) è stato scritto e misurato in script temporanei e poi rimosso: non è nel repository.
