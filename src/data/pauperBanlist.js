// Banlist ufficiale Pauper (Wizards, aggiornata al 6 giugno 2024) + carte con
// Stickers vietate. Fonte: MTG Wiki "Pauper" e gli annunci B&R del Pauper Format
// Panel. Usata per validare i mazzi Pauper e Pauper Commander: una carta qui è
// illegal anche se è common. Le carte con "Stickers" in entrata sono vietate a
// parte (non hanno abbastanza common nei set per giocare in Pauper).
export const PAUPER_BANLIST = Object.freeze([
    'Aarakocra Sneak',
    'All That Glitters',
    "Arcum's Astrolabe",
    'Atog',
    "Bonder's Ornament",
    'Chatterstorm',
    'Cloud of Faeries',
    'Cloudpost',
    'Cranial Plating',
    'Cranial Ram',
    'Daze',
    'Disciple of the Vault',
    'Empty the Warrens',
    'Fall from Favor',
    'Frantic Search',
    'Galvanic Relay',
    'Gitaxian Probe',
    'Grapeshot',
    'Gush',
    'High Tide',
    'Hymn to Tourach',
    'Invigorate',
    'Monastery Swiftspear',
    'Mystic Sanctuary',
    'Peregrine Drake',
    'Prophetic Prism',
    'Sinkhole',
    "Sojourner's Companion",
    'Stirring Bard',
    'Temporal Fissure',
    'Treasure Cruise',
    'Underdark Explorer',
    'Vicious Battlerager',
]);

// Carte la cui legalità Pauper è esclusa despite un printing common (promo fuori formato).
export const PAUPER_EXCLUDED = Object.freeze([
    'Hada Freeblade',
    'Spatial Contortion',
    'Circle of Flame',
]);

const BANNED = new Set(PAUPER_BANLIST.map(name => name.toLowerCase()));
const EXCLUDED = new Set(PAUPER_EXCLUDED.map(name => name.toLowerCase()));

/** True se la carta è vietata in Pauper (banlist ufficiale o esclusa). */
export function isPauperBanned(name) {
    const key = String(name || '').trim().toLowerCase();
    return BANNED.has(key) || EXCLUDED.has(key);
}

/** True se la carta è legale in Pauper: non vietata e di rarità common. */
export function isPauperLegal(card) {
    if (!card) return false;
    if (isPauperBanned(card.name)) return false;
    return String(card.rarity || '').toLowerCase() === 'common';
}