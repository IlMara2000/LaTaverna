export const PUBLIC_ROUTES = Object.freeze({
    multiplayer: '/multiplayer',
    mtcg: '/mtcg',
    proxyPrinter: '/mtcg/proxy-printer',
    cardCounter: '/mtcg/segnapunti',
    cards: '/carte',
    cardGames: '/carte/giochi',
    scopa: '/scopa',
    rpg: '/giochi-di-ruolo',
    party: '/party',
    oracle: '/oracolo',
    minigames: '/minigames',
    scippo: '/scippo',
    dnd5e: '/dnd',
    reading: '/library',
    profile: '/profilo',
    magic: '/magic',
    magicPlay: '/magic/partita',
    privacy: '/privacy',
    terms: '/termini',
    cookies: '/cookie',
    community: '/community',
    takedown: '/segnala'
});
export function destinationFromPath(pathname) {
    const path = pathname.toLocaleLowerCase().replace(/\/+$/, '') || '/';
    return Object.entries(PUBLIC_ROUTES).find(([, value]) => value === path)?.[0]
        || null;
}
export function syncDestinationPath(destination, options = {}) {
    if (options.fromHistory) return;
    const basePath = PUBLIC_ROUTES[destination] || '/';
    const query = destination === 'party' && options.game ? `?game=${options.game === 'cranium' ? 'cranium' : 'quiz'}` : '';
    const path = `${basePath}${query}`;
    if (!PUBLIC_ROUTES[destination] && !destinationFromPath(location.pathname)) return;
    const state = { tavernaDestination: destination };
    if (location.pathname + location.search === path) history.replaceState(state, '', path);
    else history.pushState(state, '', path);
}
