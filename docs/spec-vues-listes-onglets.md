# Spec : vues listes et onglets de travail

> **Validée par Jérôme le 02/12/2026** : les 16 décisions (D1 à D16) et les 12 questions de détail (Q1 à Q12, réponses « OK » au choix recommandé ; Q13 retirée : cas rare, le survol suffit).

> **État au 03/12/2026** :
> - **P1 (identifiant d'espace partout) : faite.** PR 904 fusionnée le 02/12/2026, migration 050 installée dans l'espace pilote le 02/12/2026 (chapitre 7.4).
> - **Dessins des étapes P2, P5, P6 et P9 : prêts, à valider par Jérôme** (avec leurs 15 questions). Ils ne sont pas dans le dépôt.
> - **P2 à P10 : rien n'est codé.**
>
> **Ajout du 05/12/2026 (PR « P8 suite »)** : la partie écran de P8 (bouton « Colonnes », « + Enregistrer comme nouvelle vue… », groupe « Mes vues ») et les règles P10 (`docs/consignes-ui.md`, « Listes à vues ») sont codées sur les trois pages à vues (Factures, Négociations, Prix et hausses), toujours derrière leurs interrupteurs. Choix pris pendant le codage, à valider par Jérôme :
> 1. La fenêtre « Colonnes » permet aussi de changer l'**ordre** des colonnes (deux flèches) ; la colonne « Action » des Négociations n'est pas au choix (toujours en dernier).
> 2. Chaque vue fournie a ses propres colonnes (depuis le 07/12/2026, remplace le partage de D8) ; une vue de « Mes vues » garde les siennes (champ V7).
> 3. Une vue enregistrée = sa vue fournie de départ + les filtres ajoutés + le tri + les colonnes. À l'ouverture, ses filtres sont posés comme des **filtres ajoutés** (la phrase les écrit après « + ton filtre », le « ✕ » les retire) : écart au chapitre 5.2, choisi pour que la phrase dise toujours exactement ce qui est affiché, de la même façon sur les trois listes.
> 4. Une vue enregistrée n'a pas d'adresse : l'adresse reste celle de sa vue fournie de départ ; au retour sur l'onglet, les filtres et le tri sont repris, le titre redevient celui de la vue fournie.

Écrite le 02/12/2026 après le « go » de Jérôme. **Hors P1, document seulement : rien n'est codé.**
Code lu sur `origin/main` (commit `9803be45` du 02/12/2026). Les numéros de ce document (D, F, N, H, V, P, M, Q) ne changent plus.
Tous les chiffres de taille sont des **estimations non mesurées**.

---

## 1. But et principes

1. Le menu ne contient que des **raccourcis**. Un raccourci ouvre une **liste** avec la bonne **vue** déjà posée.
2. En tête de chaque liste, un seul bouton **« Vue ▾ »** donne les vues de cette liste.
3. Une vue est définie **à un seul endroit**. Le menu, le chiffre du menu et la liste lisent cette même définition.
4. Le chiffre du menu = le nombre de lignes de la liste ouverte par ce raccourci. Un test le prouve.
5. On travaille sur plusieurs choses à la fois : une **barre d'onglets de travail**, toujours visible, garde où on en était.
6. On ne perd aucune fonction qui existe (inventaire au chapitre 3). Tout écart est listé.
7. Ce qui appartient au client est dans la **base SQL** (« quand on exporte, le client a tout »). Firebase ne garde que ce que Jérôme règle en administrateur.
8. Une donnée qui manque s'écrit « – ⓘ », la ligne reste. Un cas vide s'écrit « 0 ✓ » avec une phrase.
9. Ordinateur seulement. Pas de prénom. Fournisseurs en lettres A, B, C dans les tableaux.
10. Pilote : Factures (page d'essai « facture-dev »), puis Négociations, puis Hausses. Le CRM se décide après.

### Décisions de Jérôme (réglées, on ne les rouvre pas)

| N° | Décision |
|---|---|
| D1-D2 | Un seul bouton « Vue ▾ » (vues fournies + préférences). Le mot « Vue » partout ; la règle du 29/11 qui disait « filtre » est corrigée. |
| D3 | Le titre de la vue ne change pas. La phrase sous le titre dit « N éléments · trié par … · vue : critères + ton filtre : … ✕ ». La recherche est une couche temporaire : elle change le nombre, pas le titre. Cas vide = « 0 ✓ » + phrase. Règle « – ⓘ ». |
| D4 | Bouton « Archives » seulement sur les écrans Kanban (Affaires, Projets, Devis s'il garde son Kanban). Ailleurs : une vue « Archivées ». |
| D5 | Kanban seulement là où les fiches avancent par étapes. Celui des Factures est retiré quand facture-dev remplace Factures, après essai de Jérôme. L'ancienne page reste pendant l'essai. |
| D6 | Le menu « Négociations » ouvre la vue « À traiter » : chiffre du menu = nombre de lignes. |
| D7 | Hausses : on garde l'écran, on ajoute le bouton Vue. Les pastilles « À décider » et « À négocier » deviennent des vues. |
| D8 | Remplacée le 07/12/2026 : chaque vue fournie a ses propres colonnes (une vue = filtres + tri + colonnes). Avant : mêmes colonnes pour toutes les vues d'une liste. En plus : un bouton « Colonnes » (cocher / décocher, gardé par personne). |
| D9 | Chiffre au menu seulement pour les vues « à traiter ». |
| D10 | Extension au CRM : décidée après le pilote. |
| D11-D12-D16 | Onglets de travail tout de suite. Barre toujours visible, même avec un seul onglet. État gardé (vue, filtres, tri, ligne ouverte), données relues au retour. V1 : onglets perdus au rechargement, sans sous-onglets. V2 : sous-onglets et mémoire. |
| D13 | Type de liste = ce que contient chaque ligne. Cliquer une ligne de Factures ouvre l'onglet du **fournisseur**, la facture s'ouvre dedans. Un parent par défaut par type de liste. Négociations et Articles : fournisseur par défaut (à confirmer sur le dessin). |
| D14 | Préférences personnelles (colonnes, vues nommées) : table SQL commune par personne, dans le socle, par la porte (modèle `favoris_os`). Vues préparées pour UN client : table SQL par espace, écrite par Jérôme seul. Confort de l'appareil (tri, dernière vue) : reste dans le navigateur. Table dans la Sauvegarde complète. |
| D15 | Toutes les tables ont `espace_id`, sans exception (aussi `registre_tables`, `mode_emploi_objets`, `mode_emploi_champs`). Chantier séparé : sauvegarde avant, vérification après, test qui interdit une table sans `espace_id`, accord de Jérôme avant l'installation dans l'espace pilote. |

---

## 2. Définitions

| Mot | Sens |
|---|---|
| **Type de liste** | Ce que contient chaque ligne : `facture`, `negociation`, `hausse` (groupe d'articles en hausse), plus tard `article`, `fournisseur`, `chantier`… |
| **Vue** | Une façon nommée de regarder un type de liste : des critères, un tri facultatif. |
| **Vue fournie** | Vue livrée avec l'application (dans le code), la même chez tous les clients. Ex. « À contrôler ». |
| **Vue de l'espace** | Vue préparée par Jérôme pour UN client. Rangée dans la base de ce client. |
| **Vue personnelle** | Vue qu'une personne a enregistrée avec un nom, pour elle seule. C'est une préférence. |
| **Préférence** | Un choix d'affichage d'une personne : colonnes cochées, vues personnelles. |
| **Confort de l'appareil** | Tri choisi, dernière vue ouverte. Reste dans le navigateur, n'est pas sauvegardé. |
| **Filtre ajouté** | Critère posé par-dessus la vue, le temps du travail. La vue garde son nom. |
| **Onglet de travail** | Une chose sur laquelle on travaille, gardée dans la barre du haut : une liste, ou une chose parente. |
| **Chose parente** | La fiche à laquelle une ligne se rattache et dont on ouvre l'onglet en cliquant la ligne. Pour une facture : son fournisseur. |

Attention au vocabulaire : le mot « onglet » sert déjà à deux choses dans le code (barre d'onglets d'un module, `js/os/onglets.js` ; les six onglets du Tableau de bord des achats, `js/modules/tableauachats/ecran.js` l.27). Dans le code, les onglets de travail prendront un autre nom (voir Q8).

---

## 3. Inventaire « ne rien perdre »

Lecture : **Présente** = gardée telle quelle. **Différente** = gardée mais changée (décision citée). **Absente** = retirée (décision citée, sinon question).

### 3.1 Liste Factures (`js/modules/achatsfactures/ecran.js`)

| N° | Fonction visible aujourd'hui | Où dans le code | Dans facture-dev | Ce qui change |
|---|---|---|---|---|
| F1 | Titre « Factures » + compteur | l.175, l.196 | Différente | Le titre devient le nom de la vue ; phrase sous le titre (D3). |
| F2 | Bouton « Exporter » (ce qui est affiché) | l.184, l.378-379 | Présente | Exporte la vue affichée, filtres ajoutés et recherche compris. |
| F3 | Bouton jaune « + Facture » (PDF) | l.187 | Présente | – |
| F4 | Bouton « Valider à la suite » | l.186 | Présente (en sommeil) | Déjà débranché le 30/11 (`PILE_FACTURES_ACTIVE`) ; reste en sommeil. |
| F5 | Recherche avec loupe | l.188-189 | Présente | Couche temporaire (D3). |
| F6 | Bouton « Filtres » : un groupe par colonne (Fournisseur, N°, Date, Chantier, Montant TTC, Statut, Décidée le, Contrôles, Tests) | l.79-146 | Présente | Les filtres s'ajoutent par-dessus la vue. |
| F7 | Favoris (étoiles) en tête des listes Fournisseur et Chantier | l.84-116, l.173 | Présente | – |
| F8 | Pastilles des filtres actifs, retirables | l.181 | Différente | Remplacées par la phrase sous le titre avec « ✕ » (D3). Voir Q1. |
| F9 | Boutons de vue « Kanban, Liste, Archives » | `logique.js` l.344 | Différente | Kanban retiré après essai (D5) ; « Archives » devient la vue « Archivées » (D4). |
| F10 | Kanban à trois colonnes, « Cachées par le filtre Statut. » | l.300-311 | Absente | Décision D5, après essai de Jérôme. L'ancienne page reste pendant l'essai. |
| F11 | Menu « Trier par » (4 critères) + tri par clic sur chaque en-tête (8 colonnes) | `logique.js` l.244-252 ; l.319-324 | Présente | Le tri s'écrit dans la phrase sous le titre. |
| F12 | Entonnoir dans chaque en-tête (ouvre Filtres sur la colonne) | l.324 | Présente | – |
| F13 | 8 colonnes : Fournisseur, N°, Date, Chantier, Montant TTC, Statut, Décidée le/par, Contrôles | l.55-59 | Présente | Bouton « Colonnes » en plus (D8). |
| F14 | Statut « Acceptée malgré alerte » écrit dans la ligne | l.333 | Présente | Devient aussi une vue fournie. |
| F15 | Étiquette « Avoir », étiquette « test », fournisseur d'essai | l.329, l.266-277 | Présente | – |
| F16 | Menu « … » de la ligne : Examiner, Marquer comme test / Ce n'est plus un test, Archiver / Désarchiver | l.250-277 | Présente | – |
| F17 | Archiver avec « Annuler » pendant 8 secondes | l.441 ; `logique.js` l.354 | Présente | – |
| F18 | Clic sur la ligne = ouvre « Examiner » | l.3 | Différente | Ouvre l'onglet du fournisseur, la facture dedans (D13). |
| F19 | Totaux avec et sans factures de test | l.36, l.311 | À vérifier | Aujourd'hui dans les têtes de colonnes du Kanban. Voir Q2. |
| F20 | Messages : liste incomplète, liste peut-être ancienne, contrôles non lus | `logique.js` l.385-387 ; l.353-356 | Présente | – |
| F21 | États : accès à régler, chargement, erreur avec « Réessayer », liste vide | l.361-364 | Présente | Le cas vide suit la règle « 0 ✓ » (chapitre 5.5). |
| F22 | Adresse `achatsfactures/liste/a-examiner` = filtre « À valider » posé | `compteur-menu.js` l.4-12 | Différente | L'adresse désigne une vue. L'ancienne adresse reste servie. |
| F23 | Le chiffre du menu suit la liste lue et les décisions | l.240 ; `compteur-menu.js` l.33-39 | Présente | – |
| F24 | Tri et vue Kanban/Liste gardés dans le navigateur | l.170-171 | Présente | Confort de l'appareil (D14). |

### 3.2 Écran Négociations (`js/modules/tableauachats/negociations.js`)

| N° | Fonction visible aujourd'hui | Où | Demain | Ce qui change |
|---|---|---|---|---|
| N1 | Titre « Négociations » + ⓘ d'explication + compteur | l.124 ; `negociations-logique.js` l.13-14 | Différente | Titre = nom de la vue ; le ⓘ reste. |
| N2 | Bouton « Exporter » | l.109 | Présente | – |
| N3 | Recherche, « Filtres » (un groupe par colonne), entonnoirs | l.57-81, l.117-119, l.254 | Présente | – |
| N4 | Ouverture sur « En cours » (À négocier + Négociée) | `negociations-logique.js` l.166 ; `achatscommun/negociations.js` l.12 | Différente | Le menu ouvre « À traiter » (D6). « En cours » devient une autre vue. |
| N5 | 9 colonnes dont le groupe « En jeu sur un an » | `negociations-logique.js` l.273-278 | Présente | – |
| N6 | 8 critères de tri, tri de départ « En jeu au dernier prix » | l.280-285 | Présente | – |
| N7 | Bouton « Noter le résultat de la négociation », lien « changer » | l.225-226 | Présente | – |
| N8 | « voir tout » (textes de plus de 3 lignes) | l.173-182 | Présente | – |
| N9 | Légende des fournisseurs en lettres A, B, C ; message si les dépenses sont illisibles | l.268-272 ; texte `lettresIllisibles` | Présente | – |
| N10 | Pas de bouton de vue ni d'Archives ; les lignes fermées se voient par les filtres | l.5 | Différente | Vue « Fermées » en plus (les négociations n'ont pas d'archives). |
| N11 | Cas vides : « Aucune négociation pour l'instant. », « Aucune négociation en cours. », recherche vide, erreur | `negociations-logique.js` l.24-33 | Présente | Mis à la forme « 0 ✓ » + phrase. |
| N12 | Chiffre du menu = « À négocier » sans résultat | migration 048 l.317-325 | Présente | Devient le compteur de la vue « À traiter ». |

### 3.3 Écran Hausses (onglet « Prix et hausses », `js/modules/tableauachats/onglet-prix.js`)

| N° | Fonction visible aujourd'hui | Où | Demain | Ce qui change |
|---|---|---|---|---|
| H1 | Onglet du Tableau de bord des achats, lignes = groupes d'articles | `ecran.js` l.27, l.64 | Présente | L'écran est gardé (D7). |
| H2 | Pastilles combinables : « À rapprocher », « Suggestions IA à valider », « Rapprochés », « Poids € », « Hausses seulement » | l.287-305 ; `prix.js` l.120-124 | Présente | Restent des pastilles. |
| H3 | Pastille « À décider N » (allumée par le menu) | l.312-316 | Différente | Devient la vue « À décider » (D7). |
| H4 | Pastille « À négocier N » | l.307-310 | Différente | Devient la vue « À négocier » (D7). |
| H5 | « À décider » et « À négocier » peuvent être allumées ensemble | l.307-316 | À vérifier | Deux vues ne se cumulent pas. Voir Q3. |
| H6 | Détail du groupe choisi, sous le tableau : cartes, courbe, décision | l.92-190, l.264 | Présente | Le groupe ouvert fait partie de l'état gardé. |
| H7 | Boutons « Accepter le nouveau prix », « Prévoir une négociation » ; « Retire les filtres pour décider » | `hausses-logique.js` l.12-20, l.57 | Présente | Une vue fournie ne bloque pas la décision ; un filtre Période ou Chantier ajouté la bloque comme aujourd'hui. |
| H8 | Filtres communs Période et Chantier, recherche, tri, pagination | `ecran.js` l.66 ; l.239 | Présente | – |
| H9 | Adresse `tableauachats/tableau/hausses` ; elle redevient celle du tableau quand « À décider » est éteinte | `ecran.js` l.65, l.109 | Différente | L'adresse désigne la vue ; l'ancienne reste servie. |
| H10 | Pastille « À décider » cachée si la base ne répond pas | l.330 | Différente | La vue reste dans la liste, grisée, avec ⓘ (chapitre 9, M9). |
| H11 | Chiffre du menu = articles à décider comptés par la base | `donnees.js` l.85-88 | À vérifier | Le chiffre compte des articles, l'écran montre des groupes. Voir Q4. |

---

## 4. La forme d'une vue

### 4.1 Les champs

| N° | Champ | Obligatoire | Sens |
|---|---|---|---|
| V1 | Identifiant | oui | Court, en minuscules, stable, jamais réutilisé. Ex. `a-controler`. Il est dans l'adresse. |
| V2 | Nom | oui | Ce que la personne lit. Ex. « À contrôler ». |
| V3 | Type de liste | oui | `facture`, `negociation`, `hausse`… |
| V4 | Critères | oui | Le même objet que celui de la fenêtre « Filtres » de la liste (ex. Factures : `CRITERES_VIDES`, `logique.js` l.112-116). |
| V5 | Tri | non | Critère et sens. Absent = le tri de la personne (confort de l'appareil). |
| V6 | Compteur | oui / non | Oui seulement pour une vue « à traiter » (D9), et seulement si ses critères portent sur des colonnes rangées dans la base. |
| V7 | Colonnes | oui | Chaque vue fournie a ses colonnes (07/12/2026, remplace D8) : celles qu'elle déclare, sinon toutes ; le choix de la personne est gardé par vue. |
| V8 | Origine | automatique | `fournie`, `espace` ou `personnelle`. Jamais saisie : elle vient de l'endroit où la vue est rangée. |

### 4.2 Où vit la définition

- **Vues fournies** : un fichier `vues.js` par module (logique pure, testée par node). Il exporte la liste des vues du type de liste, la vue par défaut, et pour chaque vue à compteur la façon de compter.
- Le **registre du menu** (`js/os/registre.js`, bloc `rubriques` l.519-553) ne cite plus qu'un module et un identifiant de vue. Le libellé, l'adresse et la clé du compteur sont tirés de `vues.js`. Les mots réservés restent hors du registre (verrou R3 de `tests/mcp-module.test.js`).
- La **coque** garde son affichage des chiffres (`js/os/shell.js` l.164-237, `js/os/badges.js`) : rien à refaire.
- La **liste** lit la même définition pour poser ses critères.
- Les **vues de l'espace** et les **vues personnelles** ont la même forme (V1 à V7), rangées en base (chapitre 7).

### 4.3 Le test « chiffre du menu = nombre de lignes »

Pour chaque vue à compteur, un test prouve que la lecture du compteur et les critères de la liste donnent le même nombre sur le même jeu de données. Le modèle existe : le test 49 de la base vérifie que `v_negociations_a_traiter` donne les mêmes lignes que l'état « À négocier » (migration 048 l.317-318). Le compteur peut rester une lecture à part, plus légère que la liste : c'est voulu, pour la vitesse.

Ce que ce test remplace : aujourd'hui « facture à contrôler » est écrit à quatre endroits (`compteur-menu.js` l.9 et l.15 ; `donnees.js` l.175 et l.195).

### 4.4 Les vues fournies du pilote

| Type de liste | Vue | Critères | Chiffre au menu |
|---|---|---|---|
| Factures | À contrôler | Statut = À valider, non archivées | oui |
| Factures | Toutes les factures | non archivées | non |
| Factures | Acceptées malgré alerte | Statut = Acceptée, « malgré alerte » = oui, non archivées | non |
| Factures | Archivées | archivées | non |
| Négociations | À traiter | État = À négocier, sans résultat | oui |
| Négociations | En cours | État = À négocier ou Négociée | non |
| Négociations | Toutes | aucun | non |
| Négociations | Fermées | État = Terminée ou Refusée | non |
| Hausses | À décider | hausses à décider (Poids € A, sans décision à jour) | oui |
| Hausses | À négocier | décision en cours = À négocier | non |
| Hausses | Tous les prix | aucun | non |

---

## 5. Comportement de l'écran liste

### 5.1 Le bouton « Vue ▾ »
- Placé en tête de liste, il porte le nom de la vue (c'est le titre de l'écran).
- Il s'ouvre sur trois groupes, dans cet ordre : vues fournies, vues de l'espace, mes vues. Un groupe vide n'est pas montré.
- En bas : « + Enregistrer comme nouvelle vue… » (arrive avec la table des préférences, PR P8).
- C'est un nouvel élément de la barre commune `js/modules/crm/barre-liste.js` (47 lignes, elle a déjà une case `choixFiltre`, l.33-40). Aucune liste ne le fabrique à la main ; `tests/barre-liste.test.js` le verrouille.

### 5.2 La phrase sous le titre
Forme : « **N** éléments · trié par **critère** ↓ · vue : **critères de la vue** + ton filtre : **critère ajouté** ✕ ».
- Le « ✕ » retire le filtre ajouté. Les critères de la vue ne se retirent pas (on change de vue).
- Sans filtre ajouté, la fin « + ton filtre » n'apparaît pas.
- Le nom du type s'accorde : « 1 facture », « 12 factures ».

### 5.3 Filtres ajoutés
- Le bouton « Filtres » et les entonnoirs marchent comme aujourd'hui.
- Un filtre ajouté ne change ni le titre ni l'adresse. Il fait partie de l'état gardé par l'onglet.
- Changer de vue retire les filtres ajoutés (voir Q5).

### 5.4 Recherche
- Couche temporaire : elle change le nombre de la phrase, pas le titre, pas l'adresse.
- Elle est gardée par l'onglet, pas par la vue.

### 5.5 Cas vide
- La vue n'a aucune ligne : « **0 ✓** » à la place du nombre, et une phrase qui explique. Ex. vue « À contrôler » : « Rien à contrôler : toutes les factures reçues ont été décidées. »
- La recherche ou un filtre ajouté ne trouve rien : la phrase le dit et propose de l'enlever. Pas de coche verte dans ce cas (rien n'est « fini »).
- Jamais de page vide.

### 5.6 Donnée manquante
Une case sans information affiche « – » suivi d'un ⓘ ; le clic ouvre une bulle qui dit pourquoi. La ligne reste visible. Les textes sont au chapitre 9.

### 5.7 Bouton « Colonnes »
- Ouvre une liste à cocher des colonnes de la liste (toutes cochables dans chaque vue). Le choix est gardé par personne et par vue (table des préférences, clé « defaut », champ `parVue`).
- Au moins une colonne reste cochée ; la première colonne (le nom de la chose) ne se décoche pas.
- « Revenir aux colonnes par défaut » en bas : celles de la vue affichée.
- Une colonne cachée reste filtrable par la fenêtre « Filtres » et reste dans l'export (voir Q6).

---

## 6. Onglets de travail

### 6.1 V1

**Mise à jour du 06/12/2026 (décisions de Jérôme, dessin « avant / après » validé) : LE MENU = UNE PAGE, UNE BARRE PAR FAMILLE.** Un clic sur une entrée du menu (ou sur le logo, l'Accueil, Réglages) affiche la page sans jamais créer d'onglet ; seules les choses (un chantier, un fournisseur, un article, la page « Résultats » de la recherche) ont un onglet. Quatre familles : Chantiers ; Fournisseurs + Factures ; Articles ; Recherche. La barre ne montre que les onglets de la famille où l'on travaille (celle de l'onglet actif, sinon celle de la page) ; les autres sont cachés, jamais perdus. Une page hors famille (Devis, Réglages, Hausses de prix, Négociations, Pilotage, Accueil) n'a aucune barre. « Tout fermer » à droite ferme les onglets de la famille affichée, sans confirmation. Rien à montrer : la rangée est masquée. L'état d'une liste (filtres, tri, page, vue, défilement) est gardé dans une « mémoire de page », sans onglet. Les règles O4, O5, O6, O8, O10, O12 et O13 ci-dessous sont lues avec cette mise à jour.

**Mise à jour du 16/12/2026 (décisions de Jérôme, dessins validés) : ONGLET PRINCIPAL FIXE.** Chaque liste qui ouvre des onglets de fiches (Factures, Fournisseurs, Chantiers, Articles) a un onglet principal fixe, à gauche de la barre, sans croix, surligné quand sa liste est affichée ; la rangée n'est donc plus masquée sur les pages de ces familles. Un seul onglet principal à la fois (seconde décision du même jour) : « Factures » ou « Fournisseurs », selon la liste. Règle complète : `docs/consignes-ui.md` (« onglet principal fixe »). Courrier, Devis, Affaires, Projets : inchangés.

| N° | Sujet | Règle |
|---|---|---|
| O1 | Objet d'état | Un petit objet par onglet : type de liste, vue, filtres ajoutés, recherche, tri, page, ligne ou fiche ouverte. L'écran sait se dessiner à partir de lui et le rend quand on le quitte. Aucun état dans les variables globales d'un module. |
| O2 | Adresse | Chaque onglet a une adresse normale (`#/…`). Elle dit la liste, la vue et la fiche ouverte. Les filtres ajoutés et la recherche ne sont pas dans l'adresse. Un signet marche toujours. |
| O3 | Magasin d'onglets | Un fichier de logique pure dans `js/os/` : ouvrir, retrouver, fermer, onglet actif, état de chaque onglet. Testé par node. |
| O4 | Clé d'un onglet | Une liste = un onglet par type de liste (« Factures »). Une chose parente = un onglet par chose (« fournisseur n° … »). Ouvrir deux fois la même clé retrouve l'onglet, n'en crée pas un second. |
| O5 | Barre | Tout en haut, juste sous l'en-tête de l'application et **au-dessus du titre de la liste** (dessin validé par Jérôme). Toujours visible, même avec un seul onglet. Elle ne va pas dans le menu de gauche. |
| O6 | Ouverture par le menu | **Remplacée le 06/12/2026 : le menu = une page.** Un raccourci du menu affiche sa page (avec sa vue) et ne crée JAMAIS d'onglet ; deux entrées d'une même liste (Factures / Factures à contrôler) partagent la même mémoire de page. |
| O7 | Ouverture par clic sur une ligne | Ouvre ou retrouve l'onglet de la chose parente du type de liste, et y ouvre la ligne cliquée. Factures : onglet du fournisseur, la facture s'ouvre dedans (D13). |
| O8 | Fermeture | Une croix sur chaque onglet. Fermer l'onglet actif active son voisin de gauche (sinon de droite) **dans sa famille**. Le dernier onglet fermé ramène à la dernière page affichée (à défaut, la page de la famille), jamais à un onglet « Accueil ». « Tout fermer » ferme toute la famille affichée (06/12/2026). |
| O9 | Retour au même onglet | On retrouve vue, filtres ajoutés, recherche, tri, page et ligne ouverte. Les **données sont relues** : jamais de vieux chiffres. Le chiffre du menu suit. |
| O10 | Bouton Retour du navigateur | **Retour = l'adresse d'avant.** Si un onglet ouvert porte cette adresse, il devient actif ; une adresse de chose rouvre son onglet ; une adresse de page s'affiche sans créer d'onglet (06/12/2026). Raison : une seule règle, celle que tout le monde connaît ; le routage actuel (`js/os/router.js`) et les signets ne changent pas. |
| O11 | Nom d'un onglet | Liste : le nom du type (« Factures »). Chose parente : son **vrai nom**, jamais la lettre A, B, C (elle change avec les dépenses). Le nom est limité à **12 caractères suivis de « … »** (décision de Jérôme, dessin validé) ; le nom complet s'affiche au survol de la souris. Un nom de 12 caractères ou moins s'écrit en entier, sans « … ». |
| O11 bis | Deux onglets au même début de nom | **Décision de Jérôme du 02/12 : cas rare, on ne fait rien de spécial.** Le survol donne le nom complet. Pas de suffixe, pas de ville. |
| O12 | Rechargement de la page | Les onglets et la mémoire de page sont perdus ; une adresse de chose rouvre un seul onglet, une adresse de page n'en crée aucun (06/12/2026). C'est dit dans le mode d'emploi. |
| O13 | Écran pas encore converti | Il s'ouvre dans un onglet à son nom mais repart de zéro à chaque retour, comme aujourd'hui. Aucun test existant ne change pour lui. |

Constats du code qui expliquent le travail : la coque n'affiche qu'un écran à la fois et détruit celui qu'on quitte (`js/main.js` l.327-334) ; chaque module n'a qu'une instance (`let montee` dans chaque `index.js`) ; l'état des écrans est dans des variables locales (ex. `onglet-prix.js` l.239). La fiche d'un fournisseur a déjà son adresse (`achatsfournisseurs/liste/<identifiant>`, `achatsfournisseurs/index.js` l.52-62) et « Examiner » une facture aussi (`achatsfactures/examiner/<id>`).

### 6.2 V2 (plus tard)
1. Sous-onglets (la facture comme sous-onglet de son fournisseur).
2. Onglets qui survivent au rechargement de la page.
3. Plusieurs onglets sur la même liste.
4. Texte en cours de saisie gardé dans une fenêtre.
5. Renommer, épingler, réordonner un onglet.

---

## 7. Données

### 7.1 Table des préférences (socle, par personne)
- Une table commune du socle (son nom ne contient pas « achats »), sur le modèle de `favoris_os` (migration 002 l.365-372) : espace, personne, genre (`colonnes` ou `vue`), type de liste, clé, contenu.
- La personne vient de la porte (identité vérifiée côté serveur), jamais de l'écran.
- Deux fonctions simples, comme pour les favoris (`lister_favoris_os`, `basculer_favori_os`) : lire mes préférences, enregistrer ou retirer une préférence. Retirer = archiver.
- Lecture **facultative** : si elle échoue, la liste s'affiche avec les colonnes et la vue par défaut (comme les favoris aujourd'hui, `ecran.js` l.227-238).
- Une préférence qui cite une colonne ou un critère disparu est ignorée sans casser l'écran.
- La table entre dans la « Sauvegarde complète des achats ».

### 7.2 Table des vues d'un espace
- Une table du socle : espace, type de liste, identifiant, nom, critères, tri, ordre. Même forme que V1 à V7.
- **Lecture** : tous les comptes de l'espace, par la porte.
- **Écriture** : une action de la porte réservée à Jérôme, identité contrôlée côté serveur à chaque appel, un test par cas (éditeur du client, lecteur, n8n, assistant).
- Pas de chiffre au menu pour ces vues (D9).
- À ne construire que le jour où un client en demande une.

### 7.3 Droits

| Chose | Lit | Écrit |
|---|---|---|
| Vues fournies | tout le monde (code) | une PR |
| Vues de l'espace | comptes de l'espace | Jérôme seul |
| Préférences | la personne | la personne |
| Confort de l'appareil | le navigateur | le navigateur |

### 7.4 Chantier « espace_id partout » (D15) : fait le 02/12/2026 (PR 904, migration 050)
**Fait.** Le texte ci-dessous est le plan d'origine, gardé pour mémoire. Ce qui a été construit (espace modèle, une copie par espace, `preparer_espace`) est décrit dans `outils/base/REGLES.md`. Reste : préparer un nouvel espace tout seul à sa création (`.github/A-FAIRE.md`).

- Trois tables n'ont pas `espace_id` aujourd'hui : `registre_tables` (migration 001 l.171-183, l.251), `mode_emploi_objets` et `mode_emploi_champs` (migration 013 l.19-43). Le commentaire de 001 l.173 dit « décision prise seul, à valider par Jérôme ».
- À faire : ajouter `espace_id` aux trois ; leurs unicités deviennent « par espace » (`nom_table`, `objet`, `objet + champ`) ; `remplir_mode_emploi()` remplit pour chaque espace ; un nouvel espace reçoit ses lignes à sa création ; le test 14 est adapté.
- Garde-fous : sauvegarde avant ; vérification après (mêmes lignes, mêmes phrases) ; un test qui échoue dès qu'une table n'a pas `espace_id` ; `poser_socle(…, false)` n'est plus permis.
- Accord de Jérôme avant l'installation dans l'espace pilote.
- Les écrans et l'assistant qui lisent ces tables ne changent pas de comportement (`achatscommun/fiche-fournisseur-donnees.js` l.22-23 ; `functions/src/base/assistant-achats.js` l.397-400).

---

## 8. Les PR, dans l'ordre

Tailles : **estimations non mesurées** (petite, moyenne, grosse). À noter dans la fiche des estimations avant chaque PR.

| N° | PR | Contenu | Taille | Fable | Tests e2e à adapter (`tests/e2e/`, cherché le 02/12) | Risques |
|---|---|---|---|---|---|---|
| P1 | espace_id partout (**faite : PR 904, installée dans l'espace pilote le 02/12/2026**) | Chapitre 7.4 | moyenne | oui (base, données) | aucun fichier e2e trouvé ; tests de la base (14 et le nouveau test) | Migration de données : accord de Jérôme, sauvegarde avant. |
| P2 | Socle des vues + page facture-dev | `vues.js` des Factures, bouton « Vue ▾ » et phrase sous le titre dans la barre commune, objet d'état (O1), page `achatsfactures/dev`. L'ancienne page ne change pas. | moyenne à grosse | oui (structure d'écran, brief) | nouveaux tests ; `tests/barre-liste.test.js` | Fonction oubliée : l'inventaire F1-F24 est la liste de recette. |
| P3 | Menu et compteur sur la définition | Registre branché sur `vues.js`, anciennes adresses servies, test « chiffre = lignes » | petite à moyenne | oui (liens) | `menu-metiers.spec.js`, `achatsfactures-examiner.spec.js`, `achatsfactures-pile.spec.js` (les trois citent `liste/a-examiner`) | Un lien cassé chez un client. |
| P4 | Onglets PR1 | Magasin d'onglets (O3, O4), logique pure | petite | oui | aucun (tests node) | – |
| P5 | Onglets PR2 | Barre, coque, routage, Retour (O5, O8, O10, O12, O13) : `js/os/shell.js`, `js/main.js`, `js/os/router.js`, CSS | grosse, la plus risquée | oui (navigation) | Tous les parcours passent par la coque : 254 fichiers `.spec.js` existent. `look-compact` à lancer (CSS). Non compté : ceux qui cassent vraiment. | Place en haut de l'écran ; accueil « village » ; portail devis. |
| P6 | Factures dans un onglet | État rendu et repris, relecture au retour (O9), clic sur une ligne (O7), facture-dev remplace Factures après essai de Jérôme, Kanban retiré (D5) | moyenne | oui | 16 fichiers citent `achatsfactures/liste` (dont `achatsfactures.spec.js`, `achatsfactures-appli.spec.js`, `achats-coquilles.spec.js`, `applications-coque.spec.js`, 9 fichiers « village ») ; 3 citent `achatsfactures/examiner` | Écart graphique avec le dessin validé. |
| P7 | Négociations | Vues N (chapitre 4.4), menu sur « À traiter » (D6) | petite | oui | `tableauachats-negociations.spec.js`, `menu-metiers.spec.js` | Le nombre de lignes à l'ouverture change (N4). |
| P8 | Préférences + bouton « Colonnes » | Table 7.1, bouton 5.7, « Enregistrer comme nouvelle vue » | moyenne (le bouton seul est petit, la table fait la taille) | oui (base, porte) | nouveaux tests | Un appel de plus à la porte : la liste ne l'attend pas. |
| P9 | Hausses | Vues H, état du groupe ouvert gardé | grosse | oui | `tableauachats.spec.js`, `tableauachats-negociations.spec.js`, `menu-metiers.spec.js` | H5 et H11. Dessin d'abord. |
| P10 | Règles écrites | `docs/consignes-ui.md` : « Vue » au lieu de « filtre », règle Archives (D4), barre commune. Dans la PR de code du même sujet, pas à part. | petite | non | – | – |

**Ajout du 05/12/2026 (Fournisseurs, rang 1 sur 4 des listes d'Achats sur le gabarit à deux niveaux)** : un clic sur une ligne de la liste Fournisseurs (ou sur le nom) ouvre l'onglet du fournisseur, le même que depuis Factures ou Négociations (une seule clé par fournisseur) ; l'ancienne adresse `achatsfournisseurs/liste/<id>` y mène aussi ; la recherche et les filtres de la liste sont gardés dans son onglet. Sans coque d'onglets, l'ancienne fiche dans la page reste en repli (crochet de test `window.__fournisseursAncienne`, émulateurs seulement). Tests : `tests/e2e/fournisseurs-onglets.spec.js`, `tests/fournisseurs-onglets-logique.test.js`.

**Ajout du 05/12/2026 (Chantiers, rang 2 sur 4 des listes d'Achats sur le gabarit à deux niveaux) : fait.** Un clic sur une ligne ou une carte de la liste Chantiers ouvre l'onglet du chantier (une clé par chantier, `achatschantiers/chantier/<id>` pour la fiche, `achatsfactures/chantier/<id>/<facture>` pour une facture ouverte en sous-onglet) ; la fiche montre les chiffres clés (ceux de la vue `v_td_chantiers`, jamais recalculés : reste = budget moins accepté, part arrondie à 0,1, « dépassé » à 100 % et plus, « à surveiller » à 90 % et plus), Résumé, Détails, Factures reliées (« à valider » d'abord) et Dépenses par mois (factures acceptées, HT, par mois de facture). « Modifier » ouvre la même fenêtre qu'avant ; sans coque d'onglets, la liste garde l'ancienne fenêtre (crochet de test `window.__chantiersAncienne`, émulateurs seulement). Tests : `tests/e2e/chantiers-onglets.spec.js`, `tests/chantiers-onglets-logique.test.js`.

**Ajout du 05/12/2026 (Tous les articles, rang 3 sur 4 des listes d'Achats sur le gabarit à deux niveaux) : fait.** Un clic sur une ligne d'article groupé (liste ou association) ouvre l'onglet de l'article interne (`achatsarticles/article/<id>` pour la fiche, `achatsarticles/lu/<id>/<article du fournisseur>` pour un article lu, `achatsfactures/article/<id>/<facture>` pour une facture) ; un article libre ou une simple suggestion garde la fenêtre. La fiche : phrase de conclusion, UN tableau de comparaison (formules de la fenêtre « Groupe » : `comparerPrix`, écart rouge dès `SEUIL_ECART_FORT`, « en trop par an » de la vue `v_hausses_cartes`), Résumé (quantité à côté de « Acheté »), courbe en euros à l'unité ; la liste garde recherche, filtres, tri et défilement dans son onglet. Aucune vue ni porte nouvelle. Tests : `tests/e2e/articles-onglets.spec.js`, `tests/articles-onglets-logique.test.js`.

**Ajout du 07/12/2026 (fiche de l'article fournisseur) : fait.** L'article lu montre « Résumé et détails » (avec prix moyen, plus bas, dernier prix, acheté, dans l'unité du fournisseur), « Évolution des prix » (cet article seul) et ses factures ; il ne compare plus. Un article jamais rapproché ouvre son onglet (`achatsarticles/seul/<article>`, facture : `achatsfactures/article-seul/<article>/<facture>`) avec la même présentation, ses villes d'achat, « Premier → dernier prix » et ses refus (« Autoriser l'IA à le reproposer ») ; aucun bouton de rapprochement sur la fiche. Une simple suggestion de l'IA garde la fenêtre ou l'onglet de rapprochement.

**Mise à jour du 19/12/2026 (SIMPLIF-FICHE, lot 1) : fait.** Fiche d'un article interne, dans l'ordre : en-tête, tableau « Comparaison des fournisseurs » (trié A, B, C ; « Le moins cher » reste en étiquette verte), puis « Décision sur le prix » à gauche et « Évolution des prix » à droite, « Détail des achats », « Repères » (prix moyen, acheté en € et quantité, surcoût sur un an avec son ⓘ « Calcul : … » et « Voir le calcul → ») et « Notes » tout en bas. Supprimés : le bloc « Résumé et détails », la phrase « X est le moins cher… » et la ligne « Premier → dernier prix » (fiche, fenêtre « Groupe », article fournisseur seul). « Voir dans Prix et hausses → » est en pied de la décision. La fiche d'un article fournisseur (lu ou seul) suit le même ordre : l'identité (désignation, nom court avec son crayon, référence, unité, fournisseur, article interne, villes d'achat) sous le titre, puis [décision | évolution], les factures, les Repères.

**Ajout du 07/12/2026 : colonnes par vue (fait).** « Fournisseurs » et « Tous les articles » passent en pages à vues dans les étapes suivantes (pas encore codé).

**Ajout du 05/12/2026 (Articles à grouper, rang 4 sur 4) : fait.** « Rapprocher ces N articles », « Ajouter au groupe » et un clic sur une suggestion de l'IA ouvrent un onglet au lieu de la fenêtre « Association » : l'onglet de l'article interne quand son groupe est déjà validé (sous-onglet « Rapprochement » en plus de sa fiche, `achatsarticles/rapprochement/<article>/<jeton>`), sinon un onglet « Nouvel article » (étiquette « à créer », sous-onglet fixe « Rapprochement », `achatsarticles/rapprochement/<jeton>`). Le jeton est la liste triée des articles (il se relit : une adresse ouverte à froid retrouve ses articles). Le sous-onglet monte le MÊME corps que la fenêtre (`monterAssociation`) : champ « Ranger dans », alerte d'écart dès 5 % (dans le bloc « Détails »), phrase « Une fois groupés… ». Sur ordinateur il est sur DEUX colonnes (gauche : « Ranger dans » et « Détails » ; droite : « Articles à rapprocher » et la courbe des prix), chaque bloc se replie (`<details>`). Écarts avec les dessins 9 à 11 : le bouton « … » et le choix « Nouvel article / Article existant » ne sont pas faits (le nom saisi décide, comme dans la fenêtre). « Annuler » ferme sans rien écrire ni refuser ; « Refuser la suggestion » demande confirmation puis laisse 8 s pour annuler ; après « Enregistrer », l'onglet est remplacé par celui de l'article et un message propose « Suivant (N restants) » (N compte un rapprochement par article interne qui a une suggestion, même isolée ; le menu compte des articles ; UN seul message, une seule fonction `cibleDeRapprochement` pour la liste et « Suivant »). La fenêtre reste le repli (sans coque, article seul, depuis la fenêtre « Groupe »). Les cases cochées de la liste reviennent au retour ; un petit signal « articles modifiés » (`articles-modifies.js`) fait relire la liste et la fiche après un geste du sous-onglet ; « Refuser » et « Enregistrer » n'écrivent jamais en même temps. Aucune porte ni vue nouvelle. Tests : `tests/e2e/a-grouper-onglets.spec.js`, `tests/a-grouper-onglets-logique.test.js`.

Avant P2, P5 et P9 : un dessin validé par Jérôme (avant / après), joint au brief (au 03/12/2026 : dessins de P2, P5, P6 et P9 prêts, pas encore validés). Chaque brief est relu par Fable et vérifié contre le code.
Ordre : P1 peut avancer à côté. P2 avant P4-P5 (un onglet n'a rien à garder sans l'objet d'état).

---

## 9. Cas « donnée manquante » et texte de chaque bulle ⓘ

| N° | Où | Cas | Ce qu'on affiche | Texte de la bulle |
|---|---|---|---|---|
| M1 | Factures, colonne Fournisseur | fournisseur non reconnu | « – ⓘ » | « Fournisseur non reconnu sur cette facture : ouvre-la pour le choisir. » |
| M2 | Factures, colonne Chantier | pas de chantier | « – ⓘ » | « Pas encore de chantier : il se choisit au moment d'accepter la facture. » |
| M3 | Factures, colonne N° | numéro non lu | « – ⓘ » | « Numéro non lu sur le document : ouvre la facture pour le vérifier. » |
| M4 | Factures, colonne Décidée le/par | pas encore décidée | « – ⓘ » | « Pas encore décidée : la facture est à valider. » |
| M5 | Factures, colonne Contrôles | contrôles non lus | pastille « inconnu » + ⓘ | « Les contrôles automatiques n'ont pas pu être lus : ouvre la facture pour les voir. » |
| M6 | Phrase sous le titre | liste incomplète (plafond de lecture) | « au moins N » + ⓘ | « Liste incomplète : les totaux et la recherche ne portent pas sur toutes les lignes. » |
| M7 | Menu | chiffre illisible | rien (règle actuelle, `shell.js` l.187) | – (jamais un faux 0 ni une fausse coche) |
| M8 | Bouton « Colonnes » | préférences illisibles | colonnes par défaut + ⓘ | « Tes colonnes n'ont pas pu être lues : voici les colonnes par défaut. » |
| M9 | Bouton « Vue ▾ » | une vue ne peut pas être lue ou cite un critère disparu | vue grisée + ⓘ | « Cette vue ne peut pas s'afficher pour le moment. » |
| M10 | Clic sur une ligne | la chose parente manque (facture sans fournisseur) | la facture s'ouvre dans son propre onglet + ⓘ | « Fournisseur non reconnu : la facture s'ouvre seule. » |
| M11 | Négociations, légende | dépenses illisibles | lettres par ordre alphabétique + phrase | texte existant (`negociations-logique.js` l.33) |
| M12 | Négociations, colonnes de prix et « En jeu » | montant non calculable | « – ⓘ » | textes existants (`TEXTES_MANQUANTS`, `achatscommun/negociations.js`) : repris tels quels |
| M13 | Hausses, cartes | pas assez d'achats pour calculer | « – ⓘ » | « Pas assez de données pour le calculer. » |

M1 à M4 changent l'affichage d'aujourd'hui (« Fournisseur inconnu », « Chantier non affecté », « — » : `logique.js` l.65-66 ; `ecran.js` l.329-334). Ils s'appliquent dans facture-dev seulement, puis partout quand elle remplace Factures. Les mêmes textes servent sur tous les écrans qui montrent la même information (règle de cohérence).

---

## 10. Ce qui n'est pas décidé ou pas vérifié

### Questions pour Jérôme

| N° | Question | Mon choix | Raison |
|---|---|---|---|
| Q1 | Les pastilles de filtres actifs (F8) disparaissent-elles au profit de la phrase sous le titre ? | Oui | Deux affichages de la même chose embrouillent. |
| Q2 | Les totaux « avec / sans factures de test » (F19) vivent dans les têtes du Kanban : où vont-ils quand le Kanban part ? | Dans la phrase sous le titre (« dont N de test ») | Ne pas perdre l'information. |
| Q3 | Hausses : « À décider » et « À négocier » pouvaient s'allumer ensemble (H5). On accepte de perdre ce cumul ? | Oui | Les deux listes ne se recoupent pas (une hausse à négocier n'est plus « à décider », `hausses-logique.js` l.119). À confirmer à l'essai. |
| Q4 | Hausses : le chiffre du menu compte des articles, l'écran montre des groupes (H11). Quel nombre fait foi ? | Le nombre d'articles, écrit tel quel dans la phrase (« N articles dans M groupes ») | Garder le chiffre que tu connais. |
| Q5 | Changer de vue retire-t-il les filtres ajoutés ? | Oui, la recherche aussi | Une vue = un point de départ propre. |
| Q6 | Une colonne décochée reste-t-elle dans l'export ? | Oui | L'export sert à tout sauvegarder. |
| Q7 | Barre d'onglets pleine : que se passe-t-il ? | Les onglets en trop vont dans une liste « ▾ » au bout de la barre | Même règle que les pastilles : une seule ligne. |
| Q8 | Quel mot à l'écran pour les onglets de travail (le mot « onglet » sert déjà à deux choses) ? | « Onglets » à l'écran, un autre nom dans le code | Le mot est naturel pour toi ; la confusion est seulement technique. |
| Q9 | Facture sans fournisseur : elle s'ouvre dans son propre onglet (M10) ? | Oui | Jamais de clic qui ne fait rien. |
| Q10 | Chose parente par défaut de Négociations et d'Articles = le fournisseur (D13, « à confirmer sur le dessin ») ? | Oui | Cohérent avec Factures. |
| Q11 | La fiche d'un fournisseur est aujourd'hui un volet par-dessus la liste des fournisseurs. Dans un onglet, elle s'affiche seule, en pleine largeur ? | Oui, à dessiner | Un onglet « fournisseur » ne doit pas montrer la liste des autres. |
| Q12 | Pendant le pilote, le CRM garde sa liste « Filtre : <nom> ▾ » et le mot « filtre » (D10). On accepte cet écart temporaire ? | Oui, écrit dans `docs/consignes-ui.md` | Ne pas toucher ton CRM avant ta décision. |
| Q13 | (retirée) Deux onglets au même début de nom | Réglée par Jérôme le 02/12 : cas rare, le survol suffit | Rien à construire. |

### Ce que je n'ai pas vérifié
0. (Sans objet depuis la décision du 02/12 : plus de suffixe d'agence.)
1. La page d'essai `achatsfactures/dev` n'existe pas dans le code (cherché) : elle est à créer.
2. Le nombre de tests e2e qui casseront vraiment avec la barre d'onglets (P5) : seuls les fichiers qui citent les adresses sont comptés.
3. « Même nombre que le menu » pour les Hausses (commentaire `onglet-prix.js` l.276) : lu, pas essayé.
4. Si le chiffre « Factures à contrôler » compte les factures de test : le code ne les exclut pas (`donnees.js` l.175), pas essayé.
5. Le comportement du bouton Retour avec `remplacerAdresse` (`router.js` l.66) dans tous les cas.
6. L'effet des onglets sur l'accueil « village » et sur le portail devis.
7. (Réglé le 02/12/2026 par la migration 050 : elle se termine par un contrôle « aucune table sans `espace_id` ».)
8. (Réglé : au 02/12/2026, les migrations 047 à 051 sont notées installées dans l'espace pilote, voir `outils/base/REGLES.md`.)
9. Le « menu replié de 25 entrées » : chiffre non vérifié. Le bloc Achats déclare 12 entrées (`registre.js` l.529-553), dont 2 débranchées.
10. Aucune vitesse n'a été mesurée (appel de plus à la porte, relecture au retour d'un onglet).
