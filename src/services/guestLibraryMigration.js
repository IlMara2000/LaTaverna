import { isSupabaseConfigured, supabase } from './supabase.js';

const TRANSFER_KEY = 'taverna_magic_guest_transfer';

const isAnonymous = user => Boolean(user?.is_anonymous || user?.app_metadata?.provider === 'anonymous');

// Va chiamata mentre la sessione è ancora quella dell'ospite, subito prima del
// login: se non c'è un ospite con una sessione non c'è nulla da trasferire.
export async function rememberGuestLibraryTransfer() {
    if (!isSupabaseConfigured) return false;

    try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user?.id || !isAnonymous(user)) return false;

        const { data, error } = await supabase.rpc('issue_magic_migration_token');
        if (error || !data) {
            console.warn('Gettone di passaggio ospite non emesso:', error?.message || 'risposta vuota');
            return false;
        }

        localStorage.setItem(TRANSFER_KEY, JSON.stringify({ token: data, guestId: user.id, createdAt: Date.now() }));
        return true;
    } catch (error) {
        console.warn('Gettone di passaggio ospite non emesso:', error?.message);
        return false;
    }
}

// Va chiamata all'avvio quando la sessione è già di un account reale: sposta la
// libreria dell'ospite e restituisce il riepilogo della fusione.
export async function claimGuestLibraryTransfer(user) {
    if (!isSupabaseConfigured || !user?.id || isAnonymous(user)) return null;

    let pending = null;
    try {
        pending = JSON.parse(localStorage.getItem(TRANSFER_KEY) || 'null');
    } catch {
        localStorage.removeItem(TRANSFER_KEY);
        return null;
    }
    if (!pending?.token) return null;

    let data;
    let error;
    try {
        ({ data, error } = await supabase.rpc('claim_magic_library', { p_token: pending.token }));
    } catch (thrown) {
        // Un errore di rete all'avvio non deve impedire l'apertura della app.
        console.warn('Passaggio libreria ospite non riuscito:', thrown?.message);
        return null;
    }
    if (error) {
        // Il gettone resta: un errore di rete non deve far perdere la libreria.
        console.warn('Passaggio libreria ospite non riuscito:', error.message);
        return null;
    }

    localStorage.removeItem(TRANSFER_KEY);
    return data || null;
}

// L'ospite che esce senza accedere non sta passando la libreria a nessuno:
// il gettone in sospeso va scartato, altrimenti finirebbe nel primo account
// che accede da questo browser.
export function forgetGuestLibraryTransfer() {
    try {
        localStorage.removeItem(TRANSFER_KEY);
    } catch {
        /* storage non disponibile: non c'è nulla da dimenticare */
    }
}
