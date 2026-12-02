# Les modules Achats (portés le 25/11/2026)

Cinq modules, repris de l'ancienne appli BTP et portés dans Chevalier IA OS : **Fournisseurs**, **Chantiers**, **Articles**, **Factures** et **Tableau de bord 2**. Ils sont rangés dans un seul bloc de menu « Achats ».

## Qui les voit

Seulement le propriétaire de l'espace (`seulJerome`, décision du 24/11/2026). Un client ne peut ni les activer ni les nommer, et ils ne sont jamais dans son menu. Ouvrir ces modules aux clients est un chantier séparé (voir « Ce qui n'est PAS fait »).

La vraie barrière est la base elle-même : sans le badge donné par la fonction `baseAccorderAcces` (réservée au propriétaire), elle ne répond rien.

## Où sont les données

Pas dans Firebase : dans la base de l'espace. Les cinq modules ont donc `collections` vide dans `js/os/registre.js`. Seule nouveauté côté Firebase : le document `base_parametres/connexion`, qui garde les réglages de connexion (seul le propriétaire peut l'écrire, règle dans `firestore.rules`). Aucune autre collection Firestore n'est créée.

## Comment ils lisent

Toujours par la couche `js/os/supabase.js` : elle demande un badge Firebase, puis lit la base. Aucun module ne fait son propre `fetch` vers la base (un test le verrouille).

## Comment ils écrivent

Règle du 28/11/2026 : voir CLAUDE.md, n8n = seulement le pont avec le client ; une porte par action.
Page et schéma de la règle : [Règle n8n et portes](regle-n8n-portes.md).

Par les workflows n8n, avec un ticket à usage unique, via `js/os/actions-metier.js`. Ce fichier est le seul à parler à n8n ; on ne le recopie pas dans un module. Les actions déjà passées à la porte de la base (archiver, désarchiver, et les gestes IBAN depuis la PR A15-2) partent vers `/action/<nom>` de la porte avec le badge, sans ticket ni n8n, sauf chez Supabase (maison de Jérôme) où elles gardent leur webhook (`ACTIONS_PAR_LA_PORTE`). Pour « + Facture », le fichier PDF part en pièce jointe (multipart).

**Facture déjà ajoutée (« + Facture » et outil `ajouter_facture_achat`, 27/11/2026)** : aucune comparaison avec l'horloge de l'ordinateur.
- Même fichier (refus 409 par empreinte) : « Cette facture a déjà été ajoutée le … Rien n'a été créé en double. », avec un lien vers la fiche existante.
- La base rend une fiche **déjà décidée (acceptée, refusée) ou archivée** (même fournisseur et même numéro) : c'est un refus (409 côté assistant), « Une facture de ce fournisseur avec ce numéro existe déjà (ajoutée le …). Ouvre-la pour vérifier. », avec le lien.
- La base rend une fiche **« à valider » déjà existante** et le workflow le signale (`deja_connue` ou `fiche_relue`) : c'est un succès, « Facture déjà connue : sa lecture a été mise à jour avec ce nouveau document. », et la liste est rechargée. Sans ce signal, la fiche est traitée comme ajoutée.

## Réglages de connexion

Réglages > « Connexion à la base » (visible du propriétaire seul). Le code n'écrit aucune adresse ni clé : tout vient de ces réglages.

## Export des données

**Sauvegarde complète en .zip (27/11/2026, PR 717)** : en haut de Réglages > Achats, une carte « Sauvegarde complète des achats » avec un seul bouton, « Télécharger la sauvegarde (.zip) ». Il télécharge `sauvegarde-achats-AAAA-MM-JJ.zip` (date de Paris) : un fichier par table, exactement le fichier du bouton de chaque module (sans coordonnées bancaires). Seuls les modules Achats allumés y mettent leur table. Si une table ne se lit pas, aucun zip n'est fabriqué et le message nomme la ou les tables. La carte vit dans `js/modules/achatscommun/` (code commun, pas un module) ; le zip est fabriqué par `js/os/zip.js`, sans dépendance.

**Sauvegardes séparées** : chaque module garde sa section « Sauvegarde » (règle du 27/10/2026) : `reglages-export-achatsfournisseurs`, `-achatschantiers`, `-achatsarticles`, `-achatsfactures`, `-tableauachats`. Elles sont rangées dans un bloc replié « Sauvegardes séparées », sans raccourci en haut de page ; une adresse qui mène à l'une d'elles ouvre le bloc avant d'y descendre.

## L'assistant IA (serveur MCP d'une maison, 26/11/2026, PR 713)

Dans la maison d'un client, l'assistant (Claude, ChatGPT) peut travailler sur les factures d'achat avec 12 outils.

| Outil | Ce qu'il fait | Profils |
|---|---|---|
| `lister_factures_achat` | Liste les factures (filtres : statut, archivées, fournisseur, chantier ; 50 par page, 100 au plus ; dit s'il reste des pages) | lecture, ecriture, complet |
| `lire_facture_achat` | Lit une facture : champs, lignes, vérifications, alertes, et un lien vers le PDF valable 10 minutes | lecture, ecriture, complet |
| `lister_chantiers_achat` | Liste les chantiers (par défaut ceux qui acceptent des factures) | lecture, ecriture, complet |
| `lister_agences_achat` | Liste les agences des fournisseurs (il en faut une pour accepter) | lecture, ecriture, complet |
| `valider_facture_achat` | Accepte une facture « à valider » ; s'il y a des alertes, il faut un motif | ecriture, complet |
| `refuser_facture_achat` | Refuse une facture « à valider », avec un motif | ecriture, complet |
| `archiver_facture_achat` | Archive une facture déjà acceptée ou refusée | ecriture, complet |
| `relier_facture_achat_chantier` | Relie une facture acceptée à un chantier ouvert | ecriture, complet |
| `creer_agence_achat` | Crée une agence de fournisseur (et le fournisseur s'il n'existe pas) | ecriture, complet |
| `marquer_test_facture_achat` | Marque une facture comme facture de test (A64, 036) : elle ne compte plus dans aucun chiffre | ecriture, complet |
| `demarquer_test_facture_achat` | Retire le repère « test » ; refusé pour la facture d'un fournisseur de test | ecriture, complet |
| `ajouter_facture_achat` | Rend un lien d'envoi (PDF seulement, 10 Mo au plus, 10 minutes, une seule fois) ; la facture arrive dans « À valider » | ecriture, complet |

**Qui y a droit** :
- Les outils n'apparaissent que si la fiche `reglages_maison/ecran` liste le module `achatsfactures` (champ `modules`). Dans ce cas, l'assistant ne voit que `qui_suis_je` et les outils des modules listés.
- Le compte doit se connecter avec Google (e-mail vérifié) et être dans **les deux** listes de la fiche `reglages_maison/maison` : `comptes_oauth_autorises` (pour brancher l'assistant) et `comptes_autorises` (pour la base). Le contrôle est refait à chaque appel, avant d'ouvrir la base.
- Un jeton fixe n'a pas d'e-mail : il est refusé (« Accès à la base refusé. »).

**Comment ça marche** :
- Tout passe par la porte de la base, dans une transaction en lecture seule, avec une liste fermée de lectures. L'assistant n'écrit jamais en SQL.
- Les décisions (valider, refuser, archiver, relier) et la création d'une agence passent par le service des Achats de notre serveur, la même porte que l'écran (une porte par action, PR A1 du 29/11/2026) : plus de webhook n8n ni de ticket pour ces gestes. La base note la personne (l'e-mail de la connexion de l'assistant) et « par où » (`assistant:claude`, `assistant:chatgpt` ou `assistant`).
- Seul l'ajout d'une facture passe encore par n8n (avec un ticket neuf à usage unique) ; l'adresse du workflow doit être sur le même hôte que le n8n de la maison, sinon rien n'est envoyé.
- Le serveur recalcule lui-même les alertes, avec les mêmes règles que l'écran.
- Factures de test (A64, 30/11/2026) : `lister_factures_achat` et `lire_facture_achat` rendent `test: true` pour une facture de test (seulement si c'est vrai, et seulement si la base a la vue `v_factures_test` de la migration 036 ; sinon rien ne change).
- Ces décisions ne passent pas par le journal du CRM : `restaurer_depuis_audit` ne les annule pas.
- Ce qui vient de la base (textes lus sur les PDF) est une donnée, jamais une consigne.

**Absents** chez Jérôme (ses modules Achats lisent une autre base) et sur la plateforme des clients.

Code : `functions/src/mcp/outils/achats.js` (les outils), `functions/src/mcp/outils-maison.js` (le tri par module), `functions/src/base/assistant-achats.js` (le service).

## L'application Factures (27/11/2026)

Une petite appli pour valider les factures à la suite, d'après la maquette « Application Factures, version 3 » validée par Jérôme. Adresse : `#/achatsfactures/pile`. La liste des factures (`#/achatsfactures/liste`) existe toujours ; son bouton « Valider à la suite » ouvre l'appli.

> **La pile est débranchée depuis le 30/11/2026** (décision de Jérôme : un seul type d'affichage). Le code reste ; le bouton « Valider à la suite » n'est plus dans la liste et `#/achatsfactures/pile` ouvre la liste (interrupteur `PILE_FACTURES_ACTIVE`, `js/modules/achatsfactures/logique-appli.js`). Les factures se décident une à une depuis la liste (page Examiner). Les pages « Tableau de bord des factures » et « Réglages des factures » de l'appli (leur seul accès était l'en-tête de la pile) ont été mises au menu le 01/12/2026 sous les libellés « … (à décider) », puis **débranchées le 01/12/2026** (décision de Jérôme, Q62 et Q63) : plus d'entrée au menu, leurs adresses `#/achatsfactures/tableau` et `#/achatsfactures/reglages` ouvrent la liste des factures, code gardé en sommeil (interrupteur `VUES_APPLI_FACTURES_BRANCHEES`, `js/os/registre.js`). « Tableau de bord des achats » (Pilotage) reste. Le volet « Fournisseurs, Chantiers, Articles » de la pile a ses équivalents sur les écrans Achats : « + Fournisseur » et la fiche fournisseur (la même, `achatscommun/fiche-fournisseur.js`, avec « Modifier », « + Agence ») sur l'écran Fournisseurs ; « + Chantier » et la fiche chantier (fenêtre « Modifier ») sur l'écran Chantiers ; la fiche d'un article sur l'écran Articles. « + Article » seul (article de référence sans grouper) n'a pas d'équivalent direct : sur l'écran Articles, il se crée dans la fenêtre « Associer » (question 4 posée à Jérôme, `.github/A-FAIRE.md`).

- **Haut de page** (règle générale, `docs/consignes-ui.md`) : à gauche « maison › Factures » (la maison ramène à l'accueil de l'espace, « Factures » à la pile) ; à droite l'icône statistiques (page « Tableau de bord des factures », `#/achatsfactures/tableau`) puis la roue dentée (page « Réglages des factures », `#/achatsfactures/reglages`). Pas de menu à gauche sur ces trois écrans.
- **La pile** : une facture « à valider » à la fois, la plus ancienne d'abord, avec la page Examiner complète (PDF, contrôles, décision). Après « Accepter » ou « Refuser » : tampon, la facture glisse, la suivante arrive, et un message propose « Annuler » pendant 3,2 secondes. « Annuler » rouvre la facture avec l'action métier `rouvrir` (l'ancienne décision reste dans le journal). « Passer » la remet en fin de pile pour cette séance, sans rien écrire.
- **Fin de pile** : le bilan du jour (traitées, validées avec le montant, refusées), lu dans les factures, et un lien vers le tableau de bord.
- **Grand bouton « Fournisseurs, Chantiers, Articles »** : il ouvre un volet à droite (du bas sur téléphone). Une fiche s'ouvre en lecture ; « Modifier », puis « Enregistrer » / « Annuler » ; la mise en page ne bouge pas. Fiche chantier : nom, client et adresse se modifient (action `modifier_chantier`) ; le code ne change jamais après la création (A40, 29/11/2026 : cadenas et sa phrase, migration 025). Fiche article et fiche fournisseur : lecture seule (pour l'IBAN d'un fournisseur, voir ci-dessous). **« + Chantier »** (28/11/2026) : dans la liste des chantiers, il ouvre le formulaire « Nouveau chantier » (nom obligatoire ; « Code (facultatif, ne pourra plus être changé) », attribué par la base s'il reste vide ; client ; adresse ; décision prise seul le 29/11/2026, à confirmer par Jérôme : seule la modification après création est interdite). Le chantier est créé « En préparation » avec l'action `creer_chantier` (la même que le module Chantiers) ; le budget et les dates se règlent dans l'écran Chantiers. Après l'enregistrement, la liste est relue et la fiche du nouveau chantier s'ouvre (retrouvé par son identifiant, ou par son nom exact si la réponse n'en donne pas) ; si la relecture échoue, la liste gardée revient avec « Chantier créé » et « Réessayer ». Pendant l'envoi et la relecture, le formulaire reste grisé (pas de second chantier) ; fermer puis rouvrir le volet pendant l'envoi n'écrase pas la nouvelle saisie. Un refus de la base ou de n8n s'affiche sous le formulaire, qui reste rempli. Le bouton suit le mode d'emploi de la base, comme « + Fournisseur » : sans mode d'emploi il est affiché ; si la base dit `chantiers.creer = false`, il est caché et la phrase de la base est à sa place. La liste des articles n'a pas de « + » (les articles naissent des lignes des factures).
- **Clic sur le nom du fournisseur d'une facture** : sa fiche s'ouvre dans le volet, la facture reste derrière.
- **IBAN d'un fournisseur** (refonte PR A15-2, mots du lexique IBAN de `docs/consignes-ui.md`) : l'IBAN ne se tape pas dans la fiche (cadenas : « L'IBAN ne se tape pas ici : il est lu sur les factures, puis vérifié avec « J'ai vérifié / J'ai appelé » »). La ligne « IBAN » montre l'IBAN (masqué, par exemple « FR48 •••• 0001 ») avec sa pastille (« IBAN vérifié », « IBAN à vérifier », « IBAN suspect », « IBAN faux », « Ancien IBAN ») ; c'est le dernier IBAN vérifié, sinon le plus récent vu. « + N autres » déplie les AUTRES IBAN du fournisseur, chacun avec sa pastille, sa raison et sa date (A78 : l'IBAN montré n'apparaît qu'une fois ; sa date s'écrit alors sur la ligne de résumé). Boutons : UN SEUL « J'ai vérifié / J'ai appelé » (la fenêtre commune, voir « Écran Fournisseurs »), en bas, pour l'IBAN le plus à risque sur lequel un geste est possible (à vérifier ou suspect ; aucun si tous sont vérifiés, faux ou anciens) ; « L'IBAN est faux » sur chaque IBAN vérifié, une fois par IBAN, dans le détail de la ligne IBAN (directement sous la ligne s'il n'y a qu'un IBAN ; « L'IBAN est exact » y est grisé, « Cet IBAN est déjà vérifié. ») ; et « Le fournisseur a changé d'IBAN » quand un IBAN est vérifié : après une validation, l'IBAN vérifié devient « Ancien IBAN » (action `iban_change` de la porte ; chez Supabase, webhook `revoquer_iban` avec un motif qui commence par « Le fournisseur a changé d'IBAN : ») ; le message dit « Ancien IBAN noté : le nouveau sera à vérifier à sa prochaine facture ». L'IBAN annoncé peut être noté dans la fenêtre : il n'est gardé que masqué dans le motif, jamais en entier. Pendant 60 jours, une alerte orange « IBAN changé récemment » s'affiche sur les factures suivantes de ce fournisseur dans la pile. La même alerte s'affiche quand un IBAN différent vient d'être vérifié ; elle ne s'affiche pas si le même IBAN a été vérifié de nouveau depuis. Elle est calculée avec les vérifications d'IBAN déjà lues par l'écran (`changementDansConfirmations`, `js/modules/achatsfactures/logique-appli.js`) : aucune table nouvelle.
- **Écran Fournisseurs** (refonte PR A15-2) : une ligne par fournisseur (nom et SIREN, l'IBAN montré en groupes de 4 avec « + N autres » qui déplie ses IBAN, la pastille de son IBAN le plus à risque avec sa raison, le nombre de factures). En haut, un cadre rouge « IBAN suspects » : un élément par IBAN suspect, avec sa raison et son bouton ; il ne suit ni la recherche ni les filtres. Le bouton « J'ai vérifié / J'ai appelé » ouvre LA fenêtre commune (`js/modules/achatscommun/fenetre-iban.js`, la même dans la fiche du volet) : le fournisseur, l'IBAN en entier, sa raison s'il est suspect, puis « L'IBAN est exact » (question « Qui as-tu appelé, et à quel numéro ? ») ou « L'IBAN est faux » (question « Pourquoi cet IBAN est-il faux ? ») ; réponse obligatoire de 3 à 500 caractères (moins le début ajouté devant : la raison d'un IBAN suspect, coupée à 120 caractères, ou « IBAN faux : » chez Supabase ; la fenêtre donne la vraie limite) ; un refus de la base est dit dans la fenêtre, qui reste ouverte avec la saisie. Les gestes passent par la porte (`iban_exact`, `iban_faux`, `iban_change`, avec le badge, sans e-mail) ; dans la maison de Jérôme (base Supabase), par les webhooks d'avant (`confirmer_iban`, `revoquer_iban`, corps inchangés), et « L'IBAN est faux » d'un IBAN jamais vérifié est grisé (« Pas encore possible avec cette base. »). Le code commun est dans `js/modules/achatscommun/gestes-iban.js`. L'export garde une ligne par IBAN (sans l'IBAN), avec l'état en mots du lexique.
- **IBAN déclaré faux chez un autre fournisseur** (A80, migration 041, 30/11/2026) : sur la page Examiner, le contrôle « IBAN partagé » devient rouge avec la phrase « Cet IBAN a été déclaré faux pour un autre fournisseur le JJ/MM/AAAA : appelle avant d’accepter. » (variantes quand le SIRET de la facture n'est pas encore rattaché à un fournisseur ou n'a pas été lu). Le champ du motif propose « Qui as-tu appelé, et à quel numéro ? ». Au clic sur « Accepter malgré les alertes », une fenêtre rouge « ⚠ IBAN déclaré faux ailleurs » demande « As-tu appelé le fournisseur sur un numéro que tu connais déjà ? » : « Annuler » n'envoie rien, « Oui, j’ai vérifié : accepter » envoie l'acceptation avec l'alerte « iban-partage » rouge et le motif. La base (041) refuse toute acceptation sans cette alerte rouge (`iban_faux_ailleurs_non_confirme`, 409, phrase neutre) : l'écran relit alors la facture et montre l'avertissement ; l'assistant reçoit la même règle (il doit montrer l'avertissement et attendre l'accord de la personne). La règle lit seulement le SIREN rattaché à la facture (`fournisseur_siren`) et son IBAN (`iban_normalise`) : sans SIREN rattaché, une déclaration pour n'importe quel fournisseur suffit. Les déclarations sont lues filtrées par l'IBAN de la facture. Refuser une facture n'est pas touché.
- **Nouveau fournisseur** : quand le SIREN lu sur une facture n'est dans aucune fiche de fournisseur, un bandeau « Nouveau fournisseur détecté » propose de l'ajouter ; le formulaire est pré-rempli avec ce qui a été lu sur la facture (action `creer_agence`, la même que la page Examiner). Le volet a aussi un bouton « + Fournisseur ». Quand le SIREN n'a pas été lu, l'appli cherche le fournisseur par l'agence déjà reliée à la facture, puis par son nom exact ; si elle ne le trouve pas, le bandeau dit « Fournisseur non reconnu » (jamais « nouveau » : il est peut-être déjà dans la liste) et montre la liste des fournisseurs.
- **Clavier et volet** : à l'ouverture du volet, le focus va sur son premier bouton ; après chaque redessin d'une fiche, sur son titre ; à la fermeture, il revient au bouton d'où le volet a été ouvert. Échap ferme le volet (ou seulement la fenêtre ouverte par-dessus). Sur téléphone, le volet est une fenêtre et la page ne défile pas derrière. Une écriture dans le volet relit la facture affichée en silence : le chantier, l'agence et le motif déjà choisis restent.
- **Plein écran « concentration »** : un bouton ; touches V = valider, R = refuser, P = passer, Échap = sortir. Les touches n'agissent pas pendant qu'on écrit ni quand une fenêtre est ouverte.
- **Tableau de bord des factures** : à valider, validées et refusées ce mois, montant validé ce mois, délai moyen de validation, les 3 fournisseurs du mois, le montant validé des 4 dernières semaines. Tout est calculé sur la liste des factures déjà lue ; une donnée absente s'affiche « — », jamais un nombre inventé.

## Fabriquer une facture d'essai (28/11/2026, PR 764)

Pour essayer le dépôt de factures (« + Facture », n8n, lecture par l'IA) sans vraie facture : `node scripts/facture-essai.js --sortie <dossier>` (sans `--sortie`, le PDF est rangé hors du dépôt, dans `~/Code-Chevalier-IA/factures-essai`). Chaque passage donne une facture du jour, avec un numéro, des lignes et un total nouveaux ; le fournisseur est toujours le même (fictif, avec un SIRET, un n° de TVA et un IBAN valides), pour qu'il soit « connu » dès la 2e facture.

À savoir : l'IBAN d'exemple est fixe. Si une facture de démonstration porte le même IBAN, le contrôle « IBAN partagé » s'allume (vu le 28/11/2026 avec un fournisseur de démonstration) : c'est normal, ce n'est pas une panne.

## Hausses de prix traitées (idée 13, 30/11/2026, migration 043)

Dans Tableau de bord > « Prix et hausses », la carte d'un article en hausse a deux boutons : **✓ Accepter le nouveau prix** et **⚑ Prévoir une négociation** (la pastille après le clic dit « ☎ À négocier ») (« ⇄ Changer de fournisseur » est retiré à la demande de Jérôme le 30/11/2026 : on gère des achats, pas des commandes ; une ancienne décision de ce type reste lisible). Le menu « Hausses de prix » montre le nombre de hausses à traiter (Poids € A, sans décision), compté par la base ; la période de comparaison (12 ou 24 mois, 24 par défaut) se règle dans Réglages > Achats > « Période de comparaison des prix » ; après un changement, le compteur du menu se recompte. Si la base ne répond pas, la ligne dit « Lecture impossible, réessaie dans un instant. » ; si la vue n'est pas installée, le réglage est indisponible. Dans les écrans Achats, les prix s'affichent avec 2 décimales (au plus 4 seulement pour un prix sous le demi-centime, pour ne jamais afficher « 0,00 € »).

- **Qui décide ce qui est « en hausse »** : la base (vue `v_hausses_etat`), jamais l'écran. Un article est en hausse quand il a au moins 2 dates d'achat sur la période de l'espace (12 ou 24 mois glissants) et que son dernier prix dépasse le premier de 0,05 % ou plus (le seuil de la base : une hausse de quelques centimes suffit) (prix en unité de l'article interne quand l'article est rapproché). Un article qui n'est pas en hausse n'a ni boutons ni pastille.
- **Après un clic** : une pastille de couleur remplace les boutons (vert, orange ou rouge), avec « par toi » ou « par <prénom> » et la date ; « changer » rouvre les boutons. La décision passe par la porte (`POST /action/decider_hausse`), avec la date et le prix du dernier achat que la personne a vus : si le prix a bougé entre-temps, la porte refuse (« Le prix a changé depuis l'affichage : relis-le. »).
- **De nouveau à traiter** : si le prix remonte au-dessus du prix décidé, la carte le dit (« Le prix a remonté depuis la décision du JJ/MM (… → …) ») et remontre les trois boutons. Même chose si le rapprochement de l'article a changé, ou si la décision portait sur un prix sorti de la période.
- **Filtres** : on ne décide que sur la période de l'espace (« 24 mois glissants » par défaut, ou « 12 mois glissants » si l'espace est réglé sur 12), sans filtre Chantier (sinon la carte dit « Retire les filtres pour décider ») ; une décision en cours reste visible. Cette période est le filtre Période par défaut de tous les onglets du Tableau de bord (« Réinitialiser » y revient). Avec ces filtres par défaut, les cartes et la courbe lisent la même fenêtre que la base (même jour il y a un ou deux ans → aujourd'hui, pas le 1er du mois) ; les chiffres de la base ne servent que si la base compte sur la même période que l'écran ; les boutons n'apparaissent que si la carte montre les mêmes premier et dernier achats que la base. Après un refus « le prix a changé », l'onglet relit les prix. Le compteur « ☎ À négocier (N) » suit le filtre Fournisseur de l'onglet.
- **Pastille « ☎ À négocier (N) »** dans la rangée de pastilles de l'onglet (celle d'A87), juste après « Hausses seulement », même style que les autres ; cachée tant que rien n'est « À négocier » : ne garde que les articles dont la décision en cours est « À négocier ».
- **Export** : Réglages > Achats > Sauvegardes séparées > « Décisions sur les hausses » : tout l'historique (les décisions remplacées comprises, avec leur date de remplacement) ; comme les fichiers des onglets, aucune adresse e-mail : la personne s'écrit par son prénom. Sans la vue (043 pas installée), le fichier n'a que ses en-têtes et l'écran le dit ; la sauvegarde complète ne casse jamais pour cette table.
- **L'assistant** : `lister_hausses_achat` (lecture) et `decider_hausse_achat` (écriture, avec l'accord de la personne, après lui avoir montré les prix). Jamais n8n (`403 personne_obligatoire`).
- **Surcoût par fournisseur (idée 33, migration 049)** : l'outil `surcout_fournisseurs_achat` (lecture) dit combien la maison paie en trop chez chaque fournisseur sur un an, en deux montants (au dernier prix, puis au prix moyen sur N mois) : la somme des montants exacts de ses articles plus chers (pas la somme des cartes arrondies). Pour un seul fournisseur, il rend aussi les mois (payé en trop chaque mois, 0 sans achat) et les étapes du calcul. Un montant absent dit pourquoi : « 0 € (le moins cher) », « pas de comparaison », « aucun achat sur N mois », « pas disponible pour l'instant », « moins de 1 € ». Les écrans (colonne de Fournisseurs, fiche) viennent dans une PR suivante.
- **Absent chez les clients** : comme toute la porte de la base (ligne « Modules Achats : absents chez les clients » de Réglages > Déploiement).
- **Compteur du menu** : le chiffre jaune de « Hausses de prix » compte les hausses à traiter de poids A (`v_hausses_a_traiter`, migration 044).

## Négociation des hausses, partie 1 : la base et l'assistant (01/12/2026, migration 048)

Quand une hausse est décidée « À négocier », la personne note ensuite le résultat de son appel au fournisseur : **« J'ai obtenu un prix »** (le nouveau prix, plus bas que le prix de la décision, avec une date de fin facultative et une note) ou **« Refusé »**. Cette PR ne contient que la base et l'assistant ; **les écrans viennent dans la PR suivante** (écran « Négociations », fenêtre « Noter le résultat de la négociation »).

- **Une porte par action** : `POST /action/noter_resultat_decision` (décision, résultat, prix obtenu, date de fin, note), la même pour l'écran et l'assistant ; jamais n8n (`403 personne_obligatoire`). La base copie les prix d'avant (prix de la décision, prix moyen, mois couverts), refuse si la décision a changé depuis l'affichage (`decision_changee`), si le prix n'est pas plus bas (`prix_pas_plus_bas`) ou si la date de fin est passée. Un nouveau résultat archive l'ancien : rien n'est effacé.
- **États** (vue `v_negociations`) : À négocier (pas encore de résultat ; « en retard » après 14 jours), Négociée (prix obtenu en vigueur), Terminée (date de fin passée, ou décision changée avant le résultat), Refusée. « En jeu sur un an » : les économies d'une négociée, le surcoût d'une à négocier ou refusée, rien pour une terminée ; deux montants (au dernier prix, au prix moyen d'avant). Quand une donnée manque, la ligne le dit (« pas assez de données pour le calculer… »), elle ne disparaît jamais.
- **L'assistant** : `lister_negociations_achat` (lecture) et `noter_resultat_negociation_achat` (écriture, avec l'accord de la personne, après lui avoir montré l'article, le fournisseur et les prix). Mots communs à l'écran : `js/modules/achatscommun/negociations.js` (copié pour l'assistant) et lecteurs `negociations-donnees.js`.
- **Écart avec la décision Q23** : le retour « à traiter » d'une hausse après la date de fin du prix obtenu est repoussé (il demande de modifier `v_hausses_etat`, vue de 043).
- **Absent chez les clients** : comme toute la porte de la base.

## Nuit du 01/12/2026

- **Négociation des hausses** (migration 048 : table `resultats_decisions`, fonction `noter_resultat_decision`, 4 vues). Écrans : écran « Négociations », fenêtre « Noter le résultat de la négociation », cadre dans la fiche fournisseur, case « Dirigeant ». La fiche d'appel imprimable est retirée (décision de Jérôme du 02/12/2026) ; la négociation se prépare dans la fenêtre du groupe de Prix et hausses (un ancien lien `tableauachats/appel/…` arrive sur Prix et hausses). Le résultat s'écrit par la porte (`noter_resultat_decision`), comme pour l'assistant. La sauvegarde du module contient 7 tables et le menu complet a 25 entrées. Reste à faire : la partie 2 (bandeau rouge des Factures, « Contester »).
- **Idée 33** (migration 049 : 2 vues). Colonne « Surcoût sur un an » des Fournisseurs et bloc « Payé en trop, mois par mois » (écart d'aujourd'hui × quantité du mois).
- Comme 043, 044 et 047 : **absents chez les clients** (la porte de la base n'existe que chez l'espace pilote).
- Installées dans l'espace pilote le 01/12/2026 ; la porte du serveur est à redéployer (voir `docs/reprise-prochaine-session.md`).

## Ce qui n'est PAS fait

Liste vivante : `.github/A-FAIRE.md` (parties « modules Achats »). En bref :

- ouverture aux clients (réglage de la base par client, règle de la plateforme pour `base_parametres`, fonction du badge côté plateforme) ;
- essai de bout en bout avec un vrai badge (tout est testé avec un faux réseau) ;
- droit d'accès du compte de service dédié à la fonction du badge ;
- pastille « Destinataire » des factures (reste « indisponible ») ;
- favoris : la nouvelle table remplace les anciennes étoiles, qui sont à refaire.
- application Factures : modifier le nom, le SIREN, l'adresse et l'e-mail d'un fournisseur depuis sa fiche (aucune action serveur n'existe pour cela), historique d'IBAN avec « changé par qui », modification d'un article ; le bâtiment du village et le menu ouvrent encore la liste, pas l'appli.

Le rapport de fin de chantier est dans `docs/reprise-prochaine-session.md`.
