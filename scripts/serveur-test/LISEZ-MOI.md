# Serveur de test (infrastructure, PR 3)

Pour une maison qui a sa propre base (Cloud SQL) : un second site Hosting, une seconde porte et une seconde base **dans le même projet Google et la même instance**. Dépôt public : seulement la marche à suivre générique, aucun nom de compte ni de client (les détails de l'infrastructure sont gardés hors du dépôt). Spec : dossier `specs/environnement-test/` du second cerveau.

## Ce que la PR 3 apporte (et ce qu'elle ne fait pas)
| Élément | Nom générique |
|---|---|
| Site Hosting de test | `<projet>-test` : exactement l'identifiant du projet suivi de `-test` (la barrière d'origine des fonctions de production en dépend) ; contrôle : `scripts/serveur-test/verifier-site.js` |
| Configuration du site de test | `firebase.serveur-test.json` (cible Hosting `serveur-test`) |
| Compte de service de la porte de test | dédié, accesseur de `BASE_PORTE_TEST` et `BASE_PORTE_N8N_TEST` seulement, aucun droit sur les secrets de production |
| Compte SQL de test | créé par SQL (jamais par la console), `CONNECT` sur la seule base de test |
| Secrets | `BASE_PORTE_TEST`, `BASE_PORTE_N8N_TEST` : valeurs aléatoires générées par Claude, jamais affichées |
| Domaine du site de test | ajouté aux domaines autorisés de Firebase Auth et aux restrictions de la clé web (rien retiré) |
| Contrôle des verrous | `scripts/serveur-test/verifier-verrous.sql` (lecture seule) |

**Pas fait ici** : aucun déploiement dans le site de test, pas de fonction `basePorteTest` (PR 1 pour les noms, PR 2 pour la route), pas de bucket de fichiers de test, pas de limite de connexions pour le test (décision de Jérôme du 06/12/2026).

## Les verrous de la base (une instance, deux bases)
1. `CONNECT` fermé à `PUBLIC` sur la base de production ET sur la base de test.
2. `CONNECT` donné aux **comptes de connexion** seulement (jamais à un rôle de métier) : le compte de production entre dans la production, celui de test dans le test.
3. Le compte de test est ordinaire (ni superutilisateur, ni création de rôle ou de base, ni BYPASSRLS), jamais membre d'un rôle d'administration.
4. Il endosse les rôles de métier de la porte par `grant … with inherit false, set true`, comme `outils/base/installer.js --compte` : il peut les endosser, il n'en hérite pas.
5. Contrôle : lancer `scripts/serveur-test/verifier-verrous.sql` avec psql (variables `prod`, `test`, `compte_prod`, `compte_test`, exemple en tête du fichier). Chaque ligne commence par `OK` ; **un seul `ECHEC` (ou un compte ou une base introuvable) fait échouer la commande**. À relancer avant chaque déploiement du site de test et après toute migration.

**Retour arrière** (dans cet ordre) : supprimer les deux secrets de test ; supprimer le compte SQL de test (à la main, jamais par migration) ; supprimer le compte de service de test et ses droits ; supprimer le site (`firebase hosting:sites:delete`) ; retirer le domaine de test des domaines autorisés et de la clé web. La production n'est jamais touchée par ces gestes.

## Le nom d'espace : données et badge
Les comptes sont partagés entre la production et le test, et leur badge ne porte qu'**une** mention d'espace : celle de la production. Dans le secret `BASE_PORTE_TEST` :

| Champ | Contenu |
|---|---|
| `espace` | l'espace des **données** de la base d'essai |
| `espace_badge` (facultatif) | l'espace que portent les badges des comptes (celui de la production) |

Avec `espace_badge`, la porte de test accepte ce badge (et plus un badge au nom de `espace`) ; une valeur mal formée ferme toute la porte de test. `connexion-base.json` porte alors, dans `espace`, **la valeur de `espace_badge`** (c'est ce que la page compare au badge). On ne change jamais le badge des comptes, et la porte de production ignore ce champ.

## Publier le site de test et la porte de test (à la main)

Décision du 07/12/2026 : **aucun compte de publication automatique** (le test vit dans le même projet Google que la production : un tel compte aurait pu la toucher). Depuis un poste connecté à Google (`firebase login`) et à GitHub (`gh auth login`), depuis le dépôt :
```
git pull
node scripts/serveur-test/publier.js <projet> --a-blanc
node scripts/serveur-test/publier.js <projet>
```
Le script publie le dernier commit de `main` (ou `publier.js <projet> <commit>`) depuis une copie neuve et temporaire : seules cibles le site de test et la porte de test, jamais `--force`. Il reprend la clé publique et le nom d'espace du site de test en ligne (sinon `CLE_PUBLIQUE_TEST` et `ESPACE_BADGE`), puis marque le commit sur GitHub (`serveur-test/publie`) : la production n'accepte qu'un commit marqué.

**Bon à savoir** :
- La marque `serveur-test/publie` est déclarative : toute personne ayant le droit d'écrire sur le dépôt peut la poser, et elle ne dit pas quel projet a été publié.
- Le test n'est plus dans la file d'attente des publications GitHub : ne pas le publier pendant une production.
- Le site de test est publié sans les photos de connexion (elles sont hors du dépôt).
- Si l'outil finit en erreur sur la « cleanup policy » (première publication d'une région) : la porte est publiée mais pas marquée ; lancer `firebase functions:artifacts:setpolicy --project <projet> --location <région>`, puis relancer.

**Avant toute mise en production (GitHub ou poste)** : `node scripts/base-complete-verte.mjs <commit>` doit répondre vert (passage ENTIER des tests de la base).

**Production depuis un poste** : la préparation des fonctions regarde si le projet a la porte de test et, si oui, ajoute `SERVEUR_TEST_ACTIF=oui` à `functions/.env.<projet>`. Si elle ne peut pas le savoir, la publication s'arrête et dit quoi écrire. Un dossier resté sur un commit plus ancien n'a pas cette garde : mettre à jour avant de publier, et répondre **non** à toute suppression proposée.

`firebase.json` (CRM de Jérôme et production) reste celui d'un seul site ; seul son `ignore` apprend `firebase.*.json`, pour que les fichiers de configuration ne soient jamais publiés.

## Ce que le site de test expose
Les **fonctions** ne sont joignables que par `/base-porte/**`. Les **fichiers statiques** de l'application (`public: "."`, comme la production) sont servis tels quels ; la réécriture `/espace/**` y est ajoutée. Le site de test ne réécrit vers aucune autre fonction (`/mcp`, `/oauth`, `/porte`, `/depot`, `/tableau-de-bord` n'y existent pas) : test statique `tests/serveur-test-infra.test.js`.
