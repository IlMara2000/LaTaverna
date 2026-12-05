import { supabase } from '../../../services/supabase.js';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, validatePassword } from '../../../services/passwordPolicy.js';
import { showLogin } from './Login.js';
import { authErrorMessage } from '../../../services/authErrors.js';
import { rememberGuestLibraryTransfer } from '../../../services/guestLibraryMigration.js';

export function showRegister(container) {
    container.innerHTML = `
    <div class="auth-wrapper" style="display: flex; align-items: center; justify-content: center; min-height: 80vh; padding: 20px;">
        <div class="glass-box" style="width: 100%; max-width: 380px; padding: 40px 30px;">
            <h2 style="text-align: center; margin-bottom: 30px; letter-spacing: 2px; font-weight: 900;">CREA PROFILO</h2>
            <div id="reg-msg" style="margin-bottom:20px; font-size:11px; text-align:center; min-height:15px; text-transform: uppercase; letter-spacing: 1px;"></div>
            <form id="register-form" style="display: flex; flex-direction: column; gap: 15px;">
                <input type="text" id="reg-username" placeholder="Nome Viandante" required class="auth-input">
                <input type="email" id="reg-email" placeholder="Email" required class="auth-input">
                <input type="password" id="reg-password" placeholder="Password (min. 10, lettera e numero)" required minlength="${PASSWORD_MIN_LENGTH}" maxlength="${PASSWORD_MAX_LENGTH}" autocomplete="new-password" class="auth-input">
                <div style="display:flex; flex-direction:column; gap:10px; margin: 10px 0; font-size:12px; opacity:0.85; line-height:1.5;">
                    <label for="gdpr-check" style="display:flex; align-items:flex-start; gap:10px; cursor:pointer;">
                        <input type="checkbox" id="gdpr-check" style="width:18px; height:18px; margin-top:2px; accent-color: var(--amethyst-bright); flex:0 0 auto;">
                        <span>Accetto i <a href="/termini" target="_blank" rel="noopener noreferrer" style="color:var(--amethyst-bright);">Termini</a> e l’<a href="/privacy" target="_blank" rel="noopener noreferrer" style="color:var(--amethyst-bright);">Informativa privacy</a>.</span>
                    </label>
                    <label for="age-check" style="display:flex; align-items:flex-start; gap:10px; cursor:pointer;">
                        <input type="checkbox" id="age-check" style="width:18px; height:18px; margin-top:2px; accent-color: var(--amethyst-bright); flex:0 0 auto;">
                        <span>Dichiaro di avere almeno 14 anni o il consenso di chi esercita la responsabilità genitoriale.</span>
                    </label>
                </div>
                <button type="submit" class="btn-primary" id="reg-submit" disabled style="opacity:0.5; margin-top: 10px;">EVOCA IL TUO NOME</button>
            </form>
            <div style="text-align:center; margin-top:30px; font-size:13px; opacity:0.6;">
                Hai già un account? <span id="toLogin" style="color:var(--amethyst-bright); cursor:pointer; font-weight:bold; text-decoration: underline;">Torna al login</span>
            </div>
        </div>
    </div>`;

    const form = container.querySelector('#register-form');
    const msg = container.querySelector('#reg-msg');
    const checkbox = container.querySelector('#gdpr-check');
    const ageCheckbox = container.querySelector('#age-check');
    const submitBtn = container.querySelector('#reg-submit');
    const syncSubmit = () => {
        const ready = checkbox.checked && ageCheckbox.checked;
        submitBtn.disabled = !ready;
        submitBtn.style.opacity = ready ? "1" : "0.5";
    };

    checkbox.onchange = syncSubmit;
    ageCheckbox.onchange = syncSubmit;

    form.onsubmit = async (e) => {
        e.preventDefault();
        const username = container.querySelector('#reg-username').value.trim();
        const email = container.querySelector('#reg-email').value.trim();
        const password = container.querySelector('#reg-password').value;

        if (!checkbox.checked || !ageCheckbox.checked) {
            msg.textContent = 'Conferma i Termini, l’Informativa privacy e l’età per continuare.';
            msg.style.color = 'var(--error-red)';
            return;
        }
        const passwordError = validatePassword(password);
        if (passwordError) {
            msg.textContent = passwordError;
            msg.style.color = 'var(--error-red)';
            return;
        }
        submitBtn.disabled = true;
        submitBtn.textContent = 'CREAZIONE...';
        submitBtn.style.opacity = '0.7';
        msg.textContent = '';

        try {
            await rememberGuestLibraryTransfer();
            const { data, error } = await supabase.auth.signUp({
                email,
                password,
                options: {
                    data: {
                        full_name: username,
                        terms_accepted_at: new Date().toISOString(),
                        age_14_confirmed: true
                    },
                    emailRedirectTo: window.location.origin
                }
            });
            if (error) throw error;

            if (data?.session) {
                localStorage.removeItem('taverna_guest_user');
                window.location.reload();
            } else {
                msg.textContent = "📜 Conferma l'email per entrare!";
                msg.style.color = "#00ff00";
            }
        } catch (err) {
            msg.textContent = authErrorMessage(err, 'Registrazione non riuscita. Controlla i dati e riprova.');
            msg.style.color = "var(--error-red)";
        } finally {
            syncSubmit();
            submitBtn.textContent = 'EVOCA IL TUO NOME';
        }
    };

    container.querySelector('#toLogin').onclick = async () => {
        showLogin(container);
    };
}
