# Activer et désactiver un module chez un client

Un **module** est un bloc d'écrans (par exemple « Automatisations » ou « Affaires et projets »). Chaque client voit seulement les modules que tu as activés pour lui. Il y a **deux façons** de les gérer : à la main dans la console Firebase, ou avec une commande dans le Terminal. Les deux donnent le même résultat.

## Les modules existants

| Nom à écrire | Ce que le client voit | À savoir |
|---|---|---|
| `affaires` | « Affaires et projets », sans les projets : accueil, personnes, organisations, affaires, journal des modifications | **à écrire pour tout nouveau client** |
| `projets` | les projets (et leurs archives, depuis le bouton « Archives » de l'écran Projets) | ne marche **que si `affaires` est aussi actif** : écris `affaires: true` **et** `projets: true` |
| `crm` | **ancien raccourci (avant 2.12)** : `crm: true` allume `affaires` **et** `projets`. Il est toujours **lu** (une fiche qui le contient ne change pas, par exemple chez le premier client), mais il n'est plus proposé : pour une nouvelle fiche, écris `affaires: true` + `projets: true` | ne plus l'écrire |
| `devis` | « Devis » : liste, catalogue, vocabulaire, réglages | **marche seul depuis le 05/11/2026** (plus besoin d'`affaires`) : les fiches clients viennent du socle commun ; sa sauvegarde (Réglages > Devis > Sauvegarde) contient aussi ces fiches (personnes, organisations, historique) ; avec `affaires`, un devis doit avoir une affaire pour être finalisé ; sans, non |
| `devisbase` | « Devis 0.2.0 » (28/11/2026) : le catalogue de vente lu dans la base Cloud SQL d'une maison (écran Catalogue en lecture, sauvegarde en deux fichiers ; depuis la PR 3b-1, section « Familles d’articles » dans Réglages > Devis 0.2.0 avec les familles de départ, et prix de vente calculé par le serveur ; depuis la PR 3b-2, bouton « + Article » et fiche article en fenêtre pour créer, modifier, désactiver et réactiver un article ; depuis la PR 5-2, bloc « Prix d’achat réels » de la fiche pour lier un article à des articles internes des Achats, voir son prix d’achat réel et l’alerte de hausse, et sauvegarde des liens en troisième fichier) | **maison seulement** : il s'allume en ajoutant `devisbase` à la liste `modules` de la fiche `reglages_maison/ecran` de la maison (jamais sans ce champ, donc jamais chez Jérôme tant qu'il n'a pas sa base) ; **jamais avec `devis`** (si les deux sont listés, `devis` reste et `devisbase` est refusé) ; **absent de la plateforme des clients** (pas de Cloud SQL : `modules.devisbase` est refusé) |
| `tresorerie` | « Trésorerie » (12/12/2026, PR 3) : le tableau des factures à payer et à recevoir, un onglet par mois, en **lecture seule** | **réservé à une maison qui le liste** et à des comptes nommés : le champ `comptes_tresorerie` de `reglages_maison/maison` ET de `reglages_maison/ecran` (même liste), plus `tresorerie_acces` dans la base, à poser ensemble ; sans le droit, ni menu ni route. Exception assumée à la règle du 18/10/2026 (même code partout) : le droit est contrôlé côté serveur et dans la base, le code reste le même chez tous. Pas d'export de données dans cette version (prévu en PR 7) |
| `previsionnel` | « Prévisionnel » (12/12/2026, PR 6) : le tableau Excel du prévisionnel d'une entreprise (un poste par ligne, un mois par colonne), affiché avec **ses couleurs**, en **lecture seule** (le crayon, les documents et la validation viennent en PR 7 à 9) | **réservé à une maison qui le liste** et à des comptes nommés : le champ `comptes_previsionnel` de `reglages_maison/ecran` (affichage) ET la liste `comptes_previsionnel` lue par le serveur (même liste, à poser ensemble) ; sans le droit, ni menu ni route. Sa propre entrée de menu « Prévisionnel ». Exception assumée à la règle du 18/10/2026 : le droit est contrôlé côté serveur à chaque appel, le code reste le même chez tous. Aucun outil MCP (les chiffres contiennent des salaires). Pas d'export de données dans cette version |
| `rentabilite` | « Rentabilité chantier » (24/12/2026) : la fiche d'un chantier (vendu, achats, main-d'œuvre, marge), ses factures et l'historique du vendu, à l'adresse `rentabilite/chantier/<identifiant>` | **réservé à une maison qui le liste** (`surReglage`), éteint partout. **Hors menu** : pas encore de liste des chantiers. **Jamais en premier dans `modules`** : le premier module est l'accueil de la maison, et cet écran ne montre rien sans identifiant de chantier. Demande la migration 187 et les données des Achats ; absent chez les clients de la plateforme |
| `veille` | « Veille » : contenus et sources suivies | |
| `pilotage` | « Pilotage » (23/11/2026) : un écran de graphiques alimentés par une base de données, réglé par Claude (`docs/pilotage.md`) | **pas encore utilisable chez un client** : les fonctions du serveur (`pilotageLire`) n'existent pas sur la plateforme clients ; l'interrupteur apparaît mais l'écran répond « Le Pilotage n'est pas encore branché sur cet espace. » ; ne pas l'activer chez un client tant que ce n'est pas branché. Module autonome (aucune dépendance) |
| `console` | **Réservé à Jérôme** (16/11/2026) : n'existe que dans son espace, jamais activable chez un client (`modules.console` est refusé : « Module inconnu ») | fonction `consoleEtat` absente de la plateforme, voir `docs/console.md` |
| `achatsfournisseurs`, `achatschantiers`, `achatsarticles`, `achatsfactures`, `tableauachats` | **Réservés au propriétaire** (24/11/2026) : modules Achats (Fournisseurs, Chantiers, Articles, Factures, Tableau de bord 2), jamais activables ni nommables chez un client (refusés : « Module inconnu ») | pas de collection Firestore, sauf `base_parametres/connexion` ; voir `docs/modules-achats.md` |
| `reseauxsociaux` | « Réseaux sociaux » : Aujourd'hui, Posts, Idées, Inspirations, Relations, Import (suivi de ses posts LinkedIn et de ses échanges) | **marche seul** (n'exige aucun autre module ; il lit les fiches Personnes du socle). Les posts viennent de Buffer, lu par une fonction du serveur qui n'existe pas chez les clients : chez un client, l'écran dit « Buffer n'est pas branché sur cet espace. » et le reste (relations, imports) fonctionne. Sa sauvegarde est dans Réglages > Réseaux sociaux > Sauvegarde. Créer un module : `docs/creer-un-module.md` |
| `rdv` | « Rendez-vous » : proposer 1 à 3 créneaux de rendez-vous de chantier par SMS, suivre les réponses (Kanban, Liste, Archives), réglages dans Réglages > Rendez-vous | **marche seul** (n'exige aucun autre module ; les participants sont des fiches Personnes du socle). Tant que l'envoi des SMS n'est pas branché (n8n), « Envoyer les propositions » reste grisé : on peut enregistrer des rendez-vous, rien ne part. |
| `automatisations` | « Automatisations > Historique » (historique des workflows n8n) | l'identifiant du client doit faire 17 caractères au plus ; il faut aussi l'étiquette `client-<identifiant>` sur les workflows dans n8n. **Ancien nom : `journal`** (renommé le 16/10/2026) : une fiche qui dit encore `journal: true` marche toujours, sans rien changer ; pour un nouveau réglage, écris `automatisations`. Ne pas confondre avec l'écran « Journal des modifications » (historique des modifications), qui n'est pas un module à activer. |

Le **socle commun** (fiches Personnes et Organisations et leur journal) tourne chez tout client qui a au moins un module actif ; ce n'est pas un module à activer, il n'a ni interrupteur ni écran, et `contacts: true` dans une fiche est un module inconnu (refusé).

Ce que change un interrupteur : les **menus du client** (au prochain rechargement de sa page). Les **données ne sont jamais effacées** : si tu rallumes un module, tout est retrouvé. Pour `automatisations`, éteint, plus rien n'est copié depuis n8n pour ce client.

## Méthode 1 : à la main, dans la console Firebase (sans Terminal)

1. Ouvre la fiche du client. Remplace `clientdemo` par l'identifiant du client dans ce lien :
   <https://console.firebase.google.com/project/chevalier-ia-app/firestore/databases/-default-/data/~2Fclients~2Fclientdemo>
   (Sinon : console Firebase > projet **chevalier-ia-app** > **Firestore Database** > onglet **Données** > collection `clients` > clique sur l'identifiant du client.)
2. Dans la colonne de droite, repère le champ **`modules`** (type *map*). Il contient une ligne par module, par exemple `affaires: true`.
3. **Pour activer** un module qui n'est pas dans la liste :
   - survole la ligne `modules`, clique sur le **+** (« Ajouter un champ » dans le champ) ;
   - **Nom du champ** : le nom du module (`affaires`, `projets`, `automatisations`, `veille`, `reseauxsociaux`, `rdv`, `mcp`) ; pour « Affaires et projets », ajoute deux lignes : `affaires: true` et `projets: true` (l'ancien champ `crm: true` marche toujours, mais ne l'écris plus) ;
   - **Type** : *boolean* ; **Valeur** : `true` ;
   - clique sur **Ajouter**.
4. **Pour désactiver** : clique sur la valeur `true` du module, mets **`false`**, puis valide par **Mettre à jour**.
5. **Pour réactiver** un module qui est à `false` : même chose, mets `true`.

Contrôles :
- Le module ajouté doit être **dans** `modules`, au même niveau que les autres, pas dans un champ à part.
- Écris le nom du module exactement comme dans le tableau (minuscules, sans accent).
- Si tu actives `projets`, assure-toi que `affaires` est à `true`.

Pour voir le résultat : ouvre `https://chevalier-ia-app.web.app/espace/<identifiant>` et recharge la page (sur téléphone, ferme et rouvre l'application).

## Méthode 2 : une commande dans le Terminal

À faire une seule fois sur le Mac : avoir fait `gcloud auth application-default login` (identifiants d'administrateur).

Dans le Terminal, dans le dossier du projet :

```bash
cd "/Users/jeromechevalier/Code-Chevalier-IA/chevalier-ia-os"
```

Activer :

```bash
node scripts/nouveau-client.js activer-module <identifiant> automatisations --ecrire
```

Désactiver :

```bash
node scripts/nouveau-client.js desactiver-module <identifiant> automatisations --ecrire
```

Sans `--ecrire`, la commande **simule** : elle affiche ce qu'elle ferait, sans rien changer. L'outil refuse aussi les combinaisons invalides (par exemple `projets` sans `affaires`).

Voir l'état d'un client :

```bash
node scripts/nouveau-client.js afficher <identifiant>
```

## Si quelque chose ne marche pas

| Ce que tu vois | Cause probable |
|---|---|
| Le module n'apparaît pas chez le client | page non rechargée, nom mal écrit, valeur à `false`, ou le module est ajouté hors du champ `modules` |
| `Could not load the default credentials` dans le Terminal | l'étape `gcloud auth application-default login` n'est pas faite |
| `gcloud: command not found` | ouvre un nouveau Terminal (l'installation est dans `~/.local/google-cloud-sdk`) |
| L'historique des automatisations est vide | pas d'étiquette `client-<identifiant>` sur un workflow n8n, ou pas encore de clic sur « Rafraîchir l'historique » |

Voir aussi : `docs/nouveau-client.md` (créer un client, membres) et `docs/automatisations-n8n.md` (le module Automatisations).

## Le module « mcp » (accès d'un assistant : Claude, ChatGPT)
`activer-module <client> mcp --ecrire` allume le lien `https://chevalier-ia-app.web.app/mcp/<client>` et la page « Connecter ton IA » ; `desactiver-module <client> mcp --ecrire` les éteint (le lien ne répond plus à l'appel suivant). Il ne dépend d'aucun autre module, mais n'a d'outils à proposer que ceux des modules actifs (`affaires`, `projets`, `devis`, `automatisations` ; un espace Devis seul reçoit aussi les 9 outils du socle (dont `marquer_test` / `demarquer_test` depuis le 06/11/2026)). Tout est expliqué dans `docs/mcp-clients.md`.

## Cacher un module à tous sauf Jérôme (maison d'un client, 16/12/2026)
**Attention : ce réglage n'est PAS sur la plateforme des clients.** Il vit dans la fiche `reglages_maison/ecran` d'une **maison**. Consigne de Jérôme : « cacher le module Achats chez un client, mais continuer à l'afficher pour moi quand je suis connecté », pour n'importe quel module et n'importe quelle maison.

- Le champ facultatif `modules_jerome_seul` est une liste d'identifiants de modules (ceux du tableau plus haut). Un module listé, et tout module allumé qui en dépend (exemple : `projets` dépend d'`affaires`), disparaît pour **tout compte qui n'est pas titulaire** (titulaire = un compte de `comptes_jerome_seul` de CETTE maison). Le titulaire le voit comme avant.
- **Il n'agit que si la fiche a le champ `modules`** (la liste des modules allumés). Sans `modules` (le CRM de Jérôme, par exemple), il est ignoré. Absent ou liste vide : rien ne change. « console » et un nom inconnu sont ignorés.
- **Ce qui change aujourd'hui** (PR A) : l'**assistant** (ChatGPT, Claude) et les **chiffres du menu** (compteurs). L'assistant ne propose plus les outils des modules réservés, sauf à une connexion Google (OAuth) du titulaire ; un jeton fixe (lecture, écriture, complet, claude-code, bots, n8n) n'est jamais titulaire. **Si un seul des cinq modules Achats est réservé, l'assistant perd TOUS ses outils Achats** (ils forment un seul bloc).
- **L'écran** (PR B, 16/12/2026) : pour un compte non titulaire, le module réservé n'est ni monté ni démarré (aucune lecture de ses tables) : pas d'entrée ni de bloc au menu, pas de compteur, jamais l'accueil (tous réservés : arrivée sur « Réglages »), pas de section dans les Réglages ni de ligne dans « Modules actifs », rien dans la recherche ni dans le « + », pas de maison au village. Son adresse tapée à la main montre « Page introuvable » et « Retour à l'accueil » (le même bloc que la Trésorerie sans droit). Les liens d'un autre module vers lui disparaissent, le texte reste : Courrier (« Rangé dans Factures… » sans « Voir la facture → ») et Trésorerie (l'aide « se corrigent là-bas » sans « Corriger dans les Achats » ; les cases grisées restent grisées). Les étiquettes du Courrier (Facture, BL) restent actives : elles lisent `modules`. Un module seulement **éteint** garde ses liens (ils mènent à « Page introuvable », comme avant). Le titulaire voit tout comme avant. **Un compte déjà connecté garde les modules jusqu'au rechargement de sa page.**
- **Ce qui ne change pas** : la lecture du courrier, le tri, la porte, le pont Trésorerie, l'e-mail du lundi, la sauvegarde de nuit et n8n continuent de travailler comme avant : ils ne lisent que `modules`. Les données ne sont jamais effacées : retirer le réglage rend tout visible.
- **Délai** : le serveur garde la fiche 60 secondes ; un changement agit en une minute au plus. **Tant que la fiche est illisible** (panne passagère), le serveur continue de servir la **dernière valeur connue** : un changement fait pendant ce temps n'agit qu'une fois la fiche relue.
- **Champ mal formé** (pas une liste, nom inconnu, « console ») : rien n'est réservé pour la partie fautive, et le serveur écrit une ligne de journal `modules_reserves_mal_formes` avec un nombre (jamais la valeur du champ).

Commande (Mac, compte gcloud de Jérôme ; sans `--oui`, essai à blanc : rien n'est écrit) :

```bash
cd "/Users/jeromechevalier/Code-Chevalier-IA/chevalier-ia-os"
node scripts/modules-jerome-seul.js --projet <projet de la maison> --modules achatsfactures,tableauachats,achatschantiers,achatsfournisseurs,achatsarticles
```

- Ajoute `--oui` pour écrire ; `--retirer` (puis `--oui`) pour retirer le réglage ; `--afficher` pour voir ce qui est réservé.
- Le script **refuse** (rien n'est écrit) : « console » ou nom inconnu ; fiche `ecran` absente, sans champ `modules` ou avec un champ `modules` qui n'est pas une liste ; `comptes_jerome_seul` vide dans `ecran` ou dans `maison` (personne ne verrait plus le module) ; une partie seulement du bloc Achats (1 à 4 des 5) sans `--forcer` ; fiche changée entre la lecture et l'écriture (« relance »).
- Il **prévient** (sans refuser) : les deux listes `comptes_jerome_seul` (écran et maison) diffèrent (il donne des nombres, jamais d'adresse) ; un module allumé dépend d'un module réservé (il sera caché aussi) ; un groupe du menu n'est réservé qu'en partie.
- Il n'écrit **que** ce champ et n'affiche jamais d'adresse e-mail. Après l'écriture, il **relit la fiche** et vérifie que les autres champs sont identiques et que le champ vaut ce qui a été écrit ; il affiche ce qu'il a mesuré, ou une erreur claire en cas de différence. Un nom répété dans `--modules` ne compte qu'une fois.

## Où vivent les données du Devis (maison d'un client, 30/11/2026)
**Attention : ce réglage n'est PAS sur la plateforme des clients.** Il vit dans la fiche `reglages_maison/ecran` d'une **maison** (un projet Google à part, qui fait tourner le même code que le CRM de Jérôme). Il n'existe pas sur la plateforme.

- Le champ facultatif `source_devis` dit où vivent les données du module Devis : `'sql'` = la base Cloud SQL de l'espace (par la porte `devisBase`) ; **toute autre valeur, ou le champ absent = Firebase** (comme aujourd'hui).
- **Fermé par défaut** : le mode SQL ne vaut que si le champ `modules` existe, que `devis` y est actif ET que la valeur est exactement `'sql'` (règle `devisSurSql` de `js/os/maison-modules.js`, la même pour l'écran et le serveur). Le CRM de Jérôme (sans champ `modules`) reste toujours en Firebase.
- **Il ne s'écrit que par l'administrateur**, à la main, avec le SDK d'administration et l'accord écrit de Jérôme : **jamais par un écran, un bouton, un assistant (MCP), la Console, n8n ni un script du dépôt** (décision de Jérôme du 30/11/2026, verrouillée par les tests SD14 à SD16).
- Tant que les devis eux-mêmes ne sont pas dans la base, il ne se pose **que sur un espace sans devis** (seul le catalogue passe en SQL).
- **Une bascule se fait espace fermé aux utilisateurs** : le serveur garde l'ancienne valeur 60 secondes (ou plus longtemps si la fiche est illisible à ce moment-là : il sert alors la dernière valeur connue), et l'écran la garde jusqu'à la reconnexion.
- **L'assistant (ChatGPT, Claude) suit le même réglage** (PR 2, 30/11/2026) : en mode SQL il reçoit les outils du catalogue de la base (`*_vente`) à la place des 8 outils du catalogue Firebase ; les outils des devis restent, mais **une ligne de devis se copie d'un article du catalogue Firebase : en mode SQL, l'assistant ne peut donc pas ajouter de ligne à un devis tant que les devis ne sont pas dans la base** ; un robot à jeton fixe n'a aucun outil du catalogue en mode SQL. Le serveur lit les modules et la source dans une seule lecture de la fiche.
- **L'écran suit le même réglage** (PR 3, 30/11/2026) : en mode SQL, le Catalogue, la fenêtre Composition et Réglages > Familles d'articles lisent et écrivent la base par la porte `devisBase` ; les devis, le vocabulaire, les réglages et la sauvegarde restent dans Firebase. Le réglage est lu à la connexion : après un changement, il faut se reconnecter. Limites connues en mode SQL (elles ne touchent que l'espace pilote, après son passage) :
  1. Prix de vente forcé d'un ouvrage : lu et affiché, ni modifiable ni posable à la création d'un ouvrage (message ; PR 5). Un ouvrage qui a un prix forcé ne peut pas non plus changer de type (le prix devrait s'effacer : message).
  2. Ordre des composants : pas modifiable, les nouveaux s'ajoutent à la fin (message, critère 11 ; PR 6).
  3. Un ouvrage ne redevient pas un article simple (PR 7).
  4. Chargement : un appel par ouvrage, refait après chaque écriture et à chaque signal ; lent sur un gros catalogue (PR 8).
  5. Écritures en plusieurs appels (ouvrage puis composants, « Changer le prix partout ? ») : une panne au milieu laisse une partie écrite, le message le dit (PR 6 et 9). Un ouvrage créé dont un composant est refusé reste créé : la fenêtre « Ajouter un article » se ferme (elle ne le recrée jamais) et le message dit de compléter sa composition depuis la liste.
  6. ~~Les sauvegardes exportaient le catalogue de Firebase~~ **Réglé (30/11/2026)** : « Sauvegarde » (Réglages > Devis), « Exporter mes données » (menu du compte) et l'export « Espace complet » lisent le catalogue et ses familles dans la base (même fichier JSON, mêmes noms de collections ; désactivés et composition des ouvrages compris). Base illisible : aucun fichier, « Export impossible » et la raison. Plus de 5 000 articles : le fichier part, avec un message rouge « incomplet ». Ce qui reste : les liens vers les articles internes ne sont pas dans le fichier JSON (ils sont dans le CSV de Devis 0.2.0), le compteur d'utilisation vient encore de Firebase (limite 8), aucun réimport d'un fichier vers la base, et la copie Google automatique de Firestore ne contient pas la base (Cloud SQL a ses propres sauvegardes).
  7. « Autre… » du menu Unité : une unité hors de la liste de la base est refusée par le serveur avec son message (PR 18).
  8. Colonne et tri « Utilisation » : « — » ; écran Vocabulaire, « Essayer une phrase » classe les articles sans le compteur d'utilisation (à score égal, l'ordre n'est plus celui des articles les plus utilisés) (PR 17).
  9. **Journal : résolu en partie (limite 9, 30/11/2026).** En mode SQL, l'écran Journal montre aussi le journal du catalogue de la base (fiches d'articles, familles, composition des ouvrages, liens vers les articles internes), mêlé aux opérations de Firebase dans l'ordre des dates, avec le tableau « Champ / Avant / Après » aux noms de champs de 0.1 ; canaux Appli, MCP et Migration ; si la base ne répond pas, les opérations de Firebase restent affichées avec l'avis « Le journal du catalogue n'a pas pu être lu ». Une **fiche d'article** se remet dans son état d'avant avec l'assistant (outil `restaurer_article_vente`, profil complet seulement : aperçu d'abord, refus `conflit` si l'article a changé depuis, `forcer` avec l'accord de la personne ; même pouvoir que `modifier_article`). **Reste** : restaurer une famille, la composition d'un ouvrage ou un lien (visibles, pas restaurables) ; défaire une création (on désactive l'article) ; le prix de vente forcé (porte manquante, limite 1) ; aucun bouton « Restaurer » dans l'écran (comme en Firebase) ; l'outil `lire_audit` ne lit pas le journal de la base (l'outil `lire_journal_vente` le fait, profil complet). Absent chez les clients (pas de Cloud SQL), déjà dans `.github/A-FAIRE.md`.
  10. Au-delà de 5 000 articles la liste est incomplète sans que l'écran le dise (un avertissement dans la console seulement).
  11. Les devis, le vocabulaire et les réglages restent dans Firebase : un devis créé dans un espace en mode SQL copie des articles de la base dans un devis Firebase (état mixte, voulu tant que la PR 17 n'est pas faite) ; les mots appris pointent vers des identifiants de la base.
  12. Les messages précis de l'écran archivé (« Revérifier » mon accès, « Réessayer ») deviennent une ligne d'avis sans bouton : il faut recharger la page.
