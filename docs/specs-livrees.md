# Une spec livrée vit dans le dépôt (règle du 03/12/2026)

Cette page explique où vit une spécification (la description d'un module ou d'un écran avant son codage) selon qu'elle est en cours ou livrée.

## La vie d'une spec

| Étape | Où elle vit | Pourquoi |
|---|---|---|
| Brouillon, validée, en codage | Dans le second cerveau, dossier privé `specs/<module>/` (spec, décisions, dessins validés, relectures, statut) | Elle contient des décisions, des dessins et des échanges qui n'ont rien à faire dans un dépôt public. |
| Livrée (le code est en ligne) | Une **fiche courte dans ce dépôt**, `docs/modules-<module>.md`, écrite avec le code | La documentation d'un module doit se trouver là où est le code, et évoluer avec lui. |
| Livrée depuis un moment | Le dossier privé est archivé (déplacé, jamais supprimé) | On ne garde en cours que ce qui est en cours. |

Une spec est « livrée » quand son fichier de statut le dit, ou quand son code est clairement en ligne sur `main`. En cas de doute (code livré en partie, ménage ou essai réel à venir), on ne la traite pas avant de l'avoir décidé.

## Ce que contient la fiche du dépôt

Plus courte que la spec et vérifiée contre le code (le code fait foi) :

1. ce que fait le module, en français simple ;
2. les règles métier, avec un exemple chiffré à 100 € ;
3. les tables, vues, portes et outils concernés, avec leurs noms réels ;
4. les décisions durables, chacune avec sa raison ;
5. le cas vide et le cas d'erreur ;
6. les fichiers de tests, avec leurs vrais noms ;
7. ce que le module ne fait pas.

Si une fiche existe déjà pour le module (par exemple `docs/modules-achats.md`), on la complète sans rien en retirer. Quand la spec et le code divergent, la fiche suit le code et le dit.

## Ce qui reste privé

Les dessins validés, les échanges de décision, les relectures, les noms de clients, toute donnée réelle, tout prénom, tout secret et toute description de l'infrastructure restent hors du dépôt public. La fiche parle de « l'espace pilote » sans le nommer.

## Qui fait quoi

- Au dernier commit de la PR d'un module, la fiche est écrite ou mise à jour dans la même PR que le code, ou dans l'unique PR de docs de la session.
- `wiki/` se régénère avec `node scripts/wiki/construire.js` (voir `docs/wiki.md`), jamais à la main.
- L'archivage du dossier privé se fait après l'accord du propriétaire du projet.
