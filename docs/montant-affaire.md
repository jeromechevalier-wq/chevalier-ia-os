# Le montant d'une affaire : d'où vient le chiffre affiché

*Décisions de Jérôme du 29/10/2026, complétées le 04/11/2026 (archiver = ranger). Cette page explique tout, simplement. Règle d'origine : D17 de `docs/cadrage-devis.md`. À lire avant de toucher au montant, à un écran qui l'affiche ou à une fonction du serveur qui change un devis.*

## En une phrase

> **Sans module Devis, le montant est un champ libre : on tape le chiffre qu'on veut. Avec le module Devis, le chiffre vient uniquement du calcul sur les devis, et l'infobulle montre les vrais devis et les vraies additions.**

## Les trois cas (ce que l'utilisateur voit en haut de la fiche d'une affaire)

| Situation de l'affaire | Libellé | Chiffre | Modifiable ? |
|---|---|---|---|
| Aucun devis qui compte (module Devis absent, aucun devis finalisé, ou tous refusés ou remplacés) | **Montant estimé** | ce qui a été tapé à la main ; un bouton « + Montant estimé » si rien n'a été tapé (le libellé n'apparaît qu'avec un chiffre) | **Oui** (crayon) |
| Au moins un devis **accepté** (Signé), archivé ou non | **Montant accepté HT** | la **somme HT** des devis acceptés (une seule version par devis) | Non (calculé) |
| Pas de devis accepté, mais au moins un devis **proposé** (Finalisé ou Envoyé) | **Montant proposé HT** | le HT du devis proposé **le plus récent, seul** | Non (calculé) |

Les devis acceptés passent **avant** les devis proposés : dès qu'un devis est signé, les offres proposées ne comptent plus.

### Ce qui ne compte jamais
- **Un brouillon.** Il change à chaque frappe et n'est pas enregistré par le serveur : seul un devis **finalisé** compte.
- Un devis **refusé** ou **remplacé** (une version plus récente existe).
- Un devis dont le total HT figé n'est pas un nombre (jamais un chiffre inventé).

### Archiver = ranger
**Archiver ne change aucun chiffre** (décision de Jérôme, 04/11/2026, qui remplace celle du 29/10) : archiver = ranger. Un devis archivé compte comme avant dans le montant de l'affaire et dans le chiffre d'affaires. Pour le retirer du calcul : le passer à « Refusé », ou le supprimer.

### Un devis signé en plusieurs versions ne compte qu'une fois
C'est **la dernière version signée** du même devis qui compte (numéro de version le plus haut). Exemple : la version 1 (1 000 € HT) puis la version 2 (1 300 € HT) du même devis sont signées : le montant est **1 300 € HT**, et l'infobulle dit que la version 1 n'est pas comptée. Les affaires calculées avant cette règle se rattrapent avec `recalculer_montants_affaires`.

### Pourquoi « le plus récent, seul » pour les devis proposés ?
Deux offres envoyées au même client (une « basique », une « premium ») sont des **alternatives**, pas une addition. Si on les additionnait, le total serait faux. Le plus récent est celui sur lequel on travaille. Les devis acceptés, eux, s'additionnent : ce sont des commandes qui s'ajoutent.

## L'infobulle (le petit « i » à côté du chiffre)
Elle ne donne **pas une explication générale** : elle détaille **les vrais devis et les vraies additions** de ce qui est affiché.

- Devis acceptés :
  `Devis acceptés : DEV-2026-10-27-011 : 2 148,80 € HT + DEV-2026-10-28-012 v2 : 600 € HT = 2 748,80 € HT.`
- Devis proposé :
  `Devis proposé le plus récent : DEV-2026-10-29-013 v2 : 1 200 € HT.` puis `Non compté (devis proposé plus ancien) : DEV-2026-10-26-010 : 900 € HT.` puis `Aucun devis n'est encore accepté.`
- Si un montant avait été tapé à la main : `Ton montant estimé (1 500 €) est gardé : il revient si plus aucun devis ne compte.`

Les cartes du Kanban, la liste et les mini-cartes affichent le même chiffre, suivi de **« HT »** quand il vient des devis (le montant tapé à la main n'a pas de « HT »). Le **total de colonne** du Kanban et le **chiffre d'affaires signé** utilisent le même chiffre. Depuis le 06/11/2026 (PR 532), l'en-tête montre aussi, dessous, « tests : 100 € » quand la colonne contient une carte de test ; le total du haut reste sans les tests.

## Exemples

| Ce qui se passe | Avant | Après |
|---|---|---|
| Jérôme tape 1 500 € sur une affaire neuve | bouton « + Montant estimé » | **Montant estimé 1 500 €** |
| Il finalise un devis de 1 200 € HT | Montant estimé 1 500 € | **Montant proposé HT 1 200 €** (le 1 500 € est gardé) |
| Il finalise une 2e offre de 900 € HT, plus récente | 1 200 € HT | **Montant proposé HT 900 €** ; l'infobulle dit que 1 200 € n'est pas compté |
| Le client signe la première (1 200 €) | 900 € HT proposé | **Montant accepté HT 1 200 €** |
| Le client signe aussi la 2e (900 €) | 1 200 € HT | **Montant accepté HT 2 100 €** (1 200 + 900) |
| Jérôme archive le devis signé de 900 € (il est rangé) | 2 100 € HT | **2 100 € HT** (rien ne bouge) |
| Le client refuse finalement le devis de 900 € | 2 100 € HT | **1 200 € HT** |
| Un devis envoyé est refusé, c'est le seul | Montant proposé HT 1 200 € | **Montant estimé 1 500 €** |

## Comment ça marche (pour le développeur)

**Une seule vérité, écrite par le serveur.** Le serveur écrit dans le document de l'affaire trois champs **voisins** du montant saisi :

| Champ | Contenu |
|---|---|
| `montant` | le montant **saisi à la main**. **Jamais touché** par les devis, jamais effacé. |
| `montantDevisHt` | le montant calculé d'après les devis (nombre ≥ 0 ; un devis au total négatif est ignoré), ou `null` s'il n'y a rien à compter |
| `montantDevisNature` | `'accepte'` ou `'propose'` (ou `null`) |
| `montantDevisDetail` | la liste `{ numero, version, ht, compte }` des devis qui expliquent le chiffre (20 au plus) : c'est ce qui nourrit l'infobulle, sans recharger les devis |

**Pourquoi un champ voisin et pas `montant` ?** Écraser `montant` effacerait ce que l'utilisateur a tapé (il doit revenir quand les devis disparaissent), obligerait à créer un champ « estimé » et à **migrer** toutes les affaires, et casserait les autres écrivains (écran, assistant, modèles d'affaire).

**Quand le serveur recalcule.** Dans la **même transaction** que chaque transition d'un devis qui peut changer le montant, `functions/src/coeur/devis.js` (fonction `montantDeLAffaire`) : finaliser, marquer envoyé / accepter / refuser, **supprimer** un devis qui compte, **choisir l'affaire d'un devis finalisé** (`choisirAffaire`, 08/11/2026 : toutes les versions du devis reçoivent l'affaire et le montant de CETTE affaire est recalculé en comptant toutes ces versions ; exemple : un devis finalisé de 100 € HT sans affaire, rattaché, donne « Montant proposé HT 100 € »). Archiver / désarchiver ne recalcule rien et n'écrit jamais l'affaire (même si elle est périmée : `recalculer_montants_affaires` la rattrape). « Nouvelle version » et « supprimer un brouillon » ne recalculent rien : un brouillon ne compte jamais (supprimer reste donc restaurable par le journal). **Supprimer un devis qui compte** (envoyé, signé, refusé, remplacé, archivé ; décision de Jérôme, 04/11/2026 : tout devis se supprime, avec toutes ses versions) **recalcule** le montant de chaque affaire touchée dans la même transaction : un devis signé supprimé sort du chiffre d'affaires ; un devis archivé compte (archiver = ranger), il sort donc aussi à la suppression. Affaire supprimée entre-temps : rien n'est écrit. Restaurer le devis (`restaurer_depuis_audit`) recalcule de nouveau le montant APRÈS l'écriture, hors transaction (jamais d'après une copie de l'affaire) ; finaliser la v2 remplace la v1 et recalcule. Si le résultat est identique à ce qui est déjà écrit, **rien n'est écrit** (ni la donnée, ni le journal). Une affaire supprimée ou un devis sans affaire : rien n'est écrit, rien n'est recréé. Le calcul lui-même est une fonction pure, `montantDesDevis` (`js/modules/devis/logique.js`), testée seule.

**Même code chez Jérôme et chez les clients.** `functions/src/coeur/` est copié tel quel dans `functions-plateforme/serveur/` par `scripts/preparer-fonctions.js` : aucune version à maintenir en double.

**Comment les écrans lisent.** Tous passent par `montantAffaire(a)` (`js/modules/crm/logique.js`) : `montantDevisHt` s'il y en a un, sinon `montant`. `natureMontant(a)` donne `'accepte' | 'propose' | 'estime'`, `LIBELLES_MONTANT` les mots de l'écran, `detailMontant(a)` le texte de l'infobulle. Utilisé par la fiche, le Kanban (carte, tri, total de colonne), la liste, les mini-cartes, le chiffre d'affaires signé (`CALCULS.ca_signe`) et l'assistant (`lire_affaire` et `lister_affaires` rendent `montantAffiche`). Le montant vient du document de l'affaire lui-même : **rien ne clignote** au chargement.

**Le journal.** Chaque recalcul laisse une ligne d'audit pour l'affaire (collection `crm_affaires`, champs `montantDevis*`), dans la même opération que le devis. `restaurer_depuis_audit` **refuse** ces opérations (sauf la suppression d'un devis et le choix d'une affaire : leurs lignes « affaire » ne sont jamais remises d'après une copie, le montant est recalculé APRÈS l'écriture ; défaire le choix d'une affaire remet le devis « sans affaire » ; refusé si le statut du devis a changé depuis, ou si une version a été créée depuis, ou à moins de 2 minutes avant (date de création `creeLe` comparée à la date du journal ; restauration refusée même avec `forcer`, N15-5 et 4d-4 ; une version plus ancienne de plus de 2 minutes, déjà rattachée, ne bloque pas : N15-6, 4d-1)) (une copie entière de l'affaire effacerait ce qui a changé depuis) : on crée une nouvelle version du devis ou on change son statut, le montant est recalculé. L'archivage, lui, ne touche pas l'affaire : sa restauration reste possible.

## Limites connues (à ne pas « corriger » sans en parler à Jérôme)
- **Aucune migration automatique** (décision du 29/10/2026). Le calcul ne s'applique qu'**aux changements à venir** : une affaire dont les devis existaient avant la mise en service garde son montant tapé tant qu'un de ses devis n'a pas changé. Pour les rattraper, il y a l'outil **`recalculer_montants_affaires`** (Claude Code seulement, accord de Jérôme du 29/10/2026) : sans code, il montre la liste des affaires à corriger (montant avant, après) et ne change rien ; avec le code à usage unique, il écrit **uniquement** `montantDevisHt`, `montantDevisNature` et `montantDevisDetail` (jamais le montant tapé), une ligne de journal par affaire (`devisRecalculMontant`), 50 affaires par appel. Il remet aussi à zéro un calcul périmé (plus aucun devis qui compte). Sans danger à relancer : une affaire déjà à jour n'est pas écrite. Ne se défait pas par `restaurer_depuis_audit` (on le relance, ou on change le devis). Il ne se lance qu'après l'accord de Jérôme sur la liste montrée.
- **Mode test (PR 1b)** : un devis ne compte dans le montant d'une affaire que si son repère `test` est le même que celui de l'affaire (devis de test sur une affaire réelle : ignoré, le montant saisi reste ; devis réel sur une affaire de test : ignoré aussi). Exemple : un devis de test accepté à 100 € HT sur une affaire réelle ne change pas son « Montant accepté HT ».
- **Repère test et recalcul** : le montant calculé d'une affaire (`montantDevis*`) dépend du repère test de l'affaire. **Marqué par l'assistant** (`marquer_test` / `demarquer_test`, mode test PR 2, 05/11/2026) : le montant est recalculé dans la MÊME opération (affaire réelle avec un devis réel accepté à 1 200 € HT et un devis de test accepté à 100 € HT : marquer l'affaire donne 100, la démarquer redonne 1 200 ; marquer un devis finalisé recalcule aussi le montant de son affaire). **Marqué depuis l'ÉCRAN** (« Marquer comme test » du menu « … » d'une affaire) : l'écran écrit directement le repère et ne recalcule pas `montantDevis*` ; `recalculer_montants_affaires` rattrape (limite qui reste, à traiter avec la PR 3 si Jérôme le demande).
- **Devis sans affaire (05/11/2026, PR 526 ; partout depuis le 07/11/2026)** : un devis finalisé sans affaire (n'importe quel espace ; l'écran et l'assistant le disent quand Affaires est actif) ne change aucun montant d'affaire et n'entre pas dans le chiffre d'affaires signé de l'Accueil (`ca_signe` additionne `montantAffaire(a)` des affaires gagnées, `js/modules/crm/logique.js` l.1692) ; il sera compté par les Statistiques de devis (étude Devis seul, PR 10). Exemple : un devis signé de 100 € HT sans affaire n'apparaît nulle part dans l'Accueil. *Note pour la future PR Statistiques : deux « chiffres d'affaires » à nommer différemment : « chiffre d'affaires des affaires gagnées » (Accueil) et « total des devis signés » (Statistiques).*
- **Choix de l'affaire et restauration, cas miroir (corrigé le 14/11/2026, PR 619)** : `restaurer.js` ne compare plus le numéro de version mais la **date de création** : une version de la racine, absente de l'opération, bloque la restauration si elle est créée APRÈS le choix de l'affaire ou à MOINS DE 2 MINUTES avant (marge : la date de création d'une nouvelle version est fixée au début de sa demande, avant sa transaction, donc deux actions presque simultanées pourraient sinon se croiser) ; une date illisible (journal ou version) = refus. Cas miroir accepté désormais : v1 finalisée sans affaire ; v2 posée sur l'affaire A dans l'éditeur AVANT le choix (créée il y a plus de 2 minutes) ; « Choisir l'affaire » A sur v1 ; la restauration remet v1 sans affaire et laisse v2 sur A (4d-1 en mémoire, 4d-5 sur l'émulateur avec de vrais Timestamp). **Limites connues** : (1) refus à tort si la version posée sur l'affaire a été créée moins de 2 minutes avant le choix : le refus est alors définitif et son message dit « créée depuis », ce qui est inexact (rien n'est perdu) ; (2) un devis supprimé puis rétabli par le journal garde son ancienne date de création et ne bloque pas (l'état final reste cohérent) ; (3) `creeLe` n'est pas protégé par les règles Firestore (un éditeur peut l'antidater sur ses propres données, risque faible, suite possible).
- Le **module Devis retiré** chez un client : les champs `montantDevis*` déjà écrits restent dans les affaires et continuent de s'afficher (le serveur n'écrit plus rien). Cas rare ; une remise à zéro serait une opération de données.
- Un **devis expiré** (date de validité dépassée) reste « Envoyé » dans la base : il compte comme proposé.
- Le passage de l'affaire à « Gagnée » à l'acceptation d'un devis (D17, 1re moitié) n'est **pas** branché.
- **Un devis « Finalisé » jamais envoyé a maintenant une sortie** (décision de Jérôme, 29/10/2026) : on peut le marquer « Refusé » ou l'archiver depuis le menu « … ». Refusé, il n'est plus « proposé » et le montant se recalcule dans la même opération. Archivé, il compte toujours (décision du 04/11/2026 : archiver = ranger).
- Si le détail enregistré ne suffit pas à expliquer le total (plus de 20 devis acceptés, ou donnée modifiée à la main), l'infobulle écrit « détail incomplet » et donne le total, jamais une addition fausse.
- Il n'y a pas de bouton pour forcer un chiffre à la main quand des devis comptent : le chiffre calculé est la vérité ; pour changer le montant, on change les devis.

## Tests
`tests/devis-montant-affaire.test.js` (règle pure N1, chaque transition N2 à N4, lecture commune et infobulle N5, restauration refusée N6, recalcul général N7, archiver = ranger N9 et N10) ; `tests/devis-serveur-firestore.test.js` C8 (vraies transactions Firestore : acceptations simultanées, finalisation, espace client isolé) ; `tests/e2e/affaire-montant.spec.js` (fiche, infobulle, direct, Kanban, liste, tri, module éteint ; ordinateur et téléphone, captures dans `tests/e2e/captures/affaire-montant/`).
- **N15** (`tests/devis-montant-affaire.test.js`) : choisir l'affaire d'un devis finalisé (montant, restauration, statut changé depuis, devis archivé), version créée depuis = refus (N15-5), ancienne version déjà rattachée = accepté (N15-6). PR 619 : cas miroir accepté (4d-1), date de création illisible = refus (4d-2), version créée 30 s avant le choix = refus (4d-4) ; sur l'émulateur : 4d-3 et 4d-5 (`tests/devis-serveur-firestore.test.js`).

## Déploiement
Le **site** (hosting) suffit pour les libellés et l'infobulle. Pour que le serveur **écrive** les champs : déployer `functions/` chez Jérôme (il porte aussi le serveur MCP) et « Déploiement plateforme clients » > `fonctions` (et `mcp`) chez les clients. Pas de règle Firestore à publier. **`devisChoisirAffaire` (PR 553)** : fonction nouvelle chez les clients → « Déploiement plateforme clients » > `fonctions` AVANT `hosting` (sinon le bouton « Choisir l'affaire » appelle une fonction absente), puis `mcp` (`restaurer.js`). Non déployée chez les clients au 08/11 matin.
