# Les tests : mode d'emploi (une page)

Écrit le 18/10/2026. Pour Jérôme : tu n'as **rien à lancer** sur ton Mac.

## Les trois paliers

| Palier | Ce que c'est | Combien de temps | Qui le lance, quand |
|---|---|---|---|
| **Rapide** | Les règles, la logique et les contrôles, sans navigateur | moins d'une minute | Claude, dans la session, avant d'ouvrir une PR |
| **Smoke** (« fumée ») | 5 parcours essentiels dans un vrai navigateur : connexion, créer une personne, une affaire, un projet, ajouter des factures. Format ordinateur seulement | environ 15 secondes | Claude, dans la session, avant d'ouvrir une PR |
| **Complet** | Tous les tests, dont tous les parcours navigateur. Format ordinateur seulement | voir « Durée réelle » ci-dessous | **GitHub**, sur une PR seulement si elle touche des fichiers sensibles (voir ci-dessous), porte l'étiquette `tests-complets`, ou si on le lance à la main |
| **De nuit** | Tout, format ordinateur (plus de version téléphone depuis le 01/12/2026), chaque scénario une fois (3 fois si on règle `TESTS_REPETER=3`, en local seulement) | découpée en 7 jobs parallèles (voir plus bas) | **GitHub**, chaque nuit vers 2 h 17 (heure de Paris), **seulement si `main` a reçu un commit depuis environ 26 heures** |

**Sur chaque PR (décision de Jérôme du 19/10/2026, avis de Fable ; corrigée le 21/10/2026)** : GitHub lance **rapide + smoke** (mesuré le 21/10/2026 : 2 min 34 s de bout en bout avec l'installation), **puis les parcours navigateur que la PR a elle-même ajoutés ou modifiés** (`tests/e2e/*.spec.js`, format ordinateur ; quelques dizaines de secondes par fichier). Il lance le **complet** à la place quand la PR touche `functions-plateforme/`, `firestore.rules`, `storage.rules`, `firebase*.json`, `.github/workflows/` ou l'**outillage** des tests (`tests/lancer-tout.js`, `ports.js`, `playwright.config.js`, `package-lock.json`, `e2e/outils.js`, `e2e/serveur.js` ; **pas** `tests/package.json` depuis le 22/10/2026 : ajouter un test à une liste comme `test:logique` ne doit pas déclencher les 10 minutes du palier complet), ou porte l'étiquette `tests-complets`. Avant cette correction, le moindre fichier sous `tests/` déclenchait le complet : comme chaque PR de code ajoute un test, toutes les PR de code duraient 11 à 17 minutes. Lancement à la main (Actions > Tests > Run workflow) : complet par défaut. `functions/` n'y est plus (20/10/2026) : le niveau rapide en teste déjà les fonctions (`test:fonctions`). Risque accepté : un défaut d'écran hors des 5 parcours et hors des parcours de la PR passe la coche, est déployé à la fusion et n'est vu que par le test de nuit. Pour une PR qui touche un fichier partagé par tous les écrans (`js/modules/crm/fiche-*.js`, `js/modules/projets/`, `js/os/shell.js`, `css/tokens.css`, `css/crm.css`), poser l'étiquette `tests-complets`. Si la nuit est rouge, une issue GitHub s'ouvre (email) ; retrouver la fusion en cause et la défaire (revert puis fusion). La suite complète ne se lance pas dans la session (impossible en cloud : le navigateur de test n'y est pas installé).

**Objectif de durée (Jérôme, 21/10/2026)** : un test « rapide » = environ 5 minutes ; au-delà de 10 minutes, on cherche une solution avec Fable.

Pendant le travail, Claude ne lance que les tests du module qu'il touche (`npm run test:module projets`, par exemple).

**Le palier complet est découpé en 7 jobs parallèles (25/10/2026)** : 6 parties des parcours navigateur (`Complet navigateur 1/6` à `6/6`, option `--shard` de Playwright : chaque parcours tourne dans une seule partie) et un job `Complet sans navigateur` (règles, logique, statique, fonctions, porte, storage, outil client, automatisations ; `npm run test:complet-sans-navigateur`). Un job final, nommé exactement **`Tests`**, réunit les résultats : il est vert seulement si tous les jobs requis sont verts, rouge si l'un a échoué, a été annulé ou n'a pas tourné alors qu'il devait. **Ne jamais renommer ce job** : c'est la coche obligatoire de la protection de branche. Le chemin rapide reste un seul job (`Rapide`), précédé de `Niveau de test` (quelques secondes). Le test de nuit est découpé de la même façon depuis le 28/10/2026 (voir « La nuit est découpée comme les PR »). À la main : `cd tests && TESTS_DECALAGE=1 node lancer-tout.js --e2e --project=ordinateur --shard=1/6`. `TESTS_DECALAGE` des parties : 1, 3, 4, 5, 6, 8 ; sans navigateur : 9 (jamais 2 ni 7).

**La nuit est découpée comme les PR (28/10/2026)** : le job unique de la nuit dépassait 89 minutes et GitHub l'annulait (le délai était de 45 minutes depuis le 25/10 : sept nuits rouges sans que personne le voie, 27/10/2026). Maintenant « Tests de nuit » lance 7 jobs en parallèle : `Nuit navigateur ordinateur 1/6` à `6/6` (décalages 1, 3, 4, 5, 6, 8) et `Nuit sans navigateur` (décalage 9). Les 6 jobs `Nuit navigateur telephone` sont retirés le 01/12/2026 (pas de version téléphone). Chaque job garde ses captures et son rapport dans un artefact : `tests-nuit-navigateur-ordinateur-<n>` ou `tests-nuit-sans-navigateur`. Le navigateur de test est gardé en cache. Un job a au plus 30 minutes. Une seule nuit tourne à la fois (`concurrency`). **L'alerte** (issue GitHub, e-mail) s'ouvre si un job est rouge **ou annulé** : avant, une annulation passait sans bruit. Un run lancé à la main (Actions > « Tests de nuit » > « Run workflow ») tourne toujours. `--nuit` dans `tests/lancer-tout.js` ne sert plus que pour lancer toute la nuit en local ; sur GitHub, ce sont les parties ci-dessus.

**Règle C4 (05/12/2026)** : avant toute PR qui touche des fichiers js chargés par l'index (écrans, coque, composants), lancer aussi `npm run precharger -- --verifier` (dans `tests/`) ; il doit être vert.

## Où lire le résultat

- Sur une PR : en bas de la page de la PR, la ligne **« Tests »** : coche verte = tout va bien, croix rouge = quelque chose a échoué. Clique « Details » pour voir lequel.
- Tous les runs : https://github.com/jeromechevalier-wq/chevalier-ia-os/actions (colonne de gauche : « Tests » pour les PR, « Tests de nuit » pour la nuit).
- En cas d'échec, descends en bas de la page du run, section **Artifacts** : « tests-echec » (captures d'écran et rapport, gardés 7 jours) ou « tests-nuit-navigateur-<format>-<n> » ou « tests-nuit-sans-navigateur » (14 jours ; depuis le 28/10/2026 la nuit est découpée, voir plus bas).

## Relancer un run à la main

1. Va sur https://github.com/jeromechevalier-wq/chevalier-ia-os/actions
2. Clique « Tests » (ou « Tests de nuit ») dans la colonne de gauche.
3. Clique le bouton **« Run workflow »** (à droite), choisis la branche, puis le bouton vert « Run workflow ».

Pour relancer un run échoué : ouvre-le, puis « Re-run jobs » en haut à droite.

## Les tests de la base sur GitHub (22/12/2026)

Avant, les tests de la base (`outils/base/tester.js` : les migrations de `outils/base/migrations/` puis les fichiers de `outils/base/tests/`) ne tournaient que sur le Mac, à la main. Une migration pouvait donc être fusionnée avec la coche « Tests » verte sans qu'aucun test de la base ait été joué. Maintenant GitHub les joue, dans le workflow **« Base »** (`.github/workflows/base.yml`).

- **Ce qu'il fait** : il installe PostgreSQL 17 (la version des vraies bases) sur la machine de GitHub, puis lance les passages, chacun réparti sur plusieurs machines (5 pour un passage entier, chaque fichier joué une fois par une seule machine) : `Base (comme Cloud SQL)` (`tester.js --comme-cloudsql`) et, sauf sur les PR, `Base (superutilisateur, non bloquant)` (`tester.js --avec-a-activer`) sur une deuxième machine en même temps. Un dernier petit job, **`Base`**, donne le résultat. **Seul le passage « comme Cloud SQL » fait foi aujourd'hui** : c'est le montage des vraies bases (le compte qui installe n'y est pas superutilisateur), et c'est lui qui rend `Base` vert ou rouge. Le passage superutilisateur est **non bloquant** : au 22/12/2026, `tests/137_carnets_hausses.sql` y est rouge (le superutilisateur passe outre la sécurité par ligne ; réparation dans une autre PR). Il n'est **pas joué sur les PR** (il ne peut pas changer la coche et la ferait attendre 5 minutes de plus) ; il est joué à chaque push sur `main` qui touche la base, chaque nuit et à la main. Sa croix rouge se voit sur son job, avec un avertissement et son bilan, sans rendre `Base` rouge. Quand 137 sera réparé : retirer `"non_bloquant":true` dans la matrice de `base.yml` (un passage sans cette clé est bloquant). La base est jetable : créée pour le test, puis arrêtée. Aucune vraie base, aucun secret.
- **Quand** : (1) sur chaque PR qui touche `outils/base/` (sauf si elle n'y change que des fichiers `.md`) ou `base.yml` : le passage « comme Cloud SQL » seul, **limité aux tests liés à la modification** (voir plus bas), en même temps que les autres tests ; `functions/src/base/` ne le déclenche pas (aucun test SQL ne lit ce dossier) ; (2) à chaque push sur `main` qui touche ces mêmes chemins : les deux passages ; (3) chaque nuit, avec « Tests de nuit » (jobs `Nuit base`) : une nuit rouge de la base ouvre la même alerte que les autres ; (4) à la main : Actions > « Base » > « Run workflow ».
- **Sur une PR, une sélection prudente** (décision de Jérôme du 22/12/2026, `outils/base/choisir-tests.js`) : un socle toujours joué (structure, isolement des espaces, surveillant, mode d'emploi, rejeux : 19 fichiers), les tests ajoutés ou modifiés, ceux qui rejouent un script modifié, et ceux qui nomment un objet créé ou changé par la nouvelle migration, ou un objet qui en dépend. **Dans le doute, tout** : outil de test, `base.yml`, aides communes, migration existante modifiée, fichier retiré ou inconnu, migration illisible, objet partagé (sélection à plus de 60 % du temps), étiquette `tests-complets`. Le choix et sa raison sont écrits dans le résumé du lancement.
- **Le passage ENTIER est obligatoire et vert avant toute mise en ligne chez un client** (code ou migration) : `node scripts/base-complete-verte.mjs <commit>` répond oui ou non ; « Serveur de production - Déploiement » refuse sans lui. Il est joué à chaque push sur `main` qui touche la base et chaque nuit (une nuit rouge ouvre une alerte). À la demande : [workflow « Base »](https://github.com/jeromechevalier-wq/chevalier-ia-os/actions/workflows/base.yml), bouton « Run workflow », branche `main`. Si la nuit est rouge : corriger avant toute mise en ligne.
- **Pourquoi les migrations sont jouées deux fois** : pour prouver qu'elles se rejouent sans erreur, comme lors d'une vraie mise à jour. Gardé : cela ne coûte que 20 à 30 secondes.
- **La coche** : sur une PR qui touche la base, la coche **« Tests »** attend le job `Base` : elle n'est verte que si les tests de la base sont verts aussi. Sur une PR qui ne touche pas la base, le job `Base` est sauté (gris) et « Tests » ne dure pas plus longtemps. Il n'y a donc **rien à ajouter** dans les règles de la branche : ne pas y exiger « Base » à part (une PR qui ne touche pas la base ne produit pas cette coche et resterait bloquée).
- **Lire un rouge** : ouvre le lancement (« Details » à droite de la ligne `Base`), puis « Summary » : le cadre « Tests de la base » donne le **BILAN**, avec le nom de chaque fichier rouge et son message. Tous les fichiers sont joués même si l'un est rouge (option `--tout-jouer`), pour tout voir en une fois. Une migration rouge, elle, arrête le passage.
- **Les tests de vitesse** (fichiers 41, 45, 48, 49, 50, 52, 53, 54, 106, 132, 137 : « telle vue se lit en moins de 500 ms ») : la machine de GitHub est partagée et parfois lente. Un fichier dont le chronomètre est dépassé est rejoué, en entier, sur une copie neuve, jusqu'à 3 fois (`BASE_ESSAIS_VITESSE=3`). Aucun test n'est sauté ni allégé : encore trop lent au 3e essai, le fichier est rouge et le bilan écrit « LENT » au lieu de « ROUGE ». Un fichier rejoué puis vert laisse un avertissement jaune sur le lancement (« vitesse : N rejeu(x) ») : une vue qui devient lente ne passe pas sans bruit.
- **Différence avec le Mac** : l'horloge de la machine de GitHub est en heure universelle (comme une base Cloud SQL), celle du Mac à l'heure de Paris. Un test qui ne serait rouge que sur GitHub autour de minuit est à regarder sous cet angle.
- **Pas couvert** : les essais `outils/base/tester-*.mjs` (la porte, la lecture, la trésorerie, le renommage…) se lancent toujours à la main sur le Mac.
- **Sur le Mac, rien ne change** : `node outils/base/tester.js` s'arrête toujours au premier rouge, sans rejouer. Pour le même comportement que GitHub : `BASE_ESSAIS_VITESSE=3 node outils/base/tester.js --tout-jouer`.

## Le quota (plus un sujet depuis le 20/10/2026)

Depuis que le dépôt est public (20/10/2026), les minutes de GitHub Actions sont gratuites : plus de quota à surveiller. Les mesures de minutes et les recommandations du 18/10/2026 (nuit un jour sur deux, pas de téléphone sur les PR, etc.) ne servent plus. Restent deux habitudes utiles : une PR, un sujet, fusionnée dans la journée (moins de runs gâchés), et la nuit qui saute si `main` n'a pas changé depuis 26 heures (le job « Main a-t-il changé ? »).

## Durée réelle

- **Run « Tests » sur une PR** : 10 à 14 minutes au palier complet avant le découpage en 7 jobs (mesure du 18/10/2026) ; rapide + smoke : environ 2 min 30 s.
- **Run de nuit** : en un seul job, plus de 89 minutes (27/10/2026). Découpé en 7 jobs depuis le 01/12/2026 (13 avant, avec le format téléphone), chacun doit tenir dans 30 minutes ; la durée réelle du premier run à 7 jobs est à vérifier sur GitHub.

## Scénarios connus pour échouer « au hasard »

Voir `docs/acceleration-tests-mesures.md`, section « Instabilités ». Sur GitHub, un scénario est repris une fois automatiquement ; s'il passe à la 2e fois, le rapport le marque « flaky » mais la coche reste verte.


## Pièges connus (nuit du 21 au 22/10/2026)

- **Numéros `TESTS_DECALAGE` à éviter** : **2** (le port Firestore 10080 est interdit par le navigateur : « bad port », tous les tests navigateur échouent) et **7** (`tests/ports-et-isolation.test.js` force lui-même le décalage 7 et échoue sur lui-même). Les autres numéros de 0 à 20 sont sûrs. Le 06/11/2026, trois sessions en parallèle avec 3, 4 et 5 ont tenu sans collision.
- **Fenêtre horaire de 22 h à minuit UTC (minuit à 2 h à Paris, en heure d'été)** : deux tests anciens échouent dans cette fenêtre, sur `main` comme sur les PR : `corrections-dossiers-2.spec.js` P1 et `parcours.spec.js` C12 (« Fait » ouvre la prochaine activité : la date « +7 jours » attendue diffère d'un jour). Défaut du test (calcul de « aujourd'hui »), jamais corrigé. La nuit GitHub (00 h 17 UTC) n'est pas concernée. Ne pas chercher d'erreur dans la PR quand seuls ces deux-là échouent à cette heure : relancer après 00 h UTC.
- **Sandbox cloud** : `https://apis.google.com/js/api.js` est injoignable ; les anciens specs qui vérifient « aucune erreur console » échouent donc en session, jamais sur GitHub. Pour les rejouer en session : ajouter temporairement `|apis\.google\.com` à la regex de `context.route` de `tests/e2e/outils.js` (ligne ~281), sans le commiter.
- **Tests instables sous charge** (C36 `@smoke` de `projets.spec.js` : la ligne s'affiche avant l'accusé du serveur, désormais lue avec `expect.poll` ; un test de `consignes-ui.spec.js` sur les menus d'une tâche ; `corrections-dossiers-2.spec.js` P1) : relancer une fois avant de conclure.

## Écran qui appelle une fonction : le modèle de « À valider » (22/10/2026)

`tests/e2e/automatisations-a-valider.spec.js` simule la fonction appelable avec `page.route('**/automatisationsDecider', …)` : le faux serveur applique la **vraie** logique pure (`propositions.js`, chargée par une URL `data:` car Playwright ne peut pas l'importer par son chemin), puis écrit dans l'émulateur ; l'écran voit le résultat par son écoute en direct. À reprendre pour les prochains écrans. Le test D4 de `tests/statique.test.js` liste les fonctions appelées par `automatisations/donnees.js` (elle gagne `automatisationsDecider`). Piège : `tests/e2e/automatisations.spec.js`, test J4, dépend du fuseau : vert sur GitHub (`TZ: Europe/Paris`), rouge dans le bac à sable de session (Node en UTC). Autre piège : `npm run test:module automatisations` régénère les captures de `filtres-automatisations` ; ne pas les commiter. Un worktree neuf n'a pas de `node_modules` : `npm ci` dans `tests/`, `functions/` et `functions-plateforme/`, puis `npm run preparer` avant `test:rapide`.

`tests/e2e/automatisations-a-valider-chaine.spec.js` (critères 7 à 14 du Logger) : la chaîne s'allume sans recharger, finalisation, ligne bloquée, abandon, libellé piégé, 390 px, `data-etat`. `automatisationsDecider` y est simulée comme dans `automatisations-a-valider.spec.js`.

## Pièges connus (journée du 23/10/2026)
- **Caduc depuis le 01/12/2026 (pas de version téléphone, plus de projet `telephone`)** : ~~tout nouveau test d'écran se lance aussi en format téléphone (`--project=telephone`) avant la PR~~ (quatre tests l'avaient fait rougir le 23/10).
- **Caduc depuis le 01/12/2026 (pas de version téléphone, plus de projet `telephone`)** : ~~`npm run test:module <nom> -- --project=telephone` ignore l'option~~ : `tests/lancer-module.js` ne lit que le nom et lance toujours le format ordinateur (`--project=ordinateur`). ~~Pour le format téléphone, depuis `tests/` : `node lancer-tout.js --e2e e2e/<fichier>.spec.js --project=telephone`~~ (le projet `telephone` n'existe plus). Tout ce qui suit `--e2e` reste passé tel quel à Playwright, avec les mêmes émulateurs ; `TESTS_DECALAGE` s'applique pareil.
- Un test qui ouvre le tiroir du menu (fenêtre étroite d'ordinateur) doit le refermer (Échap) avant de cliquer ailleurs : le voile intercepte les clics.
- `.panneau-activite` est en `display: contents` sous 1024 px : on ne peut pas le photographier dans une fenêtre étroite (utiliser `.fiche-grille`).
- Après « Détacher » sur une fiche projet, le panneau est recréé et l'onglet G-Drive se referme : le rouvrir avant de mesurer.
- `npm ci` aussi dans `functions/` et `functions-plateforme/` (puis `node scripts/preparer-fonctions.js`) avant `test:module registre` ou `statique`.
- En bac à sable, `apis.google.com` est injoignable : les parcours qui chargent le sélecteur de fichiers Google échouent sur l'erreur console `ERR_TUNNEL_CONNECTION_FAILED`. Ce n'est pas un défaut du code ; la coche GitHub fait foi.
- Deux suites de tests en même temps sur la même machine font échouer au hasard (veille-filtres, tableaudebord, porte) : relancer seul.
- La suite de nuit peut être relancée à la main (GitHub, Actions, « Tests de nuit », « Run workflow ») pour vérifier un correctif sans attendre la nuit.

## Pièges connus (05/11/2026)
- **Un fichier `tests/*.test.js` absent des listes de `tests/package.json` ne tourne JAMAIS sur GitHub** (les listes `test:logique`, `test:fonctions`, etc. sont explicites) : `mode-test-numerotation.test.js`, créé par la PR 522, n'a tourné qu'à partir de la PR 525 qui l'a ajouté à `test:fonctions`. Toute PR qui crée un test vérifie qu'il est listé (le `grep` dans `tests/package.json` fait partie de la relecture).
- **Caduc (01/12/2026, plus de format téléphone)** : ~~C21 de `tests/e2e/parcours.spec.js` (l.857-912) est instable en format téléphone sous charge~~ : « Tests de nuit » 104 (05/11) rouge au 1er essai, vert au 2e ; relancer une fois avant de conclure.
- Voie « Docs » : une PR qui touche `js/os/version.js` ou `tests/statique.test.js` n'est plus une PR « docs seules » : c'est le palier Rapide qui tourne (3 à 4 minutes).

## Voie « Docs » et étiquette `tests-complets` (31/10/2026)
- **Voie « Docs »** (PR 470) : une PR qui ne touche que `docs/`, `wiki/`, `README.md`, `CLAUDE.md`, `PROMPT-CONSTRUCTION.md` ou `.github/A-FAIRE.md` lance le job `Docs` (environ 1 à 2 minutes). Sa fusion ne redéploie plus le site. `wiki/` doit être régénéré (test W6).
- **« Tests de nuit » teste toujours `main`** (`ref: main` écrit en dur) : le lancer « sur une branche » ne teste pas la branche. Pour valider une PR avant la fusion : poser l'étiquette `tests-complets`, puis lire la coche « Tests ». Poser l'étiquette **avant** de mettre la branche à jour (un seul lancement).
- **Une PR en conflit** (`mergeable_state: dirty`) ne lance aucun test : résoudre d'abord.
