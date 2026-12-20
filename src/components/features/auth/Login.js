import { renderTavernEntrance } from './TavernEntrance.js';
import { supabase } from '../../../services/supabase.js';
import { getLocalDndUser } from '../../../services/dndLocalStore.js';
import { authErrorMessage } from '../../../services/authErrors.js';
import { rememberGuestLibraryTransfer } from '../../../services/guestLibraryMigration.js';

/**
 * SISTEMA DI AUTENTICAZIONE - LA TAVERNA
 * Versione Stabile 2.0 - Amethyst Solid UI
 */

export function initLogin(container) {
    if (!container) return;
    
    // Pulizia scroll per la schermata di login
    document.body.style.overflow = '';
    resetAuthScroll(container);
    
    // Il portale conduce direttamente ai metodi di accesso.
    renderLoginMethods(container);
}

export const showLogin = initLogin;

function resetAuthScroll(container) {
    container.scrollTop = 0;
    container.scrollLeft = 0;
    requestAnimationFrame(() => {
        container.scrollTop = 0;
        container.scrollLeft = 0;
    });
}

// --- 1. SCHERMATA DI BENVENUTO (START) ---
function renderStartScreen(container) {
    renderTavernEntrance(container, () => initLogin(container));
}

// --- 2. METODI DI ACCESSO ---
function renderLoginMethods(container) {
    container.classList.remove('has-tavern-entrance');
    container.classList.add('has-auth-page');
    document.documentElement.classList.remove('tavern-entrance-mode', 'taverna-inner-mode');
    container.innerHTML = `
        <section class="auth-page tavern-auth-page" aria-label="Accedi alla Taverna">
            <div class="auth-panel" tabindex="-1">
                <img src="/assets/logo.webp" class="auth-logo" width="512" height="512" alt="La Taverna" fetchpriority="high" decoding="async">
                <p class="auth-intro">Il tuo posto al tavolo ti aspetta.</p>
                <form id="email-login-form" class="auth-form">
                    <label for="login-email">Email</label>
                    <input type="email" id="login-email" class="auth-input" placeholder="La tua email" autocomplete="email" required>
                    <label for="login-password">Password</label>
                    <input type="password" id="login-password" class="auth-input" placeholder="La tua password" autocomplete="current-password" required>
                    <button id="login-email-submit" class="auth-submit" type="submit">Accedi <span aria-hidden="true">↗</span></button>
                    <p id="login-message" role="status" aria-live="polite"></p>
                </form>
                <div class="auth-divider"><span>oppure</span></div>
                <button id="login-discord" class="auth-provider" type="button">Continua con Discord</button>
                <button id="login-guest" class="auth-guest" type="button">Esplora come ospite <span aria-hidden="true">→</span></button>
                <p class="auth-register"><button id="forgot-password" type="button">Password dimenticata?</button></p>
                <p class="auth-register">È la tua prima visita? <button id="show-register" type="button">Crea profilo</button></p>
                <button id="back-to-start" class="auth-back" type="button">← Torna alla porta</button>
            </div>
        </section>
    `;
    resetAuthScroll(container);

    const loginMessage = document.getElementById('login-message');
    const emailSubmit = document.getElementById('login-email-submit');

    document.getElementById('email-login-form').onsubmit = async (e) => {
        e.preventDefault();
        const email = document.getElementById('login-email').value.trim();
        const password = document.getElementById('login-password').value;

        loginMessage.textContent = '';
        emailSubmit.disabled = true;
        emailSubmit.innerText = 'ACCESSO...';

        try {
            await rememberGuestLibraryTransfer();
            const { data, error } = await supabase.auth.signInWithPassword({ email, password });
            if (error) throw error;
            if (!data?.user) throw new Error('Sessione non creata.');
            localStorage.removeItem('taverna_guest_user');
            window.location.reload();
        } catch (err) {
            loginMessage.textContent = authErrorMessage(err, 'Accesso non riuscito. Controlla email e password e riprova.');
            emailSubmit.disabled = false;
            emailSubmit.innerText = 'ACCEDI';
        }
    };

    // Recupero password: risposta generica per non rivelare se l'email è registrata.
    document.getElementById('forgot-password').onclick = async () => {
        const email = document.getElementById('login-email').value.trim();
        if (!email) {
            loginMessage.textContent = 'Inserisci prima la tua email, poi richiedi il recupero.';
            document.getElementById('login-email').focus();
            return;
        }
        try {
            const { error } = await supabase.auth.resetPasswordForEmail(email, {
                redirectTo: window.location.origin
            });
            if (error) throw error;
            loginMessage.textContent = 'Se l’indirizzo è registrato, riceverai un’email con il link per reimpostare la password.';
        } catch (err) {
            loginMessage.textContent = authErrorMessage(err, 'Recupero non disponibile in questo momento. Riprova più tardi.');
        }
    };

    // Azione Discord (Redirect intelligente)
    document.getElementById('login-discord').onclick = async () => {
        // Mostra un piccolo feedback di caricamento
        document.getElementById('login-discord').innerText = "COLLEGAMENTO...";

        await rememberGuestLibraryTransfer();
        const { error } = await supabase.auth.signInWithOAuth({
            provider: 'discord',
            options: { redirectTo: window.location.origin }
        });

        if (error) alert(authErrorMessage(error, 'Non è stato possibile aprire Discord. Riprova.'));
    };

    // Azione Ospite collegata a Supabase Anonymous Auth
    document.getElementById('login-guest').onclick = async () => {
        const btn = document.getElementById('login-guest');
        btn.innerText = 'CREAZIONE OSPITE...';
        const { data, error } = await supabase.auth.signInAnonymously();

        if (error || !data?.user) {
            const localUser = getLocalDndUser();
            localStorage.setItem('taverna_guest_user', JSON.stringify({
                id: localUser.id,
                name: localUser.user_metadata.full_name,
                isGuest: true,
                isLocalDnd: true
            }));
            window.location.reload();
            return;
        }

        localStorage.removeItem('taverna_guest_user');
        window.location.reload();
    };

    // Navigazione interna
    document.getElementById('back-to-start').onclick = () => renderStartScreen(container);
    document.getElementById('show-register').onclick = async () => {
        const { showRegister } = await import('./Register.js');
        showRegister(container);
    };
}
