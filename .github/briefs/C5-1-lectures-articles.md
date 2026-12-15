# BRIEF C5-1 : trois outils de LECTURE des articles des Achats pour l'assistant (MCP)

Brief autonome (tu n'as pas accès aux specs : tout est ici). Vérifié contre `origin/main` au commit `8d28eeec` (15/12/2026). Dépôt PUBLIC `chevalier-ia-os`.

## 0. Règles de travail (à suivre à la lettre)

1. Lis d'abord `CLAUDE.md`, `docs/lecons-des-nuits.md`, `outils/base/REGLES.md` (parties « porte » et lectures).
2. Branche `claude/c5-1-lectures-articles` depuis `origin/main` (`git fetch` avant ; `git merge origin/main` avant d'ouvrir la PR).
3. **UN seul push final.** Tu ne fusionnes pas, tu ne poses pas l'étiquette `tests-complets`, tu n'armes pas l'auto-merge.
4. PR : titre « C5-1 : l'assistant lit les articles des Achats (3 outils de lecture) ». La description contient : « **Relecture Fable requise (serveur)** », « Absent chez les clients » (voir §7), « Décisions prises seul », « Écarts avec le brief » (ou « aucun »), ce que tu n'as pas pu vérifier avec le vrai système, 2 vérifications pour Jérôme, le cas vide et le cas d'erreur de chaque outil. « Captures : sans objet (aucun écran). »
5. Tests : **seulement les tests ciblés** (§9), puis `test:rapide` et `test:smoke`. Jamais la suite complète. `TESTS_DECALAGE` : jamais 2 ni 7.
6. Dépôt public : **aucun nom de client, de fournisseur ou de produit réel, aucun prénom** dans le code, les tests, les docs, la PR. Exemples inventés seulement (« Tuile plate 165 », « Négoce A », « Sable 0/4 en sac »). Exemples de prix : partir de 100 €.
7. **Aucune écriture** dans cette PR (ni SQL, ni action, ni outil d'écriture). **Aucune migration** : les droits existent déjà (§2). Si tu penses qu'une migration est nécessaire, ARRÊTE-TOI et écris-le dans la PR (le numéro réservé serait 102) : ne la crée pas seul.
8. Ne touche pas à : `functions/src/index.js` (un test fige la ligne `creerGestionnaire(...)` : `tests/statique.test.js`, test D6), `js/os/version.js`, le test de version, les captures, les écrans (`js/`).
9. Aucune question à Jérôme : un doute = un choix simple, écrit « Décision prise seul : … » dans la PR.
10. Pas de version téléphone (sans objet ici : aucun écran).

## 1. Le but

Le client dit à son assistant (Claude ou ChatGPT, branché par le MCP de sa maison) « fais le rapprochement des articles ». Pour comprendre, l'assistant doit pouvoir LIRE : les articles des fournisseurs, leur état, leurs prix, leurs unités, les lignes de facture d'un article, les suggestions de l'IA et les refus. Cette PR n'apporte que ces lectures. Les écritures (C5-2) viendront dans une autre PR : les descriptions ne promettent donc aucune écriture.

Vocabulaire (à respecter dans les descriptions) :
- **article de fournisseur** : une ligne de produit lue sur les factures d'un fournisseur (table `articles_fournisseur`) ;
- **article interne** : le produit de la maison qui réunit plusieurs articles de fournisseurs pour comparer leurs prix (table `articles_reference`) ; ce n'est PAS un « article du Catalogue de vente » (module Devis, outil `lister_articles_internes_vente`) ni un « ouvrage », ni l'ancien catalogue (`lister_articles`, `creer_article`) ;
- **contenu** : combien d'unités de l'article interne il y a dans ce qu'on achète (un sac de 25 kg dans un article interne en kg : contenu 25). La base garde un `coefficient` = 1 ÷ contenu. **L'assistant ne voit jamais le mot ni le champ « coefficient ».**

## 2. Ce qui existe (vérifié)

| Quoi | Où |
|---|---|
| Listes de lecture | `functions/src/base/porte-base.js` : `LECTURES_NAVIGATEUR`, `LECTURES_ASSISTANT` (sous-ensemble strict, verrouillé par des tests), `RPC_NAVIGATEUR` (contient déjà `liste_unites`), `RPC_ASSISTANT` (= `['demander_ticket_n8n']`) |
| Service de l'assistant | `functions/src/base/assistant-achats.js` (1 555 lignes) : `creerAssistantAchats`, `controler(email, 'lire')` (compte autorisé, AVANT la base), `transaction(email, lectureSeule, action, travail(lire, cx, catalogue, config))`, `lecteurAssistant` (refuse toute table hors `LECTURES_ASSISTANT`, colonnes nommées, tri obligatoire, 1 000 lignes par lecture), `lire.aColonne(vue, colonne)` (la vue existe-t-elle dans cette base ?), `lireTests(lire, idsFactures)` (factures de test, vue `v_factures_test`), constantes `AVERTISSEMENT`, `LIMITE_LISTE_DEFAUT` (50), `LIMITE_LISTE_MAX` (100), classe `ErreurAchats` |
| Modèle de lecture à imiter | `listerHausses` et `listerSurcoutFournisseurs` du même fichier (vues lentes lues en dernier, chacune dans un `try` ; base sans la vue = message, jamais d'erreur) |
| Outils MCP | `functions/src/mcp/outils/achats.js` : `OUTILS_ACHATS` (**45 outils** aujourd'hui), `PROFILS_LECTURE_ACHATS` (`lecture`, `ecriture`, `complet`), `service(contexte)`, constante `CONSIGNE`. Ce dossier est copié chez les clients : **aucun import de `base/` ni de `partage/`** (verrouillé par un test) |
| Logique de l'écran Articles (référence de cohérence) | `js/modules/achatsarticles/logique.js` : `etatArticle`, `construireListe`, `statistiquesLignes`, `prixRamene`, `comparerPrix` ; lectures de l'écran : `js/modules/achatsarticles/donnees.js` (`COLONNES`) |
| Contenu → coefficient | `functions/src/base/suggestions-articles-consigne.js` : `coefficientDepuisContenu` (1 ÷ contenu, 6 chiffres significatifs) |
| Faux `pg` des tests | `tests/_achats-essai.js` (`service`, `fausseBase`, `donneesDeBase`, `colonnesEnPlus`, `fonctions`) ; modèle de test : `tests/mcp-achats-surcout.test.js` et `tests/mcp-achats-lecture.test.js` |

Tables et vues (toutes déjà lisibles par le rôle Postgres `porte`, qui est aussi celui de l'assistant : **pas de migration**) :

| Relation | Colonnes à lire | Dans `LECTURES_ASSISTANT` ? |
|---|---|---|
| `articles_fournisseur` | `id, fournisseur_id, reference, designation, unite` (+ `nom_court` si la colonne existe : migration 062) | oui |
| `fournisseurs` | `id, nom` (+ `nom_court` si elle existe) | oui |
| `lignes_facture` | `id, facture_id, article_fournisseur_id, designation, reference_fournisseur, quantite, unite, prix_unitaire_ht, remise_pct, montant_ht, created_at` | oui |
| `factures` | `id, numero, statut, type_document, date_facture, created_at, etablissement_id` | oui |
| `etablissements_fournisseur` | `id, nom_agence, ville` | oui |
| `v_factures_test` | `facture_id` | oui |
| `v_articles_nature` (090) | `article_fournisseur_id, nature, raison` | oui |
| `v_reglages_achats` (044) | `periode_mois` | oui |
| `v_hausses_calcul_surcout` (047) | `COLONNES_CALCUL_SURCOUT` (déjà importé) | oui |
| `articles_reference` | `id, nom, unite_reference, actif` | **à ajouter** |
| `rapprochements_articles` | `article_fournisseur_id, article_reference_id, coefficient, valide_le, valide_par, suggere_par_ia` | **à ajouter** |
| `v_td_articles_poids` (035, 044 ; LENTE) | `article_fournisseur_id, achete_ht_12_mois, nb_factures_12_mois, poids` | **à ajouter** |
| `v_refus_rapprochements` (040) | `article_fournisseur_id, article_reference_id, refuse_par, refuse_le, par_ou` | **à ajouter** |
| `v_suggestions_ia_raisons` (090) | `article_fournisseur_id, article_reference_id, raison_ia, confiance_ia` | **à ajouter** |
| fonction `liste_unites()` (009, 095) | rend un tableau de textes | **à ajouter à `RPC_ASSISTANT`** |

**À NE PAS ouvrir** : `v_prix_articles`, `v_td_prix_lignes`, `v_hausses_surcout_lignes`, `articles_vente_references` (les deux premières et la dernière ne sont pas nécessaires ; `articles_vente_references` et `v_prix_articles` ne sont pas dans `LECTURES_NAVIGATEUR` : les ajouter casserait la règle « l'assistant lit un sous-ensemble de l'écran »). Aucune table `suggestions_ia_*`, `suggestions_refusees*`, `*_tous`.

Isolation entre espaces : rien à coder. L'espace vient du secret de la porte (`set_config('app.espace_id')` dans la transaction) et les vues sont en `security_invoker` : un identifiant d'un autre espace ne rend aucune ligne → « introuvable ». Ne JAMAIS accepter un espace, un e-mail ou un rôle dans les arguments d'un outil (schémas stricts).

## 3. Les fichiers à toucher

1. `functions/src/base/porte-base.js` : ajouter les 5 relations à `LECTURES_ASSISTANT` (avec un commentaire « C5-1 : lues par lister_articles_achat, lire_article_interne_achat ») ; `RPC_ASSISTANT` devient `['demander_ticket_n8n', 'liste_unites']` (**garder `demander_ticket_n8n` en premier** : `assistant-achats.js` lit `RPC_ASSISTANT[0]`). Corriger les commentaires devenus faux (« pas pour l'assistant » sur `v_refus_rapprochements`, « La seule fonction de la base que l'assistant appelle »).
2. **Nouveau** `functions/src/base/assistant-articles.js` : une fabrique `creerLecturesArticles({ controler, transaction, lireTests, journal })` qui rend `{ listerArticlesAchat, lireLignesArticleAchat, lireArticleInterneAchat }`. Aucune requête SQL écrite à la main : seulement `lire(...)` du lecteur, et `sqlRpc` / `resultatRpc` (de `porte-requetes.js`) pour `liste_unites`, en nommant la fonction par `RPC_ASSISTANT` (jamais un nom venu d'un argument).
3. `functions/src/base/assistant-achats.js` : appeler la fabrique dans `creerAssistantAchats` et ajouter les trois méthodes à l'objet rendu (elles arrivent ainsi dans `contexte.achats()` sans toucher `index.js`). Mettre à jour l'en-tête (garde-fou 3).
4. `functions/src/mcp/outils/achats.js` : les 3 outils (ou un fichier voisin `functions/src/mcp/outils/achats-articles.js` importé par `achats.js`, comme `recherche-achats.js` ; sans import de `base/`). Les placer dans `OUTILS_ACHATS` **juste après `lancer_suggestions_articles_achat` et avant `lire_reglages_ia`** (des tests lisent la fin de la liste et ce qui suit `lire_reglages_ia`). `profils: [...PROFILS_LECTURE_ACHATS]`, `stricte: true`.
5. **Nouveau** `tests/mcp-achats-articles.test.js`, **à ajouter à la liste `test:fonctions` de `tests/package.json`** (juste après `mcp-achats-surcout.test.js`) : un fichier absent des listes ne tourne jamais sur GitHub.
6. Tests existants à mettre à jour (ils deviennent rouges sinon ; ne supprime et ne désactive aucun test, change la valeur attendue et le commentaire) :
   - `tests/mcp-achats-lecture.test.js`, test « B5 » : la liste exacte de `LECTURES_ASSISTANT` (+ les 5 relations) et `RPC_ASSISTANT` (`['demander_ticket_n8n', 'liste_unites']`) ;
   - `tests/base-porte-action.test.js`, test « A75-1 » : l'assistant lit désormais `v_td_articles_poids` ;
   - `tests/base-porte.test.js` (vers la ligne 344) : l'assistant lit désormais `v_refus_rapprochements` ;
   - `tests/suggestions-articles-porte.test.js`, test « S19 » : l'assistant lit désormais `v_suggestions_ia_raisons` (toujours jamais les tables des passes ni des coûts) ;
   - le compteur d'outils **45 → 48** : `tests/achats-iban-reconnu.test.js`, `tests/ecarts-lecture-mcp.test.js` (titre « RA16 » et valeur), `tests/erreurs-connues-mcp.test.js` (titre « RBJ9 » et valeur), `tests/mcp-achats-correction.test.js`, `tests/mcp-achats-test.test.js`, `tests/regles-ia-mcp.test.js` ;
   - `tests/mcp-achats-contestations.test.js`, test « S11 » : la liste complète des noms, dans l'ordre (les 3 nouveaux après `lancer_suggestions_articles_achat`).
   - Avant le push : `grep -rn "OUTILS_ACHATS.length\|RPC_ASSISTANT\|LECTURES_ASSISTANT" tests/` pour ne rien oublier.
7. `docs/modules-achats.md` : un paragraphe court (les 3 outils, ce qu'ils lisent, « lecture seule ») ; puis `node scripts/wiki/construire.js` et commit de `wiki/` dans le même push. `.github/A-FAIRE.md` : une ligne « C5-1 : outils absents chez les clients (pas de `functions/src/base/` dans `functions-plateforme/`) ; C5-2 et C5-3 à venir ; nombre d'articles du Catalogue de vente reliés et total de surcoût d'un article interne : pas encore rendus ».

## 4. Outil L1 : `lister_articles_achat`

**Ce qu'il rend** : les articles de fournisseurs de la maison, chacun avec son état et, s'il en a un, son article interne. Même contenu que la table « Tous les articles » de l'écran.

**Arguments** (tous facultatifs, schéma strict) :
| Argument | Valeurs |
|---|---|
| `etat` | `a_rapprocher`, `suggere`, `valide` (les MÊMES identifiants que l'écran : `ETATS` de `logique.js`) |
| `nature` | `article` (défaut : comme l'écran, les lignes de frais et de charges pas encore traitées sont masquées), `frais`, `charge`, `toutes` |
| `poids` | `A`, `B`, `C` |
| `texte` | 2 à 80 caractères, cherché sans casse ni accents dans la désignation, le nom court, la référence et le nom de l'article interne |
| `fournisseur` | 2 à 80 caractères, contenu dans le nom ou le nom court du fournisseur |
| `articleInterneId` | uuid : seulement les articles (validés ou suggérés) de cet article interne |
| `avecRefus` | vrai : seulement les articles qui ont un refus en cours |
| `limite`, `page` | 1 à 100 (défaut 50) ; page 1, 2… |

**État d'un article = la règle de l'écran, mot pour mot** (`construireListe` + `etatArticle`) : lien avec `valide_le` → `valide` ; lien non validé dont l'article interne a AU MOINS 2 liens en cours → `suggere` ; sinon → `a_rapprocher` (une suggestion seule sur son article interne n'est pas une suggestion). **Un refus n'est pas un état** (décision du 29/11/2026 : un article dont la suggestion a été refusée est libre) : il apparaît dans le champ `refus`.

**Par article** : `articleFournisseurId`, `designation`, `nomCourt`, `reference`, `unite` (lue sur les factures), `fournisseurId`, `fournisseur`, `fournisseurNomCourt`, `etat`, `nature` (`article`, `frais`, `charge`) et `natureRaison`, `poids` (`A`/`B`/`C`), `depensePeriode`, `nbFacturesPeriode`, `dernierPrix`, `dernierPrixLe`, `articleInterne` (`{ id, nom, unite, nbArticles }` ou `null`), `contenu` (= 1 ÷ coefficient, `Number((1 / coefficient).toPrecision(6))`, l'inverse exact de `coefficientDepuisContenu`), `prixRamene` (= dernier prix × coefficient, comme `prixRamene` de l'écran), `suggestion` (`{ raison, confiance, aConfirmer }` ou `null` ; `aConfirmer` = la raison commence par « À confirmer »), `refus` (liste, vide s'il n'y en a pas : `{ articleInterneId, articleInterneNom, refusePar, refuseLe, parOu }`).

**En tête de réponse** : `articles`, `total` (après filtres), `page`, `limite`, `incomplet` (vrai s'il reste des pages OU si une lecture a été coupée, avec `raisonIncomplet`), `periodeMois` (de `v_reglages_achats`, 12 sans la vue), `unitesPermises` (liste de `liste_unites()`), `message` (une phrase), `avertissement: AVERTISSEMENT`.

**Dernier prix** : même règle que `statistiquesLignes` de l'écran (prix = montant HT ÷ quantité ; facture acceptée, type `facture`, quantité > 0 ; la plus récente par date de facture, sinon date de réception, puis identifiant de ligne), **moins les factures de test** (`lireTests`). Il n'est lu QUE pour les articles de la page rendue (`lignes_facture` filtrée par `article_fournisseur_id in (…)`, puis `factures` par identifiants).

**Tri** : dépense de la période décroissante, puis désignation, puis identifiant ; sans le poids : désignation puis identifiant. Toujours stable.

**Bornes (jamais une liste coupée en silence)** :
- chaque table lue en entier l'est par pages de 1 000, 10 pages au plus ; au-delà : `incomplet: true` et `raisonIncomplet: 'Liste trop longue pour être lue en entier : précise un filtre.'` ;
- lignes des articles de la page : 5 pages de 1 000 au plus ; au-delà, `dernierPrix: null` pour les articles concernés, avec la raison.

**Donnée manquante = `null` + une raison** (champ `raison…` à côté, jamais un champ qui disparaît) :
| Cas | Champ | Raison |
|---|---|---|
| Vue du poids absente (base sans 035) | `poids`, `depensePeriode` | « Poids pas encore possible avec cette base. » |
| Vue du poids en panne ou trop lente (lue en DERNIER, dans un `try`) | idem | « Poids indisponible pour l'instant. » ; le filtre `poids` répond alors par un message clair, pas par une liste vide |
| Aucun achat compté | `dernierPrix`, `dernierPrixLe`, `prixRamene` | « Aucun achat accepté pour cet article. » |
| Article sans article interne | `contenu`, `prixRamene` | « Pas rapproché. » |
| Vues 040 ou 090 absentes | `refus: []`, `suggestion: null`, `nature: 'article'` | `message` le dit une fois (« Refus et raisons des suggestions pas encore installés dans cette base. ») |
| `liste_unites` absente du catalogue | `unitesPermises` | « Liste des unités illisible. » |

## 5. Outil L2 : `lire_lignes_article_achat`

Décision de Jérôme du 15/12/2026 : l'assistant peut lire les lignes de facture d'**UN** article de fournisseur : **24 mois au plus, 50 lignes au plus (les plus récentes), sans les factures de test**. (Les achats ligne par ligne de TOUS les articles restent interdits : n'ouvre pas `v_hausses_surcout_lignes`.)

**Arguments** : `articleFournisseurId` (uuid, obligatoire), `limite` (1 à 50, défaut 50). Rien d'autre.

**Lectures** (toutes déjà permises, aucune vue nouvelle) : `articles_fournisseur` (l'article existe dans cet espace, sinon `ErreurAchats('Article introuvable.')`, même phrase pour un identifiant d'un autre espace) ; `lignes_facture` filtrée `article_fournisseur_id = eq`, quantité > 0, tri `created_at.desc, id`, 5 pages de 1 000 au plus ; `factures` de ces lignes (acceptée, type `facture`) ; `v_factures_test` (retirer) ; `etablissements_fournisseur` (agence) ; `fournisseurs`.

**Fenêtre** : date de la ligne = date de la facture, sinon date de réception (heure de Paris) ; gardées si la date est dans les 24 derniers mois (heure de Paris, `maintenant` injecté pour les tests) ; triées de la plus récente à la plus ancienne, puis identifiant de ligne ; coupées à `limite`.

**Réponse** : `article` (`{ articleFournisseurId, designation, nomCourt, reference, unite, fournisseur }`), `lignes` (par ligne : `ligneId`, `factureId`, `numeroFacture`, `date`, `agence`, `ville`, `designation` et `reference` lues sur CETTE ligne, `quantite`, `unite` facturée, `prixUnitaireHt`, `remisePct`, `montantHt`, `prixNet` = montant ÷ quantité), `total` (lignes dans la fenêtre), `incomplet` (vrai si `total > lignes.length` ou si la lecture a été coupée, avec `raisonIncomplet`), `periodeMois: 24`, `depuis` (date), `message`, `avertissement`.

Cas vide : `lignes: []`, `message: 'Aucun achat accepté de cet article sur 24 mois.'`. Agence inconnue : `agence: null`, `raisonAgence: 'Agence non renseignée sur la facture.'`.

## 6. Outil L3 : `lire_article_interne_achat`

**Arguments** : `articleInterneId` (uuid, obligatoire).

**Lectures** : `articles_reference` (sinon `ErreurAchats('Article interne introuvable.')`) ; `rapprochements_articles` filtrée `article_reference_id = eq` ; `articles_fournisseur`, `fournisseurs` ; dernier prix de chaque membre (la MÊME fonction que L1) ; `v_suggestions_ia_raisons` ; `v_hausses_calcul_surcout` filtrée sur les membres (en dernier, dans un `try`, avec les aides déjà importées par `assistant-achats.js` : `lireCalcul`, `raisonsSurcout`, `raisonsHorsCalcul`, exactement comme `listerHausses`).

**Réponse** :
- `articleInterne` : `{ id, nom, unite, actif }` ;
- `membres` (validés ET suggérés, comme l'arbre de l'écran) : `articleFournisseurId`, `designation`, `nomCourt`, `reference`, `unite`, `fournisseur`, `etat` (`valide` ou `suggere`), `contenu`, `dernierPrix`, `dernierPrixLe`, `prixRamene`, `moinsCher` (vrai / faux), `ecartPct` (par rapport au moins cher), `suggestion`, `surcoutAn`, `surcoutAnMoyen`, `raisonSurcoutAn`, `raisonSurcoutAnMoyen` ;
- comparaison des prix ramenés : la règle de `comparerPrix` de `logique.js` (au moins 2 prix > 0 ; écart = (prix − min) ÷ min × 100 ; en dessous de 0,05 % les prix sont dits égaux). Un seul prix : `moinsCher: false`, `ecartPct: null`, raison « Un seul prix connu : rien à comparer. » ;
- `surcoutAnTotal: null`, `raisonSurcoutAnTotal: 'Le total de l’article interne se lit à l’écran des Articles.'` (**Décision prise seul à écrire dans la PR** : l'écran calcule ce total avec des garde-fous qui ne sont pas côté serveur ; on ne rend pas un chiffre qui pourrait différer de l'écran) ;
- `nbArticlesVenteRelies: null`, `raisonNbArticlesVenteRelies: 'Pas encore disponible.'` (la table des liens du Catalogue de vente n'est pas ouverte à l'assistant des Achats ; prévu avec le changement d'unité, plus tard) ;
- `notes: null`, `raisonNotes: 'Les notes des articles internes ne sont pas encore installées.'` ;
- `message`, `avertissement`.

## 7. Règles communes aux trois outils

1. **Lecture seule** : `controler(email, 'lire')` puis `transaction(email, true, …)`. Un compte hors `comptes_autorises`, ou sans e-mail (jeton fixe), est refusé AVANT toute ouverture de la base (`MESSAGE_ACCES_REFUSE`).
2. **Profils** : `lecture`, `ecriture`, `complet` (le profil du jeton limite ; il n'y a pas de rôle par compte).
3. **Service absent** (chez les clients, `functions-plateforme/` n'a pas `functions/src/base/`) : l'outil répond `MESSAGE_ACHATS_PAS_BRANCHES` par `service(contexte)`, comme les autres. À écrire dans la PR : « Absent chez les clients : les trois outils existent dans le catalogue copié mais répondent “Les achats ne sont pas branchés sur ce serveur.” ; raison : la base des achats n'est pas branchée sur la plateforme clients. »
4. **Données = données** : chaque réponse porte `avertissement: AVERTISSEMENT` ; chaque description contient `CONSIGNE`.
5. **Jamais** dans une réponse : le champ ou le mot `coefficient`, un e-mail autre que ceux déjà rendus par la base (`refusePar`), le texte d'une erreur `pg`, un nom de table.
6. **Journal** : `action`, `statut`, `code` seulement (jamais une désignation, un prix, un e-mail).
7. **Aucune règle métier nouvelle** : l'état, le dernier prix, le prix ramené et la comparaison reprennent les règles de l'écran ; un test compare le résultat du serveur à celui des fonctions de `js/modules/achatsarticles/logique.js` sur le même jeu (les tests peuvent importer ce fichier ; le serveur, lui, ne l'importe pas : n'ajoute aucune copie dans `scripts/preparer-fonctions.js`).

## 8. Les descriptions (l'intelligence est chez nous, pas dans des instructions à coller)

Français simple, phrases courtes, aucun prénom, aucun nom réel. Chaque description dit « Lecture seule : rien n'est modifié. » et contient `CONSIGNE`. À répartir dans les trois descriptions (l'essentiel dans `lister_articles_achat`) :
1. Le vocabulaire du §1 (article de fournisseur, article interne, à ne pas confondre avec `lister_articles_internes_vente`, `lister_articles`, `creer_article`, ni avec un ouvrage).
2. Des calibres différents (0/2, 0/4, 0/16) ou des références de marque différentes ne vont jamais dans le même article interne : le dire à la personne.
3. Avant de proposer un contenu : regarder l'unité lue ET les quantités de plusieurs lignes avec `lire_lignes_article_achat` (exemple : une quantité de 0,6 à 100 € l'unité est sans doute un prix au cent).
4. Toujours parler de CONTENU (combien d'unités de l'article interne dans ce qu'on achète), jamais de coefficient.
5. Une hypothèse non prouvée se dit comme une hypothèse.
6. Une ligne qui n'est pas un matériau (éco-contribution, transport, ligne sans désignation) : `choisir_nature_article_achat` (frais ou charge), jamais un article interne.
7. `lancer_suggestions_articles_achat` est payant : accord de la personne avant.
8. Pour l'instant, le rapprochement lui-même se fait à l'écran des Articles : l'assistant propose, la personne valide à l'écran. (Ne promets aucun outil d'écriture.)

## 9. Critères d'acceptation (un test par critère, le nom du test commence par le numéro)

Tests dans `tests/mcp-achats-articles.test.js` sauf mention. Jeu inventé, adresses en `exemple.test`.

| N° | Critère observable |
|---|---|
| C1 | Les 3 outils sont dans `OUTILS_ACHATS` (48 outils), après `lancer_suggestions_articles_achat` et avant `lire_reglages_ia`, `stricte`, profils = `lecture`, `ecriture`, `complet` ; un argument inconnu (`email`, `espace`) est refusé par le schéma |
| C2 | Compte non autorisé, e-mail vide ou absent : refus `MESSAGE_ACCES_REFUSE`, base jamais ouverte, zéro requête (les 3 outils) ; service absent : `MESSAGE_ACHATS_PAS_BRANCHES` |
| C3 | Les 3 outils ne lisent que des relations de `LECTURES_ASSISTANT` (`base.tablesLues()`), en transaction en lecture seule, rôle `porte`, espace du secret ; le lecteur refuse toujours `favoris_os`, `suggestions_refusees`, `articles_vente_references`, `v_td_prix_lignes`, `v_hausses_surcout_lignes` |
| C4 | `LECTURES_ASSISTANT` contient les 5 relations nouvelles et reste un sous-ensemble de `LECTURES_NAVIGATEUR` ; `RPC_ASSISTANT` = `['demander_ticket_n8n', 'liste_unites']` ; aucun outil ne prend un nom de fonction en argument |
| C5 | L1 rend des articles rapprochés ET des articles seuls ; l'état de chaque article est identique à celui de `construireListe` (écran) sur le même jeu, y compris « suggestion seule sur son article interne = a_rapprocher » et « refus = a_rapprocher + champ `refus` rempli » |
| C6 | L1 : contenu 25 pour un coefficient 0,04 ; `prixRamene` = 4 € pour un dernier prix de 100 € ; aucune clé `coefficient` dans la réponse des 3 outils (parcours récursif du JSON) |
| C7 | L1 : chaque filtre (`etat`, `nature`, `poids`, `texte` sans accents, `fournisseur`, `articleInterneId`, `avecRefus`) rend exactement les articles attendus ; par défaut un frais non traité est masqué, `nature: 'frais'` le montre |
| C8 | L1 : `limite` 50 par défaut, 100 au plus ; page 2 rend la suite ; `total` exact ; `incomplet` vrai tant qu'il reste des pages ; au-delà de la borne de lecture : `incomplet` vrai avec `raisonIncomplet` |
| C9 | L1 : dernier prix = celui de `statistiquesLignes` (écran) sur le même jeu sans facture de test ; une facture de test plus récente ne change pas le dernier prix ; un avoir et une facture non acceptée ne comptent pas |
| C10 | L1 : bases anciennes : sans 035 (poids `null` + raison), sans 040 (`refus: []`), sans 090 (`suggestion: null`, nature `article`), sans 062 (`nomCourt: null`) : jamais d'erreur ; poids en panne : la liste sort quand même, poids `null` + raison |
| C11 | L1 : `unitesPermises` = ce que rend `liste_unites()` ; fonction absente : `null` + raison |
| C12 | L2 : 51 lignes dans la fenêtre → 50 rendues, les plus récentes, `incomplet` vrai, `total` 51 ; une ligne de plus de 24 mois, une ligne d'une facture de test, d'un avoir, d'une facture refusée : absentes ; seulement les lignes de l'article demandé |
| C13 | L2 : identifiant inconnu (ou d'un autre espace : la base ne rend rien) → « Article introuvable. » sans détail ; identifiant non uuid refusé par le schéma ; cas vide : `lignes: []` + message ; agence absente : `null` + raison |
| C14 | L3 : membres validés et suggérés ; `moinsCher` et `ecartPct` identiques à `comparerPrix` (écran) sur le même jeu ; un seul prix : rien à comparer + raison ; surcoûts par membre identiques à ceux de `lister_hausses_achat` pour le même article ; vue du surcoût absente ou en panne : `null` + raison, jamais d'erreur |
| C15 | L3 : `surcoutAnTotal`, `nbArticlesVenteRelies` et `notes` valent `null` avec leur raison ; article interne inconnu → « Article interne introuvable. » |
| C16 | Descriptions : « Lecture seule », `CONSIGNE`, les mots « contenu », « calibre », « article interne », « Catalogue de vente » ; pas le mot « coefficient » ; pas de promesse d'écriture ; `annotationsDe` les classe en lecture ; chaque réponse porte `avertissement` |
| C17 | (`tests/mcp-achats-filtre.test.js` ou le nouveau fichier) Un jeton de profil `lecture` voit les 3 outils dans une maison qui liste `achatsfactures` ; une maison sans `achatsfactures` ne les voit pas |
| C18 | Les tests existants mis à jour du §3.6 passent (aucun test supprimé, ignoré ou désactivé) |

## 10. Tests à lancer (dans cet ordre, depuis `tests/`)

```
cd tests
npm run test:module mcp-achats-articles
npm run test:module mcp-achats
npm run test:module base-porte
npm run test:module suggestions-articles
npm run test:module achats-iban-reconnu
npm run test:module ecarts-lecture-mcp
npm run test:module erreurs-connues-mcp
npm run test:module regles-ia-mcp
npm run test:rapide
npm run test:smoke
```
Une seule suite à la fois. Ce qui dépasse 2 minutes : en arrière-plan. La suite complète tourne sur GitHub : ne la lance pas, ne l'attends pas.

## 11. Ce que la PR doit dire qu'elle n'a pas vérifié

- La durée réelle de `lister_articles_achat` sur une vraie base (la vue du poids est lente : plusieurs secondes).
- L'isolation entre espaces n'est pas rejouée ici (faux `pg`) : elle repose sur la sécurité par ligne de la base, déjà prouvée par les tests SQL existants (`outils/base/tests/`), non modifiés.
- Le parcours réel avec un assistant branché (à faire par la session principale sur la base d'essai).

## 12. Décisions prises pour ce brief (à recopier dans la PR, section « Décisions prises seul »)

1. États = ceux de l'écran (`a_rapprocher`, `suggere`, `valide`) ; « refusé » n'est pas un état mais un champ `refus` ; « frais » et « charge » sont une `nature`.
2. Liste à plat des articles de fournisseurs, chacun avec son article interne (pas de lignes « article interne » à part) ; le filtre `texte` cherche aussi dans le nom de l'article interne.
3. Contenu rendu avec 6 chiffres significatifs (l'inverse exact de `coefficientDepuisContenu`).
4. L2 lit `lignes_facture` + `factures` (déjà ouvertes) : aucune vue nouvelle.
5. L3 : pas de total de surcoût, pas de compte des articles du Catalogue de vente, pas de notes : `null` + raison.
6. Aucune migration.
