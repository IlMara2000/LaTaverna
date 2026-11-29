// Firma dello stato del tavolo: due stati con la stessa firma sono, per il
// tavolo, lo stesso stato.
//
// La usano la catena del bot (`magicPlay.js`, per capire se un passo ha mosso la
// partita) e la prova che cammina partite intere
// (`scripts/tests/magic-engine-bot-loop.test.mjs`): una regola sola, così la
// prova copre esattamente il caso che l'interfaccia usa come freno.
//
// Conta anche il campo: priorità e passo da soli non distinguono «il bot ha
// giocato una terra» da «non è successo niente».
//
// `damageStep` sembra un dettaglio e non lo è: quando il danno da combattimento
// va a segno la priorità torna all'attaccante **senza** cambiare passo né
// priorità (CR 510.4), e senza questo campo quel passo sembrava non aver mosso
// niente.
const idsOf = (cards, withTap = false) => (Array.isArray(cards) ? cards : [])
    .map(card => `${withTap && card?.tapped ? '!' : ''}${card?.uid || card?.instanceId || ''}`)
    .join(',');

/** Firma compatta ma completa: passo, priorità, stack, campo, mano, vite. */
export function stateSignature(state) {
    if (!state) return '';
    const players = (state.players || []).map(id => {
        const player = state.playersData?.[id] || {};
        return [
            id,
            player.life ?? '',
            player.landsPlayed ?? 0,
            idsOf(player.battlefield, true),
            idsOf(player.hand)
        ].join(':');
    });
    return [
        state.step,
        state.activePlayer,
        state.priority?.playerId || '',
        (state.priority?.passed || []).join('+'),
        (state.stack || []).length,
        state.pendingChoice?.id || '',
        state.combat?.damageStep || '',
        ...players
    ].join('|');
}
