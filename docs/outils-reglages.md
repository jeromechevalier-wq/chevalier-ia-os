<!-- TEMPORAIRE : à retirer une fois le rattrapage joué dans les deux espaces à base (voir .github/A-FAIRE.md et docs/outils-reglages.md). -->
# Outils de Réglages (temporaires)

Une ligne par outil. Un outil de cette liste est TEMPORAIRE : il n'est dans la page que tant qu'il a quelque chose à faire, puis il disparaît tout seul. Un second outil reprend le même motif (section créée masquée, état lu au serveur, retirée de la page quand il n'y a plus rien à faire) ; il n'y a ni table ni registre.

| Outil | PR | Espace concerné | Condition de retrait |
|---|---|---|---|
| (Carte retirée de la page le 23/12/2026, remplacée par `outils/base/cadres-scans-lot.mjs`) Réglages › Achats › Outils : « Surligner les anciennes factures » (essai sur 10 factures, puis le reste ; titulaire seul) | 12d (base et serveur : 12d-1, écran : 12d-2) | chaque espace à base qui a le module Achats et la lecture « notre code » | Quand les deux espaces à base sont rattrapés : retirer la section (`js/modules/achatscommun/reglage-outils-reperes.js` et `…-logique.js`, la ligne de branchement dans `js/modules/achatsfactures/ecrans.js`, la ligne de `ACTION_DE_LECTURE`, le bloc `reglages-outils-reperes` de `css/os.css`), le service `functions/src/base/factures-reperes-lot.js` et son plafond d'IA `functions/src/base/reperes-plafond-ia.js` (C5a ; avec les exceptions nommées dans `tests/statique.test.js` SM14 (g) et `tests/lecture.test.js`), leurs tests et cette ligne. |
