# Recon map: Pokémon TCG Pocket (iOS) → adattamento MTG in LaTaverna

Scope: il loop "collezione + pacchetti + mazzi + battaglia" dell'app, ri-adattato
alla sezione Magic esistente di LaTaverna per **Commander** e **Pauper**.
Clean-room: solo funzionalità e pattern UX. Nessuna asset, nome o contenuto Pokémon.
For: la piattaforma personale de LaTaverna (uso interno, nessun IAP).
Date: 2026-12-07

## Sources

| # | source | URL | notes |
| --- | --- | --- | --- |
| 1 | App Store listing | https://apps.apple.com/app/id6479970832 | feature list ufficiale: 2 pack al giorno, carte immersive, pack settimanali, share/trade, binder, battle casual+ranked, community decks, rental decks, deck missions, theme decks, step-up battles |
| 2 | Sito ufficiale | https://tcgpocket.pokemon.com/ | conferma: 2 booster gratuiti/giorno, carte immersive, collezione |
| 3 | MTG Wiki — Pauper | https://mtg.fandom.com/wiki/Pauper | regole Pauper: solo common; banlist 33 carte (giu 2024); search Scryfall `format:"Pauper"`; esiste il formato casual **Pauper Commander** |
| 4 | Codice esistente LaTaverna | `src/dashboards/magic*`, `src/services/magicLibrary.js`, `cardCollection.js` | what already exists (vedi "Esistente" sotto) |

Nota: screenshot di riferimento non acquisiti (tool browser non disponibile in
sessione); `replica/screens/` vuoto. La struttura schermate qui sotto deriva da
listing App Store + conoscenza pubblica del gioco, confidenza indicata per riga.

## Core loop

Apri i 2 pack gratuiti al giorno → le carte entrano nella collezione → costruisci
il mazzo dai carta raccolte → batti (casual/ranked) → torni domani per gli altri pack.
In LaTaverna: stesso loop ma con carte MTG via Scryfall, formati Commander/Pauper,
tutto gratuito (niente IAP).

## Esistente in LaTaverna (da riusare, non riscrivere)

| modulo | righe | ruolo |
| --- | --- | --- |
| `dashboards/magic.js` | 1303 | dashboard Magic principale |
| `dashboards/magicPlay.js` | 2034 | "il tavolo Magic" (partita) |
| `dashboards/magicBuild.js` | 311 | builder mazzo Commander (Scryfall order=edhrec, combo Commander Spellbook, copie in collezione) |
| `dashboards/magicCommander.js` | 58 | eligibility comandante / color identity |
| `dashboards/magicMatchEngine.js` + `magicRules.js` + `magicEffects.js` | 2367 | motore match/regole/effetti |
| `dashboards/magic/engine/` | 2346 | stack, combat, SBA, priority, turn, state, view |
| `dashboards/cardCounter.js` | 432 | segnapunti vite |
| `services/magicLibrary.js` | — | libreria carte Scryfall+Supabase, `commanderLegality` |
| `services/cardCollection.js` | — | collezione Supabase (`magic_collections`, `magic_collection_cards`, `tcg_cards`), lookup Scryfall exact-name |
| `data/magicDemoDecks.js` | — | 4 mazzi Commander demo |
| `dashboards/mtcg.js` | 9 | hub MTCG (collezione, mazzi, proxy printer, segnapunti) |

## Screens (bersaglio TCG Pocket → equivalente LaTaverna)

| ID | screen (originale) | purpose | equivalente LaTaverna | confidenza |
| --- | --- | --- | --- | --- |
| S01 | Home giornaliera: 2 pack gratis, banner missions | daily hook | sezione Magic: contatore pack giornalieri + missions | high |
| S02 | Pack opening: scelta pack, animazione apertura, reveal carte | core reward | NUOVO: "booster digitale" MTG (pool Pauper common / pool Commander), reveal con immagini Scryfall | high |
| S03 | Collezione/binder: griglia carte, filtri set/rarità/tipo | collection management | ESISTE parziale (`cardCollection`); manca vista binder con ★ rarità e filtri | high |
| S04 | Dettaglio carta: art, rarità, variante immersive, trade/share | card inspection | ESISTE (`cardDetails.js`); manca mostra rarità/stelle e azioni social | high |
| S05 | Deck building: editor da collezione, community/theme/rental decks | deck prep | ESISTE parziale (`magicBuild.js` Commander); manca validazione Pauper e deck Pauper Commander | high |
| S06 | Battle: selezione casual/ranked, match | play | ESISTE (`magicPlay.js` + engine); manca selezione deck salvato + modalità auto | high |
| S07 | Risultato battle + ricompense/step-up | retention loop | parziale: ricompense = pack extra (leggero) | medium |
| S08 | Trade/gift carte tra amici | social | NUOVO (facoltativo): scambio tra utenti taverna via Supabase | medium |
| S09 | Showcase/binder pubblico | social/show | NUOVO (facoltativo): board presentazione collezione | low |
| S10 | Shop/IAP | monetization | SKIP — LaTaverna non è uno store | high |

## Flows

```
F01 Pack giornaliero (core)
    S01 -> S02 (apertura) -> carte in S03
    happy path clicks: 2-3
    edge: già aperti oggi (stato bloccato + timer reset), pool vuoto, rete assente

F02 Costruisci mazzo dalla collezione
    S03 -> S05 (editor con filtri format) -> salva
    happy path clicks: 3-4
    edge: commander non idoneo, carte non in collezione, violazioni color identity (Commander) / banlist o non-common (Pauper)

F03 Battaglia con mazzo salvato
    S05/S01 -> S06 (scegli deck + casual/auto) -> S07
    happy path clicks: 3
    edge: deck incompleto/illegal, engine error, partita abbandonata

F04 Scambio carta (facoltativo)
    S04 -> S08 (proposta) -> accettazione controparte
    happy path clicks: 3-4
    edge: proposta pendente, carta già scambiata, utente non in taverna

F05 Mostra collezione (facoltativo)
    S03 -> S09 (board pubblico)
    happy path clicks: 2
```

## Components

| component | variants | states | used on |
| --- | --- | --- | --- |
| Pack card (illustrazione + bordo rarità ★) | pauper/commander/set | sealed, revealed, duplicate | S01, S02, S03 |
| Rarity stars | 1★-4★ (mappatura da rarità Scryfall) | — | S03, S04 |
| Deck chip (nome + formato + legalità) | commander/pauper/pdh | valid, invalid, incomplete | S05, S06 |
| Filter bar (formato, colore, rarezza, set) | — | active, empty result | S03, S05 |
| Daily counter (pack rimanenti + reset) | — | available, claimed | S01 |
| Mission row (obiettivo + progresso + reward) | — | active, done | S01 |
| Reveal animation (flip/rise CSS-only) | — | playing, skipped | S02 |

## Inferred data model

```
CardDef        id (Scryfall oracle_id), name, rarity, colors, color_identity,
               type_line, legality (commander/pauper), image_uris, set
               evidence: Scryfall API pubblica (già usata da magicLibrary.js)
               confidence: high

CollectionCard user_id, card_id, quantity, obtained_at, source (pack|manual|import),
               is_favorite, is_showcase
               evidence: tabelle Supabase esistenti (magic_collection_cards) + S03
               confidence: high

PackOpening    user_id, opened_on (date), pack_type (pauper|commander|weekly),
               card_ids[]
               evidence: S01/S02 daily reset; NUOVO
               confidence: high

Deck           id, user_id, name, format (commander|pauper|pauper-commander),
               commander_ids[], card_ids[], is_valid, created_at
               evidence: S05; estende il formato deck di magicBuild.js; NUOVO
               confidence: high

PauperBanlist  card_name[] (statica, ~33 voci da MTG Wiki giu 2024)
               evidence: source #3; file JSON statico, no DB
               confidence: high

MissionProgress user_id, mission_key, progress, completed_on, reward_claimed
               evidence: S01 deck missions; NUOVO (leggero)
               confidence: medium

TradeOffer      id, from_user, to_user, offer_card_ids[], want_card_ids[],
                status (pending|accepted|declined), created_at
               evidence: S08; NUOVO (facoltativo)
               confidence: medium
```

Relationships: User 1-n CollectionCard, User 1-n PackOpening, User 1-n Deck,
User 1-n MissionProgress, User n-n TradeOffer (dueroken).

## Feature matrix

See `features.csv`. Must: 7, should: 5, could: 4, skip: 4.

## Out of scope (cannot or should not be cloned)

- **Tutto il contenuto Pokémon**: carte, arte, nomi, loghi (vincolo esplicito + IP
  The Pokémon Company). Il concetto generico di "booster pack" non è protetto.
- **Carte immersive 3D**: sono asset pesanti; equivalente = arte Scryfall + effetti CSS leggeri.
- **Economia IAP/gacha a pagamento**: LaTaverna resta gratuita; i pack sono solo daily-free.
- **Ranked matchmaking online**: rete e backend pesanti; rimandato (skip per ora).
- **Dati ufficiali set WotC**: si usa la API pubblica Scryfall (rate limit 10 req/s, attribuzione).
- **Trade network completo**: solo se si vuole; facoltativo.

## Size

Screens 9 (di cui 1 skip), flows 5 (di cui 1 facoltativo), entities 6 (di cui 1 statica).
Hard parts: (1) reveal pack appetoso senza asset pesanti (CSS-only + immagini Scryfall),
(2) validazione Pauper (banlist statica + check rarezza via Scryfall), (3) bundle leggero
(tutto lazy-load come `appNavigation.js` già fa, zero nuove dipendenze npm).
Size: **S-M** (retrofit su modulo esistente, non clone greenfield).

## Nota IP LaTaverna (già presente nel codice)

`mtcg.js` mostra già: "Magic: The Gathering è un marchio di Wizards of the Coast.
La Taverna non è affiliata." — manterere questa nota. Il sistema replica solo
meccaniche di gioco (non protette) con dati Scryfall (API pubblica).