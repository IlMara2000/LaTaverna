/**
 * MAZZO FINTO PER I TEST DEL TAVOLO
 *
 * Le parti comuni a `test-magic-table.mjs` e `test-magic-keywords.mjs`: l'arte
 * segnaposto, il costruttore di carte, le chiavi di localStorage e la cache dei
 * dettagli che evita la richiesta a Scryfall. Ogni script compone il proprio
 * mazzo con `carta()` e lo salva con `scriviMazzo()`: così un cambio di formato
 * non lascia indietro uno dei due test.
 *
 * Il mazzo viene scritto in localStorage, quindi i test non dipendono da
 * account, Supabase o Scryfall e girano offline.
 */

// Arte segnaposto: SVG inline con lo stesso rapporto delle carte vere, così le
// misure non dipendono dalla rete.
export const ARTE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='488' height='680'%3E%3Crect width='488' height='680' fill='%23241a38'/%3E%3C/svg%3E";

export const carta = (id, nome, typeLine, extra = {}) => ({
    id, name: nome, typeLine, image: ARTE, manaCost: extra.manaCost || '',
    oracleText: extra.oracleText || '', power: extra.power ?? '', toughness: extra.toughness ?? '',
    keywords: extra.keywords || [], colors: extra.colors || [], colorIdentity: extra.colorIdentity || [],
    cmc: extra.cmc || 0, producedMana: extra.producedMana || [], rarity: 'common', set: 'prova'
});

// Salva collezione, mazzi, cache dei dettagli e mazzo scelto per la partita.
// La cache fa sì che hydrateCards usi immagine, forza e parole chiave già note.
export const scriviMazzo = async (cdp, { collezione, mazzo, cache }) => {
    const esito = await cdp.valuta(`(() => {
        localStorage.setItem('taverna_magic_collection_v1', ${JSON.stringify(JSON.stringify(collezione))});
        localStorage.setItem('taverna_magic_decks_v1', ${JSON.stringify(JSON.stringify([mazzo]))});
        localStorage.setItem('taverna_magic_card_details_v1', ${JSON.stringify(JSON.stringify(cache))});
        localStorage.setItem('taverna_magic_match_deck', ${JSON.stringify(mazzo.id)});
        return JSON.parse(localStorage.getItem('taverna_magic_decks_v1')).length;
    })()`);
    if (esito !== 1) throw new Error(`mazzo di prova non salvato (mazzi: ${esito})`);
};
