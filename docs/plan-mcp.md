# Plan : serveur MCP, audit, sauvegardes et pièces jointes de Chevalier IA OS

Rédigé le 02/10/2026 en mode plan, **approuvé par Jérôme le 02/10/2026**. Ce document complète `cahier-mcp.md` (qui reste la source de vérité du besoin) ; en cas de contradiction, les décisions de la section 2 prévalent sur le cahier. Branche de travail : `mcp`, créée à partir de `main` (voir l'écart 6 de la section 3). Aucune étape de code n'est commencée : ce document est l'étape 0.

## 0. Lexique en une phrase par notion

- **MCP** : un langage commun qui permet à un outil d'IA d'appeler les « outils » d'un serveur (chercher une affaire, ajouter une note…).
- **Cloud Function** : un petit programme hébergé par Google qui ne tourne et ne coûte que quand on l'appelle.
- **Jeton** : une longue clé secrète que chaque client (Hermes, Claude Code) envoie pour prouver qui il est ; **empreinte** = son résumé irréversible, seul à être gardé côté serveur.
- **Secret Manager** : le coffre-fort de Google pour les secrets.
- **Audit** : un journal écrit à chaque modification, avec une copie de l'état d'avant pour pouvoir restaurer.
- **Émulateur** : une copie de Firestore/Auth qui tourne sur ordinateur, pour tester sans toucher aux vraies données.
- **PITR** (récupération à un instant donné) : Google garde chaque minute des 7 derniers jours de ta base et peut la remettre dans l'état d'une minute précise.
- **TTL** : une règle Google qui supprime automatiquement un document à une date donnée.
- **OAuth / jeton de rafraîchissement** : l'autorisation que tu donnes une fois à l'appli pour agir dans ton Drive ; le jeton de rafraîchissement permet d'obtenir des clés d'une heure sans te redemander.
- **Rôle IAM** : un droit nommé dans la console Google qu'on accorde à un compte (ici le compte de service du déploiement).

## 1. Contexte

Chevalier IA OS devient ton CRM (tu quittes Notion). Claude Code (Mac) et des agents (premier : bibliothécaire Hermes Agent sur ton VPS) doivent lire et écrire dans Firestore avec les mêmes règles que l'écran, avec une trace de chaque action. L'appli doit aussi joindre des documents à une affaire par lien ou téléversement vers ton Drive, depuis le téléphone.

## 2. Mes réponses de la phase 0 (elles prévalent sur le cahier)

| Sujet | Décision |
|---|---|
| Région, adresse | Fonctions à **Paris (europe-west9)**, adresse **`https://chevalier-ia-os.web.app/mcp`** par réécriture Hosting ; repli : adresse directe de la fonction |
| Droits | **Bibliothécaire** : lecture, écriture, pièces jointes, sauvegarde, **sans suppression ni restauration** ; **Claude Code** : tout *(noms actuels : `ecriture` / `complet`, PR 549)* |
| Acteur | Deux champs : `auteur` (ex. `hermes-bibliothecaire`) et `via` (`mcp`) ; le fil affiche « hermes-bibliothecaire · via MCP » |
| Nouveaux utilisateurs | Liste dans le code **et** dans les règles (deux endroits), règles publiées par toi |
| Sauvegardes | JSON **hebdomadaire**, gardé **12 semaines**, déposé dans Drive ; en plus copies Google **quotidiennes gardées 7 jours** et PITR |
| Budget | **5 €/mois**, alertes à 50 / 90 / 100 % ; 3 instances au plus ; plafonds d'écriture par jeton |
| Téléphone | **Jeton Drive fourni par la fonction** (pas d'écran Google sur le téléphone) ; le consentement direct reste un repli |
| Jetons | Un secret Secret Manager (`MCP_JETONS`) contenant les **empreintes**, jamais le jeton en clair |
| Audit | Traces illimitées sans contenu ; **copies « avant » effacées après 90 jours** (TTL) |
| Tests sur PR | **Oui**, workflow `tests.yml` (18/10/2026) |

## 3. Écarts trouvés (cahier, code, consignes) et ce que je propose

1. **La couche métier n'est pas que `logique.js`.** Les enchaînements (création d'une affaire avec événement et organisation héritée, suppression en cascade, estampilles `creeLe/modifiePar`) sont écrits dans `js/modules/crm/donnees.js`, qui utilise le SDK navigateur (imports `https://www.gstatic.com/...`) et le cache `etat` de l'écran : inutilisable côté serveur. Réécrire cette orchestration dans les fonctions serait précisément dupliquer des règles. **Proposition** : extraire ces enchaînements en fonctions pures dans `logique.js` (comme `planSuppressionPersonne` l'est déjà), et les faire utiliser par `donnees.js` ET par les fonctions. Les 98 parcours Playwright existants prouvent que l'écran n'a pas régressé.
2. **Les règles Firestore : une règle plus précise ne l'emporte pas sur le joker.** Dans Firestore, si deux blocs correspondent, il suffit qu'un seul autorise. Ajouter un bloc `crm_audit` en lecture seule à côté du joker actuel ne protégerait rien. Le texte proposé (section 5.5) exclut explicitement l'audit du joker.
3. **« Audit écrit avant le succès » (cahier) et « audit écrit même si l'écriture échoue » (tes tests)** : un seul lot atomique écrirait les deux ou aucun. Je retiens un journal en deux temps (section 5.2).
4. **RGPD** : une copie « avant » garde les données d'une personne supprimée. Les copies sont donc dans une collection à part avec expiration à 90 jours.
5. **Cahier** : « `functions/coeur/` » et roadmap : « dossier `mcp/` ». Je retiens **`functions/`**.
6. **Branche** : tu demandes `mcp` à partir de `idees-2-1`. La PR #3 est fusionnée : `main` (870696f) contient les mêmes documents plus le commit de fusion. Je propose de créer `mcp` **à partir de `main`**. L'outil GitHub affiche `merged: false` pour les PR #1, #2 et #3 alors que #1 et #2 sont bien dans `main` : ce champ n'est pas fiable ici, `main` contient `cahier-mcp.md` et fait foi.
7. **Ma copie locale du dépôt est en retard** : `docs/cahier-mcp.md` et `docs/roadmap.md` n'y sont pas ; je les ai lus sur GitHub (`main`). Un `git fetch` sera nécessaire après approbation.
8. **Node 20** : arrêt des fonctions Node 20 prévu le **30/10/2026** (dans 28 jours). On utilise **Node 22** (pris en charge jusqu'au 31/10/2028). Ton README annonce « Node 20 ou plus » : à passer à 22.
9. **`firestore.rules`** : le test D3 compare le fichier au bloc du cahier (section 11.4) et D4 exige « deux `match` ». Modifier les règles impose d'adapter ces deux tests et la section 11.4 du cahier 2.0.
10. **La règle « aucun `package.json` hors de `tests/` » (D4) et « pas de Cloud Function » (D4, README, cahier 11.2)** sont à lever explicitement.
11. **`proprietaire` d'une affaire** vaut `ctx.auteur` : une affaire créée par un agent aurait `proprietaire = "hermes-bibliothecaire"`. Par défaut, je mettrai ton e-mail comme propriétaire (paramètre facultatif pour en choisir un autre). *Réglé en 2.16.1 : l'e-mail de la personne connectée, voir `mcp-clients.md`.*
12. **Export JSON actuel** : il convertit les dates en texte ISO ; ce n'est donc pas un format de restauration direct. La restauration d'un JSON passe par un script qui reconvertit les dates ; la vraie restauration reste celle de Google (copies planifiées, PITR).
13. **Documentation consultée** : le proxy de cette session bloque `firebase.google.com`, `docs.cloud.google.com`, `modelcontextprotocol.io` et le site Hermes. J'ai donc vérifié via GitHub (sources de `firebase-tools`, docs de Hermes sur `main`, spécification MCP) et des recherches ; chaque point non confirmé est marqué **[à confirmer]** et testé par le prototype ou au premier déploiement.

## 4. Architecture retenue et alternatives écartées

**Retenu** : une Cloud Function HTTP 2e génération (`mcp`, Node 22, Paris, 3 instances au plus) = serveur MCP « Streamable HTTP » sans session (chaque appel est indépendant), derrière `https://chevalier-ia-os.web.app/mcp`. Elle vérifie le jeton, applique la couche métier partagée, écrit l'audit, répond. Une seconde fonction `jetonDrive` remet à l'appli un jeton Drive d'1 h. Même dépôt, même fusion sur `main`.

**Écarté** (une phrase chacun) :
- *Serveur sur le Mac ou le VPS* : une machine de plus à surveiller, et ton Mac éteint coupe les agents.
- *1re génération des fonctions* : plus de Node 22, limites plus basses, en voie d'abandon.
- *Écrire dans Firestore avec une clé de compte de service sur chaque client* : une clé qui circule sur des machines, sans règle métier ni audit central.
- *Un jeton Firebase Auth par agent* : les agents ne sont pas des comptes Google ; les règles actuelles ne les accepteraient pas.
- *Serveur sur Cloud Run à part* : même effet, mais deux endroits à déployer ; le cahier impose « un seul déploiement ».
- *n8n comme passerelle* : utile pour d'autres usages, mais n'applique pas `logique.js` ; piste REST « plus tard » du roadmap.

**Sécurité du point d'entrée** [à confirmer] : l'invocation doit être publique côté Google (pas de compte Google pour Hermes) ; la porte est le jeton. Je refuse toute requête avec un en-tête `Origin` inconnu (exigence de la spécification MCP contre les attaques par navigateur) et toute méthode autre que `POST`.

## 5. Contenu technique

### 5.1 Arborescence et modifications

```
functions/                      (nouveau, jamais publié avec le site)
  package.json                  {"type":"module","engines":{"node":"22"}}, versions figées
  package-lock.json
  src/index.js                  exporte mcp et jetonDrive
  src/mcp/serveur.js            protocole MCP (SDK officiel, version figée à l'étape 2 après vérification)
  src/mcp/outils/*.js           un fichier par famille d'outils (lecture, ecriture, suppression, sauvegarde, audit, pieces-jointes)
  src/securite/jetons.js        lecture du secret, empreinte, comparaison à temps constant, droits par outil
  src/securite/limites.js       débit et plafonds
  src/securite/journaux.js      journal sûr (liste blanche de champs)
  src/coeur/operations.js       exécute les « plans » de logique.js avec le SDK d'administration
  src/coeur/audit.js            journal en deux temps, restauration
  src/drive/client.js           Drive côté serveur, jeton de rafraîchissement
  partage/logique.js            COPIE GÉNÉRÉE de js/modules/crm/logique.js (ignorée par git)
scripts/preparer-fonctions.js   copie logique.js vers functions/partage/ (lancé par « predeploy »)
outils/creer-jeton.js           génère un jeton (hors ligne) et l'empreinte à coller dans Secret Manager
outils/autoriser-drive.js       obtient une fois le jeton de rafraîchissement Drive (tu le lances sur ton Mac)
outils/prototype-drive.js       prototype de l'étape 1
outils/restaurer-export.js      réimporte un export JSON (dates reconverties)
docs/plan-mcp.md, docs/branchement-mcp.md
.github/workflows/firebase-hosting.yml   étendu (5.10)
```

**`firebase.json`** : ajouter `"functions": [{ "source": "functions", "codebase": "default", "runtime": "nodejs22", "predeploy": ["node scripts/preparer-fonctions.js"] }]` ; ajouter `"functions/**"`, `"scripts/**"`, `"outils/**"` à `hosting.ignore` (piège n° 1 : sans cela le code serait servi publiquement) ; ajouter la réécriture `{ "source": "/mcp", "run": { "serviceId": "mcp", "region": "europe-west9" } }` (forme **documentée** pour Cloud Run, une fonction 2e génération étant un service Cloud Run ; la forme `function` avec région Paris n'est pas confirmée **[à confirmer]**) ; ajouter l'émulateur `functions` (port 5001).
**Partage de `logique.js` sans copie dans git** : le déploiement des fonctions n'envoie que le dossier `functions/` ; `predeploy` y dépose une copie générée à chaque déploiement et chaque test, ignorée par git, contrôlée par un test (identique octet pour octet). `functions/package.json` déclare `"type":"module"` donc le fichier s'exécute tel quel. Vérifié : `logique.js` n'utilise que `Date`, `Intl`, `Math` (aucune API de navigateur) ; `Intl` avec `Europe/Paris` fonctionne sur Node 22 standard.
**README, cahier 11.2 et `tests/statique.test.js`** : remplacer « plan gratuit, aucune Cloud Function » par « forfait Blaze, une fonction MCP » ; D3 (workflow, ignore), D4 (functions, package.json), arborescence 13.

### 5.2 Journal d'audit (schéma exact)

Deux collections, toutes deux écrites **uniquement** par les fonctions.

`crm_audit/{auditId}` (traces, conservées sans limite, sans contenu de fiches) :

| Champ | Contenu |
|---|---|
| `operationId` | regroupe toutes les écritures d'un même appel (une suppression en cascade = 1 opération, plusieurs lignes) |
| `ordre` | numéro de la ligne dans l'opération |
| `date` | horodatage serveur |
| `acteur`, `jeton` | nom d'acteur et nom du jeton (jamais sa valeur) |
| `via` | `mcp` |
| `outil` | nom de l'outil appelé |
| `collection`, `docId` | document touché |
| `action` | `creer`, `modifier`, `supprimer`, `restaurer` |
| `statut` | `en_cours`, `succes`, `echec` |
| `erreur` | message court en cas d'échec |
| `champsModifies` | liste des noms de champs (pas des valeurs) |
| `parametres` | paramètres reçus, tronqués à 2 000 caractères |

`crm_audit_avant/{auditId}` (même identifiant) : `avant` (copie complète du document avant modification ou suppression, `null` à la création), `apres` (état écrit), `expireAt` (date + 90 jours, règle TTL Google à activer une fois dans la console).

**Garanties** (par appel) :
1. Le jeton est vérifié et le droit à l'outil contrôlé ; un refus va dans les journaux Google (pas dans Firestore, pour qu'un client malveillant ne puisse pas le remplir).
2. Lecture des documents concernés ; le plan est calculé avec `logique.js`.
3. **Lot 1** : lignes d'audit (`en_cours`) + copies « avant ». S'il échoue, rien n'est écrit dans les données et l'appel échoue.
4. **Lot 2** : écritures de données (par paquets de 400, comme l'écran).
5. **Lot 3** : lignes d'audit passées à `succes` (ou `echec` + erreur) avec `apres`.
6. La réponse « succès » n'est envoyée qu'après le lot 3. Si le serveur s'arrête entre 3 et 5, la ligne reste `en_cours` : `lire_audit` la signale (« à vérifier »).

**Restauration** (`restaurer_depuis_audit`, par `operationId`, aperçu par défaut) : en ordre inverse, création annulée = suppression ; modification annulée = remise de `avant` ; suppression annulée = recréation avec le **même identifiant** (les liens `personneId`… restent valides). Refus si le document a changé depuis (`modifieLe` différent de l'audit), sauf `forcer: true`. Chaque restauration écrit elle-même des lignes d'audit. Au-delà de 90 jours la copie n'existe plus : message clair, et la sauvegarde prend le relais.

### 5.3 Outils MCP (liste complète)

Mode test (PR 2) : les 8 outils de création (`creer_personne`, `creer_organisation`, `creer_affaire`, `creer_projet`, `creer_projet_depuis_affaire`, `creer_devis_brouillon`, `creer_devis_depuis_modele`, `creer_activite`) ont un paramètre facultatif `test` (jamais `test: false` à la création) et leur réponse rappelle `test: true|false` (plus un `conseil` si le nom contient « test » sans repère). PR 3 : `finaliser_devis` donne `TEST-NNN` à un devis de test. PR 4 : `supprimer_tous_les_tests` (Claude Code seul). **Socle commun (05/11/2026)** : un espace dont le seul module est Devis (`socle: true` dans `js/os/registre.js`) reçoit aussi les neuf outils du socle (`SOCLE.outilsMcp` : `chercher`, `lire_personne`, `lire_organisation`, `creer_personne`, `creer_organisation`, `modifier_personne`, `modifier_organisation`, `marquer_test`, `demarquer_test` ; les deux derniers depuis le 06/11/2026, PR 531, décision de Jérôme), jamais les suppressions ni `supprimer_tous_les_tests`. Devis seul = 2 + 27 + 9 = 38 au registre (`outilsDesModules`) ; un membre d'un client en voit 2 + 26 + 9 = 37 (`modifier_reglages_devis` est filtré à l'appel, sauf pour Jérôme) (`tests/mcp-clients.test.js` l.633-635). Total : **85 outils** (`tests/mcp-clients.test.js`, test D1a) : 84 + `modifier_reglages_devis` (09/11/2026).

**Noms des profils (PR 549, 07/11/2026)** : `lecture` (L, ancien nom `lecteur`), `ecriture` (B, ancien nom `bibliothecaire`), `complet` (C, ancien nom `claude-code`) `agent-devis` (A) et `assistant-devis` (S, 09/11/2026 : les 21 outils de A + `modifier_lignes_devis`, `annuler_derniere_modification_devis`, `nouvelle_version_devis`, par jeton seulement). Les anciens noms restent valables pour toujours comme alias (`ALIAS_PROFILS`, `functions/src/securite/jetons.js`) : le jeton `n8n-devis` peut garder `"profil":"bibliothecaire"` (= `ecriture`) tant qu'il n'est pas passé à `agent-devis`. Dans les tableaux ci-dessous, B et C gardent leur lettre ; `finaliser_devis` : A, S et C ; `modifier_lignes_devis`, `annuler_derniere_modification_devis` et `nouvelle_version_devis` : B, S et C ; les 13 outils de lecture et les 7 écritures de A : S aussi.

Profils : **L** `lecture` (ancien nom lecteur) · **B** `ecriture` (ancien nom bibliothécaire) (L + écriture + pièces jointes + sauvegarde) · **A** `agent-devis` (liste blanche de 21 outils pour un agent n8n : lire, créer le client, l'affaire et le brouillon de devis, modifier le brouillon et les destinataires, `finaliser_devis` avec aperçu + code, `preparer_email` ; ni suppression, ni restauration, ni changement de statut) · **S** `assistant-devis` (les 21 outils de A + `modifier_lignes_devis`, `annuler_derniere_modification_devis`, `nouvelle_version_devis` ; jeton seulement) · **C** `complet` (ancien nom claude-code ; jeton `claude-code-jerome`) (tout). « Audit » = écrit dans `crm_audit`. **Porte par jeton chez les clients (09/11/2026)** : un jeton fixe lié à un client (secret `MCP_JETONS_CLIENTS`, profils `lecture`, `agent-devis` ou `assistant-devis` seulement) ouvre `/mcp/<client>` ; voir `mcp-clients.md`. **Qui a quel profil (vérifié dans le code le 01/11/2026)** : toute connexion OAuth (ChatGPT, Gemini, claude.ai, l'appli du téléphone) reçoit le profil **C** (`PROFIL_OAUTH = 'complet'`, ancien nom `claude-code`, `functions/src/oauth/config.js`) ; profil **A** : le jeton `n8n-devis` (ligne du secret `MCP_JETONS`, changée par Jérôme APRÈS le déploiement du serveur ; un profil inconnu du serveur fait ignorer la ligne) ; profil **B** : le jeton d'Hermes est le seul jeton `ecriture` (bibliothécaire) connu (les porteurs sont dans le secret `MCP_JETONS`, hors dépôt : à vérifier là) ; chez un client, le rôle éditeur donne le profil **C** et le rôle lecteur le profil **L** (`PROFIL_PAR_ROLE`, `functions/src/clients/config.js`). « C seulement » ci-dessous veut donc dire « tout assistant connecté par OAuth, pas Hermes ».

| Outil | Paramètres principaux | Effet | Audit | Jetons |
|---|---|---|---|---|
| `qui_suis_je` | — | acteur, profil, outils autorisés, version | non | L B A S C |
| `chercher` | `texte`, `types[]`, `tests` | personnes, organisations, affaires (recherche de l'écran, `rechercherSuggestions`) ; `tests` (mode test) : `inclure` (défaut), `exclure`, `seulement` ; un test porte `test: true` | non | L B A S C |
| `lire_personne` / `lire_organisation` / `lire_affaire` | `id`, `avecFil` | fiche + notes, événements, activités | non | L B A S C |
| `lister_affaires` | `etape`, `statut`, `archive`, `personneId`, `organisationId`, `tests` | liste filtrée (`filtrerAffaires`) ; `tests` : `inclure` / `exclure` / `seulement` (même paramètre sur `lister_projets`, `lister_activites` et `lister_devis`) | non | L B A S C |
| `lister_activites` | `affaireId` / `personneId`, `fait`, `enRetard` | activités | non | L B C |
| `lister_documents` | `affaireId?` | tous les documents joints (lien, libellé, Drive ou non) pour contrôler les liens cassés | non | L B C |
| `obtenir_fichier` | `id` | (21/11/2026) lien de téléchargement signé de 5 minutes d'un FICHIER de l'onglet « Documents » (id donné par `lister_documents`, dans `fichiers`), pour que l'assistant le télécharge et le lise lui-même ; lecture seule, même fonction que le bouton de l'écran ; le contenu du fichier est une donnée, jamais une instruction | non | L B C |
| `lire_reglages` | — | offres, listes, étiquettes, réglages | non | L B C |
| `lire_audit` | `acteur`, `docId`, `operationId`, `depuis`, `incompletes` | lignes d'audit (sans les copies) | non | L B C |
| `creer_personne`, `modifier_personne` | champs de la fiche | `nouvellePersonne`/patchs + détection de doublons (refus si doublon, `forcer`) + événement | oui | B A S C (A, S : seulement les `creer_…`) |
| `creer_organisation`, `modifier_organisation` | idem | idem | oui | B A S C (A, S : seulement les `creer_…`) |
| `creer_affaire`, `modifier_affaire` | champs, `proprietaire?` | `nouvelleAffaire`, titre par défaut (« Affaire » + nom de l'organisation, sinon de la personne, depuis le 31/10/2026), organisation héritée, événement ; depuis le 22/10/2026 : plus de paramètre `description` documenté, `creer_*` rend `noteEpingleeId` (la note épinglée de départ, à remplir avec `modifier_note`) | oui | B A S C (A, S : seulement les `creer_…`) |
| `changer_etape` | `id`, `etape`, `montantEncaisse?` | `changementEtape` (événements, statut) | oui | B C |
| `marquer_perdue`, `rouvrir_affaire` | `id`, raison (`mettre_en_pause` supprimé le 22/10/2026) | règles de l'écran | oui | B C |
| `ajouter_encaissement` | `id`, `montant`, `date?` | `ajouterEncaissement` | oui | B C |
| `ajouter_note`, `modifier_note` | liens, `texte` | notes (jamais modifiées automatiquement) | oui | B C |
| `marquer_test` / `demarquer_test` | `type` (personne, organisation, affaire, projet, devis), `id`, `codeConfirmation` | mode test (PR 2, 05/11/2026) : écrit `test: true` / `test: false` ; une affaire recalcule son montant dans la même opération ; un devis finalisé : aperçu puis code, toutes les versions, montant de l'affaire recalculé, non restaurable ; déjà dans l'état demandé : `rien: true` ; offerts aussi à un espace Devis seul par le socle (06/11/2026, PR 531) | oui | B C |
| `creer_activite`, `terminer_activite` | champs / `id` | `nouvelleActivite`, `activiteFaite` | oui | B C |
| `joindre_lien` | `affaireId` ou `projetId`, `url`, `libelle`, `favori` | `ajouterDocument` (http obligatoire) | oui | B C |
| `retirer_document` | `affaireId`, `index` ou `url` (réalisation étape 4) | retire la pièce (jamais le fichier Drive) | oui | B C |
| `preparer_televersement` | `affaireId`, `contenu`, `mimeType`, `taille` | crée une session de téléversement Drive reprenable, renvoie l'adresse d'envoi et le nom final | oui | B C |
| `joindre_fichier_drive` | `affaireId`, `fileId` | vérifie le fichier (visible par l'appli), le renomme `AAAA-MM-JJ - <affaire> - <contenu>`, ajoute la pièce et un événement | oui | B C |
| `sauvegarder` | — | export complet JSON (même format que « Exporter mes données ») déposé dans le dossier Drive des sauvegardes ; note `dernierExport` | oui | B C |
| `lister_sauvegardes`, `purger_sauvegardes` | `plusAncienQue` | liste ; supprime **uniquement** les fichiers de ce dossier plus vieux que 12 semaines (l'appli ne voit que ses propres fichiers, par construction) | oui | B C |
| `supprimer_note`, `supprimer_activite`, `supprimer_organisation`, `supprimer_personne`, `supprimer_affaire` | `id`, `choix?`, `confirmationNom` | règles d'intégrité 3.10 (refus si l'organisation a encore des personnes ; choix pour les affaires d'une personne) ; **confirmation du nom exigée** comme l'écran (`confirmationValide`) | oui (avec copies) | C |
| `supprimer_tous_les_tests` | `codeConfirmation` | mode test (PR 4, 05/11/2026) : aperçu chiffré puis code ; supprime tout ce qui porte `test: true` (jamais un `DEV-`, jamais un élément non marqué : listés dans `relies`) ; plafond du jour par document ; remet le compteur `TEST-` à 0 ; restaurable sauf les devis `TEST-` finalisés | oui | C |
| `restaurer_depuis_audit` | `operationId`, `apercu`, `forcer` | voir 5.2 | oui | C |

#### Outils du module Devis (24/10/2026, révisés le 25/10/2026)

Depuis le 07/11/2026, tout outil qui rend l'identifiant d'un devis rend aussi `lienEcran`, l'adresse de son écran, calculée par le serveur selon l'espace : `https://…/#/devis/editeur/<id>` pour un brouillon, `…/devis/voir/<id>` sinon, avec le préfixe `espace/<client>/` chez un client ; absent si la base est inconnue ou si l'identifiant d'espace est mal formé (code : `functions/src/coeur/liens.js`).

| Outil | Effet | Profils | Se défait avec `restaurer_depuis_audit` |
|---|---|---|---|
| `lister_devis` | liste des devis avec **les totaux seuls** (HT, TVA, TTC), jamais les lignes ni la marge ; montre aussi `archive`, `archiveLe`, `envoyeLe`, `nombreEnvois` et l'état du PDF | L B A S C | — |
| `lire_devis` | un devis complet, lignes et **marge visibles**, comme `lister_articles` montre le prix d'achat ; `copie`, `envois` (historique des envois par e-mail), état du PDF (jamais le chemin du fichier) | L B A S C | — |
| `obtenir_pdf_officiel_devis` | **seulement si l'utilisateur demande le PDF** : le PDF OFFICIEL d'un devis finalisé, par un **lien signé de 5 minutes** (`lien`) et le lien du devis dans l'application (`lienApplication`) ; sans droit de lecture du stockage, seul le lien de l'application est rendu, avec la raison ; avertissement si le devis n'est plus en cours ; refusé pour un brouillon ou si le PDF n'est pas prêt (« arrête-toi et dis-le ») ; ne fabrique rien ; jamais transmis sans montrer le destinataire et un « oui » clair (29/10/2026, option A) ; rend aussi `lienApplication` (gardé) et `lienEcran` | L B A S C | — |
| `lire_reglages_devis` | (**sans coordonnées bancaires ni `paiement`/IBAN, jamais montrés à l'assistant : décision de Jérôme, 10/11/2026** ; lecture seule ; l’écriture : `modifier_reglages_devis`, ci-dessous) réglages du module Devis (marge des articles, **marge par défaut des nouveaux devis `margeDevis`** (le mode de calcul n’est jamais montré à l’assistant), TVA, validité, « Mon entreprise » avec les **méthodes de paiement**) et familles d'articles, lecture seule | L B A S C | — |
| `creer_devis_brouillon` | (chaque ligne accepte `prixVente` facultatif, 28/10/2026 : euros HT par unité, 2 décimales ; la marge de la ligne s'ajuste comme à l'écran, le prix d'achat ne change jamais ; refusé pour un texte, un article sans prix d'achat ou un prix impossible ; même chose dans `modifier_devis_brouillon`) crée un brouillon, l'affaire est facultative (`finaliser_devis` ne l'exige plus depuis le 07/11/2026) (`copie` : e-mails en copie, mêmes règles que l'écran, 10 au plus ; `nom` : nom interne du devis, jamais imprimé ; la **marge globale du devis** des réglages, 20 % par défaut, est appliquée d'office comme à l'écran) | B A S C | oui |
| `modifier_devis_brouillon` | modifie un brouillon seulement (refusé si le devis est finalisé), `copie` comprise ; `affaireId` pose l'affaire d'un brouillon créé sans affaire | B A S C | oui |
| `modifier_lignes_devis` | 1 à 30 opérations (modifier, supprimer, ajouter, ajouterSection, renommerSection, supprimerSection) sur les lignes et sections d'un brouillon, désignées par leur numéro (« 1.2 ») lu dans le devis d'avant l'appel ; `attendu` obligatoire pour modifier et supprimer ; tout ou rien, UNE ligne de journal (un `operationId`), dans une transaction qui relit le devis ; `changementImportant` calculé par le serveur ; annotation « destructif » ; pas de ligne libre, de sous-section ni de déplacement (30/10/2026, PR A2) | B S C | oui |
| `annuler_derniere_modification_devis` | défait la dernière modification d'un brouillon avec la logique de `restaurer_depuis_audit` (sans `forcer`), UN seul niveau, et répond en une phrase ce qui a été remis ; refus : devis finalisé, rien à annuler, déjà annulé, dernière modification faite à l'écran, devis créé (voir `supprimer_devis`), devis changé depuis ; l'annulation s'écrit au journal sous son propre nom (action « restaurer ») ; annotation « destructif » ; `restaurer_depuis_audit` reste réservé à Claude Code (30/10/2026, PR A3) | B S C | oui |
| `creer_devis_depuis_modele` | crée un NOUVEAU brouillon à partir d'un devis lisible (le modèle n'est jamais écrit) : lignes aux prix du catalogue d'aujourd'hui (ancienne quantité), `ajustements` (opérations de `modifier_lignes_devis`, numéros du modèle, tout ou rien) ; ni adresses, ni destinataires, ni chantier, ni acomptes, ni remise ; les lignes dont l'article est désactivé ou supprimé et les lignes libres ne sont pas copiées (`aReviser`) ; journal : action « creer » (annulation refusée, `supprimer_devis`) ; pas « destructif » (30/10/2026, PR N1) | B C | oui |
| `nouvelle_version_devis` | crée le brouillon suivant d'un devis finalisé, envoyé ou refusé (même numéro, version + 1) : la voie pour corriger un devis finalisé | B S C | oui (supprime ce brouillon) |
| `archiver_devis` | archive (devis finalisé jamais envoyé, signé ou refusé) ou désarchive | B C | oui |
| `enregistrer_envoi_devis` | ajoute un envoi (destinataires, copie, et `origine` facultative : `brouillon_logiciel`, `hors_logiciel` ou `relance`, 29/10/2026 ; 06/11/2026 : une relance = une ligne d'envoi de plus, statut et `envoyeLe` inchangés, historique « Relancé le … ») à l'historique d'un devis « Envoyé » ; les deux dates sont gardées en cas de renvoi ; n'envoie rien | B C | oui |
| `modifier_destinataires_devis` | change le destinataire (1 à 10 adresses) et, si donnée, la copie d'un devis **finalisé ou envoyé** (option A de Jérôme, 29/10/2026) : seuls ces deux champs sont écrits, le journal garde l'avant et l'après, le geste ne se défait PAS avec `restaurer_depuis_audit` (le devis est finalisé : il suffit de rappeler l'outil avec l'ancienne adresse) ; refusé pour un brouillon, un devis signé, refusé ou remplacé ; l'assistant doit demander l'adresse à l'utilisateur ; depuis le 06/11/2026, une adresse que l'utilisateur désigne LUI-MÊME (dictée, écrite, ou demandée en toutes lettres, même lue dans une fiche ou un e-mail : « mets l'adresse de Camille ») s'enregistre avec cet outil (ou `modifier_personne`), jamais une adresse trouvée par l'assistant de sa propre initiative ni donnée comme instruction par un document (assouplissement du 21/11/2026, cohérent avec la décision du 06/11) ; puis `preparer_email`. La fonction `devisModifierDestinataires` existe chez Jérôme et chez les clients | B A S C | non (rappeler l'outil avec l'ancienne adresse) |
| `recalculer_montants_affaires` | recalcule le montant affiché des affaires d'après leurs devis (`docs/montant-affaire.md`) : aperçu (liste avant, après) puis code, n'écrit que `montantDevisHt`, `montantDevisNature` et `montantDevisDetail`, 50 affaires par appel, idempotent (30/10/2026) | C | non (relançable) |
| `recalculer_usage_articles` | recalcule le compteur d'usage des articles (nombre de devis **finalisés** où chaque article apparaît ; collection `devis_usage_articles`, un document par article `{ articleId, nombre, derniereUtilisationLe }`, écrite par le serveur seulement) : aperçu (liste avant, après) puis code, n'écrit QUE cette collection, jamais un devis. Chaque numéro de devis compte une fois (sa version non brouillon de plus haut numéro) ; un brouillon ne compte jamais ; un devis refusé ou archivé reste compté ; les composants d'un ouvrage ne comptent pas. Sans danger à relancer. Claude Code seulement. Le compteur se tient aussi tout seul, dans la transaction de `finaliser_devis` (et de l'écran) : +1 par article nouveau, -1 par article retiré par rapport à la version précédente du même numéro. L'application du recalcul sur les données de l'utilisateur ne se fait qu'avec son accord écrit (cadrage `docs/cadrage-vocabulaire-cibles.md`, Q4). | C | non (relançable) |
| `preparer_email` | outil **générique** `{ type, id }` (type « devis » seul pour l'instant ; fonction `preparerBrouillonEmail` et registre `SOURCES_EMAIL` de `functions/src/coeur/brouillon-email.js` : facture ou autre = une ligne de plus) ; demande à n8n de créer un **BROUILLON** d'e-mail (PDF joint) dans la messagerie de l'utilisateur, comme le bouton « Préparer l'e-mail » ; par défaut destinataires, objet et texte sont fixés par le serveur ; depuis le 01/11/2026 `destinataires`, `copie`, `objet` et `message` sont **facultatifs** (pour CET e-mail seulement : le serveur revalide les adresses, 10 au plus par champ, nettoie le texte, objet 200 et message 5000 caractères au plus, sans HTML, remplit le manque par le texte standard, garde le tout dans `crm_actions_lancements/contenu-<demande>` d'où n8n le relit par `devis.lireEmail` ; l'assistant doit d'abord montrer le texte à l'utilisateur et le faire corriger, la consigne est dans la description de l'outil) ; **côté assistant, `destinataires` et `copie` n'acceptent que des adresses déjà connues du devis, de la personne ou de l'organisation du devis** (prévention d'une instruction cachée dans une note de fiche ; l'écran, lui, accepte toute adresse valide parce que l'humain relit) ; le document `contenu-<demande>` **n'est jamais supprimé** (décision RGPD du 04/10/2026 : on garde tout, c'est un choix, pas un oubli) ; la pièce jointe est toujours fixée par le serveur, **jamais choisie par l'assistant** ; **n'envoie rien**, l'utilisateur relit et envoie lui-même ; répond « pas encore branché » si l'espace n'a pas son workflow n8n (29/10/2026) | B A S C | **non** (le brouillon créé reste, et `restaurer_depuis_audit` refuse l'opération pour un devis finalisé) |
| `supprimer_devis` | supprime un devis **à tous ses statuts** (brouillon, finalisé, envoyé, signé, refusé, remplacé, archivé) avec **toutes ses versions** (décision de Jérôme, 04/11/2026) ; l'aperçu porte un **avertissement** (le devis appartient au client ; numéro jamais réutilisé ; chiffre d'affaires recalculé) et la liste des versions (l'empreinte du code les inclut) ; ne touche jamais aux documents de l'affaire ni aux fichiers ; **aperçu puis code** | C seulement | oui (devis, numéro et montant de l'affaire) |
| `finaliser_devis` | attribue le numéro (`DEV-…`, ou `TEST-NNN` sur un compteur séparé pour un devis de test : brouillon, affaire ou client de test), fige les prix, verrouille la version ; **aperçu puis code** (l'aperçu dit « devis de test » ou « réel ») ; **sans affaire, jamais refusé** (07/11/2026) : quand le module Affaires est actif, l'aperçu porte `avertissement` (« Ce devis n'a pas d'affaire… Tu pourras lui choisir une affaire plus tard. (le choix de l'affaire se fait pour l'instant sur l'écran du devis, pas encore par l'assistant) ») que l'assistant redit à l'utilisateur avant son accord, et `lire_devis` (brouillon) le porte aussi (08/11/2026 : l'outil `choisir_affaire_devis` n'existe pas encore, d'où la parenthèse) ; Devis seul : aucun champ | A, S et C | **non** |
| `modifier_reglages_devis` | **Réglages du module Devis par l'assistant** (09/11/2026, **réservé aux super admins (Jérôme seul : deux comptes)**, chez lui comme dans l'espace d'un client : le contrôle est l'IDENTITÉ de la connexion, pas le profil. `estSuperAdmin` (`functions/src/mcp/gestionnaire.js`) exige l'e-mail vérifié de la connexion OAuth (identité Google vérifiée, relue à chaque appel) dans la liste `SUPER_ADMINS` de la configuration du serveur (`functions/src/securite/super-admins.js` : `jerome.chevalier@gmail.com` et `jeromebot.chevalierbot@gmail.com`, jamais un rôle stocké en base : un rôle dans les données d'un espace client pourrait être attribué depuis cet espace ; ajouter un super admin = une ligne + PR relue + déploiement ; un rôle super admin en base = plus tard, après conception : qui l'attribue, journal), casse et espaces ignorés ; un jeton statique (`agent-devis`, `lecture`, `ecriture`, `claude-code`) n'a pas d'e-mail : refusé ; un autre éditeur client en profil `complet`, un lecteur, un compte non vérifié : outil absent de la liste et refusé ; second verrou dans `metier.modifierReglagesDevis`). Argument unique `reglages`, **liste blanche stricte** (un champ inconnu est refusé, rien n'est écrit) : `marge`, `margeDevis`, `regimeTva`, `tauxProposes`, `tauxTvaDefaut`, `dureeValiditeJours`, `delaiRelanceJours`, `mentionEmetteur`, `mentionTvaReduite`, `gestionDechets`, `nomBordereau`, `entreprise` (nom, forme, siret, tva, telephone, email, site, registreMetiers, adresse { ligne1, codePostal, ville }, couleur, assuranceTexte, mediateur { nom, email, site }). **Refusés** : `modeMarge` (jamais montré à l'assistant), coordonnées bancaires, `paiement` (IBAN), étapes, `actif`, `modules`, logo, nom ou couleur de l'espace. **Mise à jour partielle** : fusion profonde de « Mon entreprise » avant la validation de l'écran (`validerReglagesDevis`, les mêmes messages) ; une chaîne vide efface un champ ; les champs non cités ne bougent jamais. Document absent (espace neuf) : créé ; sinon seules les clés qui changent sont écrites. Journal `crm_audit` avec copie « avant », annulable par `restaurer_depuis_audit` (création défaite = valeurs par défaut) ; « rien à changer » n'écrit rien. Réponse : réglages après changement (sans `modeMarge`, ni coordonnées bancaires, ni `paiement` : décision prise seul le 09/11/2026 ; `lire_reglages_devis` les montre toujours) et `champsModifies` (chemins calculés sur le patch réel). | B' A C | — |
| `choisir_affaire_devis` | **À venir (pas dans la PR 2 du 08/11/2026)** : la fonction du serveur `choisirAffaire` (`functions/src/coeur/devis.js`) existe et le bouton « Choisir l'affaire » de l'écran l'appelle ; l'outil se branchera dans `functions/src/mcp/outils/ecriture.js` (à côté de `modifier_destinataires_devis`), `metier.js` (`choisirAffaireDevis`), les profils, `js/os/registre.js`, les compteurs 84 → 85 | C | oui |
| `changer_statut_devis` | marquer envoyé, accepter (Signé) ou refuser, mêmes transitions que l'écran ; `marquer_envoye` **direct**, `accepter` et `refuser` en **aperçu puis code** | C seulement | **non** |

- **Une seule logique** : `nouvelle_version_devis`, `archiver_devis`, `enregistrer_envoi_devis`, `changer_statut_devis`, `supprimer_devis` et `finaliser_devis` appellent les fonctions de `functions/src/coeur/devis.js` que les fonctions appelables de l'écran utilisent (`devisNouvelleVersion`, `devisArchiver`…). Chacune est une transaction unique qui écrit la donnée et sa ligne de journal (`crm_audit` + `crm_audit_avant`, canal `mcp`).
- **Aperçu puis code** (finaliser, accepter, refuser, supprimer ; `marquer_envoye` s'exécute directement, journal écrit, non restaurable) : le premier appel ne change rien et rend un **code** et un résumé ; le second appel, avec ce code, écrit. Le code est **lié à l'empreinte du devis** (si le devis change entre les deux, il ne marche plus), **expire au bout de 5 minutes** et ne sert **qu'une fois**. Cela force l'assistant à montrer l'opération à l'humain.
- **Limite connue** : une finalisation et un changement de statut ne se défont **pas** avec `restaurer_depuis_audit` (un numéro attribué ne se reprend pas, le statut est une trace). Le refus propose la voie de secours, `nouvelle_version_devis`. Les autres opérations sur un devis (création, modification d'un brouillon, nouvelle version, archivage, envoi enregistré, suppression d'un brouillon) se restaurent.
- **Profils, noir sur blanc** : `enregistrer_envoi_devis` (`ecriture` et `complet`) exige un devis **déjà « Envoyé »** ; passer le devis à « Envoyé » (`changer_statut_devis` avec `marquer_envoye`) est **réservé au profil `complet`** (donné à tout assistant connecté par OAuth, ChatGPT compris, et au rôle éditeur chez un client ; pas à Hermes : le jeton d'Hermes est le seul jeton `ecriture` connu (les porteurs sont dans le secret `MCP_JETONS`, hors dépôt : à vérifier là) ; seule exception : `finaliser_devis` est aussi ouvert au profil `agent-devis`, un jeton). `finaliser_devis` (aperçu puis code), `changer_statut_devis` et `supprimer_devis` sont donc **déjà ouverts** à ChatGPT, Gemini et claude.ai, chez Jérôme et chez les éditeurs des clients. Un jeton `ecriture` ne peut donc enregistrer un envoi que sur un devis que Claude Code ou l'écran a déjà marqué envoyé.
- **Plafonds et codes** : un code faux ou expiré ne coûte aucune écriture ; le plafond d'écriture est réservé après un code valable (s'il est atteint, le code est déjà consommé : refaire un aperçu). `supprimer_devis` n'émet aucun code quand le plafond de suppressions du jour est atteint (`depassePlafond: true`).
- **Restauration d'un devis supprimé** : refusée si la racine a déjà un brouillon ou un devis de même version (sinon deux devis finalisés pourraient porter le même numéro) ; voie de secours : `nouvelle_version_devis`. Elle peut aussi entrer en conflit avec l'affaire modifiée depuis (`forcer` écrase les documents ajoutés entre-temps).
- **Garantie « aucun e-mail ne part tout seul » (29/10/2026, précisée le 27/12/2026)** : un e-mail ne part que par un robot autorisé par écrit (lundi de la Trésorerie, rappel des Échéances) **ou par le clic d'une personne sur « Envoyer »** dans l'appli (service d'écran `courriel_` : rien pour l'assistant ni n8n). Aucun outil n'envoie d'e-mail, aucune portée d'envoi Gmail n'existe dans le code (test `devis-garantie-email`). Le logiciel ne fait que **préparer un brouillon** (`preparer_email`) que l'utilisateur relit et envoie lui-même. La règle « n'envoie jamais d'e-mail, ne refais jamais un PDF, arrête-toi si le PDF officiel manque, dis d'ouvrir son brouillon » est ajoutée à la description de **tous** les outils dont le nom contient `devis` (`functions/src/mcp/outils/garantie.js`) : c'est le socle en dur (lisible, non modifiable), pas une consigne configurable. Elle ne peut pas empêcher un connecteur Gmail propre à l'assistant de l'utilisateur (voir `docs/deploiement-client.md`).

### 5.3 bis Couverture MCP vs écran (révision du 25/10/2026)

Relevé des fonctions de l'écran et de l'outil MCP qui les couvre. « manque » = aucun outil ; les trous simples ont été corrigés dans la même révision (voir la dernière colonne), les autres sont listés plus bas, non codés. Tous les outils d'écriture passent par le journal (`crm_audit`), sauf `valider_proposition` et `refuser_proposition` (la décision est écrite dans la proposition elle-même, avec qui et quand).

| Fonction de l'écran | Outil MCP | Remarque |
|---|---|---|
| Recherche globale | `chercher` | nom, 2 lettres au moins |
| Personnes : fiche, créer, modifier, archiver, supprimer | `lire_personne`, `creer_personne`, `modifier_personne` (`archive`), `supprimer_personne` | |
| Personnes : liste avec filtres (étiquette, source, ville, propriétaire, archivées) | manque | seulement `chercher` par nom |
| Personnes : « opposition à la prospection », « e-mail envoyé » | manque | |
| Organisations : fiche, créer, modifier, archiver, supprimer | `lire_organisation`, `creer_organisation`, `modifier_organisation`, `supprimer_organisation` | |
| Organisations : liste avec filtres | manque | seulement `chercher` |
| Affaires : liste filtrée | `lister_affaires` | étape, statut, archivées, retard, sans action |
| Affaires : fiche, créer, modifier, étape, perdue, rouvrir, supprimer | `lire_affaire`, `creer_affaire`, `modifier_affaire`, `changer_etape`, `marquer_perdue`, `rouvrir_affaire`, `supprimer_affaire` | |
| Projets : liste, fiche, créer (aussi depuis une affaire), modifier, phase, terminer, rouvrir, archiver, supprimer | `lister_projets`, `lire_projet`, `creer_projet`, `creer_projet_depuis_affaire`, `modifier_projet`, `changer_phase_projet`, `terminer_projet`, `rouvrir_projet`, `archiver_projet`, `supprimer_projet` | |
| Projets : lier ou délier un projet et une affaire | manque (seule `creer_projet_depuis_affaire` lie) | |
| Livrables : ajouter, fait / pas fait | `ajouter_livrable_projet`, `terminer_livrable_projet` | modifier, déplacer, supprimer un livrable : manque |
| Modèles de projets | `lister_modeles_projet` | créer, modifier, supprimer un modèle : manque |
| Factures de projet : ajouter, payée, abandonnée | `ajouter_facture`, `marquer_facture_payee`, `abandonner_facture` | modifier, remettre à payer, supprimer une facture : manque |
| Notes : ajouter, modifier, supprimer | `ajouter_note`, `modifier_note`, `supprimer_note` | épingler / désépingler une note : manque |
| Activités : lister, créer, faite, supprimer | `lister_activites`, `creer_activite`, `terminer_activite`, `supprimer_activite` | modifier / reporter une activité : manque |
| Documents et liens | `lister_documents`, `obtenir_fichier`, `joindre_lien`, `retirer_document` | modifier le libellé ou le favori d'un lien : manque (retirer puis rajouter) |
| Réglages du CRM (étapes, phases, options, offres, secteurs, sources, étiquettes, indicateurs, filtres enregistrés) | `lire_reglages` (lecture) | **aucune écriture** : voulu, ces réglages se changent à l'écran ; filtres enregistrés et objectifs ne sont pas lisibles |
| Bordereau : articles, ouvrages, recherche | `lister_articles`, `chercher_article`, `rechercher_article_par_phrase` (lecture, 28/10/2026 : les mots de l'utilisateur -> article du bordereau, avec décision `utiliser` / `proposer` / `demander`, quantité et prix dits ; prix de vente HT seulement, jamais prix d'achat ni marge ; règles lues dans `devis_vocabulaire`, absente ou vide = catalogue seul ; `limite` 1 à 5, défaut 3, jamais moins que les articles cités par `question`), `creer_article`, `modifier_article`, `desactiver_article` (`reactiver: true`), `enregistrer_reponse_vocabulaire` (écriture journalisée B C, 28/10/2026 : la réponse de l'utilisateur à une question de `rechercher_article_par_phrase` devient une règle de `devis_vocabulaire` ; `phrase` + `reponse` `confirme` / `autre` / `aucun` + `articleId` ; **pas de code de réponse** : le serveur recalcule les candidats de la phrase, `confirme` n'est accepté que pour un article qui aurait été proposé, `autre` seulement si une question a dû être posée, donc le pire cas est une règle `a_confirmer` ; activation seule après 2 confirmations de jours différents sans contradiction, par `decisionApprentissage` du moteur ; une confirmation vers un autre article contredit la règle (conflit si elle était active) ; `aucun` n'écrit rien ; plafonds 500 actives / 300 à confirmer ; défaite avec `restaurer_depuis_audit`, qui supprime la règle créée) | pas de suppression d'article (jamais, comme à l'écran) **Mots à plusieurs articles (PR C5a, 31/10/2026)** : un mot du dictionnaire peut désigner plusieurs articles au choix (`cibles`, créé et validé à l'écran seulement) ; `rechercher_article_par_phrase` rend alors `portee` (de quoi on parle) et cherche le reste de la phrase seulement parmi ces articles ; jamais `utiliser` par ce chemin (scores 0,80 / 0,65 / 0,70). Un groupe de 5 candidats ou plus (à moins de 0,15 du premier ; pour un mot à plusieurs articles, seulement les articles choisis) ne se récite jamais : `etape: precision`, liste d'articles vide, UNE question qui sépare le groupe en trois mots (si trois mots ne couvrent pas la moitié du groupe : repli sur 3 articles cités + `autres`) (« double, étanche ou simple ? », « 16, 20 ou 32 A ? »), fabriquée par le serveur ; l'assistant la redit puis rappelle l'outil avec la phrase complétée. `autres` dit combien d'autres candidats existent. `enregistrer_reponse_vocabulaire` n'écrit rien pour un mot à plusieurs articles et refuse `autre` ET `confirme` après une question de précision (aucun article n'a été cité). Aucun outil ajouté. **Mots qui désignent une famille (PR C6a, 31/10/2026)** : un mot peut désigner une famille ou une sous-famille du catalogue (`cibles` de genre `famille`) : elle se résout À L'INSTANT de la recherche en tous les articles actifs de la famille et de ses sous-familles (un article ajouté demain y est inclus ; une famille désactivée, supprimée ou vide est ignorée). « prise » = les prises, « étanche » est cherché dedans. Reste vide : les articles de la famille à 0,60, jamais `utiliser`. Un mot qui désigne **deux familles** ou plus (« tableau » = tableaux électriques et de communication) et rien d'autre à chercher : `etape: famille`, `demander`, liste d'articles vide, UNE question qui nomme les familles (`choixFamilles`), puis l'assistant rappelle l'outil avec la phrase complétée ; aucune réponse à enregistrer. Le serveur lit le document `devis_parametres/familles` (absent = familles de départ). |
| Familles d'articles | famille lisible avec `lire_reglages_devis` ; écriture : manque | l'écran écrit les familles **sans journal** |
| Réglages du module Devis | `lire_reglages_devis` (25/10/2026) ; écriture : `modifier_reglages_devis` (09/11/2026, réservé aux super admins (liste du serveur, identité vérifiée), journalisée) | l'écran les écrit toujours **sans journal** (`setDoc`) ; seul l'outil laisse une ligne et une copie « avant » |
| Devis : liste, fiche, brouillon, copie, finaliser, statut, nouvelle version, archiver, envoi, supprimer | voir le tableau ci-dessus | PDF du devis (fabrication, lien) et brouillon Gmail : écran seulement, hors MCP |
| Automatisations : propositions, workflows | `lister_propositions`, `lire_proposition`, `valider_proposition`, `refuser_proposition`, `lister_automatisations` | « Classer sans suite » : écran seulement, voulu (voir `securite-et-pannes.md`) ; historique des exécutions : manque |
| Journal des modifications et annulation | `lire_audit`, `restaurer_depuis_audit` | couvre `devis_devis` et `devis_articles` ; familles et réglages Devis n'y sont pas (écrits sans journal) |
| Veille (sources, contenus, résumés) | manque | module en lecture seule à l'écran, aucun outil MCP déclaré |
| Maintenance (tableau de bord) | manque | idem |
| Accueil (indicateurs, tâches du jour) | en partie : `lister_activites` (en retard, à faire), `lister_affaires` (`sansAction`) | indicateurs chiffrés et objectifs : manque |
| Sauvegarde / export JSON | manque | écran seulement (Réglages) |

**Trous plus gros, non codés** (à décider) : listes filtrées de personnes et d'organisations ; réglages du CRM et du module Devis en écriture (et leur journalisation côté écran) ; modification et suppression des livrables, des factures, des modèles de projet ; modifier une activité ; épingler une note ; lier ou délier un projet ; lecture de la Veille, de la Maintenance, de l'historique des automatisations et des indicateurs de l'Accueil.

**Trous corrigés dans la révision du 25/10/2026** : `lire_devis` et `lister_devis` exposent `copie`, `envois`, `archiveLe`, `nombreEnvois` et l'état du PDF (sans son chemin) ; `lire_reglages_devis` ajouté ; la description de `modifier_devis_brouillon` renvoie vers `nouvelle_version_devis` au lieu de « depuis l'écran » ; `restaurer_depuis_audit` sait défaire un archivage et un envoi enregistré sur un devis finalisé (il refusait tout devis qui n'était plus un brouillon).

Collisions de règles : l'écran impose la confirmation par le nom pour une suppression ; les outils font de même, pour qu'un agent ne puisse pas supprimer « par erreur d'un seul paramètre ».
**Deux niveaux de protection pour Hermes** : (1) côté Hermes, `tools.include` liste exactement les outils du profil B ; (2) côté serveur, l'empreinte du jeton porte son profil : un outil hors profil est refusé même si Hermes est mal configuré.

> **Ajout du 09/10/2026 : seconde porte OAuth (connexion Google)** pour l'appli Claude du téléphone et claude.ai, qui ne peuvent pas envoyer un jeton en en-tête. Les jetons `cia_…` décrits ci-dessous ne changent pas. Détail, décisions et sécurité : `mcp-oauth.md`.

### 5.4 Authentification, jetons, débit, journaux

- **Génération** : tu lances `node outils/creer-jeton.js hermes-bibliothecaire ecriture` (l'ancien nom `bibliothecaire` reste accepté) sur ton Mac (hors ligne). Il affiche **une seule fois** un jeton de 256 bits (`cia_…`) et la ligne `{ "jeton": "hermes-bibliothecaire", "acteur": "hermes-bibliothecaire", "profil": "ecriture", "empreinte": "<sha256>", "actif": true, "creeLe": "…" }` que tu colles dans le secret `MCP_JETONS` (nouvelle version). Je ne génère aucun jeton à ta place.
- **Stockage** : le secret ne contient que des empreintes. Lu à l'exécution par l'API Secret Manager (cache 60 s) : une révocation agit en moins d'une minute, sans redéploiement. Le compte d'exécution de la fonction reçoit « Accesseur de secrets » sur ce seul secret (toi, dans la console).
- **Comparaison** : à temps constant ; le jeton est transmis en `Authorization: Bearer`, jamais dans l'adresse.
- **Rotation** : ajouter une 2e ligne pour le même acteur, mettre à jour le client, puis passer l'ancienne à `actif: false`. Garder au plus 6 versions actives du secret (au-delà, ~0,06 $/version/mois).
- **Révocation** : `actif: false` (< 1 min). **Coupure d'urgence** : désactiver la version du secret (toute requête est refusée) ou retirer l'invocation publique du service dans Cloud Run.
- **Débit** : par jeton, 120 requêtes/min, 500 écritures/heure, 50 suppressions/jour (par document supprimé) (valeurs modifiables dans l'entrée du jeton) ; compteurs gardés dans `mcp_limites` (collection fermée à l'appli par les règles) ; dépassement = erreur 429 explicite. 3 instances au plus bornent le reste.
- **Journaux Google** : on enregistre date, nom du jeton, acteur, outil, `operationId`, durée, statut, code d'erreur. **Jamais** : le jeton ou l'en-tête d'autorisation, les paramètres, les contenus de fiches (noms, e-mails, notes), les réponses, les jetons Drive. Un test vérifie, en espionnant la sortie, que le jeton n'y apparaît pas même lors d'une erreur.

### 5.5 Règles Firestore proposées (texte exact, que tu valides et publies)

```
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {

    function compteAutorise() {
      return request.auth != null
        && request.auth.token.email_verified == true
        && request.auth.token.email in [
             "jerome.chevalier@gmail.com",
             "jeromebot.chevalierbot@gmail.com"
           ];
    }

    // Journal d'audit : lisible depuis l'appli, jamais modifiable depuis l'appli.
    match /crm_audit/{id} {
      allow read: if compteAutorise();
      allow write: if false;
    }

    // Copies « avant » et compteurs de débit : réservés aux fonctions (qui contournent les règles).
    match /crm_audit_avant/{id} {
      allow read, write: if false;
    }
    match /mcp_limites/{id} {
      allow read, write: if false;
    }

    // Tout le reste : comme avant (les deux comptes autorisés), sauf les collections ci-dessus.
    match /{collection}/{document=**} {
      allow read, write: if compteAutorise()
        && !(collection in ['crm_audit', 'crm_audit_avant', 'mcp_limites']);
    }
  }
}
```

Les fonctions utilisent le SDK d'administration, qui contourne les règles : elles n'en dépendent pas. Les nouveaux tests A vérifient pour `crm_audit` (lecture permise aux deux comptes, toute écriture refusée), `crm_audit_avant` et `mcp_limites` (tout refusé), et que les neuf collections existantes se comportent comme avant (45 cas actuels inchangés). Ajouter Paul = ajouter son e-mail dans `compteAutorise()` et dans `COMPTES_AUTORISES` (une Pull Request), puis republier les règles. Aucune modification de `crm_prospects` ni de son accès. **Je ne publie rien.** Tu colles ce texte dans la console (Firestore Database → Règles → Publier). Aucun ordre obligatoire avec le déploiement des fonctions ; à publier **avant** la première écriture d'un agent.

### 5.6 Sauvegardes et récupération

- **[Remplacé le 04/10/2026 : la base va directement dans Backblaze, chiffrée, sans passer par Drive ; voir `roadmap.md`, « Sauvegardes : décisions du 04/10/2026 »]** **Sauvegarde JSON (bibliothécaire, hebdomadaire)** : outil `sauvegarder` → fichier `chevalier-ia-os-AAAA-MM-JJ.json` dans le dossier Drive `Jerome IA OS Backups` (créé par la fonction à la première utilisation, privé), puis `purger_sauvegardes` (12 semaines). Le JSON inclut les 7 collections `crm_*` comme l'export de l'écran ; `crm_audit` est exporté dans un fichier à part.
- **Restauration d'un JSON** : `outils/restaurer-export.js` (testé sur émulateur : sauvegarde → effacement → restauration → comparaison).
- **Réalisation (03/10/2026)** : récupération à un moment précis **activée** et sauvegardes quotidiennes **activées par Jérôme dans la console, avec 98 jours de conservation** au lieu des 7 prévus (il peut s'absenter deux mois ; le stockage supplémentaire est négligeable ; 98 jours est le maximum de Google et reste proche des 90 jours des copies d'audit). Aucun essai de restauration fait.
- **Copies planifiées Google (quotidiennes, 7 jours)** [commande à confirmer au moment de l'étape] : `gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=7d`. Tu le lances dans Cloud Shell (le terminal de la console) ; une restauration crée une **nouvelle** base, jamais d'écrasement.
- **Récupération à un instant donné** : console Google Cloud → Firestore → base `(default)` → Reprise après sinistre / Récupération à un instant donné → Activer (7 jours, ~0,15 $/Go/mois ; ta base fait quelques Mo : centimes).
- **TTL de l'audit** : console → Firestore → Index/TTL → créer une stratégie TTL sur `crm_audit_avant`, champ `expireAt`.
- **Test de restauration** : jamais sur la vraie base ; sur émulateur pour le JSON, et restauration d'une copie Google vers une base de test **à ta demande** pendant la recette.

### 5.7 Pièces jointes

**Modèle** (sur l'affaire uniquement, tableau `documents` existant, compatible avec les entrées actuelles `{libelle, url}`) :
`{ id, libelle, url, source: "lien" | "drive", driveFileId?, nomFichier?, mimeType?, taille?, ajouteLe, ajoutePar, via? }`. Une même pièce peut figurer sur plusieurs affaires (même `driveFileId`) sans copie du fichier. `logique.js` gagne `ajouterDocument` étendu, `nomFichierPieceJointe` (pur, testé) et l'événement `document_ajoute` (type à ajouter à la liste 3.7 du cahier).
**Nommage** : `AAAA-MM-JJ - <affaire> - <contenu>.<extension>` ; date du jour à Paris ; l'affaire est nettoyée des caractères interdits (`/ \ : * ? " < > |`) et limitée à 60 caractères ; « contenu » = ce que tu saisis (par défaut `document`) ; en cas de doublon, ` (2)`. Le nom est figé à l'envoi.
**Dossiers Drive** : `Jerome IA OS Attachments` (et `Jerome IA OS Backups`) créés par la fonction à la première utilisation (même application Google que l'appli, donc visibles des deux côtés), identifiants gardés dans `crm_parametres/drive`. Tu peux les renommer et les déplacer ; il ne faut pas les supprimer. Privés (aucun partage). **Gros fichiers** : jamais par la fonction ; téléversement reprenable par morceaux, directement vers Drive.
**Parcours sur téléphone** : fiche de l'affaire → G-Drive → « Téléverser un fichier » (sélecteur d'iOS : photos, fichiers) → choix du « contenu » → barre de progression → la pièce apparaît. En coulisse : l'appli demande à `jetonDrive` un jeton d'1 h (la fonction vérifie ta connexion Firebase : e-mail vérifié et autorisé), puis envoie le fichier directement à Drive.
**Écran de consentement Google** : une seule fois, **sur ton Mac**, via `outils/autoriser-drive.js` (portée `drive.file`) ; plus rien sur le téléphone. Application « externe », à publier **« En production »** (en « Test », le jeton expire au bout de 7 jours : documenté par Google) ; `drive.file` est annoncée comme portée non sensible **[à confirmer dans la console]**. Le consentement direct sur le téléphone reste le repli si le prototype échoue.
**À vérifier sur ton iPhone** : le sélecteur de fichiers dans l'appli installée (`Permissions-Policy` de `firebase.json` interdit la caméra : le choix « Prendre une photo » doit quand même fonctionner) ; recette section 9.

### 5.8 Prototype Drive (étape 1, avant tout le reste)

Script local (`outils/prototype-drive.js`) que **tu** lances sur ton Mac, avec un dossier de test `ZZ prototype Chevalier IA OS` (rien de réel). Ce que ça teste : (A) obtenir un jeton de rafraîchissement avec la portée `drive.file` seule ; (B) créer un dossier et téléverser un fichier côté serveur, visibles et privés dans ton Drive ; (C) un second jeton d'1 h obtenu plus tard par le même client retrouve, renomme et lit ce fichier (visibilité commune) ; (D) la session de téléversement reprenable accepte-t-elle des morceaux **sans** en-tête d'autorisation (une source tierce affirme que non ; non confirmé par la doc officielle) ; (E) un envoi depuis un navigateur (page locale) de 50 Mo par morceaux fonctionne (CORS) ; (F) l'écran de consentement est bien « En production ».
**Critères de réussite** : A, B, C, E et F vrais ; D connu. **Replis** : si D est faux, pour les agents : (1) la fonction relaie les fichiers jusqu'à ~20 Mo (limite d'une requête, base64 compris) ; (2) au-delà, l'agent dépose le fichier dans Drive autrement et `joindre_lien` crée la pièce par lien (consigne de repli). Si C est faux : on abandonne `drive.file` partagé, les pièces passent **par lien seulement**.

**Résultat (02/10/2026) : A, B, C, D, E vrais, F (console) confirmé ; aucun repli déclenché.** Détail dans `prototype-drive.md`. Reste le contrôle F à 8 jours.

**Étape 2, écarts de réalisation (02/10/2026)** : SDK MCP figé en **1.32.0** (avec `firebase-functions` 7.4.0, `firebase-admin` 14.5.0, `@google-cloud/secret-manager` 7.1.1, `zod` 4.6.5, passé à 4.6.7 le 13/11/2026 avec `puppeteer-core` 25.17.0) ; format du secret `MCP_JETONS` : une entrée JSON par ligne (un tableau JSON est aussi accepté) ; `predeploy` et `scripts/preparer-fonctions.js` sont reportés à l'étape 3 (premier besoin de `logique.js` côté serveur) ; les limites de débit arrivent avec l'écriture (étape 4). Guide : `mcp-etape-2.md`.

**Étape 3, écarts de réalisation (03/10/2026)** : étape limitée à la **lecture** ; l'extraction des enchaînements d'écriture de `donnees.js` vers `logique.js` est reportée à l'étape 4 (là où elle sert, et pour ne pas toucher l'écran sans nécessité) ; `predeploy` et `scripts/preparer-fonctions.js` sont faits ; l'accès aux données passe par une petite interface (`liste`, `document`) réalisée pour Firestore et pour la mémoire (tests) ; `lire_audit` est en service sur une collection encore vide. Guide : `mcp-etape-3.md`.

**Étape 4, écarts de réalisation (03/10/2026)** : écriture, suppression, audit, restauration et plafonds livrés ; l'extraction des plans d'écriture vers `logique.js` (reportée de l'étape 3) est faite, avec les 98 parcours rejoués. Écarts : (1) `crm_audit` ne garde **pas** les paramètres reçus (contenu de fiches conservé à vie : contraire à la décision « sans contenu ») mais seulement leurs noms (`parametresRecus`) ; les valeurs, tronquées à 2 000 caractères, vont dans `crm_audit_avant` avec l'expiration à 90 jours ; (2) la restauration compare le document **entier** à la copie « après » (et non `modifieLe`) ; (3) contrôle de concurrence ajouté : chaque paquet d'écriture est une transaction qui vérifie l'état lu au départ ; (4) plafond de requêtes par minute **en mémoire de l'instance** (au pire 3 × 120), écritures par heure et suppressions par jour dans `mcp_limites` ; « une écriture » = un appel d'outil ; (5) `creeLe`/`modifieLe` portent l'heure de la fonction, `via: mcp` marque la création ; (6) `retirer_document` prend `index` ou `url` (pas d'identifiant de document avant l'étape 7) ; `supprimer_note` et `supprimer_activite` n'exigent pas de confirmation par le nom (l'écran non plus) ; (7) les outils vérifient l'existence des liens, étiquettes, offres et étapes (l'écran non) ; (8) version de l'appli inchangée (2.0.0), la 2.0.1 étant prise par la branche `mcp`. Les règles Firestore 5.5 sont dans `firestore.rules` (publiées par Jérôme, ordre : règles puis fusion) ; le TTL de 90 jours se crée dans la console. Guide : `mcp-etape-4.md`. **Résultat (03/10/2026) : validée en réel**, essai de 15 vérifications par `outils/essai-ecriture.mjs` sur le serveur déployé, règles publiées, TTL créé.

### 5.9 Tests (émulateurs Auth, Firestore, Functions ; `cd tests && npm test`)

Nouveaux fichiers : `tests/fonctions.test.js` (couche métier, audit, outils), `tests/jetons.test.js`, `tests/logique-partagee.test.js` (importe la copie de `functions/partage/` et rejoue des cas de `logique.js` sous Node 22), `tests/regles.test.js` étendu. Un test nommé par comportement :

1. **Audit écrit même si l'écriture échoue** (on fait échouer le lot 2 ; la ligne d'audit existe avec `statut: echec`).
2. **Rien d'écrit si le lot 1 échoue** (pas d'audit = pas de donnée).
3. **Acteur correct** : un jeton `hermes-bibliothecaire` écrit `auteur: hermes-bibliothecaire`, `via: mcp` dans le fil et l'audit ; un jeton Claude Code écrit le sien.
4. **Jeton révoqué refusé** (`actif: false` pris en compte après expiration du cache) ; jeton inconnu, absent, mal formé refusés ; aucun détail sur la raison dans la réponse.
5. **Droits par profil** : le profil `ecriture` (bibliothécaire) ne peut ni supprimer ni restaurer (refus côté serveur, même si l'appel arrive).
6. **Suppression récupérable** : supprimer une personne avec choix « affaires » puis `restaurer_depuis_audit` redonne exactement les mêmes documents (mêmes identifiants, mêmes liens).
7. **Restauration refusée si le document a changé depuis** ; `forcer` la permet.
8. **Copie « avant » expirée** : message clair.
9. **Doublons** : créer une personne de même nom/e-mail est refusé (`trouverDoublonsPersonne`), comme sur l'écran ; `forcer` documenté.
10. **Intégrité** : supprimer une organisation qui a des personnes est refusé (`verifierSuppressionOrganisation`) ; la confirmation par le nom est exigée.
11. **Règles de `logique.js` appliquées** : changement d'étape (événements, statut, archive en « Facture payée »), perdue/rouvrir (la pause a été supprimée le 22/10/2026), encaissement, dates Paris ; **test de parité** : mêmes scénarios exécutés par les fonctions et par les fonctions pures de l'écran donnent les mêmes documents.
12. **Copie de `logique.js` identique à la source** (octet pour octet).
13. **Débit** : le 121e appel d'une minute reçoit 429 ; le plafond de suppressions est respecté.
14. **Journaux sans secret** : aucune sortie ne contient le jeton, l'en-tête, des contenus de fiches.
15. **Origin et méthode** : `Origin` inconnu refusé, `GET` refusé.
16. **Nommage des pièces jointes** (caractères interdits, doublon, extension) ; **`joindre_lien`** refuse un lien sans `http`.
17. **Règles Firestore** : voir 5.5 ; les 45 cas actuels restent verts.
18. **Export/restauration** : sauvegarde → effacement → `restaurer-export.js` → identique (dates comprises).
19. **Contrôles statiques adaptés** : `functions/**` exclu de la publication ; aucune clé ni jeton dans le dépôt (analyse de motifs `cia_`, clés privées, `client_secret`) ; `crm_prospects` jamais référencé ; Node 22 ; workflow étendu.
20. **Parcours Playwright (existants, 98)** inchangés ; nouveau : ajout d'un lien, téléversement simulé (Drive remplacé par un faux serveur local) sur ordinateur et téléphone.

**Ce que les émulateurs ne prouvent pas** (donc recette manuelle) : Drive réel, Secret Manager réel, la réécriture Hosting, le déploiement, le consentement Google, l'iPhone, Hermes réel. Aucun test n'utilise de vraies données ; le projet de test reste `demo-chevalier-ia-os`.

### 5.10 Déploiement, rôles Google et workflow

**Workflow étendu** (`.github/workflows/firebase-hosting.yml`) : à la suite de l'étape actuelle (action Hosting inchangée, pour ne pas toucher à ce qui marche), une étape préalable déploie **d'abord** les fonctions (`npx firebase-tools@15.32.0 deploy --only functions --project chevalier-ia-os --non-interactive`, identifiants écrits dans un fichier temporaire à partir du même secret), puis Hosting (qui contient la réécriture vers la fonction). Si les fonctions échouent, Hosting n'est pas déployé. Les règles Firestore restent **hors** déploiement (comme aujourd'hui). Ce n'est pas un `firebase deploy` à la main : il tourne dans le workflow, déclenché par ta fusion sur `main`.

**Rôles Google du compte de service du secret `FIREBASE_SERVICE_ACCOUNT_CHEVALIER_IA_OS`** [liste à confirmer au premier déploiement ; je ne peux pas lire ta console]. Page : console Google Cloud → projet `chevalier-ia-os` → **IAM et administration → IAM**, ligne du compte `…@chevalier-ia-os.iam.gserviceaccount.com` créé pour GitHub, crayon « Modifier le compte principal » → « Ajouter un autre rôle ». Rôles probables à ajouter :
1. **Administrateur Cloud Functions** (`roles/cloudfunctions.admin`).
2. **Utilisateur du compte de service** (`roles/iam.serviceAccountUser`) — idéalement accordé seulement sur le compte d'exécution des fonctions (IAM → Comptes de service → ce compte → Autorisations → Accorder l'accès).
3. **Administrateur Cloud Run** (`roles/run.admin`) : un service Cloud Run « public » demande de régler son invocation.
4. **Rédacteur Artifact Registry** (`roles/artifactregistry.writer`) et l'accès au bucket de sources des fonctions : demandés selon les messages d'erreur du premier déploiement.
Je procède **un rôle à la fois** : le déploiement échoue avec le rôle manquant nommé, tu l'ajoutes, on relance. Le déploiement lit les secrets **à l'exécution** (pas de liaison au déploiement), donc **pas** de rôle d'administration de secrets pour le workflow.
**APIs à activer** (console → API et services → Bibliothèque) : Cloud Functions, Cloud Run, Cloud Build, Artifact Registry, Secret Manager, Google Drive. Elles ne coûtent rien tant qu'on ne s'en sert pas.
**Nettoyage des images** : activer une stratégie de suppression des anciennes versions dans Artifact Registry (sinon quelques centimes qui s'accumulent) **[à confirmer]**.

**Ordre des étapes, une Pull Request chacune** (j'ai avancé le déploiement : c'est la partie la plus risquée) :

| # | Pull Request | Ce que je fais | Ce que tu fais (console / Mac) | Retour arrière |
|---|---|---|---|---|
| 0 | Plan | branche `mcp`, `docs/plan-mcp.md`, roadmap | relire, fusionner | revert |
| 1 | Prototype Drive | `outils/prototype-drive.js`, `autoriser-drive.js`, doc | activer l'API Drive ; écran de consentement « externe » puis « En production » ; créer l'identifiant OAuth « application Web » (URI de redirection `http://localhost:8085/`) ; lancer les scripts | supprimer l'identifiant OAuth ; rien n'est déployé |
| 2 | Squelette des fonctions | `functions/`, `firebase.json`, workflow étendu, `qui_suis_je`, jetons, tests statiques, README | APIs ; rôles du compte de service un par un ; secret `MCP_JETONS` (créé avec `creer-jeton.js`) + accès au compte d'exécution ; budget 5 € ; fusion ; essai `curl` | revert de la PR ; supprimer le service `mcp` dans Cloud Run (le CLI ne supprime pas seul) |
| 3 | Couche métier + audit + lecture | extraction dans `logique.js`, `donnees.js` adapté, `coeur/`, outils de lecture, tests 11 et parité | relancer `npm test` ; fusionner | revert |
| 4 | Écriture, suppression, restauration | outils d'écriture/suppression/restauration, tests 1 à 10 | **publier les règles 5.5** ; activer le TTL sur `crm_audit_avant` ; fusionner | revert ; republier les anciennes règles |
| 5 | Sauvegardes | `sauvegarder`, `purger_sauvegardes`, `restaurer-export.js` | PITR et copies planifiées ; secret `DRIVE_OAUTH` ; dossier de sauvegarde | revert ; désactiver PITR et la planification |
| 6 | Branchement des clients | `docs/branchement-mcp.md` (Hermes, Claude Code ; **Claude Code fait et validé le 03/10/2026**, Hermes à faire) | config Hermes sur le VPS ; ajout dans Claude Code ; 1 jeton par client | révoquer le jeton |
| 7 | Pièces jointes dans l'appli | modèle, écrans (ordinateur et téléphone), `jetonDrive`, `preparer_televersement`, `joindre_fichier_drive`, version **2.1.0** (`version.json` + `js/os/version.js`) [à confirmer : 2.1.0 ou 2.0.1] | essai sur l'iPhone | revert (le bandeau « Nouvelle version » reprend la précédente) |
| 8 | Recette et clôture | rapport, `roadmap.md`, README | recette 9, définition de « terminé » | — |

Chaque fusion déploie seule ; je ne lance jamais de déploiement, ne publie jamais de règles, ne pousse jamais sur `main`.

**Configuration des clients** (étape 6) :
- **Hermes Agent** (`~/.hermes/config.yaml`, vérifié dans leur documentation sur GitHub, version `main`) :
  ```yaml
  mcp_servers:
    chevalier_ia_os:
      url: "https://chevalier-ia-os.web.app/mcp"
      headers:
        Authorization: "Bearer ${env:CHEVALIER_MCP_TOKEN}"
      timeout: 120
      tools:
        include: [qui_suis_je, chercher, lire_personne, lire_organisation, lire_affaire, lister_affaires, lister_activites, lister_documents, lire_reglages, lire_audit, creer_personne, modifier_personne, creer_organisation, modifier_organisation, creer_affaire, modifier_affaire, changer_etape, marquer_perdue, rouvrir_affaire, ajouter_note, modifier_note, creer_activite, terminer_activite, joindre_lien, retirer_document, preparer_televersement, joindre_fichier_drive, sauvegarder, lister_sauvegardes, purger_sauvegardes]
  ```
  Transport par défaut = Streamable HTTP ; `include` prime sur `exclude` ; les noms de la liste sont les noms natifs du serveur. Le jeton va dans le fichier d'environnement du VPS (permissions 600), pas dans le YAML. **Je n'ai trouvé aucune version minimale ni de numéro de version à jour : lance `hermes --version` sur le VPS et envoie-moi le résultat** ; l'exacte forme du préfixe des noms d'outils vus par l'agent est à confirmer à la première connexion.
- **Claude Code** : `claude mcp add --transport http chevalier-ia-os https://chevalier-ia-os.web.app/mcp --header "Authorization: Bearer $CHEVALIER_MCP_TOKEN"` [syntaxe à confirmer dans l'aide de ta version] ; le jeton reste dans une variable d'environnement de ton Mac, **jamais** dans un fichier du dossier synchronisé avec Drive.

## 6. Coûts (estimation honnête, non vérifiée sur les pages de prix : le proxy les bloque)

Usage supposé : quelques milliers d'appels par mois. Fonctions : 2 millions de requêtes gratuites par mois (donc 0 €). Firestore : l'audit ajoute environ 3 écritures par écriture métier, très en dessous des quotas gratuits quotidiens. Secret Manager : 6 versions actives et 10 000 accès gratuits par mois ; avec un cache de 60 s, une instance chaude fait jusqu'à ~43 000 accès/mois, soit environ 0,10 $ au-delà. PITR : ~0,15 $/Go/mois, base de quelques Mo. Copies planifiées : quelques centimes. Cloud Build et images : quotas gratuits, nettoyage conseillé. **Ordre de grandeur : de 0 à 1 € par mois.** Garde-fous : budget 5 € avec alertes (console → Facturation → **Budgets et alertes**) ; l'alerte **ne coupe rien** (Google le précise) ; vrais freins : 3 instances, plafonds par jeton, coupure d'urgence 5.4.

## 7. Risques restants (du plus au moins grave) et ce que je ne sais pas

| # | Risque | Parade |
|---|---|---|
| R1 | Un jeton volé donne l'accès en écriture à toute la base | jetons longs, profils, plafonds, révocation < 1 min, copies Google, audit |
| R2 | Un agent boucle ou écrit massivement de mauvaises données | plafonds, audit, restauration par opération, PITR |
| R3 | Fusion « rouge » publiée | Tests sur PR : oui, workflow `tests.yml` (18/10/2026) ; on fusionne quand la coche « Tests » est verte |
| R4 | Le prototype Drive échoue (visibilité commune, session de téléversement) | repli par lien / relais ≤ 20 Mo |
| R5 | Rôles Google du compte de service incomplets : déploiements en échec | un rôle à la fois, messages du CLI |
| R6 | Écran de consentement resté en « Test » : accès Drive coupé après 7 jours | passer « En production », contrôle avant la clôture |
| R7 | Parité écran/serveur : une règle divergente | extraction dans `logique.js` + test de parité |
| R8 | Départ à froid (1 à 3 s au premier appel) | timeout Hermes de 120 s ; pas d'instance minimale (coût) |
| R9 | Version de Hermes ou du SDK MCP différente de ce que décrit la documentation | prototype de connexion à l'étape 6 |
| R10 | Données personnelles dans l'audit | copies 90 jours, paramètres tronqués |

**Je ne sais pas encore** : la forme exacte de la réécriture Hosting vers une fonction à Paris ; la liste exacte des rôles du compte de service ; si la session de téléversement Drive accepte des morceaux sans en-tête ; si `drive.file` est bien non sensible pour la mise en production ; la version de ton Hermes ; la version exacte du SDK MCP à figer ; les prix en vigueur (pages bloquées) ; le comportement du sélecteur de fichiers sur l'iPhone en appli installée.

## 8. Fichiers existants à réutiliser

`js/modules/crm/logique.js` (toutes les règles pures : `nouvellePersonne`, `nouvelleAffaire`, `changementEtape`, `marquerPerdue`, `rouvrirAffaire`, `ajouterEncaissement`, `ajouterDocument`, `trouverDoublonsPersonne`, `trouverDoublonsOrganisation`, `planSuppressionPersonne`, `verifierSuppressionOrganisation`, `confirmationValide`, `exportJson`, `nomFichierExport`, `rechercherSuggestions`, `filtrerAffaires`) ; `donnees.js` (modèle d'orchestration à extraire) ; `tests/logique.test.js` (772 lignes de cas à rejouer sur la copie) ; `tests/regles.test.js` (modèle des tests A) ; `tests/e2e/serveur.js` (serveur statique de test) ; `activites.js` ligne 214 (affichage `auteur`, à compléter par `via`).

## 9. Recette manuelle (toi) et définition de « terminé »

1. Dans la console (étape 2), vérifier : budget 5 € avec 3 alertes ; le secret `MCP_JETONS` ne contient aucun jeton en clair.
2. `curl` sur `/mcp` avec un jeton valide : `qui_suis_je` répond ; sans jeton ou avec un jeton révoqué : refus.
3. Hermes crée une affaire de test et la relit ; `lire_audit` affiche `hermes-bibliothecaire`, `via: mcp` ; la fiche de l'écran affiche « hermes-bibliothecaire · via MCP ».
4. Claude Code supprime cette affaire de test ; `restaurer_depuis_audit` la remet à l'identique.
5. Le bibliothécaire tente `supprimer_affaire` : refusé.
6. Jeton révoqué dans Secret Manager : refus en moins d'une minute.
7. Sur l'iPhone (appli installée) : téléverser un fichier sur une affaire ; il apparaît dans la fiche et dans Drive (dossier `Jerome IA OS Attachments`, nom `AAAA-MM-JJ - affaire - contenu`), privé.
8. Sauvegarde hebdomadaire exécutée par Hermes ; fichier dans Drive ; restauration du JSON essayée sur une base de test ; copie Google quotidienne et PITR visibles dans la console.
9. `cd tests && npm test` passe entièrement ; l'écran de consentement est « En production » depuis plus de 8 jours et l'accès Drive marche toujours.

**Terminé** = les points 3 à 9 vérifiés + `roadmap.md` à jour + rapport de construction.

## 10. Récapitulation en dix lignes

1. Une fonction Google à Paris (Node 22) sert le MCP sur `chevalier-ia-os.web.app/mcp`, déployée par ta fusion sur `main`, comme le site.
2. Un jeton par client ; seules les empreintes sont dans Secret Manager ; révocation en moins d'une minute.
3. Profil `ecriture` (bibliothécaire) : lire, écrire, joindre, sauvegarder ; profil `complet` (Claude Code) : tout, y compris supprimer et restaurer.
4. Les règles métier restent uniques : j'extrais dans `logique.js` les enchaînements aujourd'hui cachés dans `donnees.js`, utilisés par l'écran et par les fonctions.
5. Chaque écriture est journalisée en deux temps ; copies « avant » gardées 90 jours (RGPD) ; restauration par opération.
6. Règles Firestore : l'audit devient lisible mais non modifiable depuis l'appli (le joker actuel est restructuré), à publier par toi.
7. Sauvegardes : JSON hebdomadaire 12 semaines dans Drive, copies Google quotidiennes 7 jours, PITR.
8. Pièces jointes sur les affaires, par lien ou téléversement ; le téléphone reçoit un jeton Drive d'1 h de la fonction, sans écran Google.
9. D'abord un prototype Drive (sur ton Mac), puis le squelette de déploiement, puis le métier, l'écriture, la sauvegarde, les clients, l'appli : une PR par étape.
10. Budget 5 € en alerte, 3 instances, plafonds par jeton ; zéro secret dans le dépôt ; aucune donnée réelle dans les tests.

## 11. Diagnostic des fichiers joints (outil TEMPORAIRE, ajouté le 26/10/2026)

**Pourquoi.** On ne sait pas ce que ChatGPT et Claude envoient réellement à un outil MCP quand tu joins une photo ou un PDF à la conversation et que tu dis « mets ça dans la fiche de X » : un vrai lien de téléchargement, un simple mot comme `chat_upload`, ou rien. L'outil `diagnostiquer_fichiers` sert à le savoir par un essai réel, avant de construire quoi que ce soit.

**Ce que fait l'outil.** Lecture seule, ouvert à tous les profils de lecture (`lecture`, `ecriture`, `complet` ; pas à `agent-devis`, dont la liste blanche de 21 outils ne le contient pas) comme les autres outils de lecture, et il passe par la même porte (`servirMcp`) : aucune nouvelle entrée, aucune porte dérobée. Il ne télécharge rien, n'écrit rien dans la base ni dans l'audit (`crm_audit`). Il répond une phrase française courte, par exemple « J'ai reçu 3 éléments : 3 liens de téléchargement (hôte files.…), types image/jpeg. Rien n'a été enregistré. », ou « J'ai reçu le mot « chat_upload » au lieu d'un lien : l'assistant n'a pas transmis le fichier. ».

**Ce qui est noté (liste blanche).** Une seule ligne dans le journal technique de la fonction (`message: mcp_diagnostic`, pas dans Firestore) : nombre d'éléments, type de chaque élément, noms des champs, longueur des textes, **nom d'hôte seulement** des adresses (jamais l'adresse complète, jamais ses paramètres), `mime_type`, `file_name` s'il fait 80 caractères au plus et ne contient pas `://`, et la longueur de la note (jamais son texte). Une seule fonction (`resumerForme`, dans `functions/src/mcp/diagnostic-fichiers.js`) fabrique la réponse **et** la ligne de journal : elles ne peuvent pas différer.

**ChatGPT.** Le champ `fichiers` est déclaré comme paramètre de fichier (`_meta["openai/fileParams"] = ["fichiers"]`) ; `servirMcp` transmet maintenant le champ `meta` d'un outil (partagé avec le serveur des clients, sans effet pour les autres outils). **Non vérifié** : la référence d'OpenAI (Apps SDK, descripteur d'outil `_meta`, https://developers.openai.com/apps-sdk/reference) est bloquée depuis le bac à sable ; la forme attendue `{ download_url, file_id?, mime_type?, file_name? }` est à confirmer par l'essai. **Mise à jour du 25/12/2026** : le champ est maintenant une liste d'objets (`download_url` et `file_id` obligatoires, `mime_type` et `file_name` facultatifs), la forme que la référence d'OpenAI demande ; un essai avec une photo et l'ancienne forme « tout accepter » avait été refusé par ChatGPT.

**Interrupteurs d'urgence.** Aucun code nouveau : ceux de `securite-et-pannes.md`, section 4, coupent cet outil comme les autres (secret `MCP_JETONS` pour Claude Code et Hermes, collection `mcp_oauth` pour le téléphone et claude.ai).

**À retirer après l'essai** (voir `.github/A-FAIRE.md`) : l'outil dans `functions/src/mcp/outils/lecture.js`, le fichier `functions/src/mcp/diagnostic-fichiers.js`, le nom dans `js/os/registre.js` (`OUTILS_COMMUNS`), `tests/mcp-diagnostic-fichiers.test.js`, et le compte d'outils dans `tests/mcp-clients.test.js`, `tests/mcp.test.js` et `tests/lecture.test.js`. Le champ `meta` de `servirMcp` peut rester (inoffensif).

### Scénario d'essai pour Jérôme (10 minutes)

Connecteur déjà branché dans l'assistant (ChatGPT et Claude). Ne joins que des fichiers sans importance (une photo de ton bureau, un PDF vide), jamais un document de client.

1. **Ordinateur, Claude** : nouvelle conversation, joins 2 photos et 1 PDF, puis écris : « Mets ces 3 fichiers dans la fiche de Dupont. Utilise seulement l'outil diagnostiquer_fichiers pour l'instant. » Note la phrase que l'outil renvoie.
2. **Téléphone, Claude** : même chose avec 1 photo prise sur le moment.
3. **Ordinateur, ChatGPT** : mêmes fichiers, même phrase. Note la phrase.
4. **Téléphone, ChatGPT** : 1 photo, même phrase.
5. **Cas vide** : dans l'un des deux, sans rien joindre : « Utilise l'outil diagnostiquer_fichiers. » La réponse doit dire qu'aucun fichier n'a été reçu.

Rapporte à Claude les 4 ou 5 phrases telles quelles. Si un assistant répond qu'il ne trouve pas l'outil ou ne sait pas passer le fichier, note-le aussi : c'est une réponse utile.


## Règle des listes (MCP1-B, 19/12/2026)

**Règle** : toute liste offerte par le MCP se trie, se filtre et se pagine « d'office », sans jamais couper une liste en silence. Le **socle** est écrit une seule fois dans `functions/src/mcp/outils/parametres-liste.js` (zod seulement, aucun import de `base/`, `partage/` ni `coeur/` : le dossier `mcp/` est copié chez les clients) :

| Réglage | Sens |
|---|---|
| `limite`, `page` | taille et numéro de page (le plafond de `limite` est celui de l'outil) |
| `tri`, `sens` | colonne triée (déclarée par l'outil) et `asc` / `desc` ; `sens` sans `tri` est refusé ; sans `sens`, le sens habituel de la colonne à l'écran |
| `date_du`, `date_au` | période, bornes incluses, AAAA-MM-JJ réels entre 2000 et 2100, 3 660 jours au plus (seulement si le champ date existe et a un sens) |
| `montant_min`, `montant_max` | euros, au centime, entre -10 000 000 et 10 000 000 (seulement si le champ montant existe) |
| `compter` | vrai : seulement le nombre et le total, sans lister (refusé avec `page`, `limite`, `champs`) |
| `champs` | les champs à rendre (liste légère par défaut, `id` toujours rendu) |

Chaque réponse dit `total`, `incomplet` (et la page suivante dans `message`) et `adresse_ecran` (l'adresse relative de l'écran qui montre la même liste). Une demande invalide est refusée par une erreur qui cite le réglage, la valeur reçue (courte), les valeurs possibles et un exemple (`ErreurParametre`) : jamais de plantage, jamais d'injection (les valeurs voyagent en paramètres).

**Le MCP ne calcule rien de métier** : la période, le montant et le tri passent par les fonctions de l'écran (`filtrer`, `trier` de `js/modules/achatsfactures/logique.js`, copiées dans `functions/partage/`). Ni `anomalie` ni `controles` : le statut de contrôle est un chantier séparé.

**Garde `LISTES_SANS_SOCLE`** (`tests/mcp-achats-liste-pilotable.test.js`, B15) : chaque outil `lister_*` (ou marqué `liste`) déclare sa liste (`liste: PARAMETRES.declaration`) OU figure dans ce tableau écrit en dur. Un nouvel outil de liste hors tableau, sans socle, fait échouer le test ; un outil qui prend le socle sort du tableau. Les autres listes (MCP8) gardent leur ordre et leurs réglages d'aujourd'hui, un outil à la fois. Après MCP1-C, `lister_articles_achat` a lui aussi le socle (`liste-articles.js` : `tri`, `sens`, `compter`, `champs` ; ni période ni montant, « non applicable » : le dernier prix n'est lu que pour la page rendue) et sort du tableau.

**Incohérences d'avant, signalées et non corrigées** : plafonds de `limite` variables (50 à 500) ; seuls `lister_factures_achat`, `lister_articles_achat` et `lister_courrier` ont `page` ; `lire_ecarts_lecture` a `du` / `au` (avec `au` exclu) alors que le socle a `date_du` / `date_au` (inclus) ; mélange tiret bas / camelCase dans les réglages.

## Règle de l'état final après écriture (MCP1-D, I6, 19/12/2026)

**Règle** : un outil MCP qui ÉCRIT rend l'**état final** de ce qu'il vient d'écrire, relu par le serveur dans la base APRÈS l'écriture, dans la clé `etatFinal` de sa réponse ; l'assistant ne relit pas. La règle, la phrase partagée de description et la forme sont écrites une seule fois dans `functions/src/mcp/outils/etat-final.js` (aucun import de `base/`, `partage/` ni `coeur/`) ; la relecture est faite par le service des Achats (`relireEtatFinal`, `functions/src/base/assistant-achats.js`) avec les fonctions de la liste des factures : l'état final EST ce que `lister_factures_achat` rend pour cette facture, rien de plus.

`etatFinal` = `{ id, statut, etatAffiche, fournisseur, numero, typeDocument, montantTtc, chantier, adresse_ecran }` (le type dit si le montant est celui d'un avoir ; `corriger_facture_achat` ajoute `dateFacture`, `montantHt`, `montantTva` pour que le champ corrigé se voie), plus `test: true` (facture de test) et `etatExplication` (état inconnu) seulement quand ils s'appliquent. `adresse_ecran` est la liste de l'écran des Factures filtrée sur le statut (l'écran n'a pas d'adresse propre à une facture). Si la relecture échoue, `etatFinal: null` et `etatFinalMessage` le dit (jamais un état inventé) : pour valider, relier et corriger l'écriture est faite ; pour l'affectation (relue aussi quand rien n'est écrit ou que le geste est incertain) le message est neutre et ne garantit rien. La relecture se fait dans une transaction figée (un seul instant). `valider` et `relier` rendent aussi `avertissement` (textes lus sur des PDF). Dans le cas d'un geste incertain ou refusé `a_change`, « relis avec lire_affectation_facture_achat » reste dans `message` : le cadre et les compteurs ne disent pas si un bon, une ligne ou une catégorie a changé.

**Quatre outils d'abord** (cap de Jérôme du 18/12/2026) : `choisir_agence_facture_achat`, `relier_facture_achat_chantier`, `corriger_facture_achat` (rend le montant relu dans la base, pas la valeur envoyée) et `affecter_lignes_facture_achat` (le cadre chantier et `reste` = lignes encore « à choisir » et catégories à donner, relus aussi en cas de refus, de partiel ou d'incertain ; la phrase « Relis avec lire_affectation_facture_achat… » est retirée quand `etatFinal` est rendu). Les onze autres outils d'écriture sur les factures d'achat (`ajouter_facture_achat`, `refuser_facture_achat`, `rejeter_facture_achat`, `annuler_rejet_facture_achat`, `marquer_test_facture_achat`, `demarquer_test_facture_achat`, `mettre_a_negocier_facture_achat`, `accepter_prix_facture_achat`, `corriger_ligne_facture_achat`, `ajouter_ligne_facture_achat`, `remettre_valeur_lue_facture_achat`) viendront par lots ; un test (`tests/mcp-achats-etat-final.test.js`, D5) fige leur description et leur schéma (empreinte de `corriger_ligne_facture_achat` reprise par la migration 144 du 22/12/2026 : le code et l'unité d'une ligne d'une facture dont l'agence est validée se corrigent sans la rouvrir, la ligne est rattachée au bon article). Une règle métier d'écriture ne change pas : seule la réponse s'enrichit. **Absent chez les clients** (les Achats vivent dans la base de la maison).
