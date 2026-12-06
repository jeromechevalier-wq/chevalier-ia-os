# Serveur de test (infrastructure, PR 3)

Pour une maison qui a sa propre base (Cloud SQL) : un second site Hosting, une seconde porte et une seconde base **dans le même projet Google et la même instance**. Rien de secret ici : seulement des noms et la marche à suivre (dépôt public). Spec complète : fiche `specs/environnement-test/` du second cerveau (sections B, C, E, F, I).

## Ce que la PR 3 apporte (et ce qu'elle ne fait pas)
| Élément | Nom (générique) | Où |
|---|---|---|
| Site Hosting de test | `<projet>-test` (exactement l'identifiant du projet suivi de `-test` : la barrière d'origine de la PR 1 en dépend) | projet de la maison |
| Configuration du site de test | `firebase.scab04-test.json` (cible Hosting `serveur-test`, seulement `/espace/**` et `/base-porte/**`) | dépôt |
| Compte de service de la porte de test | `porte-test` : client Cloud SQL, lecteur Firestore, lecteur Firebase Auth ; accesseur de `BASE_PORTE_TEST` et `BASE_PORTE_N8N_TEST` seulement | projet de la maison |
| Compte SQL de test | `porte_test_fn` (créé par SQL, jamais par la console) : `CONNECT` sur la seule base de test | instance |
| Secrets | `BASE_PORTE_TEST` (configuration de la porte, JSON, vers la base de test), `BASE_PORTE_N8N_TEST` (clé n8n de test) : valeurs aléatoires générées par Claude, jamais affichées | Secret Manager du projet |
| Domaine du site de test | ajouté aux domaines autorisés de Firebase Auth et aux restrictions de la clé web (rien retiré) | projet de la maison |
| Contrôle des verrous | `scripts/serveur-test/verifier-verrous.sql` (lecture seule) | dépôt |

**Pas fait ici** : aucun déploiement dans le site de test (PR 2 et PR 5), pas de fonction `basePorteTest` (PR 1 pour les noms, PR 2 pour la route), pas de bucket de fichiers de test, pas de limite de connexions pour le test (décision de Jérôme du 06/12/2026 : on avisera si un problème arrive).

## Les verrous de la base (une instance, deux bases)
1. `CONNECT` fermé à `PUBLIC` sur la base de production ET sur la base de test.
2. `CONNECT` donné aux **comptes de connexion** seulement (jamais au rôle `porte`) : le compte de production entre dans la production, le compte de test dans le test.
3. Le compte de test est un compte ordinaire (ni superutilisateur, ni création de rôle ou de base, ni BYPASSRLS), créé par `create role … login`, jamais membre de `cloudsqlsuperuser`.
4. Il endosse les mêmes rôles de métier que la porte de production (`porte`, `robot_reflets`, `robot_courrier`, `robot_lecture`) par `grant … with inherit false, set true`, comme le fait `outils/base/installer.js --compte`. Ces rôles sont ceux de l'INSTANCE ; sans `CONNECT` sur la base de production, ils ne servent à rien là-bas.
5. Contrôle : `psql … -f scripts/serveur-test/verifier-verrous.sql` (variables `prod`, `test`, `compte_prod`, `compte_test`) ; chaque ligne doit commencer par `OK`. À relancer avant chaque déploiement du site de test et après toute migration.
6. Limite connue : la base de maintenance `postgres` reste ouverte à `PUBLIC` (défaut de Cloud SQL) : les deux comptes peuvent s'y connecter, sans autre droit. Elle ne contient aucune donnée de la maison.

**Retour arrière** (dans cet ordre) : supprimer le secret `BASE_PORTE_TEST` et `BASE_PORTE_N8N_TEST` ; `drop role porte_test_fn` (après `revoke` de ses droits, à la main, jamais par migration) ; supprimer le compte de service `porte-test` et ses droits ; supprimer le site (`firebase hosting:sites:delete`) ; retirer le domaine de test des domaines autorisés et de la clé web. La production n'est jamais touchée par ces gestes.

## Publier le site de test (PR 5 en automatisera le lancement)
```
firebase target:apply hosting serveur-test <projet>-test --project <projet>
firebase deploy --only hosting:serveur-test --config firebase.scab04-test.json --project <projet>
```
`firebase.json` (CRM de Jérôme et production de la maison) n'est PAS modifié (un test le verrouille). Comme son `ignore` ne cite que `firebase.json`, le fichier `firebase.scab04-test.json` est publié aussi sur le site de production : c'est un fichier de configuration sans secret.

## Site de test : ce qu'il ne doit jamais exposer
`/mcp`, `/oauth`, `/porte`, `/depot`, `/tableau-de-bord` : le fichier de test ne contient aucune autre réécriture vers un service que `baseportetest` (test statique `tests/serveur-test-infra.test.js`).
