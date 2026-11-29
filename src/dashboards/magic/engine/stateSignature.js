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
// Il combattimento va contato a parte: nel passo del danno il motore applica il
// danno e restituisce la priorità al giocatore attivo **senza cambiare passo né
// priorità**. Senza `damageStep` e senza le tacche di danno addosso alle carte,
// quel passo sembrava non aver mosso niente e chiudeva la catena del bot.
const idsOf = (cards, withState = false) => (Array.isArray(cards) ? cards : [])
    .map(card => [
        withState && card?.tapped ? '!' : '',
        withState && card?.damage ? `-${card.damage}` : '',
        card?.uid || card?.instanceId || ''
    ].join(''))
    .join(',');

const combatPart = combat => (combat
    ? [
        combat.step || '',
        combat.damageStep || '',
        (combat.attackerIds || []).length,
        combat.blockersDeclared ? 'dichiarati' : '',
        Object.keys(combat.blockers || {}).length
    ].join('/')
    : '');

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
        combatPart(state.combat),
        ...players
    ].join('|');
}
