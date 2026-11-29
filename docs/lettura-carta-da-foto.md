# Leggere una carta da una foto: cosa è stato provato

Registro delle prove fatte (novembre 2026) sul riconoscimento automatico di una carta MTG da una foto, con i numeri misurati. Serve a non ripercorrere le stesse strade: **nessuna delle quattro ha superato la soglia di accettabilità sulle foto reali**, quindi nell'app non c'è rilevamento automatico della carta.

## Come si misura

- **4 compositi**: la carta vera (Sol Ring, scansione Scryfall) proiettata con omografia su tavoli veri fotografati, sfocatura e JPEG come una foto da telefono. Due su tavolo scuro (`Magic the Gathering - Deck.jpg`), due su tavolo chiaro a quadri (`Campo de juego Magic.jpg`). Proporzioni della carta vere (0,716), inclinazioni 3–20°, una prospettiva lieve.
- **5 foto vere**: una carta tenuta in mano (Unsplash, inclinata ~10°, dita sul bordo) e quattro da Wikimedia Commons (carte sul tavolo, partite, mazzo).
- OCR: tesseract.js 7, `eng`, `langPath public/ocr`, `gzip: true` — la stessa configurazione dell'app.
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

## Perché non funziona

1. **Il titolo è troppo piccolo.** Su una carta MTG occupa ~3% dell'altezza: se la carta è 630 px nel fotogramma, il titolo è 19 px. Il raddrizzamento aiuta soprattutto perché **ingrandisce** la carta a ~900 px, non perché la raddrizza.
2. **Canny spezza gli angoli.** A 400 px i quattro lati arrivano come componenti separate; servono mediana 3×3 prima di Canny, soglie relative al picco del gradiente, ispessimento dei bordi e rilevamento a 800 px perché il contorno si chiuda.
3. **La carta ha tre rettangoli annidati** (bordo esterno, cornice, riquadro artwork): entrambi i metodi si agganciano a quello con i bordi più netti, spesso l'artwork, e la testata resta fuori dal taglio.
4. **Serve un contorno chiuso.** Con le dita sul bordo o su sfondi a basso contrasto non c'è contorno: la rifinitura dei lati lavora dopo il fit, quindi non ha nulla su cui lavorare.
5. **Oggetti carta‑simili vincono.** Sul tavolo scuro il coperchio del porta‑mazzo è un quadrilatero più grande e contrastato: nei candidati la carta non c'è proprio.

## Se si riprende in mano

Solo tre strade hanno una possibilità concreta, in ordine di costo:

1. **Guidare l'inquadratura**: overlay con il rettangolo della carta e OCR della fascia titolo del rettangolo centrale, senza rilevamento. Costa poco e sfrutta l'OCR che già esiste (`src/services/magicDocumentScan.js` + fuzzy di Scryfall in `src/dashboards/magic.js`).
2. **Ritaglio manuale**: l'utente trascina i quattro angoli, poi vale la stessa pipeline del punto 1 (l'omografia e il raddrizzamento sono già scritti e funzionano).
3. **Rilevatore addestrato** per bordo carta: è l'unico che regge dita, ombre e oggetti carta‑simili, ma richiede un modello e un dataset di foto scattate col telefono.

Il codice dei prototipi (Canny, componenti, inviluppo, fit, rifinitura, omografia, raggruppamento righe) è stato scritto e misurato in script temporanei e poi rimosso: non è nel repository.
