# Module « Échéances » : côté base et serveur

État : la base (migration 211) et les portes du serveur sont écrites ; ni écran, ni outils de l'assistant, ni e-mail hebdomadaire pour l'instant. La migration n'est installée nulle part.

- Base : `outils/base/migrations/211_echeances.sql` (voir sa ligne dans `outils/base/REGLES.md`).
- Serveur : `functions/src/base/echeances-base.js` (service des actions `echeances_*`), `echeances-gestes.js`, `echeances-erreurs.js`.
- Qui peut : une personne, à l'écran ou avec son assistant. n8n et les robots sont refusés. Un assistant en lecture seule ne fait que lire.
- Toute écriture se fait en deux temps : sans `confirme: true`, le serveur rend le récapitulatif et n'écrit rien.
- Fichiers : PDF seulement, 10 Mo au plus ; chaque ouverture est tracée avant de rendre le contenu.
- Tests : `npm run test:module echeances`, `node outils/base/tester.js --seul 211`, `node outils/base/tester-echeances.mjs`.
