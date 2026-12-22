#!/bin/bash
# Démarrage d'une session CLOUD : complète ce qui manque pour les tests. Sur le Mac, ne fait rien.
[ "${CLAUDE_CODE_REMOTE:-}" = "true" ] || exit 0
cd "${CLAUDE_PROJECT_DIR:-.}" || exit 0
for d in tests functions functions-plateforme scripts/plateforme; do
  [ -d "$d/node_modules" ] || npm ci --prefix "$d" --no-audit --no-fund >/dev/null 2>&1 || echo "PREPARATION : ECHEC npm ci $d"
done
( cd tests && npx playwright install chromium >/dev/null 2>&1 ) || echo "PREPARATION : ECHEC navigateur de test (domaines cdn.playwright.dev autorisés ?)"
( cd tests && npx firebase setup:emulators:firestore >/dev/null 2>&1 ) || echo "PREPARATION : ECHEC émulateur Firestore"
exit 0
