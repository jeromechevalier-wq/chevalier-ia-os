# Module « Échéances » : côté base et serveur

État : la base (migration 211) et les portes du serveur sont écrites ; écrans et outils de l'assistant écrits ; pas d'e-mail hebdomadaire pour l'instant. La migration n'est installée nulle part.

- Base : `outils/base/migrations/211_echeances.sql` (voir sa ligne dans `outils/base/REGLES.md`).
- Serveur : `functions/src/base/echeances-base.js` (service des actions `echeances_*`), `echeances-gestes.js`, `echeances-erreurs.js`.
- Qui peut : une personne, à l'écran ou avec son assistant. n8n et les robots sont refusés. Un assistant en lecture seule ne fait que lire.
- Toute écriture se fait en deux temps : sans `confirme: true`, le serveur rend le récapitulatif et n'écrit rien.
- Fichiers : PDF seulement, 10 Mo au plus ; chaque ouverture est tracée avant de rendre le contenu.
- Assistant (E5) : outils MCP `functions/src/mcp/outils/echeances.js`, gestes fermés `functions/src/base/echeances-assistant.js`. Proposés seulement avec le module allumé et une connexion Google (jamais un jeton fixe). Rien ne se supprime ; l'accord avant écriture est porté par l'assistant seul. Lien de lecture (jamais d'un fichier retiré) et lien de dépôt : 10 minutes. Absent chez les clients de la plateforme.
- Tests : `npm run test:module echeances`, `node outils/base/tester.js --seul 211`, `node outils/base/tester-echeances.mjs`.
