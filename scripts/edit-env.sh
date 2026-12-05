#!/usr/bin/env bash
# Apre Root_LaTaverna/.env.local nell'editor disponibile, così puoi incollare
# DATABASE_URL senza passare dalla chat. Non stampa né modifica valori esistenti:
# al massimo aggiunge una riga di promemoria commentata se la chiave manca.
set -euo pipefail

cd "$(dirname "$0")/.."
ENV_FILE="${1:-.env.local}"

[ -f "$ENV_FILE" ] || : > "$ENV_FILE"

if [ "$ENV_FILE" = ".env.local" ] && ! grep -qE '^[[:space:]]*DATABASE_URL=' "$ENV_FILE"; then
    printf '\n# Connection string Postgres: Supabase -> Settings -> Database -> Connection string (Session pooler)\n# DATABASE_URL=postgresql://postgres.<ref>:PASSWORD@aws-0-<region>.pooler.supabase.com:5432/postgres\n' >> "$ENV_FILE"
    echo "Aggiunto il promemoria commentato per DATABASE_URL."
fi

if command -v code >/dev/null 2>&1; then
    code "$ENV_FILE"
elif [ "$(uname -s)" = "Darwin" ]; then
    open -e "$ENV_FILE"
else
    "${EDITOR:-nano}" "$ENV_FILE"
fi

echo "Aperto: $(pwd)/$ENV_FILE — salva (Cmd+S) e chiudi quando hai finito."
