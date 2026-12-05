#!/usr/bin/env bash
# Salva la password per le app Gmail in .smtp-pass (escluso da git).
# La password non viene mostrata e non finisce nella cronologia della shell.
#
# Una password per le app Google è sempre di 16 lettere: se quello che arriva
# ha un'altra forma è quasi certamente la password normale dell'account, che
# Gmail non accetta via SMTP (e che non va tenuta su disco).
set -u

cd "$(dirname "$0")/.." || exit 1

for attempt in 1 2 3; do
    printf 'Password per le app Gmail (16 lettere, Invio per confermare): '
    IFS= read -rs password
    printf '\n'

    # Google la mostra a gruppi di quattro: gli spazi non fanno parte della password.
    password=${password// /}

    if [ "${#password}" -eq 16 ]; then
        umask 077
        printf '%s' "$password" > .smtp-pass
        chmod 600 .smtp-pass
        echo "Salvata in .smtp-pass (16 lettere)."
        exit 0
    fi

    if [ -z "$password" ]; then
        echo 'Nessuna password inserita.' >&2
    else
        echo "Scartata: sono ${#password} caratteri, non 16. Non salvo nulla." >&2
    fi
done

echo 'Nessuna password valida: il file .smtp-pass non è stato creato.' >&2
echo 'Generala da myaccount.google.com → Sicurezza → Verifica in due passaggi → Password per le app.' >&2
exit 1
