# Musiche della Taverna — crediti e licenze

Registrazioni selezionate da OpenGameArt, verificate il 24 settembre 2026.
Questi file di terze parti **non** sono coperti dalla licenza MIT del codice.
Ogni brano conserva la licenza riportata sotto. Nessuna traccia è generata o una variazione di velocità di un’altra.

Le registrazioni sono integrali; interventi: normalizzazione del volume (-21 LUFS, picco -2 dBTP) e conversione AAC stereo 96 kbps / 44.1 kHz (compressione asset, vedi scripts/compress-assets.mjs). Nessun cambio di melodia, tonalità o tempo.

| Contesto | Titolo e autore | Licenza | File |
|---|---|---|---|
| Al tavolo della taverna | [The Old Tower Inn](https://opengameart.org/content/medieval-the-old-tower-inn) — RandomMind | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | [old-tower-inn.m4a](old-tower-inn.m4a) |
| Racconti del bardo | [The Bard’s Tale](https://opengameart.org/content/medieval-the-bards-tale) — RandomMind | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | [bards-tale.m4a](bards-tale.m4a) |
| Esplorazione sotterranea | [Cave Theme](https://opengameart.org/content/cave-theme) — Brandon Morris (HaelDB / Brandon75689) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | [cave-theme.m4a](cave-theme.m4a) |
| Combattimento | [Battle Theme](https://opengameart.org/content/battle-theme-0) — Wolfgang_ (Theodore Kerr) | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | [battle-theme.m4a](battle-theme.m4a) |
| Rituali e misteri | [Ancient Power Of Serpents](https://opengameart.org/content/ancient-power-of-serpents) — Kevin MacLeod | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | [ancient-power-of-serpents.m4a](ancient-power-of-serpents.m4a) |
| Carte in compagnia | [A Warm Fireplace](https://opengameart.org/content/snowy-cozyness-calm-pianoguitar) — MouthlessGames | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) | [warm-fireplace.m4a](warm-fireplace.m4a) |
| Scacchi e concentrazione | [Vaporware](https://opengameart.org/content/calm-piano-1-vaporware) — The Cynic Project | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | [vaporware.m4a](vaporware.m4a) |
| Sfide a tempo | [Determined Pursuit](https://opengameart.org/content/determined-pursuit-epic-orchestra-loop) — Emma_MA | [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | [determined-pursuit.m4a](determined-pursuit.m4a) |

Vaporware — The Cynic Project / https://cynicmusic.com / https://pixelsphere.org (attribuzione richiesta dall’autore nella scheda, mantenuta anche per CC0).

Cave Theme: la scheda offre CC0 e OGA-BY; questa distribuzione usa CC0.
Ancient Power Of Serpents: autore Kevin MacLeod; caricamento OpenGameArt di josepharaoh99, originariamente distribuito da FreePD (ora chiuso).

Fonti scaricabili e licenze: `src/data/musicCatalog.json`. Hash originali e file distribuiti: `provenance.json`.
Per ricreare i file: `python3 scripts/import-music.py` (ffmpeg e ffprobe richiesti).
Il player serve le copie locali: la riproduzione non dipende dal sito esterno.
Le riscritture in `vercel.json` mantengono disponibili anche gli otto indirizzi delle
vecchie tracce per le pagine già aperte prima dell’aggiornamento: servono le nuove
registrazioni, senza ripristinare i vecchi loop. Conservare questi alias nei deploy.
I file personali caricati dall’utente restano locali e non vengono inviati al server.

Ambience di base tavern-ambience.m4a: loop procedurale generato da scripts/generate-tavern-ambience.mjs (camino, brusio, bicchieri sintetizzati, nessun campione esterno), AAC 48 kbps.
