#!/usr/bin/env bash
# Salva la API key di Resend in .resend-key (escluso da git).
# La chiave non viene mostrata e non finisce nella cronologia della shell.
set -u

cd "$(dirname "$0")/.." || exit 1

for attempt in 1 2 3; do
    printf 'Chiave API Resend (comincia con re_, Invio per confermare): '
    IFS= read -rs key
    printf '\n'

    if [[ "$key" == re_* ]] && [ "${#key}" -gt 20 ]; then
        umask 077
        printf '%s' "$key" > .resend-key
        chmod 600 .resend-key
        echo "Salvata in .resend-key (${#key} caratteri)."
        exit 0
    fi

    if [ -z "$key" ]; then
        echo 'Nessuna chiave inserita.' >&2
    else
        echo "Scartata: non comincia con re_ o è troppo corta. Non salvo nulla." >&2
    fi
done

echo 'Nessuna chiave valida: il file .resend-key non è stato creato.' >&2
exit 1
