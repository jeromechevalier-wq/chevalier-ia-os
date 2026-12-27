# Créer un module : la fiche unique

Écrite le 11/11/2026 avec le module « Réseaux sociaux ». Elle regroupe en un seul endroit les règles qui étaient dispersées dans `CLAUDE.md`, `docs/tables.md`, `docs/activer-desactiver-modules.md`, `docs/consignes-ui.md`, `docs/etude-reutilisation-coque.md` et `js/os/registre.js`. Chaque règle cite son fichier : en cas de doute, c'est le fichier qui fait foi. **À mettre à jour quand une règle change.** Aucun secret ici.

Un module neuf **part du générateur**, jamais d'une copie à la main (27/12/2026). Il recopie le **module témoin** (`js/modules/temoin/`), un petit module d'exemple sans métier, toujours à jour parce que testé. Les sections 1 à 6 disent les règles ; le témoin les montre.

## 0. Première étape : le générateur

```
node scripts/nouveau-module.mjs <nom> --libelle "<Nom à l'écran>"          # essai : dit ce qui serait écrit, n'écrit rien
node scripts/nouveau-module.mjs <nom> --libelle "<Nom à l'écran>" --oui    # écrit
```

`<nom>` : 3 à 16 lettres minuscules, pas encore pris (ni module, ni fichier, ni début de nom de table). `--numero N` choisit le numéro de la migration (utile si une PR ouverte a déjà pris le suivant).

**Ce qu'il écrit :**

| Couche | Fichiers | Modèle du témoin |
|---|---|---|
| Écrans | `js/modules/<nom>/`, `css/<nom>.css` | liste, fiche, fenêtre, filtres, export, réglages : `js/modules/temoin/ecran-liste.js`, `js/modules/temoin/fiche.js`, `js/modules/temoin/fenetre.js` |
| Serveur | `functions/src/base/<nom>-base.js`, une ligne dans `functions/src/index.js` | actions `<nom>_*` de la porte commune de la base : `functions/src/base/temoin-base.js` |
| Assistant | `functions/src/mcp/outils/<nom>.js`, une ligne dans `functions/src/index.js` | un outil de lecture, un d'écriture : `functions/src/mcp/outils/temoin.js` |
| Base | la migration, son test et son retour arrière | `outils/base/gabarit/temoin.sql`, essayée par `outils/base/tester-temoin.mjs` |
| Coque et tests à listes | les lignes posées aux repères `gabarit:<zone>` | `js/os/registre.js`, `js/os/modules.js`, `js/os/postes-coque.js`, `js/os/etat-adresse.js`, `tests/registre.test.js` |
| Clients | la ligne « absent chez les clients » de `.github/A-FAIRE.md` et de la page Réglages > Déploiement | |

Le module **naît éteint partout** (`seulJerome`, `surReglage`) : on l'allume espace par espace. Attention : chez le propriétaire, `seulJerome` seul ne réserve rien sans le champ `modules_jerome_seul` de la fiche de la maison (voir `.github/A-FAIRE.md`, « Module Échéances, à l'allumage », pour la règle).

**Ce qui reste à la main :**

1. Le rangement dans le menu (`js/os/registre.js`) : un choix d'apparence, à faire valider.
2. Les textes à l'écran (accords, mots « fiche », « nom », « date », « montant ») et les vrais champs de la table, du service, de l'outil et des écrans.
3. Le numéro de la migration : vérifier qu'aucune PR ouverte ne l'a pris ; installation selon `outils/base/REGLES.md`.
4. **Module aux données sensibles** (salaires, argent, santé, accès limité à certaines personnes) : ajouter dans sa migration une règle de sécurité par ligne RESTRICTIVE et la déclarer, nommée, dans `outils/base/tests/01_structure.sql` (modèles dans ce test : `echeances_voies`, `visites_voies`). Le témoin n'en a pas : la règle de l'espace seule ne suffit pas à ces données.
5. Les droits particuliers, la page d'aide, et les tests à listes que « Tests » signale encore.

**Changer le témoin** (ou une brique) : `tests/gabarit-module.test.js` rejoue le générateur à l'aller et au retour. Une ligne du témoin ajoutée dans un fichier commun se met entre `gabarit:debut <zone>` et `gabarit:<zone>` ; ce qui ne vaut que pour l'exemple, entre `gabarit:verrou-debut` et `gabarit:verrou-fin` (après `gabarit:verrou-sinon`, les lignes en commentaire prennent sa place dans un module neuf) ; un fichier propre à l'exemple commence par `gabarit:propre`.

## 1. Les règles de fond (à respecter avant d'écrire une ligne)

- **Même code chez Jérôme et chez les clients** : toute nouvelle fonctionnalité existe d'abord chez Jérôme, puis s'ouvre aux clients ; jamais une fonction réservée aux clients, ni l'inverse (`CLAUDE.md:11`). Le module est donc déclaré une seule fois, pour les deux.
- **Une fonction du serveur existe des deux côtés** : une fonction ajoutée dans `functions/` est branchée dans la même PR dans `functions-plateforme/` (`scripts/preparer-fonctions.js` copie le code commun). Sinon la PR écrit « absent chez les clients » avec la raison, une ligne dans `.github/A-FAIRE.md` et l'entrée de la page Réglages > Déploiement (`CLAUDE.md:13`). Le test `tests/ecarts-fonctions.test.js:26` (`RESERVEES_JEROME`) refuse une fonction exportée d'un seul côté sans sa raison.
- **Le navigateur n'appelle une fonction du serveur que depuis une liste blanche** : `tests/statique.test.js:277` (`AVEC_FONCTIONS`) liste les fichiers autorisés à contenir `httpsCallable`, et `tests/statique.test.js:292` fige le nom appelé. Un nouvel appel = une ligne dans ce test.
- **Chaque module a son bouton d'export** : une section « Sauvegarde » dans les Réglages du module (`CLAUDE.md:15` ; modèle : `js/modules/temoin/export.js`).
- **Chaque module est vendable et utilisable seul** : aucun module n'en exige un autre ; tous s'appuient sur le socle commun (fiches Personnes et Organisations, journal), qui n'est pas un module (`CLAUDE.md:16`, `js/os/registre.js:43`). Un module qui lit les fiches Personnes déclare `socle: true` et `dependances: []`.
- **Écrans de liste** : une seule barre, `js/modules/crm/barre-liste.js` (`CLAUDE.md:17`, `docs/consignes-ui.md:220`).
- **Dépôt public** : jamais de secret, de donnée de client ni de nom réel dans le code, les docs ou les tests ; des données fictives partout (`CLAUDE.md:8`).
- **Le mot « CRM » n'apparaît dans aucun texte visible** (`CLAUDE.md:18`), et les textes disent « tu » sans nom propre.

## 2. La déclaration dans le registre

Dans `js/os/registre.js`, ajoute un objet à `MODULES_DECLARES` (`js/os/registre.js:66`), à la place voulue dans le menu (l'ordre du tableau est l'ordre du menu et l'ordre de démarrage). Le fichier n'importe rien : il se teste seul. Le commentaire qui explique chaque champ est juste au-dessus de la liste (`js/os/registre.js:50`). Les champs :

| Champ | Rôle |
|---|---|
| `id` | identifiant dans le champ `modules` d'une fiche client (lettres minuscules seulement : `tests/registre.test.js:23`) |
| `nom`, `libelleMenu`, `iconeMenu` | nom montré, titre de l'entrée du menu, icône (une icône qui n'existe pas dans `ICONES` de `js/os/ui.js:4` ne dessine rien : en choisir une qui y est) |
| `prefixe` | premier morceau des routes (`#/reseauxsociaux/…`) ; chaque route d'écran commence par lui |
| `entreeMenu` | route d'arrivée de l'UNIQUE entrée du menu ; les autres écrans sont des onglets (`js/os/onglets.js`) |
| `ecrans` | `{ route, libelle, icone }` pour chaque écran ; leur ordre est l'ordre des onglets (sinon `ordreOnglets`) |
| `reglages` | les sections de Réglages du module : `{ sections: [{ id: 'reglages-…', libelle }] }` |
| `collections` | les noms « nus » des tables du module |
| `outilsMcp` | les outils MCP du module (liste de noms ; vide si aucun) |
| `dependances` | modules à activer avant celui-ci (vide pour un module autonome) |
| `socle` | `true` si le module lit les fiches Personnes du socle sans Affaires (il reçoit alors les outils du socle : `tests/registre.test.js:122`) |
| `badge`, `horsMenu`, `ordreOnglets` | facultatifs (pastille rouge « à valider », module sans entrée de menu, ordre des onglets) |
| `surReglage` | facultatif (28/11/2026, Devis 0.2.0) : `true` = le module n'est jamais monté sans le champ `modules` d'une maison (`reglages_maison/ecran`), même pour le titulaire (`js/os/maison-modules.js`) |
| `incompatibles` | facultatif (28/11/2026, Devis 0.2.0) : modules déclarés AVANT celui-ci qui ne s'allument jamais avec lui ; si l'un est actif, ce module est refusé par `verifierActivation` (l'ancien gagne) |

Un module absent de la fiche d'un client est invisible pour lui ; un module dont la dépendance manque est refusé (`js/os/registre.js:338` à `js/os/registre.js:390`).

## 3. Le montage dans la coque

- **`js/os/modules.js`** : la seule liste du code de chaque module. Ajoute une ligne à `MONTAGES` (`js/os/modules.js:11`) : `reseauxsociaux: () => import('../modules/reseauxsociaux/index.js')`. La coque ne connaît les modules que par ce fichier et par `registre.js` (`docs/etude-reutilisation-coque.md:28`).
- **Le contrat du module** (`js/modules/<nom>/index.js`) : `demarrer({ compte, cheminBase })`, `arreter()`, `afficher(conteneur, segs)` (rend la fonction qui quitte l'écran), `reglages(page)`, `actionsRapides` (tableau, vide si rien à créer), `rechercher()` (`{ groupes: [] }` si pas de recherche globale). Un seul `demarrer` appelle l'écoute des données : `js/main.js:86` (Jérôme, `cheminBase` vide) et `js/os/espace-modules.js:42` (client, `cheminBase` = `clients/<client>`).
- **Un module = `index.js` léger + `ecrans.js` (règle du 05/12/2026, étape 4B du temps de chargement)** : la coque charge l'`index.js` de TOUS les modules allumés avant d'afficher l'accueil ; il doit donc rester petit. Il ne garde que ce dont la coque a besoin tout de suite : `demarrer`, `arreter`, la couche données, `actionsRapides` (libellés et icônes), `rechercher`, `ecouterBadge`, `lireCompteurMenu`, `motsCompteurMenu`, `objectifsDepart`, `controlesDeploiement`. **Tout ce qui dessine** (les écrans, `reglages`, les fenêtres) est dans `js/modules/<nom>/ecrans.js`, que le navigateur ne charge qu'à l'ouverture d'un écran du module ou de ses réglages. Le branchement tient en quatre lignes de l'`index.js` : `const E = creerEcransDifferes(() => import('./ecrans.js'));` puis `export const afficher = E.afficher;`, `export const reglages = E.reglages;` et `export const preparerReglages = E.preparerReglages;` (`js/os/ecrans-differes.js` ; un module sans réglages n'exporte que `afficher`). `ecrans.js` exporte `afficher(conteneur, segs, ctx)`, `reglages(page, ctx)` (s'il y en a) et `arreterEcrans()` ; `arreter()` de l'`index.js` appelle `E.charges()?.arreterEcrans()`. Une action du « + » qui ouvre une fenêtre passe par `E.action((ecrans) => ecrans.ouvrir…())` : elle fait venir les écrans puis agit. **Interdit dans `index.js`** : importer un fichier d'écran (`ecran.js`, `fiche-….js`, `reglages.js`, `export.js`…) ; le test `tests/chargement-ecrans.test.js` le refuse, et `tests/e2e/chargement-accueil.spec.js` plafonne le nombre de fichiers chargés avant l'accueil. Modèle : `js/modules/temoin/index.js` et `js/modules/temoin/ecrans.js`.
- **Une ligne dans `js/main.js:129` et une dans `js/os/espace.js:137`** : à la déconnexion, la coque appelle `oublierFiltres()` du module pour remettre à zéro les filtres mémorisés (un autre compte ne doit pas hériter de ceux du précédent).
- **Le journal commun** : toute écriture passe par `executer` de `js/os/journal-donnees.js:58` (la donnée, sa ligne `crm_audit` et sa copie `crm_audit_avant` dans le même lot), jamais par `setDoc` direct. Pour que le Journal nomme tes tables, déclare leurs libellés dans `demarrer` avec `declarerLibellesJournal` (`js/os/journal.js:29`) ; sinon il affiche le nom brut de la collection.
- **Une feuille de style propre au module** (`css/<nom>.css`) se charge au premier affichage, comme dans `js/modules/temoin/ecrans.js`. Tout fichier CSS touché impose `npm run test:module look-compact` : jamais de taille ni de poids de texte en dur, toujours les variables de `css/tokens.css`.

## 4. Les tables (collections)

- **Nom de table = `module_table`** (`reseauxsociaux_posts`, `temoin_fiches`) : un module emporte ses tables sans collision (`docs/etude-reutilisation-coque.md:31`). Les tables du module sont déclarées dans `collections` du registre.
- **Une table n'existe qu'à la première écriture** : l'écran doit donc accepter une table absente (afficher « vide », pas une erreur).
- **Chez un client** : les mêmes noms sous `clients/<client>/…` (`cheminCollection`, `js/os/chemins.js:26`) ; ne jamais écrire un chemin à la main.
- **Pas de règle Firestore à écrire** pour une table de module : le joker de `firestore.rules:172` (base de Jérôme) et la règle générique de `firestore.plateforme.rules:182` (base des clients) les couvrent. **Exception** : une table écrite et lue par le serveur seulement (par exemple `pilotage_parametres`, module Pilotage) a son propre `match` avec `allow read, write: if false;` dans `firestore.rules` et son nom dans la liste d'exclusion du joker. Toucher un fichier de règles fait passer la PR au palier complet de tests et la met sur la liste d'arrêt.
- **Requêtes sans index** : aucun `orderBy`, aucun `limit`, une seule condition `where` (opérateur `==`) par requête ; le tri se fait dans le navigateur (`tests/statique.test.js:198`, test « D4 »).
- **Sauvegarde complète** : ajoute les tables à `COLLECTIONS_CRM` (`js/modules/crm/donnees.js:22`), puis adapte la liste exacte de `tests/socle-donnees.test.js:65` et celle de `tests/e2e/parcours.spec.js:730`.
- **Documente-les** : une ligne dans le tableau de `docs/tables.md` (« Collections par module »).

## 5. L'activation chez un client

- Le module s'allume avec un champ dans la fiche du client : `modules: { <id>: true }` (`docs/activer-desactiver-modules.md:5`). Ajoute sa ligne dans le tableau « Les modules existants » : nom à écrire, ce que le client voit, ce qu'il faut savoir (module autonome ou non, fonction du serveur absente).
- Les interrupteurs de l'écran « Modules actifs » et l'outil « nouveau client » se construisent tout seuls à partir du registre (`js/os/registre.js:523`, `scripts/plateforme/commun.js:121`).
- Les données ne sont jamais effacées quand on éteint un module.

## 6. L'interface

Tout est dans `docs/consignes-ui.md`. L'essentiel pour un nouveau module :

- **Barre commune des listes** : `enteteListe`, `barreListe`, `basculeVues`, `champRecherche` de `js/modules/crm/barre-liste.js` ; ne jamais poser un champ `type: 'search'` ni des boutons de vue à la main (`tests/barre-liste.test.js:15` : ajoute l'écran à sa liste s'il s'agit d'un écran de liste).
- **Un seul bouton jaune par écran** (l'action principale), les autres actions à contour ; le jaune plein n'est jamais un badge (`docs/consignes-ui.md:92`).
- **Composants à réutiliser tels quels** : cartes `carte-section`, pastilles (`pastilleEtiquette`), colonnes `.kanban` et `.carte-affaire` (`css/crm.css`), `etatVide`, `dialogue`, `confirmer`, `toast` (`js/modules/crm/composants.js`, `js/os/ui.js`). Quatre colonnes au plus par Kanban.
- **Chaque écran a ses trois états** : cas vide (une phrase simple), cas d'erreur (un message lisible et, si utile, un bouton « Réessayer »), chargement (`rond-chargement`).
- **Pas de version téléphone (01/12/2026)** : aucun écran ni test conçu pour le téléphone (plus de projet `telephone`) ; sur téléphone, l'appli montre la version ordinateur rétrécie. Une fenêtre étroite d'ordinateur ne doit pas avoir de défilement horizontal de la page.
- **Une action de Jérôme = un test dont le nom commence par le numéro du point + une capture** (`docs/consignes-ui.md:3`).

## 6 bis. Le mode test dans un module (à prévoir dès le début)

Décision de Jérôme (02 au 06/11/2026) : il fait ses essais dans sa vraie base ; **tout ce qu'un module crée peut être un « test »**, reconnaissable, exclu des chiffres et sans effet sur le monde réel. Cadrage complet : `docs/cadrage-mode-test.md`. Ce que doit faire un nouveau module (le module Rendez-vous l'a découvert après coup, 15/11/2026) :

1. **Un champ `test: true` sur chaque document créé** (absent = réel, aucune migration). À la création, la valeur vient de `avecModeTest({})` (`js/os/mode-test.js`) et de l'**héritage** du parent (`heriterTest(valeurs, parents)`, `js/modules/crm/logique.js`) : un élément créé à partir d'une fiche de test est de test. Les écritures du repère utilisent `updateDoc` ou la fusion, jamais un `setDoc` sans fusion (il effacerait le champ sans bruit).
2. **Un repère visible partout** : badge « TEST » calculé à l'affichage (`libelleAvecTest(nom, test)`, jamais écrit dans le nom) sur la **liste, la fiche et la recherche**, avec la recherche qui comprend le mot « test ».
3. **Exclu des chiffres** : tout total, statistique ou filtre propose `tests` = `inclure` / `exclure` / `seulement`, et les statistiques les excluent par défaut.
4. **Jamais d'effet réel** : un test n'envoie **aucun** message ni e-mail à un vrai destinataire (SMS : seulement vers le numéro de test, `numeroCible` du module Rendez-vous), ne consomme **aucun vrai numéro** (devis : `TEST-001`) et ne déclenche aucun appel extérieur facturé ou visible. Le serveur revérifie ; l'écran seul ne suffit pas.
5. **Un menu « … » sur la fiche** : « Marquer comme test » / « Ce n'est plus un test », par une fonction du serveur partagée (chez Jérôme ET chez les clients), avec une ligne dans le journal (avant/après).
6. **Réglages > Mes tests** : le module y est compté, et « Supprimer tous mes tests » le supprime (50 suppressions par jour et par document : plusieurs jours si besoin).
7. **Assistant (MCP)** : si le module a des outils de création, un paramètre `test` (la consigne : « mets `true` si l'utilisateur parle d'un test, d'un essai, d'une démo ; ne devine jamais ») ; `marquer_test` et `demarquer_test` du socle (`SOCLE.outilsMcp`) couvrent les éléments du socle.
8. **L'interrupteur « Mode test » (bandeau) ne change que les créations à venir** : le dire dans l'écran (info-bulle du bouton « Éteindre ») pour ne pas laisser croire qu'il transforme l'existant.
9. **Tests** : un élément créé en mode test porte le repère ; un test n'envoie rien de réel ; il sort des chiffres ; la pastille s'affiche (liste et fiche) ; marquer et démarquer fonctionnent.

Vocabulaire : « test », jamais « essai ».

## 6 ter. Les statistiques d'un module (à prévoir dès le début)

Chaque module dit dès sa conception **ce qu'on veut mesurer** : les chiffres utiles (créés, terminés, délais, taux), **ce qui coûte de l'argent** (SMS, e-mails, appels payants : coût par unité facturée, jamais par message ; le prix est un **réglage** daté et modifiable, jamais une constante ; l'écran dit « estimation » avec la date du tarif) et l'exclusion des **tests** (§ 6 bis). Le cadre général des indicateurs (table `<module>_kpi`, déclaration pour l'Accueil) est « en discussion » : `docs/tables.md`. Exemple : `docs/roadmap.md`, « Statistiques du module Rendez-vous ».

## 7. La liste de contrôle (à cocher avant d'ouvrir la PR)

1. Module créé par le générateur (§ 0). Dossier `js/modules/<nom>/` avec `index.js` (contrat du §3), `donnees.js`, `logique.js` (règles pures, sans Firebase, testables par Node), `export.js`.
2. Déclaration dans `js/os/registre.js` (§2) et ligne dans `js/os/modules.js` (§3).
3. Une ligne `oublierFiltres` dans `js/main.js` et dans `js/os/espace.js` (§3).
4. Tables dans `COLLECTIONS_CRM` (§4).
5. Tests qui énumèrent les modules, à adapter : `tests/registre.test.js` (liste blanche des modules sans outil MCP `:25`, menu attendu `:220`, entrées `:379`, interrupteurs `:445`, modules `socle` `:122`), `tests/statique.test.js` (D4 : `AVEC_FONCTIONS` `:277`), `tests/ecarts-fonctions.test.js` (`RESERVEES_JEROME` `:26`), `tests/socle-donnees.test.js` (S5 `:65`), `tests/outil-client.test.js` (les listes `modules` d'une fiche client), les parcours dont une liste exacte contient le menu ou les Réglages (`tests/e2e/menu-coque.spec.js`, `menu-coque-modules.spec.js`, `menu-coque-badge.spec.js` (nombre d'entrées du menu), `devis-bordereau.spec.js`, `identite-crm.spec.js`, `mon-espace-racine.spec.js`) et la sauvegarde complète (`tests/e2e/parcours.spec.js:730`). Cherche par `grep` dans `tests/` le nom d'un module voisin (par exemple `veille`) : ce sont les mêmes endroits.
6. Nom de fichier de sauvegarde : si `nomFichierExport` du CRM ne connaît pas ton module, fais le nom dans le module (comme `nomFichierExportReseauxSociaux`).
7. Docs : cette fiche si une règle a changé, `docs/tables.md`, `docs/activer-desactiver-modules.md`, puis la nouvelle page dans `scripts/wiki/sommaire.json` et `node scripts/wiki/construire.js` (le test `tests/wiki.test.js:76` exige que `wiki/` soit identique à `docs/`).
8. Mode test : les neuf points du § 6 bis (repère `test`, pastille, exclu des chiffres, aucun effet réel, menu « … », Mes tests, MCP, tests).
9. Statistiques : le § 6 ter (ce qu'on mesure, le coût s'il y en a, les tests exclus).
10. La PR donne le tableau de `node outils/mesure-module.mjs <nom>` (fichiers et lignes), pour voir la courbe baisser de module en module.
11. Avant la PR : `npm run test:module <préfixe>`, `npm run test:rapide` (`test:smoke` : joué par GitHub) ; jamais la suite complète en session.
