import './services/legacyCompat.js';
import { navigateTo } from './services/appNavigation.js';
import { destinationFromPath } from './services/publicRoutes.js';
import './components/ui/AudioManager.js';
import './styles/global.css'; 
import './styles/amethyst-glass.css';
import './styles/liquid-glass.css';
import './styles/navigation.css';
import './styles/motion-polish.css';
import './styles/auth.css';
import './styles/experience-worlds.css';
import './styles/tavern-entrance.css';
import './styles/magic-amethyst-surface.css';
import './styles/standalone.css';
import './styles/entry-pages.css';
import './styles/platform-layout.css';
import './styles/apple-base.css';
import './styles/liquid-glass-webgl.css';
import { initConsent } from './privacy/consent.js';
import { supabase } from './services/supabase.js';
import { renderTavernEntrance } from './components/features/auth/TavernEntrance.js';
import { initLogin } from './components/features/auth/Login.js';
import { initResetPassword } from './components/features/auth/ResetPassword.js';
import { isPasswordRecoveryLink } from './services/recoveryLink.js';
import { claimGuestLibraryTransfer, forgetGuestLibraryTransfer, rememberGuestLibraryTransfer } from './services/guestLibraryMigration.js';
import { initNavbar } from './components/layout/Navbar.js';
import { showLobby } from './lobby.js';
import { updateLastAccess } from './components/ui/AuthInput.js';
import { loadAndApplyProfileAppearance } from './services/profileAppearance.js';
import { applyCachedAppPreferences, loadAndApplyAppPreferences } from './services/appPreferences.js';
import { getSessionInviteFromUrl, joinSessionInvite } from './services/sessionInvites.js';
import { initMotionPreferences, playLoaderExit } from './services/motionSystem.js';
import { installAmethystLiquidGlass } from './services/liquidGlass.js';
import './services/standalone.js';
import './services/tableOrientation.js';

// Il modulo è arrivato. La schermata statica resta finché __tavernaReady non
// viene alzato, cioè quando la porta o la lobby sono davvero montate.
window.__tavernaBoot = true;

// Le chiamate di rete non devono tenere il velo di avvio all'infinito:
// scaduto il tempo si apre comunque la porta (o la schermata statica).
const BOOT_NETWORK_TIMEOUT = 2500;
function withTimeout(promise, ms, fallbackValue) {
    return new Promise((resolve) => {
        let settled = false;
        const finish = (value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(value);
        };
        const timer = setTimeout(() => finish(fallbackValue), ms);
        Promise.resolve(promise).then(finish, () => finish(fallbackValue));
    });
}

// Importiamo la funzione per gestire il ritorno da Discord! (Fondamentale)
import { setupDiscordRedirect } from './components/features/auth/Discord.js';

// /carte/scippo è un alias storico: il gioco vive su /scippo.
if (location.pathname.replace(/\/+$/, '') === '/carte/scippo') {
    history.replaceState(history.state, '', `/scippo${location.search}${location.hash}`);
}

// Prima di qualsiasi cosa che legga il consenso: banner e pulsante del footer passano da qui.
initConsent();
applyCachedAppPreferences();
// Vetro liquido ametista: un filtro SVG condiviso, installato una volta sola.
installAmethystLiquidGlass();
const cleanupMotionPreferences = initMotionPreferences();
if (import.meta.hot) import.meta.hot.dispose(cleanupMotionPreferences);

const uiContainer = document.getElementById('ui');
const isAnonymousUser = (user) => Boolean(user?.is_anonymous || user?.app_metadata?.provider === 'anonymous');

async function initApp() {
    if (!uiContainer) return;

    const loader = document.getElementById('app-loader');
    const appContainer = document.getElementById('app');
    appContainer?.classList.add('app-preparing');
    
    // Funzione blindata per distruggere il loader fisicamente
    const destroyLoader = () => playLoaderExit(loader, appContainer);

    try {
        // 0. Il link di recupero password arriva con i token nel frammento:
        //    ha la precedenza su tutto, compreso il ritorno da Discord.
        if (isPasswordRecoveryLink()) {
            appContainer?.classList.remove('has-boot-fallback');
            initResetPassword(appContainer);
            window.__tavernaReady = true;
            return;
        }

        // 1. Gestisci PRIMA DI TUTTO l'eventuale ritorno da Discord
        // Se c'è un redirect in corso, mostrerà l'overlay "Sincro Discord" creato prima
        if (typeof setupDiscordRedirect === 'function') {
            await withTimeout(setupDiscordRedirect(uiContainer), BOOT_NETWORK_TIMEOUT + 1000, undefined);
        }

        // 2. Recupera sessione Discord e sessione Guest.
        // Su rete lenta o assente non si aspetta oltre il timeout di avvio:
        // senza sessione si apre la porta, che è sempre raggiungibile.
        const { data: { user }, error } = await withTimeout(
            supabase.auth.getUser(),
            BOOT_NETWORK_TIMEOUT,
            { data: { user: null }, error: null }
        );
        if (error) console.warn("Avviso Supabase:", error.message); // Non blocca l'app se fallisce

        // Primo avvio come account reale: la libreria Magic dell'ospite passa
        // qui, prima che le sezioni la leggano.
        const guestTransfer = user
            ? await withTimeout(claimGuestLibraryTransfer(user), BOOT_NETWORK_TIMEOUT, null)
            : null;
        if (guestTransfer?.migrated) {
            console.info(`Libreria ospite importata: ${guestTransfer.cards} carte, ${guestTransfer.decks} mazzi, ${guestTransfer.wantlist} voci in lista.`);
        }

        const sessionInvite = getSessionInviteFromUrl();
        if (sessionInvite) {
            await renderSharedSessionInvite(sessionInvite);
            return;
        }

        const guestUser = JSON.parse(localStorage.getItem('taverna_guest_user'));

        const publicDestination = destinationFromPath(location.pathname);
        if (publicDestination) {
            // SCIPPO! ha una shell a tutto schermo: la navbar resta montata ma
            // viene nascosta, così Back/Forward continuano a funzionare.
            document.documentElement.classList.toggle('scippo-shell', publicDestination === 'scippo');
            appContainer?.classList.remove('has-boot-fallback');
            document.documentElement.classList.add('taverna-inner-mode');
            initializeNavigation(user || guestUser || { isGuest: true });
            window.__tavernaReady = true;
            await navigateTo(publicDestination, appContainer, { fromHistory: true });
            return;
        }
        
        // 3. LOGICA DI REDIRECT
        if (user || guestUser) {
            renderDashboard(user || guestUser);
        } else {
            // Altrimenti mostra il Portale d'ingresso
            renderPortal(null);
        }

    } catch (err) {
        console.error("Errore critico di avvio:", err);
        // Fallback di sicurezza: se esplode tutto, mostra almeno il portale
        renderPortal(null);
    } finally {
        // GRAZIE AL FINALLY, IL LOADER VERRÀ RIMOSSO SEMPRE E COMUNQUE.
        void destroyLoader();
    }
}

function renderPortal(user) {
    const appContainer = document.getElementById('app');
    appContainer?.classList.remove('has-boot-fallback');
    
    renderTavernEntrance(appContainer, () => {
        if (user) renderDashboard(user);
        else initLogin(appContainer);
    });
    window.__tavernaReady = true;
}

function initializeNavigation(user) {
    // 1. Inizializza la Navbar (Gestirà anche la Sidebar)
    initNavbar(user, async ({ intent } = {}) => {
        const isGuest = user?.isGuest || isAnonymousUser(user) || localStorage.getItem('taverna_guest_user');
        if (isGuest) {
            // Il gettone va emesso ora, perché dopo la chiusura della sessione
            // anonima la libreria dell'ospite non è più raggiungibile. Solo
            // però se l'ospite sta scegliendo ACCEDI: chi esce dalla sessione
            // ospite la abbandona, e un gettone rimasto in sospeso finirebbe
            // nel primo account che accede da questo browser.
            if (intent === 'signout') forgetGuestLibraryTransfer();
            else await rememberGuestLibraryTransfer();
            localStorage.removeItem('taverna_guest_user');
            await supabase.auth.signOut();
        } else {
            await supabase.auth.signOut();
        }
        // Si torna alla porta: da una pagina pubblica il reload lascerebbe
        // l'utente sulla stessa schermata, senza sessione e senza capire l'esito.
        window.location.assign('/');
    });

}

function renderDashboard(user) {
    document.documentElement.classList.remove('tavern-entrance-mode');
    document.documentElement.classList.add('taverna-inner-mode');
    document.getElementById('app')?.classList.remove('has-boot-fallback');
    window.__tavernaReady = true;
    updateLastAccess();
    const appContainer = document.getElementById('app');
    loadAndApplyProfileAppearance(user).catch(err => console.warn('Tema profilo non applicato:', err));
    loadAndApplyAppPreferences().catch(err => console.warn('Preferenze app non sincronizzate:', err));

    initializeNavigation(user);

    // 2. Mostra la Lobby principale
    showLobby(appContainer);

    const recoveryContext = sessionStorage.getItem('taverna_soft_recovery_context');
    if (recoveryContext) {
        sessionStorage.removeItem('taverna_soft_recovery_context');
        restoreRecoveredContext(appContainer, recoveryContext, user);
    }
}

async function renderSharedSessionInvite(invite) {
    const appContainer = document.getElementById('app');
    if (!appContainer) return;
    appContainer.classList.remove('has-boot-fallback');
    document.documentElement.classList.add('taverna-inner-mode');
    window.__tavernaReady = true;

    appContainer.innerHTML = `
        <div class="dnd-empty glass-box dnd-session-invite-loading">
            <strong>Connessione alla sessione...</strong>
            <span>Sto validando il link e agganciando il tavolo realtime.</span>
        </div>
    `;

    try {
        const { system_id: joinedSystemId } = await joinSessionInvite({
            sessionId: invite.sessionId,
            code: invite.code,
            displayName: localStorage.getItem('taverna_display_name') || 'Giocatore'
        });
        const { showSession } = await import('./components/features/tabletop/Session.js');
        await showSession(appContainer, invite.sessionId, {
            systemId: joinedSystemId || invite.systemId,
            sharedInvite: true,
            readOnly: true
        });
    } catch (err) {
        appContainer.innerHTML = `
            <div class="dnd-empty glass-box dnd-schema-error dnd-session-invite-loading">
                <strong>Link sessione non valido.</strong>
                <span>${String(err?.message || 'Invito scaduto, disattivato o non disponibile.')}</span>
                <button id="returnFromInvite" class="btn-primary" type="button">TORNA ALLA TAVERNA</button>
            </div>
        `;
        appContainer.querySelector('#returnFromInvite')?.addEventListener('click', () => {
            window.location.href = window.location.origin;
        });
    }
}

async function restoreRecoveredContext(container, context, user) {
    try {
        if (context === 'reading') {
            const { showReading } = await import('./components/features/reading/Reading.js');
            await showReading(container);
            return;
        }

        if (context === 'settings') {
            const { showSettings } = await import('./components/features/user/Settings.js');
            showSettings(container, user);
            return;
        }

        if (context === 'minigames') {
            const { showMinigamesList } = await import('./minigamelist.js');
            showMinigamesList(container);
            return;
        }

        if (context === 'dnd5e') {
            const { initDndDashboard } = await import('./dashboards/dnd5e.js');
            initDndDashboard(container);
            return;
        }

    } catch (err) {
        console.warn('Recovery soft non completata:', err);
    }
}

// Lancia l'app in modo sicuro appena il DOM è pronto
document.addEventListener('DOMContentLoaded', initApp);

// Le URL pubbliche funzionano anche dopo un refresh e con Back/Forward, senza toccare i callback di autenticazione.
const onPublicHistory = event => {
    // Un gesto di ritorno (swipe dal bordo, tasto Indietro) non deve buttare
    // fuori da una partita in corso: chi è al tavolo decide lui quando uscire.
    const guard = window.__tavernaHistoryGuard;
    if (typeof guard === 'function') {
        try { if (guard(event)) return; } catch { /* un guard rotto non blocca la navigazione */ }
    }
    const destination = destinationFromPath(location.pathname) || event.state?.tavernaDestination;
    if (destination) void navigateTo(destination, document.getElementById('app'), { fromHistory: true });
    else location.reload();
};
window.addEventListener('popstate', onPublicHistory);
if (import.meta.hot) import.meta.hot.dispose(() => window.removeEventListener('popstate', onPublicHistory));
