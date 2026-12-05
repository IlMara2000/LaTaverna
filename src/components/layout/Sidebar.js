import { isOracleVoiceActive, toggleOracleVoice } from './OracleCompanion.js';
import '../../styles/appHierarchy.css';
import { setExperienceTheme } from '../../services/experienceTheme.js';
// Sidebar.js - Versione Master Integrata (Fiducia Totale)
import { getCachedAppPreference } from '../../services/appPreferences.js';
import { navigateTo, resetAppSurface } from '../../services/appNavigation.js';

let currentSidebarUser = null;
let currentLogoutFn = null;
let isMusicOn = getCachedAppPreference('music.enabled', true);
let currentActiveContext = "lobby";

const escapeHTML = (value = '') => String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#039;');

const isGuestAccount = () => currentSidebarUser?.isGuest === true
    || currentSidebarUser?.is_anonymous === true
    || currentSidebarUser?.app_metadata?.provider === 'anonymous';

export function initSidebar(container, user, onLogout, context = "home") {
    currentSidebarUser = user || null;
    currentLogoutFn = onLogout;
    currentActiveContext = context;
    renderSidebarContent(container, context);
}

function renderSidebarContent(container, context) {
    const previousMenu = container.querySelector('#sidebar-menu');
    const wasOpen = previousMenu?.classList.contains('active');
    const scrollTop = previousMenu?.scrollTop || 0;
    const focusedId = container.contains(document.activeElement) ? document.activeElement.id : null;
    const isGuest = isGuestAccount();
    const userName = escapeHTML(isGuest ? "OSPITE" : (currentSidebarUser?.user_metadata?.full_name || "Viandante"));

    let actionBtnText = context === "home" ? (isGuest ? 'ACCEDI' : 'ESCI DALLA TAVERNA') : "⬅ TORNA ALLA HOME";
    // L'uscita deve restare a portata di mano ovunque: se il pulsante in fondo
    // non la offre già (fuori dalla home, oppure in home come ospite), la mettiamo qui.
    // Serve un'identità vera: sulle pagine pubbliche la nav crea un segnaposto
    // { isGuest: true } anche senza sessione, e lì l'uscita non avrebbe senso.
    const hasAccount = Boolean(currentSidebarUser && (currentSidebarUser.id || currentSidebarUser.email));
    const showLogoutItem = hasAccount && !(context === 'home' && !isGuest);
    const logoutLabel = isGuest ? 'ESCI DALLA SESSIONE OSPITE' : 'ESCI DALL’ACCOUNT';

    container.innerHTML = `
        <button class="sidebar-backdrop" type="button" aria-label="Chiudi menu" tabindex="-1" hidden></button>
        <nav id="sidebar-menu" class="sidebar-glass" aria-label="Menu principale" inert>
            <div class="sidebar-header" style="margin-bottom: 24px;">
                <h2 class="text-amethyst" style="font-size: 1.6rem; letter-spacing: -1px; margin-bottom: 5px;">${userName.toUpperCase()}</h2>
            </div>

            <div class="sidebar-actions" style="display: flex; flex-direction: column; gap: 12px;">
                ${showLogoutItem ? `<button class="btn-glass sidebar-nav-item sidebar-logout" id="nav-logout" type="button" style="margin-bottom: 12px;">${logoutLabel}</button>` : ''}

                <a class="btn-glass sidebar-nav-item" id="nav-home" data-context="home" href="/" style="padding: 12px;">
                    TAVERNA
                </a>

                <span class="sidebar-section-label">ESPLORA</span>
                <a class="btn-glass sidebar-nav-item" id="nav-multiplayer" data-context="multiplayer" href="/multiplayer">MULTIPLAYER</a>
                <a class="btn-glass sidebar-nav-item" id="nav-mtcg" data-context="mtcg" href="/mtcg">MTCG</a>
                <a class="btn-glass sidebar-nav-item" id="nav-cardCounter" data-context="cardCounter" href="/mtcg/segnapunti">SEGNAPUNTI</a>
                <a class="btn-glass sidebar-nav-item" id="nav-cards" data-context="cards" href="/carte">CARTE</a>
                <a class="btn-glass sidebar-nav-item" id="nav-minigames" data-context="minigames" href="/minigames">MINIGIOCHI</a>
                <a class="btn-glass sidebar-nav-item" id="nav-scippo" data-context="scippo" href="/scippo">SCIPPO!</a>
                <a class="btn-glass sidebar-nav-item" id="nav-rpg" data-context="rpg" href="/giochi-di-ruolo">GIOCHI DI RUOLO</a>
                <a class="btn-glass sidebar-nav-item" id="nav-reading" data-context="reading" href="/library">LETTURA</a>
                <span class="sidebar-section-label">AL TUO FIANCO</span>
                <a class="btn-glass sidebar-nav-item" id="nav-oracle" data-context="oracle" href="/oracolo">L’ORACOLO</a>
                <a class="btn-glass sidebar-nav-item" id="nav-shop" data-context="shop" href="/shop">BOTTEGA</a>
                <span class="sidebar-section-label">IL TUO SPAZIO</span>

                <div class="sidebar-divider" style="height: 1px; background: rgba(255,255,255,0.1); margin-bottom: 10px;"></div>

                <button class="btn-glass sidebar-nav-item" id="nav-profile" data-context="profile" style="padding: 12px;">
                    PROFILO
                </button>

                <button class="btn-glass sidebar-nav-item" id="nav-settings" data-context="settings" style="padding: 12px;">
                    IMPOSTAZIONI
                </button>

                <button class="btn-glass" id="sideMusicCenterBtn" style="padding: 12px;">
                    LIBRERIA MUSICALE
                </button>

                <div class="sidebar-legal-links" aria-label="Informazioni legali">
                    <a href="/privacy">PRIVACY</a>
                    <a href="/termini">TERMINI</a>
                    <a href="/cookie">COOKIE</a>
                    <a href="/community">COMMUNITY</a>
                    <a href="/segnala">SEGNALA</a>
                </div>
                
                <button id="btn-fix-games" class="btn-glass" type="button" title="Aggiorna la vista corrente senza perdere i dati" style="padding: 12px;">
                    AGGIORNA PAGINA
                </button>

                <div class="sidebar-divider" style="height: 1px; background: rgba(255,255,255,0.1); margin: 5px 0 10px;"></div>
                
                <button class="side-music-toggle ${isMusicOn ? 'is-on' : 'is-off'}" id="sideMusicBtn" aria-pressed="${isMusicOn ? 'true' : 'false'}">
                    <span class="side-music-toggle-label">MUSICA</span>
                    <span class="side-music-toggle-knob" aria-hidden="true">${isMusicOn ? '🔊' : '🔈'}</span>
                    <span class="side-music-toggle-state">${isMusicOn ? 'ON' : 'OFF'}</span>
                </button>

                <button class="btn-glass" id="sideOracleBtn" type="button" aria-pressed="${Boolean(isOracleVoiceActive())}" aria-describedby="oracle-voice-privacy">${isOracleVoiceActive() ? 'SPEGNI ORACOLO VOCALE' : 'ATTIVA ORACOLO VOCALE'}</button>
                <p class="oracle-privacy" id="oracle-voice-privacy">Il microfono si attiva solo quando lo accendi. La trascrizione è gestita dal servizio vocale del browser (Google, Apple o altro): l’audio può essere elaborato dal fornitore del browser, non lo salviamo noi. Solo le domande attive vengono inviate al gateway FreeLLMAPI. Contesto temporaneo, cancellato allo spegnimento. “Non ascoltarmi” lascia il microfono acceso per il richiamo; Spegni lo chiude. Voce al volume della musica.</p>

                <div class="sidebar-divider" style="margin: 15px 0; height: 1px; background: rgba(255,255,255,0.1);"></div>
                
                <button class="btn-back-glass" id="sideActionBtn" style="${context === 'home' && !isGuest ? 'border-color: rgba(255,68,68,0.3); color: #ff6b6b;' : ''}">
                    ${actionBtnText}
                </button>
            </div>
            
            <input type="file" id="sideFileInput" accept="audio/*" style="display: none;">
            <div id="currentTrackName" style="font-size: 9px; color: #9d4ede; opacity: 0.8; text-align: center; margin-top: 10px; display: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;"></div>
        </nav>
    `;

    setupEventListeners(container, context);
    highlightActiveContext();
    if (wasOpen) {
        window.__tavernaSidebarToggle?.();
        container.querySelector('#sidebar-menu').scrollTop = scrollTop;
        if (focusedId) document.getElementById(focusedId)?.focus({ preventScroll: true });
    }
}

function resetGlobalScroll() {
    resetAppSurface();
}

function highlightActiveContext() {
    const items = document.querySelectorAll('#sidebar-menu .sidebar-nav-item');
    items.forEach(item => {
        item.style.color = "";
        item.style.textShadow = "";
        item.style.borderColor = "";
        item.removeAttribute('aria-current');
        if (item.dataset.context === ({cardGames:'cards',magic:'mtcg',proxyPrinter:'mtcg',dnd5e:'rpg',management:'shop',artisanShop:'shop'}[currentActiveContext] || currentActiveContext)) {
            item.setAttribute('aria-current', 'page');
        }
    });
}

function setupEventListeners(container, context) {
    const sidebar = container.querySelector('#sidebar-menu');
    const trigger = document.getElementById('navbar-trigger');
    const mainContent = document.getElementById('app'); 
    const backdrop = container.querySelector('.sidebar-backdrop');
    mainContent.inert = false;
    document.body.classList.remove('taverna-menu-open');
    trigger?.setAttribute('aria-expanded', 'false');
    trigger?.setAttribute('aria-label', 'Apri menu');
    trigger?.classList.remove('is-active');
    
    const toggle = () => {
        const isOpen = sidebar.classList.toggle('active');
        document.body.classList.toggle('taverna-menu-open', isOpen);
        trigger?.classList.toggle('is-active', isOpen);
        sidebar.inert = !isOpen;
        mainContent.inert = isOpen;
        backdrop.hidden = !isOpen;
        trigger?.setAttribute('aria-expanded', String(isOpen));
        trigger?.setAttribute('aria-label', isOpen ? 'Chiudi menu' : 'Apri menu');
        window.dispatchEvent(new CustomEvent('sidebarState', { detail: { isOpen } }));
        if (isOpen) sidebar.querySelector('a[href],button')?.focus({ preventScroll: true });
        else trigger?.focus({ preventScroll: true });
    };
    backdrop.onclick = toggle;
    if (window.__tavernaSidebarKeys) {
        window.removeEventListener('keydown', window.__tavernaSidebarKeys);
    }
    window.__tavernaSidebarKeys = event => {
        if (!sidebar.classList.contains('active')) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopImmediatePropagation();
            toggle();
        }
        if (event.key === 'Tab') {
            const controls = [...sidebar.querySelectorAll('a[href],button:not(:disabled)')];
            if (trigger) controls.push(trigger);
            const index = controls.indexOf(document.activeElement);
            event.preventDefault();
            controls[(index + (event.shiftKey ? -1 : 1) + controls.length) % controls.length]?.focus();
        }
    };
    window.addEventListener('keydown', window.__tavernaSidebarKeys);

    // Navbar owns the trigger click, including suppression after a drag.
    if (window.__tavernaSidebarToggle) {
        window.removeEventListener('toggleSidebar', window.__tavernaSidebarToggle);
    }
    window.__tavernaSidebarToggle = toggle;
    window.addEventListener('toggleSidebar', window.__tavernaSidebarToggle);

    const attachNav = (id, destination) => {
        const el = document.getElementById(id);
        if(el) {
            el.onclick = async (e) => {
                e.preventDefault();
                toggle();
                const navigated = await navigateTo(destination, mainContent, { user: currentSidebarUser });
                if (navigated) {
                    currentActiveContext = destination;
                    renderSidebarContent(container, destination);
                }
            };
        }
    };

    attachNav('nav-home', 'home');
    attachNav('nav-minigames', 'minigames');
    attachNav('nav-scippo', 'scippo');
    attachNav('nav-cards', 'cards');
    attachNav('nav-multiplayer','multiplayer');
    attachNav('nav-mtcg','mtcg');
    attachNav('nav-cardCounter','cardCounter');
    attachNav('nav-oracle', 'oracle');
    attachNav('nav-reading', 'reading');
    attachNav('nav-shop', 'shop');
    attachNav('nav-rpg', 'rpg');
    attachNav('nav-profile', 'profile');
    attachNav('nav-settings', 'settings');

    // --- USCITA DALL'ACCOUNT: due tocchi, così un tap distratto non chiude la sessione ---
    const logoutItem = container.querySelector('#nav-logout');
    if (logoutItem) {
        const idleLabel = logoutItem.textContent.trim();
        let armed = false;
        let disarmTimer = null;
        const disarm = () => {
            armed = false;
            if (disarmTimer) { clearTimeout(disarmTimer); disarmTimer = null; }
            logoutItem.textContent = idleLabel;
            logoutItem.classList.remove('is-armed');
        };
        const disarmOnClose = event => { if (!event.detail?.isOpen) disarm(); };
        if (window.__tavernaLogoutReset) window.removeEventListener('sidebarState', window.__tavernaLogoutReset);
        window.__tavernaLogoutReset = disarmOnClose;
        window.addEventListener('sidebarState', disarmOnClose);
        logoutItem.onclick = () => {
            if (!armed) {
                armed = true;
                logoutItem.textContent = 'CONFERMA: ESCI';
                logoutItem.classList.add('is-armed');
                disarmTimer = setTimeout(disarm, 5000);
                return;
            }
            disarm();
            toggle();
            resetGlobalScroll();
            // Uscita volontaria: per l'ospite è un addio, non un passaggio ad
            // account, e chi gestisce l'uscita deve poterlo distinguere.
            currentLogoutFn?.({ intent: 'signout' });
        };
    }

    // --- TASTO AZIONE (ESCI O TORNA) ---
    const actionBtn = container.querySelector('#sideActionBtn');
    actionBtn.onclick = async () => {
        toggle(); 
        resetGlobalScroll();

        if (context === "home") {
            // In home il tasto è ACCEDI per l'ospite e ESCI per l'account.
            if (currentLogoutFn) currentLogoutFn({ intent: isGuestAccount() ? 'auth' : 'signout' });
        } else {
            await navigateTo('home', mainContent);
        }
    };

    // Aggiorna solo la vista corrente, senza distruggere lo stato della pagina.
    const btnFix = container.querySelector('#btn-fix-games');
    btnFix.onclick = () => {
        const appScrollTop = mainContent?.scrollTop || 0;
        const isSessionView = document.body.classList.contains('dnd-session-active');
        toggle();

        btnFix.disabled = true;
        btnFix.textContent = 'AGGIORNAMENTO...';

        window.requestAnimationFrame(() => {
            if (!isSessionView) {
                document.documentElement.style.overflow = '';
                document.documentElement.style.overscrollBehavior = '';
                document.body.style.overflow = '';
                document.body.style.position = '';
                document.body.style.width = '';
                document.body.style.touchAction = '';
            }

            if (mainContent) {
                mainContent.style.removeProperty('pointer-events');
                mainContent.style.removeProperty('transform');
                mainContent.style.removeProperty('opacity');
                void mainContent.offsetHeight;
                mainContent.scrollTop = appScrollTop;
            }

            window.dispatchEvent(new Event('resize'));
            window.dispatchEvent(new CustomEvent('tavernaViewRefresh', {
                detail: { context: currentActiveContext }
            }));

            window.setTimeout(() => {
                btnFix.disabled = false;
                btnFix.textContent = 'AGGIORNA PAGINA';
            }, 350);
        });
    };

    container.querySelector('#sideOracleBtn').onclick = () => {
        toggle();
        toggleOracleVoice();
    };

    // --- MUSICA ---
    const musicToggle = container.querySelector('#sideMusicBtn');
    const updateMusicToggle = () => {
        musicToggle.classList.toggle('is-on', isMusicOn);
        musicToggle.classList.toggle('is-off', !isMusicOn);
        musicToggle.setAttribute('aria-pressed', isMusicOn ? 'true' : 'false');
        musicToggle.querySelector('.side-music-toggle-knob').textContent = isMusicOn ? '🔊' : '🔈';
        musicToggle.querySelector('.side-music-toggle-state').textContent = isMusicOn ? 'ON' : 'OFF';
    };
    musicToggle.onclick = () => {
        isMusicOn = !isMusicOn;
        updateMusicToggle();
        window.dispatchEvent(new CustomEvent('musicToggled', { detail: isMusicOn }));
    };

    const musicCenterBtn = container.querySelector('#sideMusicCenterBtn');
    musicCenterBtn.onclick = async () => {
        toggle();
        try {
            if (await navigateTo('music', mainContent, { user: currentSidebarUser })) {
                currentActiveContext = 'music';
                renderSidebarContent(container, 'music');
            }
        } catch (err) { console.error("Errore Music Center", err); }
    };

    const fInput = container.querySelector('#sideFileInput');
    const trackDisplay = container.querySelector('#currentTrackName');
    fInput.onchange = (e) => {
        const file = e.target.files[0];
        if (file) {
            const url = URL.createObjectURL(file);
            trackDisplay.innerText = `📄 ${file.name.substring(0, 20)}...`;
            trackDisplay.style.display = 'block';
            window.dispatchEvent(new CustomEvent('musicUploaded', { detail: { url, name: file.name } }));
        }
    };
}

export function updateSidebarContext(newContext) {
    setExperienceTheme(newContext);
    currentActiveContext = newContext;
    const container = document.getElementById('sidebar-container');
    if (container) renderSidebarContent(container, newContext);
}

let musicPreferenceTouched = false;
function syncMusicToggle(enabled) {
    isMusicOn = Boolean(enabled);
    const toggle = document.getElementById('sideMusicBtn');
    if (!toggle) return;
    toggle.classList.toggle('is-on', isMusicOn);
    toggle.classList.toggle('is-off', !isMusicOn);
    toggle.setAttribute('aria-pressed', String(isMusicOn));
    toggle.querySelector('.side-music-toggle-knob').textContent = isMusicOn ? '🔊' : '🔈';
    toggle.querySelector('.side-music-toggle-state').textContent = isMusicOn ? 'ON' : 'OFF';
}
window.addEventListener('appPreferencesChanged', event => {
    if (!('music.enabled' in (event.detail?.patch || {}))) return;
    musicPreferenceTouched = true;
    syncMusicToggle(event.detail.patch['music.enabled']);
});
window.addEventListener('appPreferencesLoaded', event => {
    if (!musicPreferenceTouched) syncMusicToggle(event.detail['music.enabled']);
});
