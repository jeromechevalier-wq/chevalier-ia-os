# Plan de la future base (Google Cloud SQL, PostgreSQL 17, sans Supabase)

**Ce dossier est un PLAN.** Rien ici n'est branché à une vraie base. Les fichiers décrivent la base de demain ; un petit programme (`tester.js`) les essaie sur une base jetable, créée sur le Mac pour quelques secondes puis arrêtée.

## Règle permanente : des noms génériques dans la base (décision de Jérôme du 28/11/2026)

**Dans la base, des noms génériques ; le mot du métier se personnalise à l'affichage.** Aucune table, colonne, contrainte, fonction ni valeur de liste ne porte un mot d'un métier (« ouvrage », « fourniture »…) : un artisan dit « ouvrage », un autre « prestation » ou « lot ». Le mot affiché vient d'un réglage ou d'un libellé par défaut (`js/modules/devisbase/types-base.js`). Exemples : la table `articles_vente_composants` (et non `ouvrages_composants`), la colonne `article_compose_id`, les types d'articles `type01` … `type05`, `compose`, `texte`. Les textes **affichés** écrits dans la base (messages des refus, explications du registre) gardent encore leurs mots (à revoir, voir `.github/A-FAIRE.md`). Exception connue, traitée par la PR 7b : les chantiers des Achats.

## En deux mots

Aujourd'hui, les données des achats (factures, fournisseurs, chantiers, articles) vivent chez Supabase. Demain, elles vivront dans une base PostgreSQL chez Google, rangée **par espace** (un espace = un client, ou Jérôme). Ce plan reprend **toutes** les tables, vues et fonctions d'aujourd'hui (dépôt BTP, état après la migration 034), avec les **mêmes noms** et les **mêmes colonnes**, pour que les écrans de l'OS et le Pilotage continuent de marcher sans changement. Il ajoute les règles de Jérôme partout.

## Comment l'essayer

```
node outils/base/tester.js
node outils/base/tester.js --avec-a-activer
node outils/base/tester.js --comme-cloudsql
```

- La 1re commande joue les migrations deux fois (pour prouver qu'on peut les rejouer), puis chaque fichier de `tests/` sur une copie neuve.
- La 2e fait la même chose, puis essaie en plus les fichiers « à activer » (`a-activer/002` : le robot ne décide pas, **abandonné le 28/11/2026**, voir règle 14 ; `003` : « qui » pris dans l'identité vérifiée).
- La 3e joue tout **comme dans Cloud SQL** : le compte qui installe la base n'y est **pas** superutilisateur (le compte `postgres` de Cloud SQL, membre de `cloudsqlsuperuser`, peut créer des rôles et des bases ; il peut aussi créer les extensions permises par Google et des déclencheurs d'événements, ce que `admin_cloudsql` ne peut pas : ce mode est donc **plus strict** que Cloud SQL). Ici, un compte `admin_cloudsql` (sans superutilisateur ni `BYPASSRLS`) crée la base et les rôles, joue les migrations, puis les tests ; la sécurité par ligne forcée s'applique donc aussi à lui. Pour les tests seulement, il se donne le droit de « devenir » `porte`, `robot_reflets` et `indicateurs` (`set role`), sans hériter de leurs droits. Se combine avec `--avec-a-activer`.
- Il faut Postgres.app (PostgreSQL 17) sur le Mac, ou le dossier des programmes dans `PG_BIN`. Le programme refuse une version plus ancienne que 17.
- Le programme **refuse de démarrer** si `PGHOST` ou `DATABASE_URL` existe (signe qu'une vraie base est réglée dans le terminal). Il ne parle qu'à la base qu'il vient de créer, par une prise locale, jamais par le réseau, et l'arrête avec `pg_ctl stop`.
- Pas encore branché à la coche « Tests » de GitHub (à brancher plus tard).
- **Renommage d'une ancienne base** (PR 7a, migration 018) : `node outils/base/tester-renommage.mjs [--depuis <commit>]` construit une base avec les migrations d'AVANT (lues dans l'historique Git par `git show`), y met des lignes d'essai dans deux espaces, joue le flux d'installation (018, puis le rejeu de 001 à 018, en une transaction), puis vérifie : aucune ligne perdue, valeurs converties, journal, déclencheurs actifs, empreinte du schéma identique à celle d'une base neuve (`empreinte-schema.sql`), rejeu sans effet, et les tests d'aujourd'hui sur la base installée. Toujours en mode « comme Cloud SQL ». **Pas dans la coche des tests** (il lit l'historique Git) : à lancer à la main avant toute PR qui touche une migration de renommage.

**Tout rejeu va jusqu'à la DERNIÈRE migration** (correction Fable du 28/11/2026) : rejouer une migration seule peut remettre un état plus ancien (ex. : 013 rejouée seule remet l'ancienne phrase du cadenas des IBAN, que 019 remplace par celle du lexique IBAN). Après un rejeu partiel, rejouer jusqu'à la dernière.

**Installer depuis 018** : installer = le fichier de renommage (018) **puis le rejeu complet** des migrations (001 à 018), **en une seule transaction** (`begin;` … `commit;`, `psql -X -v ON_ERROR_STOP=1`, `lock_timeout=5s`), avec une répétition à blanc terminée par `rollback;` d'abord. Avant 018, chaque migration s'installait seule. Les migrations 007, 014 et 015 refusent de se jouer (« jouer d'abord 018 ») sur une base qui a encore les anciens noms. **Non réversible par script** : pour revenir en arrière, restaurer la sauvegarde prise juste avant.

## Les fichiers

| Fichier | Ce qu'il contient |
|---|---|
| `migrations/001_socle.sql` | Les 3 rôles, l'espace et la personne de chaque requête, les règles communes (qui et quand, pas de suppression, journal), le registre. |
| `migrations/002_referentiels.sql` | Fournisseurs, agences, chantiers, articles, rapprochements, favoris, tickets n8n. |
| `migrations/003_reflets.sql` | Les copies de ce qui vit ailleurs : courriels reçus, coûts de l'IA, exécutions n8n, relevés OpenRouter. |
| `migrations/004_factures.sql` | Les factures coupées en 4 (voir plus bas) et la vue `factures` qui les recolle. |
| `migrations/005_fonctions_metier.sql` | Toutes les fonctions d'aujourd'hui, mêmes noms, mêmes paramètres. |
| `migrations/006_vues.sql` | Les 67 vues des tableaux de bord et du Pilotage, recopiées à l'identique. |
| `migrations/007_droits_et_registre.sql` | Qui a le droit de faire quoi, et la liste des tables (source ou reflet). |
| `migrations/008_porte.sql` | `consommer_ticket_porte` : comme `consommer_ticket` (mêmes paramètres, mêmes colonnes), mais l'identifiant de la personne est un uuid stable tiré de `app.utilisateur` (l'e-mail posé par la porte) : `md5('chevalier-ia-os:personne:' \|\| lower(e-mail))::uuid` (le préfixe évite l'empreinte Gravatar, retrouvable par dictionnaire), car les workflows n8n exigent un uuid. La fonction tourne avec les droits de l'appelant : **la porte doit poser `app.espace_id` et une personne (`app.utilisateur`) avant l'appel**, dans la transaction. L'espace vient de la configuration de la porte (secret propre à l'espace, côté serveur), jamais de la requête reçue. Droits : `porte` et `robot_reflets` ; `indicateurs` ne peut plus ni demander ni consommer de ticket. |
| `migrations/009_listes_fermees.sql` | Règle 25 : plus de texte libre pour qui / par où / source / action / table du journal / type de motif / moyen de vérification / unité saisie. Contraintes `check` (jamais un changement de type), posées « not valid » puis validées si les lignes déjà là les respectent. Ajoute les colonnes `par_ou` (toutes les tables), `motif_type` (décisions, corrections), `moyen_type` et `motif_revocation_type` (IBAN). |
| `migrations/010_nettoyage_au_format.sql` | Met au format les valeurs déjà écrites dans une base de **test** (SCAB 04). Ne fait rien sans l'e-mail de Jérôme donné au moment de la jouer (`psql -v email_jerome=…`) : il n'est jamais écrit dans le dépôt. Chaque réécriture laisse une ligne « mise_au_format » au journal. |
| `migrations/011_derniere_information.sql` | Règle 20 : la dernière information en date gagne (correction ou nouveau scan). Change seulement le filtre des corrections dans la vue `factures` (mêmes colonnes). |
| `migrations/012_cadenas_et_tracage.sql` | Règles 3, 4, 15 : « par où » posé par la base sur chaque ligne à partir de `app.par_ou` (réglage écrit par la porte d'après la voie : `ecran`, `assistant`, `n8n`), jamais à partir de la requête ; reflets en ajout seul pour tout le monde, robot compris (seul le tampon `archive_le` des lignes lues se modifie) ; un reflet ne s'écrit que par le robot (ancien `a-activer/001`, branché). |
| `migrations/013_mode_d_emploi.sql` | Règles 23 et 24 : le mode d'emploi rangé dans la base. `mode_emploi_objets` (la personne peut-elle créer, « + », sinon pourquoi) et `mode_emploi_champs` (catégorie, modifiable, phrase du cadenas), sans espace, lecture seule pour les trois rôles. Et l'identifiant d'une ligne ne change plus jamais (`ab_socle_id_fige` sur toutes les tables). |
| `migrations/014_catalogue_vente.sql` | Le catalogue de vente du futur **Devis 0.2.0** (`devisbase`) : `familles_articles` (deux niveaux, type d'article au premier niveau) et `articles_vente` (champs de `CHAMPS_MODIFIABLES` sans `composants`, plus `type`, `actif`, `famille_id`, `url_source`), unités de vente en liste fermée, extension `pg_trgm` et index trigramme sur `libelle_normalise` (si la base la refuse, la migration continue sans l'index). **Pas encore appliquée à la base de la maison d'essai** (geste à faire avec Jérôme). |
| `migrations/015_ouvrages_composants.sql` | Les composants des articles composés (« ouvrages » à l'écran) du **Devis 0.2.0** : `articles_vente_composants` (`article_compose_id`, article composant, `quantite`, `ordre`, `actif`), même espace garanti par les deux clés étrangères. Gardes tenues par la base (déclencheurs) : l'article composé est de type `compose` ; un composant n'est ni un ouvrage (profondeur 1, aucune boucle possible), ni une ligne de texte, ni un article désactivé ; 30 composants actifs au plus ; quantité > 0, 3 décimales, au plus 1 000 000 ; un composant ou un ouvrage qui a des composants actifs ne change pas de type. Retirer = `actif = false`. Aucun prix dans la base : le prix d'un ouvrage est calculé par le service (`calculerOuvrage`, les marges des réglages vivent dans Firestore). Depuis la PR 3c-2, le service `devisBase` écrit cette table par quatre actions (`lire_ouvrage`, `ajouter_composant`, `modifier_composant`, `retirer_composant`) : chaque geste met d'abord à jour l'ouvrage (garde « modifié entre-temps », sans ligne de journal) puis la ligne du composant, et rend le prix recalculé ; la fiche article du module `devisbase` affiche le bloc « Composants de l'ouvrage ». **Pas encore appliquée à la base de la maison d'essai.** |
| `migrations/016_articles_vente_references.sql` | Le prix d'achat **réel** des articles du **Devis 0.2.0** : `articles_vente_references` (un article de vente lié à un ou plusieurs **articles de référence** des Achats, `quantite_vente_par_reference` = unités de vente dans une unité de référence, ex. sac de 25 kg vendu au kg → 25 ; `actif`) et deux vues en lecture : `v_prix_achat_article_vente_lignes` (le détail, prix ramené à l'unité de vente) et `v_prix_achat_article_vente` (dernier prix réel, sa date, son fournisseur, écart avec la fiche, fenêtre de 6 mois). Factures prises en compte : celles de `v_prix_articles` seulement (acceptées, archivées comprises ; ni refusées, ni « à valider », ni avoirs ; rapprochement validé). Gardes (déclencheur) : ni ouvrage, ni ligne de texte, ni référence désactivée ; conversion > 0, 6 décimales, au plus 1 000 000. **La base n'écrit jamais la fiche** (`articles_vente.prix_achat`) : le service le fera sur demande (pas encore : bouton à placer). **Pas encore appliquée à la base de la maison d'essai.** |
| `migrations/017_devis.sql` | Les devis du **Devis 0.2.0** : six tables `devis` (une ligne par **version**, la version 1 est la racine), `devis_sections`, `devis_lignes`, `devis_figes` (la **photo** du devis prise à la finalisation, qui fait foi ensuite, en ajout seul, empreinte posée par la base), `devis_pdf` (état du PDF officiel) et `devis_compteurs`. **Numéro posé par la base** à la finalisation (`DEV-AAAA-MM-JJ-NNN`, `TEST-NNN`), par **verrou de ligne sur le compteur** dans la même transaction : jamais deux fois le même numéro, aucun compteur ne recule. **Gel par déclencheurs** (un devis finalisé ne change plus, sauf statut par les transitions permises, destinataires, essai, chantier lié et archivage ; sections et lignes figées) ; **photo obligatoire** (contrôle différé à la validation) ; un chantier peut avoir plusieurs devis. Noms génériques (`composition` et non `ouvrage` ; seule exception `chantier_id`). **Pas encore appliquée à la base de la maison d'essai.** |
| `migrations/018_noms_generiques_catalogue.sql` | **Renommages seulement** (PR 7a, 28/11/2026) : `ouvrages_composants` → `articles_vente_composants`, `ouvrage_id` → `article_compose_id`, leurs contraintes, index, déclencheurs et fonctions, et les valeurs des types d'articles converties en codes (`fourniture` → `type01`, `main_oeuvre` → `type02`, `ouvrage` → `compose`, `sous_traitance` → `type03`, `materiel` → `type04`, `divers` → `type05`, `texte` inchangé) dans `familles_articles`, `articles_vente` et `devis_lignes`, espace par espace, une ligne de journal par valeur (`qui` = `migration`). **Ne fait rien sur une base neuve ou déjà convertie.** Refuse s'il existe un devis finalisé (sa photo garde les anciens codes). Installation = 018 puis le rejeu de toutes les migrations, en une transaction (voir plus haut). Le nom du fichier 015 ne change pas (le nom d'un fichier n'est pas dans la base). **Pas encore appliquée à la base de la maison d'essai.** |
| `migrations/019_ibans_faux.sql` | **IBAN faux** (PR A15-1, 28/11/2026, nom générique) : table `ibans_faux` (un IBAN déclaré faux par une personne, avec la réponse à « Pourquoi cet IBAN est-il faux ? », ajout seul) ; fonctions `declarer_iban_faux` (déclare, et retire dans la même transaction la vérification active de cet IBAN pour ce fournisseur, type `autre`, motif « IBAN faux : … ») et `revoquer_iban_type` (contrôle le type par `liste_motifs_revocation_iban()`, puis appelle `revoquer_iban` de 005, LA règle, écrite une fois) ; déclencheur `ab_iban_type_revocation` (écrit `motif_revocation_type` quand une vérification est retirée : le type demandé, sinon `non_precise`) et `ac_iban_pas_faux` (un IBAN déclaré faux ne se vérifie plus : `iban_declare_faux`). `revoquer_iban` (005) n'est pas redéfinie : un rejeu de 005 ne casse rien. **Ne réécrit aucune ligne** (les retraits déjà faits gardent un type vide, lu comme `non_precise`). Droits : `porte` lit et ajoute, `robot_reflets` et `indicateurs` lisent. Mode d'emploi : « + » refusé, phrases du lexique IBAN. **Pas encore appliquée à la base de la maison d'essai.** |
| `migrations/020_cles_metier.sql` | **Clés métier sous cadenas** (PR A17, 29/11/2026) : un seul garde-fou générique, `cle_metier_garde(mode, colonnes…)` (déclencheur `ac_cle_metier`, avant modification) : `toujours` = la colonne ne change jamais ; `tant_que_vide` = elle se remplit une fois, puis plus jamais (ni changée ni vidée). Refus : message « Ce champ ne change plus après sa création. », code `P0001`, détail `cle_metier_figee`, indice `table.colonne`. Vaut pour toutes les voies (écran, assistant, n8n, robot) ; seule une migration (`app.utilisateur = 'migration'`, propriétaire de la base) passe. Posé sur `etablissements_fournisseur.siret` (tant_que_vide), `articles_fournisseur` (fournisseur_id, reference, designation, unite : toujours) et `fournisseurs.siren` (tant_que_vide, en plus de la garde existante). Registre : colonnes `cle_metier` et `raison_sans_cle_metier` (l'une ou l'autre). `controle_cles_metier()` liste les tables sans clé ni raison et les clés sans cadenas actif (seule `chantiers` y reste, **en attente de la 7b**). Mode d'emploi : SIRET « tant_que_vide », article « non », avec leurs phrases. Ne réécrit aucune ligne. **Pas encore appliquée à la base de la maison d'essai.** |
| `migrations/021_fournisseurs_modifiables.sql` | **Fiches modifiables** (PR A18, 29/11/2026) : colonne `fournisseurs.email` (facultative, contrôlée par `public.est_email()`) ; fonctions `modifier_fournisseur(p_id, p_champs jsonb, p_qui, p_qui_id)` (nom, e-mail ; modèle `modifier_chantier`), `modifier_agence(p_id, p_champs jsonb, …)` (nom de l'agence, ville, SIRET seulement s'il est vide : le cadenas 020 s'applique) et `ajouter_agence(p_fournisseur_id, p_siret, p_nom_agence, p_ville, …)` (fonction à part, rend l'identifiant ; un SIRET est refusé pour un fournisseur sans SIREN : `fournisseur_sans_siren`) ; déclencheur `ac_unite_figee` sur `articles_reference` (l'unité de référence ne change plus après la création ; ce n'est pas une clé métier). Chaque écriture laisse sa ligne au journal. Droits : `porte` et `robot_reflets` exécutent ; n8n ne peut pas appeler les trois nouvelles fonctions (`RPC_INTERDITES_N8N`). Mode d'emploi : `fournisseurs.nom`, `fournisseurs.email`, `nom_agence`, `ville` « oui » ; `unite_reference` « non » avec sa phrase. **La colonne `email` n'est lue que si elle existe** (écran et assistant : sans 021, pas d'erreur). Ne réécrit aucune ligne. **Pas encore appliquée à la base de la maison d'essai.** |
| `empreinte-schema.sql` | L'empreinte du schéma d'une base (tables, colonnes, contraintes, index, déclencheurs, règles de sécurité, fonctions, vues, droits des trois rôles, registre, mode d'emploi), une ligne par élément, triée : deux bases identiques ont la même empreinte. Utilisée par `tester-renommage.mjs`. |
| `tester-renommage.mjs` | L'essai « ancienne base » du renommage (018) : voir « Comment l'essayer ». Lancé à part, pas dans la coche des tests. |
| `a-activer/001_bloquer_reflets.sql` | Vide : branché dans 012 le 27/11/2026. |
| `a-activer/002_robot_ne_decide_pas.sql` | **Pas appliqué, abandonné (décision de Jérôme du 28/11/2026, règle 14).** Le rôle du robot ne pourrait plus écrire une décision ni une correction. Gardé pour mémoire, à ne pas brancher. |
| `a-activer/003_qui_verifie.sql` | **Pas appliqué.** « qui » des décisions et du journal pris dans `app.utilisateur` (identité vérifiée), plus dans `p_qui` (règle 4). |
| `tests/*.sql` | Les vérifications (voir plus bas). |
| `tester.js` | Le programme qui essaie tout sur une base jetable. |
| `tester-devisbase.mjs` | Joue le VRAI service du catalogue de vente (`functions/src/base/devis-base.js`) devant un PostgreSQL 17 jetable où les migrations sont installées (deux espaces, unités, familles, code en double, « modifié entre-temps », « par où », journal, noms des contraintes ; depuis la PR 3c-2, les ouvrages : composer, prix, refus, vraie concurrence, changement de type, espaces). Lancé à part : `node outils/base/tester-devisbase.mjs`. |

## Les 25 règles de la base, et comment la base les tient

Liste finale du 27/11/2026 (relecture Fable, corrigée par les décisions de Jérôme). Elle remplace les 12 règles d'avant (mêmes numéros de 1 à 12, sauf la 3 et la 6 qui changent de sens). Colonne « État » : **tenue** = la base la fait respecter et un test le vérifie ; **préparée** = écrite et essayée dans `a-activer/`, pas appliquée ; **à faire** = pas encore dans la base.

| N° | Règle | Comment c'est tenu | État | Vérifié par |
|---|---|---|---|---|
| 1 | `espace_id` partout, et dans toutes les unicités | Colonne obligatoire posée par la base ; chaque unicité commence par `espace_id` ; les liens passent par `(espace_id, id)`. | tenue | `01`, `02`, `06` |
| 2 | Chaque table est **source** ou **reflet**, jamais les deux | Table `registre_tables`. Les tables mixtes sont coupées en deux, une vue les recolle. | tenue | `01` |
| 3 | Un reflet n'est écrit que par un robot, ou par la base sur une décision tracée (reprise, règle 18) | La porte n'a plus le droit d'écrire un reflet, et un déclencheur refuse tout rôle qui n'est pas le robot (012). | tenue | `13` |
| 4 | Qui et quand remplis par la base ; « qui » = e-mail vérifié ; « par où » = liste fermée | `cree_le`, `cree_par`, `modifie_le`, `modifie_par` écrits par un déclencheur à partir de `app.utilisateur`. Forme de « qui » (e-mail, ou `n8n` / `migration` / `base`) et de « par où » contrôlée (009). `par_ou` posé par la base à partir du réglage de la porte (012). « qui » des décisions et du journal pris dans l'identité vérifiée : préparé dans `a-activer/003` (point 15 plus bas). **Archiver et désarchiver une facture (PR A6, 28/11/2026)** : une seule porte, `POST /action/archiver_facture` et `/action/desarchiver_facture` de la porte, commune à l'écran, au MCP et à n8n ; « qui » = l'identité vérifiée par la porte (e-mail du jeton, `n8n` pour n8n), « par où » = la voie (`ecran`, `assistant:claude`, `assistant:chatgpt`, `assistant`, `n8n`). n8n doit passer par `/action` ; l'ancien appel RPC direct reste ouvert pour l'instant et sera fermé dans une PR à part. | en partie | `03`, `10`, `13`, `tests/a-activer/03` |
| 5 | Dates-heures avec fuseau | Toutes en `timestamptz`. | tenue | `01` |
| 6 | Jamais de suppression : un seul tampon de fin, à écriture unique, avec un motif (remplacée / archivée / supprimée) | Personne n'a le droit DELETE ; un déclencheur arrête même le propriétaire. On archive (`archive_le`, `archive_par`). **Pas encore** : le motif du tampon, et l'écriture unique (aujourd'hui on peut désarchiver). | en partie | `01`, `04` |
| 7 | Journal avant / après, en ajout seul | `journal_modifications` : une ligne par ajout ou modification ; elle ne se modifie ni ne s'efface. Seule exception, une fois : la mise au format de 010 sur une base de test (accord de Jérôme), elle-même tracée au journal. | tenue | `04`, `12` |
| 8 | Reflet : `source_nom` (liste fermée), `source_ref`, `copie_le` ; une même observation jamais copiée deux fois | Unicité `(espace_id, source_nom, source_ref)` ; forme de `source_nom` contrôlée (009). | tenue | `01`, `06`, `07`, `10` |
| 9 | Contraintes partout (`not null`, `check`, clés étrangères) | Repris d'aujourd'hui et complétés. | tenue | `01` |
| 10 | Montants en `numeric` | Aucun nombre à virgule flottante. | tenue | `01` |
| 11 | Identifiants `uuid` | Partout, sauf le compteur du journal. | tenue | `01` |
| 12 | Simultanéité | Fait pour les numéros des devis (017 : verrou de ligne sur le compteur, `S17.60`+ de `tester-devisbase.mjs`) ; pas fait pour le reste. | en partie | `19`, `tester-devisbase.mjs` |
| 13 | On doit toujours pouvoir rejouer l'historique | Scans, décisions, corrections et journal en ajout seul ; rien n'est effacé. | tenue | `04`, `07` |
| 14 | Une décision dit toujours **qui** l'a prise. Une personne (écran ou son assistant) décide et corrige ; **n8n pourra plus tard valider seul des factures de confiance**, mais tout ce qui vient de n8n est signé `n8n`. Pas de hiérarchie entre valeurs | **Changée le 28/11/2026 (décision de Jérôme)** : l'ancienne règle « un robot ne valide jamais une facture » est **abandonnée**. Ce qui est exigé : une écriture faite par n8n porte `n8n` dans « qui » (`qui` du journal, `decide_par`) et `par_ou = 'n8n'`. Le workflow n8n « 08 ajouter une facture » passe maintenant `p_qui = 'n8n'`. Une décision prise par une personne porte son e-mail. `a-activer/002` (le robot ne décide pas) n'est donc plus à brancher. | en partie | `10` |
| 15 | Reflet en ajout seul ; seule exception : le tampon de fin à écriture unique | Droit UPDATE retiré à tous sur les reflets, robot compris (012) ; seule la case `archive_le` des lignes lues reste modifiable par le robot ; les autres reflets ont en plus un déclencheur « ajout seul ». **Pas encore** : l'écriture unique du tampon (règle 6). | en partie | `04`, `07` |
| 16 | Nouveau scan d'une facture à valider : l'ancien est tamponné « remplacée » tout seul | — | à faire | — |
| 17 | Un reflet qui évolue : une ligne par état observé (unicité élargie à la date d'observation) | — | à faire | — |
| 18 | Revenir à un ancien scan : décision en table source, puis copie ajoutée (scan et lignes), marquée « reprise du n° X, par qui, quand » | `reprise` est déjà dans la liste des sources (009). | à faire | — |
| 19 | Tout jugement sur un reflet est une décision en table source, en ajout seul ; annuler = nouvelle décision | Décisions et corrections des factures : tables sources en ajout seul ; rouvrir = nouvelle décision. | tenue (factures) | `04`, `07` |
| 20 | Valeur affichée : la dernière information en date (correction ou lecture) ; facture décidée : figée ; un scan arrivé après la décision attend la réouverture | Vue `factures` (011) : pour chaque champ, une correction plus ancienne que le scan affiché ne compte plus, sauf si ce scan n'a rien lu pour ce champ ; l'heure exacte de chaque correction (`corrige_le`) est posée par la base. Facture décidée figée (004). | tenue | `07` |
| 21 | Changer de scan : facture à valider seulement ; liens vers les articles refaits, anciens gardés | — | à faire | — |
| 22 | IBAN, SIREN, SIRET jamais modifiés en place ; même fiche, ancienne ligne tamponnée « remplacée », nouvelle ligne ajoutée ; SIREN changé = IBAN à reconfirmer | IBAN : un IBAN confirmé ne se modifie pas, on le révoque (005). SIREN et SIRET : se remplissent une fois, puis ne changent plus (020, `cle_metier_garde`). **Pas encore** : la ligne « remplacée » et la nouvelle ligne (un SIRET mal lu : désactiver l'agence et en créer une bonne). | en partie | `07`, `22` |
| 23 | Mode d'emploi dans la base (droit de créer par table ; catégorie, modifiable, phrase par champ), vérifié par test contre les verrous réels | 013 : deux tables de structure (comme le registre). Catégories : `lu_sur_facture`, `recopie` (relevés n8n qui ne sont pas des factures), `saisi`, `calcule`, `securite`, `comptable`. Modifiable : `oui`, `non`, `avant_decision`, `apres_decision`, `tant_que_vide`. Le test `14` essaie pour de vrai chaque champ sous le rôle de la porte (annulé ensuite). Lu par l'écran Factures (volet Fournisseurs, Chantiers, Articles : « + » et cadenas avec leur phrase) et par l'assistant (`lister_chantiers_achat`, `lister_agences_achat` : `modeEmploi`), par la porte (`LECTURES_NAVIGATEUR`, `LECTURES_ASSISTANT`), PR 2b du 27/11/2026. Sans mode d'emploi (ancienne base, migrations pas appliquées, porte pas republiée) : l'écran reste comme avant. **Pas encore** : le mode d'emploi de `factures` n'est pas rendu à l'assistant. | tenue (écran et assistant) | `14`, `tester-porte` 10b |
| 24 | Toute fiche se modifie sauf les champs cadenassés (avec leur phrase) ; « + » seulement si l'utilisateur est la source ; la base fait foi | 013 : « + » sur chantiers, entreprises, agences et articles de référence seulement. **Écarts connus** (le mode d'emploi dit « non », la porte peut encore les écrire en direct, signalés par le test `14`) : `rapprochements_articles_tous.valide_le` et `valide_par`, `suggestions_refusees_tous.refuse_le` et `refuse_par` (`a-activer/003` ferme les deux « par ») ; à cadenasser. | en partie | `14` |
| 25 | Pas de texte libre pour qui / par où / source / statut / type / action / motif / unité | Contraintes de liste (009) ; un motif = un type en liste fermée + un commentaire libre à côté ; le surveillant échoue sur toute nouvelle colonne de ce genre en texte libre. **Pas encore** : personne n'écrit `motif_type` ni `moyen_type` ; `motif_revocation_type` est écrit depuis 019 (déclencheur : le type demandé par `revoquer_iban_type`, sinon `non_precise` ; les retraits faits avant 019 gardent un type vide) ; `par_ou` est posé par la base (012) mais seulement en `ecran`, `assistant` ou `n8n` (le nom de l'assistant, le workflow et le n° d'exécution ne sont pas connus du serveur de façon sûre ; les migrations ne posent pas `app.par_ou`) (ils restent vides ou `non_precise` tant que la porte, l'écran et n8n ne les envoient pas). | en partie | `10`, `11` |

### Les listes fermées (règle 25, migration 009)

| Colonne | Valeurs permises |
|---|---|
| « qui » : `cree_par`, `modifie_par`, `archive_par` (toutes les tables), `journal_modifications.qui`, `utilisateur` (favoris, tickets) | un e-mail, ou `n8n` (robot seul), `migration`, `base` (un déclencheur de la base) |
| Décisions : `decide_par`, `valide_par`, `refuse_par`, `confirme_par`, `revoque_par` | un e-mail seulement (une personne) |
| `par_ou` (toutes les tables, et le journal) | `ecran`, `assistant`, `assistant:claude`, `assistant:chatgpt`, `n8n`, `n8n:<workflow>`, `n8n:<workflow>#<n° d'exécution>`, `migration`, `base` |
| `source_nom` (reflets) | `courriel`, `courriel:<boîte>`, `depot`, `lecture`, `relecture`, `openrouter`, `n8n:<workflow>`, `reprise` |
| `journal_modifications.action` | les actions de la base et des fonctions métier (`liste_actions_journal()`), et `mise_au_format` |
| `journal_modifications.table_nom` | les tables du registre et les noms gardés pour l'OS (`factures`, `lignes_facture`, `journal_decisions`, `rapprochements_articles`, `suggestions_refusees`) ; refaite par `poser_liste_tables_journal()` |
| `factures_decisions.motif_type` | `non_precise`, `doublon`, `montant_errone`, `pas_pour_nous`, `illisible`, `deja_payee`, `verifie_aupres_du_fournisseur`, `erreur_de_decision`, `nouveau_scan`, `autre` (le commentaire reste dans `motif`, `motif_refus`, `motif_acceptation`) |
| `factures_corrections.motif_type` | `non_precise`, `erreur_de_lecture`, `information_du_fournisseur`, `autre` |
| `ibans_confirmes.moyen_type` | `non_precise`, `appel_fournisseur`, `courriel_fournisseur`, `courrier_fournisseur`, `rib_signe`, `en_personne`, `autre` (le commentaire reste dans `moyen_verification`) |
| `ibans_confirmes.motif_revocation_type` | `non_precise`, `iban_change`, `erreur_de_saisie`, `fraude_suspectee`, `autre` |
| `articles_vente.unite` (catalogue de vente, 014) | `liste_unites_vente()` = `liste_unites()` + `semaine`, `mois` ; rangée sous sa forme normalisée (`normaliser_unite_vente` : celle de `normaliser_unite`, puis `ensemble` → `ens`). Vide permis seulement pour une ligne de texte. |
| `articles_vente.type`, `familles_articles.type` (014), `devis_lignes.type` (017) | `liste_types_article()` : des **codes** depuis 018 : `type01` (Fourniture), `type02` (Main d'œuvre), `compose` (article composé, « Ouvrage » ou le mot du métier), `type03` (Sous-traitance), `type04` (Matériel), `type05` (Divers), `texte` (ou vide) ; le mot affiché vient de `js/modules/devisbase/types-base.js`. Le type d'une famille seulement au premier niveau. `liste_types_ligne_devis()` ajoute `libre` et `saut`. |
| `articles_reference.unite_reference` (saisie) | `liste_unites()` : u, m, ml, m2, m3, cm, mm, km, kg, g, t, l, cl, sac, rouleau, boite, palette, lot, forfait, h, jour, ens, paquet, carton, plaque, barre, botte, seau, bidon, cartouche, pot, tube, paire, kit (après `normaliser_unite`) |

Restent libres, exprès : ce qui est **lu** sur une facture (dont l'unité lue et sa forme normalisée, recopiées dans le catalogue), les notes et les commentaires. Les listes déjà fermées avant 009 (statuts, décisions, genres, types de document…) ne changent pas. `non_precise` est la valeur des lignes d'avant et des écritures qui n'envoient pas encore de type (n8n, écrans) : à remplacer quand l'écran et n8n enverront le type.

**Avant d'appliquer 009 et 010 à une vraie base** : (1) relever les valeurs réelles (`select distinct` sur `decide_par`, `valide_par`, `refuse_par`, `confirme_par`, `journal_modifications.qui`, `cree_par`, `source_nom`, `unite_reference`) et ce que les workflows n8n envoient dans `p_qui` et `source_nom` : une valeur hors liste serait refusée dès 009 ; (2) jouer 009, 010 (avec `psql -v email_jerome=…`) et 011 dans la même séance, n8n arrêté (toutes les tables sont verrouillées le temps de la transaction ; et une ancienne ligne hors liste ne peut plus être modifiée tant que 010 ne l'a pas remise au format) ; (3) lire les avis « à regarder à la main » de 010.

**Une nouvelle table** (migration future) : un **nom générique, sans mot de métier** (règle permanente plus haut). Rappeler `poser_listes_fermees()`, `poser_liste_tables_journal()` `poser_par_ou('<table>')`, `poser_id_fige('<table>')` et `remplir_mode_emploi()` à la fin de sa migration (avec, si besoin, les cas particuliers du mode d'emploi) ; pour un reflet, aussi `poser_cadenas_reflet('<table>')` (le test `13` vérifie « par où » et le cadenas de chaque reflet). Les tests `11_surveillant.sql` et `14_mode_d_emploi.sql` échouent sinon.

### Sécurité par espace

- Trois rôles : `porte` (la future porte des Cloud Functions), `robot_reflets` (les robots qui recopient), `indicateurs` (le Pilotage, lecture seule). Aucun n'est superutilisateur, aucun n'a le droit de passer outre la sécurité par ligne (`bypassrls`).
- À chaque requête, la porte dira « je suis dans l'espace X, pour la personne Y » (`app.espace_id` et `app.utilisateur`). La base ne montre et n'écrit **que** les lignes de l'espace X.
- **Important pour la porte** : elle pose ces deux réglages avec `set_config(…, true)` **à l'intérieur d'une transaction** (`begin` … `commit`). Ainsi ils disparaissent à la fin de la transaction. Sinon, avec un pool de connexions (des connexions réutilisées d'un client à l'autre), l'espace du client précédent pourrait rester posé sur la connexion.
- **Sans espace (absent, vide ou blanc), rien n'est visible et rien ne s'écrit.**
- `robot_reflets` (n8n) et `indicateurs` **lisent seulement** le catalogue de vente (`familles_articles`, `articles_vente`, 014 ; `articles_vente_composants`, 015 ; `articles_vente_references`, 016 ; les six tables des devis, 017) : seule la porte y écrit. Ces droits sont posés par 014, 015, 016 et 017 elles-mêmes, et par la boucle de 007 (rejouée).
- Sécurité par ligne **forcée** sur toutes les tables (même pour leur propriétaire), toutes les vues lisent avec les droits de celui qui demande (`security_invoker`), **aucune** fonction ne passe outre (`security definer` : zéro).
- Le test `02` remplit deux espaces A et B, puis vérifie depuis A, avec chacun des 3 rôles : chaque table, **chaque vue** (les 77) et chaque fonction de lecture ; et que les fonctions d'écriture ne trouvent pas les lignes de B.

## Les tables

| Table | Nature | Ce qu'elle garde |
|---|---|---|
| `fournisseurs` | source | Les entreprises (SIREN). |
| `etablissements_fournisseur` | source | Les agences (SIRET). |
| `chantiers` | source | Chantiers, budget, statut. |
| `articles_fournisseur` | source | Le catalogue de chaque fournisseur. |
| `articles_reference` | source | Les articles qui regroupent plusieurs fournisseurs. |
| `rapprochements_articles_tous` | source (à valider) | Les liens article → référence ; les liens défaits restent, archivés. |
| `suggestions_refusees_tous` | source | Les suggestions de l'IA refusées. |
| `suggestions_tentees` | source | Le compteur des passages de l'IA. |
| `favoris`, `favoris_os` | source | Les étoiles (appli BTP, OS). |
| `tickets_n8n`, `tickets_n8n_demandes` | source (à valider) | Les tickets d'une minute pour n8n. |
| `ibans_confirmes` | source | Les IBAN vérifiés par une personne. |
| `ibans_faux` | source | Les IBAN déclarés faux par une personne (avec la raison). Ajout seul (019). |
| `familles_articles` | source | Les familles d'articles du devis (Devis 0.2.0), sur deux niveaux. |
| `articles_vente` | source | Les articles du bordereau de vente (Devis 0.2.0) : le prix d'achat d'une ligne de devis viendra d'ici. |
| `articles_vente_composants` | source | Les composants de chaque article composé (« ouvrage » à l'écran, Devis 0.2.0) : article, quantité, ordre ; retirer = `actif = false`. Nommée `ouvrages_composants` avant 018. |
| `articles_vente_references` | source | Le lien article de vente → article de référence des Achats (Devis 0.2.0), avec la conversion d'unité ; retirer = `actif = false`. |
| `devis` | source | Les devis (Devis 0.2.0), une ligne par version : statut, numéro posé par la base, client, chantier lié, totaux. |
| `devis_sections` | source | Les sections et sous-sections de chaque version d'un devis ; retirer = `actif = false`. |
| `devis_lignes` | source | Les lignes de chaque version (copie de travail, figée à la finalisation) ; retirer = `actif = false`. |
| `devis_figes` | source | La photo du devis prise à la finalisation, qui fait foi (ajout seul, empreinte posée par la base). |
| `devis_pdf` | source | L'état du PDF officiel de chaque version finalisée. |
| `devis_compteurs` | source | Les compteurs des numéros de devis par espace (`global`, `test`) : ils ne reculent jamais. |
| `journal_modifications` | source | Le journal avant / après. |
| `registre_tables` | source | La liste des tables (sans espace). |
| `factures_identite` | source | Qui est la facture (fournisseur + numéro, agence, chantier, archivage). |
| `factures_decisions` | source | Accepter, refuser, rouvrir (ajout seul). |
| `factures_corrections` | source | Les corrections faites à la main (ajout seul). |
| `lignes_facture_articles` | source | Le lien de chaque ligne vers l'article. |
| `factures_scans` | reflet | Chaque lecture d'une facture (ajout seul). |
| `lignes_facture_lues` | reflet | Les lignes lues sur la facture. |
| `courriels_recus` | reflet | Les courriels reçus. |
| `couts_ia` | reflet | Le coût de chaque appel à l'IA. |
| `n8n_executions` | reflet | Le relevé des exécutions n8n. |
| `openrouter_cles_releves` | reflet | Le relevé de consommation OpenRouter. |

### Les tables coupées en deux (règle 2)

| Avant (une table) | Après | La vue qui recolle, avec les colonnes d'avant |
|---|---|---|
| `factures` | `factures_identite` (source) + `factures_scans` (reflet) + `factures_corrections` (source) + `factures_decisions` (source) | `factures` (exactement les 33 colonnes d'avant, même ordre). Les robots peuvent toujours écrire `insert into factures` et `update factures set statut = …` : la base range chaque écriture dans la bonne table. |
| `journal_decisions` | `factures_decisions` | `journal_decisions` |
| `lignes_facture` | `lignes_facture_lues` (reflet) + `lignes_facture_articles` (source) | `lignes_facture` |
| `rapprochements_articles` | `rapprochements_articles_tous` (avec les liens archivés) | `rapprochements_articles` (seulement ceux en cours) |
| `suggestions_refusees` | `suggestions_refusees_tous` | `suggestions_refusees` |

Les garde-fous des factures ne tiennent pas seulement par la vue : ils sont **aussi posés sur les tables** (la porte peut les écrire en direct). Une facture décidée a son identité figée (fournisseur, numéro, agence ; le chantier seulement par `relier_facture_chantier`) ; seule une facture décidée s'archive ; une décision « accepter » exige une agence active et l'identifiant du décideur ; on ne décide pas deux fois sans rouvrir. Le test `07` le vérifie par des écritures directes.

Il n'y a **pas** de table des bons de livraison. Une facture re-scannée (avec des notes à la main) est un **2e scan de la même facture** : même SIREN + même numéro = même facture, jamais un doublon. Si deux scans ne disent pas la même chose (montant, date, IBAN), la vue `v_factures_desaccords` le montre ; le robot ne tranche pas.

## Ce qui a été enlevé de Supabase, et pourquoi

| Enlevé | Pourquoi |
|---|---|
| `auth.uid()`, `auth.jwt()`, les rôles `anon`, `authenticated`, `service_role` | Ils n'existent que chez Supabase. La personne vient désormais de `app.utilisateur`, posé par la porte. |
| Le schéma `storage` (les PDF chez Supabase) | Les PDF iront ailleurs (voir « à valider »). On garde le chemin du fichier dans `factures_scans.fichier_path`. |
| `acces_firebase_reglage`, `initialiser_acces_firebase()`, `acces_base_autorise()`, les règles par badge Firebase | Remplacés par la porte (correction C1). `identite_appelant()` lit maintenant `app.utilisateur`. |
| Les fonctions `security definer` | Elles passaient outre la sécurité par espace. Toutes s'exécutent maintenant avec les droits de l'appelant. |
| L'extension `pgcrypto` | Inutile : PostgreSQL 17 sait faire `gen_random_uuid()` et `sha256()`. |
| Le rôle `metabase_ro` | Supprimé (C6). `indicateurs_ro` devient `indicateurs`, avec le droit de lire toutes les vues. |
| Les règles « lecture indicateurs USING (true) » | Elles montraient tous les espaces. Une seule règle reste : celle de l'espace. |
| Les `DELETE` dans les fonctions | Remplacés par l'archivage (dissocier, refuser, reprendre une suggestion, retirer un favori, remplacer les lignes, consommer un ticket). |
| La colonne stockée `lignes_etat` / `lignes_somme_ht` et ses recalculs | Calculées en direct par la vue `factures` (toujours justes). `recalculer_lignes_facture()` existe encore mais ne fait plus rien. |

## Noms gardés pour l'OS (correction C7)

Les nouvelles colonnes s'appellent `cree_le`, `modifie_le`, `archive_le`, etc. Ce que l'OS lit garde ses anciens noms :

| Ancien nom (gardé à la lecture) | Où vit la valeur maintenant |
|---|---|
| `created_at` (fournisseurs, agences, chantiers, articles, rapprochements) | Colonne calculée, toujours égale à `cree_le`. |
| `factures.created_at` | `factures_identite.cree_le` |
| `factures.decide_par`, `decide_par_id` | `factures_decisions.decide_par`, `decide_par_id` (dernière décision) |
| `factures.date_decision` | `factures_decisions.decide_le` |
| `factures.statut`, `motif_refus`, `motif_acceptation`, `alertes_a_la_decision`, `acceptee_malgre_alerte` | `factures_decisions` (dernière décision) |
| `factures.archivee_le`, `archivee_par` | `factures_identite.archive_le`, `archive_par`. La personne qui archive est **toujours** celle de la requête (`app.utilisateur`) : le nom envoyé dans `archivee_par` ne sert plus qu'au libellé du journal. |
| `factures.montant_ht`, `numero`, `date_facture`… | La plus récente entre la dernière correction et le dernier scan reçu avant la décision (règle 20, migration 011) |
| `lignes_facture.created_at` | `lignes_facture_lues.cree_le` |
| `lignes_facture.article_fournisseur_id` | `lignes_facture_articles` (lien en cours) |
| `chantiers.archive` (vrai / faux) | Gardé, et suit `archive_le` dans les deux sens |
| `tickets_n8n.espace` | **Renommé** `espace_id` (comme partout). `consommer_ticket()` rend toujours une colonne `espace`. |
| `favoris.utilisateur`, `favoris_os.utilisateur`, `tickets_n8n.utilisateur`, `tickets_n8n_demandes.utilisateur` | **Changent de type** : uuid de Supabase → texte (ce que la porte met dans `app.utilisateur`). |

Le test `05` vérifie, sur le schéma d'aujourd'hui relevé automatiquement : les 88 tables et vues gardent leur nom ; chaque vue (et `factures`, `lignes_facture`, `journal_decisions`, `rapprochements_articles`, `suggestions_refusees`) garde **exactement** ses colonnes dans le même ordre ; chaque table garde toutes ses anciennes colonnes ; les 43 fonctions gardent leur nom et leurs paramètres ; `renommer_reference` (le nom utilisé par l'OS) existe en plus. Une comparaison faite à la main a aussi trouvé que les **types** des colonnes sont les mêmes partout, sauf les 5 changements écrits ci-dessus.

## À valider par Jérôme

1. **Où vivront les PDF des factures** (Google Cloud Storage ?). Le plan garde seulement le chemin du fichier.
2. **Tickets n8n** (`tickets_n8n`, `tickets_n8n_demandes`, `demander_ticket_n8n`, `consommer_ticket`) : gardés, mais sans doute inutiles quand la porte existera. Les supprimer ?
3. **La règle « doublon refusé avec motif »** : aujourd'hui, une 2e facture au même fournisseur + numéro est refusée par la personne avec un motif. Demain, un 2e scan **rejoint** la même facture (pas de doublon du tout). Le seul cas qui reste : une correction de numéro qui tomberait sur une autre facture ; elle est **refusée** (pas de fusion automatique) et la vue `v_factures_doublons_possibles` montre les deux factures. Comment fusionner deux factures à la main : à décider.
4. **La clé de la facture** : le plan dit « une facture = SIREN lu + numéro dans l'espace » (le robot lit un SIREN, pas notre fiche) **et** « une facture = fiche fournisseur + numéro » dès que la fiche est connue (correction C3). Les deux règles existent ensemble. À savoir : tant qu'une facture est à valider, l'arrivée d'un nouveau scan peut **réécrire** `factures_identite.fournisseur_siren` et `numero_normalise` (la base les recale sur la dernière lecture, sauf si une autre facture les porte déjà). Une fois décidée, l'identité est figée (garde-fou posé sur la table elle-même, pas seulement sur la vue).
5. **Un scan qui arrive sans facture** (`factures_scans.facture_id` vide) : la base le range tout de suite dans la facture qui a le même SIREN + numéro, ou en crée une nouvelle (à identifier). D'accord ?
6. ~~Une facture décidée est entièrement figée~~ **Tranché par Jérôme le 27/11 (règle 20)** : une facture décidée est figée ; on la rouvre pour la changer. Un scan arrivé après la décision est gardé et attend la réouverture.
7. **`rapprochements_articles_tous` classée source** alors qu'elle contient aussi des suggestions de l'IA (une suggestion est une proposition, la vérité est la validation par une personne).
8. **Le registre n'a pas d'espace** (il décrit la structure, commune à tous).
9. **Le journal garde un compteur** (`bigint`) au lieu d'un uuid, pour garder l'ordre exact des écritures.
10. **Le code automatique des chantiers (CH-0001) est compté par espace** (chaque client commence à CH-0001).
11. **`indicateurs` lit les tables entières de son espace**, et non plus colonne par colonne (obligatoire avec les vues `security_invoker`). Il ne lit ni le journal, ni les favoris, ni les tickets.
12. **`decide_par_id` reste obligatoire** pour décider (comme aujourd'hui).
13. **Coûts de l'IA sans identifiant d'appel** : la base fabrique une référence unique ; il vaudrait mieux que n8n envoie l'identifiant de l'appel chez OpenRouter. Même chose pour une exécution n8n sans numéro.
14. **L'heure `cree_le` des reflets** (`couts_ia`, `n8n_executions`, `openrouter_cles_releves`) est l'heure de la base : si un robot envoyait l'heure de l'événement dans `cree_le`, elle est ignorée. Faut-il une colonne « heure de l'événement » à part ?
15. **Des noms viennent encore de la requête, pas de l'identité vérifiée** : `journal_modifications.qui`, `factures_decisions.decide_par`, `rapprochements.valide_par`, `suggestions_refusees.refuse_par`, `ibans_confirmes.confirme_par` / `revoque_par` et `factures.archivee_par` (libellé du journal à l'archivage) viennent de `p_qui`. **Tranché par Jérôme le 27/11 (règle 4)** : « qui » = e-mail vérifié, posé par la base ou la porte, jamais envoyé par l'appelant. Fait le 27/11 (009) : leur **forme** est contrôlée (un e-mail, ou `n8n` / `migration` / `base` hors décisions). Reste : les prendre dans l'identité vérifiée ; chez SCAB 04, n8n écrit les décisions au nom de la personne, donc ce verrou attend que la porte et les workflows n8n suivent (il sera rangé dans `a-activer/`). En revanche `cree_par`, `modifie_par` et `archive_par` viennent toujours de `app.utilisateur`.
16. **Les favoris de l'appli BTP** (`favoris`, `basculer_favori`, `lister_favoris`) : gardés tant que l'appli BTP existe.
17. ~~Une facture déjà décidée qui revient~~ **Tranché par Jérôme le 27/11 (règle 20)** : le nouveau scan rejoint la facture, qui garde sa décision ; il attend la réouverture (vue `v_factures_scans_apres_decision`). Pas de réouverture toute seule.
18. **Compteurs communs à tous les espaces** : le numéro du journal (`journal_modifications.id`) et les rangs (`rang`) des scans, décisions et corrections sont des compteurs de toute la base, pas un par espace. Ils ne servent qu'à ranger dans l'ordre ; un client pourrait seulement deviner, aux trous dans les numéros, que d'autres écritures existent. D'accord ?
19. **Heure réelle pour les scans et les décisions** : `copie_le` et `decide_le` prennent l'heure exacte (`clock_timestamp()`), pas l'heure du début de la transaction, pour savoir sans erreur si un scan est arrivé avant ou après une décision.
20. **Deux uuid pour la même personne, avant et après la bascule** : les données reprises de Supabase gardent l'uuid Supabase de la personne (`decide_par_id`, `qui_id`, `confirme_par_id`, `revoque_par_id`), les nouvelles décisions portent l'uuid de `consommer_ticket_porte`. **En partie tranché le 27/11 (règle 4)** : l'identifiant unique de la personne est son **e-mail vérifié** (`decide_par`, `qui`…), qui ne change pas à la bascule ; les uuid restent un renseignement en plus. Reste à décider : une table de correspondance ancien uuid → nouvel uuid à la reprise, ou rien.

## Qui écrit le catalogue de vente (Devis 0.2.0, 28/11/2026)

- **Le service `functions/src/base/devis-base.js`**, derrière la fonction appelable `devisBase` (écran du catalogue). Rôle `porte`, `par_ou = 'ecran'` (voie navigateur), espace pris dans le secret de la porte, jamais dans la demande.
- **L'assistant (serveur MCP d'une maison, outils `*_vente`, PR 4)** passe par le **même** service (une porte par action) : voies `assistant_claude` / `assistant_chatgpt` (d'après l'acteur du jeton OAuth vérifié ; `assistant` s'il n'est pas reconnu), rôle `porte`, `par_ou` `assistant:claude` / `assistant:chatgpt` / `assistant`, **compte autorisé de la maison exigé** dans le service (fermé par défaut), avant de lire la configuration et d'ouvrir la base. Pas d'outil d'écriture des familles pour l'assistant (réglages de l'écran), et le service refuse aux voies d'assistant toute action hors de `ACTIONS_ASSISTANT` (les 15 actions des outils `*_vente` : les 3 gestes de lien et les 3 lectures du prix réel ajoutés par la PR 5-3 ; pas d'outil des familles ni du seuil de l'alerte).
- **Recherche approchée** (PR 4, actions `rechercher_articles` et `interpreter_phrase`, lecture seule) : trois requêtes constantes du service (`pg_trgm` présent : `word_similarity` et l'opérateur `%>` servis par l'index `articles_vente_libelle_trgm` ; absent : recherche par mots), valeurs en paramètres ; elle marche encore si l'extension est enlevée.
- **Listes fermées** dans le service : tables (`articles_vente`, `familles_articles`), colonnes rendues, champs écrivables, fonctions de la base (`liste_unites_vente`, `normaliser_unite_vente`), actions. Aucune suppression : un article ou une famille se désactive.
- **Aucune écriture par n8n** (la voie `n8n` est refusée par le service ; `robot_reflets` n'a que la lecture) **ni par l'assistant des Achats**.
- **Familles de départ** (PR 3b-1) : l'action `poser_familles_depart` du même service pose, dans un catalogue qui n'a encore **aucune** famille, les 7 familles de Devis 0.1.0 (avec leur type) et leurs 35 sous-familles, en une transaction ; `cle_depart` (« famille-1 », « famille-1-2 ») n'est écrite que par elle, et ses index uniques refusent un second appel simultané (« Les familles de départ sont déjà posées. »). Le service calcule aussi le prix de vente rendu avec chaque article (`prixVente`, `margeAppliquee`).
- Le lien article ↔ référence des Achats (`articles_vente_references`, 016) s'écrit par le même service (PR 5-2 : `lier_reference`, `modifier_lien`, `delier_reference`, chacun gardé par l'« attendu » de l'article) ; n8n le lit seulement. Le service lit `articles_reference` et les deux vues du prix réel, sans jamais les écrire.
- Les devis (017) s'écriront par le même service (PR 7a, 7b, 8) ; n8n les lit seulement.

## Plus tard

- **Garde-fou de simultanéité (règle 12)** : refuser une écriture faite sur une version périmée d'une ligne (deux personnes qui modifient la même fiche en même temps). **Fait pour le catalogue de vente (28/11/2026)**, dans le service `functions/src/base/devis-base.js`, par `modifie_le` (la mise à jour porte `modifie_le >= attendu` et `< attendu + 1 ms`). Pas fait pour le reste du plan. Les verrous d'aujourd'hui (`for update`, verrous par fournisseur, par IBAN, par code de chantier, par facture) sont gardés.
- Brancher `tester.js` sur la coche « Tests » de GitHub.
- Activer `a-activer/003` (pas `002`, abandonné le 28/11/2026, règle 14) quand la porte saura faire agir n8n au nom de la personne du ticket (identité vérifiée), que les workflows n8n de SCAB 04 auront suivi, et après un essai en vrai.
- Créer les vrais comptes de connexion (la porte, les robots, le Pilotage) et leur donner ces rôles.

## Ce qui n'est pas fait (correction C8)

| Point | État |
|---|---|
| 1. Tables, registre, rôles, sécurité par espace, qui / quand, journal, et leurs tests | Fait et testé (`01` à `04`, `06`). |
| 2. Vues et fonctions lues par l'OS (C4) | Faites ; noms et colonnes vérifiés (`05`) ; isolement vérifié (`02`) ; les fonctions Articles essayées (`08`), les factures essayées (`07`). |
| 3. Le reste des vues | Toutes recopiées à l'identique (`006_vues.sql`) et passées au test d'isolement ; leurs **chiffres** ne sont pas comparés un à un avec ceux d'aujourd'hui. |
| 4. Tests de simultanéité (009, 013, 014, 034 du dépôt BTP) | Fait pour les numéros des devis (017, `S17.60`+) ; pas fait pour le reste. |
| Les ~50 fichiers de tests du dépôt BTP | **Pas recopiés** (ils utilisent les rôles et les jetons de Supabase). Ce qu'ils vérifient est en partie couvert par `02`, `04`, `07` et `08`. À reprendre un par un. |

Aucune vue ni aucun test n'a été vidé pour passer au vert.
