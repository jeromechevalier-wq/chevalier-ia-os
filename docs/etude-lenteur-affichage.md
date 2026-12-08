# Étude : pourquoi les écrans s'affichent lentement (07/12/2026)

> **État au 07/12/2026 : la solution 1 est codée** (PR en brouillon, voir « Ce qui a été fait » en fin de page). Les solutions 2 et 3 ne sont pas décidées.

Étude seulement : aucun code de l'appli n'a été changé. Elle s'appuie sur la mesure de Jérôme en production (une seule mesure, un seul poste) et sur des mesures faites ici, en local. Chaque chiffre dit s'il est **mesuré** ou **supposé**.

## En bref

- L'appli charge environ **197 fichiers JavaScript** (2,5 Mo avant compression) avant d'afficher le premier écran. Cela colle avec les 196 à 200 vus en production.
- Ces fichiers arrivent **en plusieurs vagues** : le navigateur lit un fichier, y découvre d'autres fichiers à demander, et recommence. Le noyau (93 fichiers) est déjà préchargé depuis le 04/12 ; **les 104 fichiers des modules ne le sont pas**, et ils arrivent en 5 vagues l'une après l'autre.
- Les fichiers sont servis avec `no-cache` : à chaque rechargement, le navigateur **redemande les 197 fichiers** au serveur pour savoir s'ils ont changé. C'est la grande part des ~3 s de fichiers du rechargement.
- Les lectures de données partent **après** tout cela : la base n'est pas lente, elle attend.
- Ce que je ne sais pas : pourquoi il y a 8 s avant les lectures. Mon modèle n'en explique qu'une partie (voir plus bas). Il faut une mesure fine dans le vrai navigateur avant de promettre un chiffre.

## 1. Pourquoi c'est lent

### a) La chaîne de chargement (calculée dans le code : sûr)

| Étape | Fichiers | Vagues l'une après l'autre | Préchargé ? |
|---|---|---|---|
| Noyau (`js/main.js` et ses imports) | 93 (1,2 Mo) | 6 niveaux d'imports | Oui, depuis le 04/12 (`index.html`, `npm run precharger`) |
| Modules (les 18 `index.js` et leurs imports) | 104 (1,3 Mo) | **5** | **Non** |
| Total avant l'accueil | **197** | | |
| Écran de liste à la première ouverture (`ecrans.js` du module, étape 4B) | 27 (Affaires), 49 (Devis), 77 (Factures d'achats) | 4 à 6 | **Non** |

Le noyau est préchargé en un coup, mais **seulement le noyau**. Les modules sont chargés par `import()` après la connexion (`js/os/montage.js`) : le préchargement ne les voit pas. Chaque écran de liste ouvert pour la première fois refait la même cascade avec son `ecrans.js`.

### b) Ce qui se passe avant le premier chargement de données (lu dans le code)

1. Le navigateur charge le noyau. Le SDK Firebase (3 fichiers sur `gstatic.com`, 0,95 Mo avant compression) n'est **pas** dans le préchargement : il n'est découvert qu'en lisant `js/os/firebase.js`, et c'est un autre site (nouvelle connexion).
2. `firebase-init.js` attend (`await`) la lecture de `/__/firebase/init.json` avant que le reste puisse démarrer. Cette lecture n'est lancée qu'à ce moment-là.
3. Lecture de `reglages_maison/public` (`preparerCrm`), puis connexion Google, puis lecture des réglages de l'espace.
4. **Seulement ensuite** : chargement des 104 fichiers des modules en 5 vagues (`monterModules`), puis `demarrer()` de chaque module, qui lance enfin les lectures de données.

Tout est donc en file : les lectures (moins de 1 s chacune, mesuré par Jérôme) ne peuvent pas partir avant la fin des fichiers.

### c) La politique de cache (lue dans `firebase.json`)

- `js`, `css`, `html`, `json` : `Cache-Control: no-cache`. Le navigateur garde une copie mais **doit demander au serveur à chaque fois** (réponse « 304 inchangé » : peu de données, mais un aller-retour par fichier).
- Images et polices : cache d'un an. Aucun service worker (décision du cahier des charges).
- Conséquence : un rechargement coûte 197 allers-retours même quand rien n'a changé. Mesuré par Jérôme : ~3 s de fichiers sur ~3,7 s.

### d) Mesuré ici, en local

Banc d'essai : Chromium, les vrais fichiers du dépôt, le SDK Firebase servi depuis une copie, un délai fixe ajouté à chaque requête pour imiter la distance au serveur (sans limite de débit, sans connexion Google). Le noyau puis les 18 modules sont chargés. Trois essais par ligne, écarts de moins de 10 %.

| Délai par requête | Situation | Noyau | Modules | Total |
|---|---|---|---|---|
| 80 ms | **actuelle** | 0,35 s | 0,49 s | **0,84 s** |
| 80 ms | + SDK et `init.json` préchargés | 0,20 s | 0,50 s | 0,72 s |
| 80 ms | + SDK + fichiers des modules préchargés | 0,26 s | 0,02 s | **0,29 s** |
| 250 ms | **actuelle** | 0,86 s | 1,35 s | **2,2 s** |
| 250 ms | + SDK et `init.json` préchargés | 0,37 s | 1,34 s | 1,7 s |
| 250 ms | + SDK + fichiers des modules préchargés | 0,43 s | 0,02 s | **0,44 s** |

À lire avec prudence :

- Ce qui est solide : la cascade coûte une vague de plus par niveau, et précharger la supprime. Le gain est proportionnel à la distance au serveur.
- Ce qui n'est **pas** expliqué : en production, 8 s avant les lectures. Le banc ne donne que 1 à 2 s de cascade. Le reste est **supposé** et non mesuré : débit réel du poste, temps de calcul de 2,5 Mo de JavaScript, connexion TLS vers un second site, connexion Google, deux lectures préalables qui s'enchaînent. Ne pas promettre « 11 s → 2 s ».
- Non mesurable ici : le rechargement avec cache (pas de Firebase Hosting en local). Avec des fichiers qui ne se redemandent jamais, ces 197 allers-retours disparaissent par construction (**supposé** pour le temps gagné).

## 2. Trois solutions, de la plus petite à la plus grosse

### Solution 1 : précharger tout ce qui va être utilisé (petite)

- **Quoi** : (a) précharger le SDK Firebase et `init.json` dans `index.html` (`preconnect` + `modulepreload`) ; (b) au moment où la liste des modules actifs est connue (`monterModules`), ajouter les `modulepreload` des fichiers de **ces modules seulement**, depuis une liste générée par `scripts/prechargement.js` (même principe que le noyau, même contrôle `--verifier`) ; (c) quand l'accueil est affiché et que le navigateur est au repos, précharger les `ecrans.js` des modules allumés.
- **Pourquoi par le code et pas dans `index.html`** : un client n'a que quelques modules, Jérôme les a tous. Une seule liste figée dans la page ferait télécharger aux clients des fichiers inutiles. Le même code sert aux deux.
- **Gain attendu** : supprime 4 des 5 vagues des modules (banc : 0,5 s → 0,02 s à 80 ms ; 1,35 s → 0,02 s à 250 ms) et la cascade du premier écran de liste. Ne change pas le rechargement (toujours 197 vérifications).
- **Risques** : aucun sur les anciennes versions (même politique de cache qu'aujourd'hui). Un préchargement de trop gaspille un peu de débit : la liste vient du code, un test la vérifie. Rien de plus à publier chez les clients que d'habitude.
- **Effort** : environ 1 jour. **Fichiers** : `scripts/prechargement.js`, `index.html`, `js/os/montage.js`, `js/os/espace-modules.js` (même appel chez les clients), `js/os/ecrans-differes.js`, un nouveau fichier de liste généré, tests (`tests/prechargement.test.js`, `tests/e2e/chargement-accueil.spec.js`).

### Solution 2 : des fichiers qui ne se redemandent jamais (moyenne)

- **Quoi** : à la publication, chaque fichier reçoit un nom lié à son contenu (`/h/ab12cd34-ui.js`) et est servi avec « garde un an » (`immutable`). `index.html`, qui reste en `no-cache`, contient une table (import map, du JavaScript standard) qui dit « `js/os/ui.js` = `/h/ab12cd34-ui.js` ». Le code source ne change pas.
- **Gain attendu** : plus aucune requête pour un fichier inchangé : le rechargement et les visites suivantes ne téléchargent que ce qui a changé. C'est la seule solution qui traite le rechargement. Ne change pas la première ouverture : à combiner avec la solution 1.
- **Risques** : (1) **ancienne version gardée** : impossible pour `index.html` (toujours revérifié) ; mais un onglet resté ouvert pendant une publication peut demander à la volée un fichier de l'ancienne version qui n'existe plus : il verrait « Impossible de charger cette partie » + « Réessayer » (l'appli le gère déjà et propose le rechargement ; le bandeau « Nouvelle version » existe). (2) **Publication chez les clients** : le paquet des clients (`scripts/hebergement.js`) est déjà construit ; celui de Jérôme est aujourd'hui publié tel quel depuis la racine, il faudrait aussi le construire. (3) Les tests qui servent le dépôt tel quel ne changent pas si le nommage se fait seulement à la publication.
- **Point de décision pour Jérôme** : cela ajoute **une petite étape de construction** (copier les fichiers sous leur nouveau nom + écrire la table). La décision du 25/11/2026 dit « plus d'étape de construction » (visée : TypeScript, React). Je ne l'ai pas tranché : à lui de dire si cette étape-là est acceptable (elle reste du JavaScript simple, sans framework, et un workflow GitHub peut la faire sans le Mac).
- **Effort** : 2 à 4 jours. **Fichiers** : `scripts/hebergement.js`, un script de nommage, `.github/workflows/firebase-hosting.yml` et le déploiement des clients, `firebase.json` et `firebase.plateforme.json` (en-têtes), `index.html`, tests de publication.

### Solution 3 : regrouper en quelques gros fichiers (grosse)

- **Quoi** : un outil (par exemple esbuild) assemble le code en peu de fichiers : un noyau et un fichier par module et par écran, nommés par contenu, cache d'un an.
- **Gain attendu** : très peu de requêtes (une dizaine au lieu de 197), compression meilleure. **Mais** avec HTTP/2, la solution 1 donne déjà la plupart du gain sur la première ouverture, et la solution 2 donne celui du rechargement : le plus de la solution 3 est faible par rapport à ce qu'elle coûte.
- **Risques** : c'est une vraie étape de construction avec un outil externe (contraire à l'esprit de la décision du 25/11) ; les erreurs affichées dans le navigateur ne pointent plus vers les vrais fichiers ; le noyau et les tests (qui lisent les fichiers sources) sont à revoir ; chez les clients, un fichier par combinaison de modules ou un fichier par module sans partage.
- **Effort** : 1 à 2 semaines. **Fichiers** : tout le chemin de publication, `index.html`, les tests de chargement et de publication.

## 3. Recommandation

1. **Faire la solution 1 maintenant**, en commençant par ajouter dans la même PR des repères de temps (`performance.mark` : noyau chargé, connexion faite, modules chargés, première lecture, écran affiché) et un affichage dans la console. Raison : le banc local ne dit pas pourquoi il y a 8 s en vrai. Avec les repères, la mesure suivante de Jérôme séparera enfin les fichiers, la connexion et les lectures, sans chiffre inventé.
2. **Décider ensuite de la solution 2**, selon cette mesure et l'accord de Jérôme sur la petite étape de construction. C'est elle qui rend les rechargements rapides.
3. **Laisser de côté la solution 3** : gain faible une fois 1 et 2 faites, coût et risque les plus gros.

Même code chez Jérôme et chez les clients dans tous les cas : la solution 1 passe par `js/` (y compris `espace-modules.js`), la solution 2 par le script de paquet que les deux utilisent.

## 4. Ce qui a été fait : solution 1 (07/12/2026, accord de Jérôme sur la solution 1 seulement)

- **(a)** `index.html` précharge les trois fichiers du SDK Firebase (même version que `js/os/firebase.js`, vérifié par `tests/prechargement.test.js`) avec un `preconnect` vers `gstatic.com`. `/__/firebase/init.json` est préchargé par un petit script de la page, **seulement** là où il sera lu (pas chez un client `#/espace/…`, pas avec les émulateurs). Sa lecture est maintenant une demande ordinaire au premier essai (au lieu de `no-store`) pour pouvoir utiliser le préchargement ; les reprises restent en `no-store`.
- **(b)** `scripts/prechargement.js` génère aussi `js/os/prechargement-liste.js` : par module, les fichiers de son `index.js` et de son `ecrans.js`, sans le noyau. `js/os/montage.js` pose les `modulepreload` des **seuls modules allumés** juste avant leurs `import()`. Contrôle : `node scripts/prechargement.js --verifier` (ou `cd tests && npm run precharger` pour régénérer) et `tests/prechargement.test.js`.
- **(c)** Quand l'accueil est affiché et que le navigateur est au repos, les `ecrans.js` des modules allumés sont préchargés (`js/os/reperes.js` → `js/os/prechargement-modules.js`). Même code chez Jérôme (`js/main.js`) et chez les clients (`js/os/espace-modules.js`).
- **Repères** (`js/os/reperes.js`) : `performance.mark` `chevalier:noyau`, `connexion`, `modules`, `lecture` (première réponse de données), `ecran` (premier écran de module affiché). Un seul résumé en une ligne dans la console, par exemple `chargement : noyau 812 ms · connexion 1450 ms (+638) · …`, seulement des noms d'étapes et des millisecondes. Pour lire la mesure de production : ouvrir la console du navigateur, filtrer sur « chargement ».
- **Mesuré ?** Pas de chiffre de gain en production : le banc de la section 1d reste la seule mesure (cascade des modules supprimée), et les repères servent à mesurer le vrai poste. Les tests vérifient les demandes de fichiers (pas de doublon, rien d'un module éteint), pas la vitesse.
