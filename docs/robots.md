# Robots hors du Mac (GitHub Actions)

Règle de Jérôme du 28/11/2026 : « le Mac sera cassé demain ». Tout contrôle dont dépend la vente ou un client tourne sur GitHub ou chez Google, jamais seulement sur le Mac, et chaque robot envoie à Jérôme un e-mail récapitulatif à la fin de sa tournée (depuis la boîte de Charles, signé « Charles, assistant personnel de Jérôme Chevalier »).

Le dépôt est **public** : les journaux de GitHub Actions le sont aussi. Ce document ne contient aucun nom réel (ni adresse, ni hôte, ni identifiant de projet) : seulement des noms de secrets.

## Les robots

| Robot | Quand | Ce qu'il vérifie | Secrets et variables (par nom) | E-mail | Tâche du Mac |
|---|---|---|---|---|---|
| Démo du devis vocal (`.github/workflows/robot-demo-vocal.yml`, nom affiché « os - robot - démo du devis vocal ») | le 1er et le 16 de chaque mois, 9 h UTC (10 h à Paris l'hiver, 11 h l'été) ; et à la main | **Contrôle réduit, sans navigateur** : la page publique (lue comme un texte), le serveur public (`/api/health` : en ligne, assistant branché, **anti-robot en place**), le catalogue du métier, puis 2 messages envoyés directement au webhook n8n (lignes, total, e-mail préparé) | secrets GitHub `SMTP_ROBOT`, `RECAP_DESTINATAIRE`, `OS_DEMO_VOCAL_COMPTE`, `OS_DEMO_VOCAL_PROJET`, `OS_DEMO_VOCAL_LIENS` (facultatif) ; variables `ROBOT_WIF_FOURNISSEUR`, `OS_DEMO_VOCAL_PAGE` ; chez Google (projet de la démo) : `n8n-secret-partage` (existant) et `OS_DEMO_VOCAL_N8N_WEBHOOK` (JSON `{ adresse, entete }`) | « Démo devis vocal : OK » ou « Démo devis vocal : PROBLÈME » | `demo-devis-vocal-verifier-passage` **reste active** (c'est elle qui vérifie l'affichage du devis par la page) jusqu'à la décision de Jérôme |
| Contrôle mensuel des espaces (`.github/workflows/interne-controle-espaces.yml`, nom affiché « interne - conformité - contrôle mensuel des espaces », A63) | le 2 de chaque mois, 6 h UTC (7 h à Paris l'hiver) ; et à la main | **Lecture seule** : liste des espaces lue par la porte `consoleConformiteRobot` de la Console, modules de chaque espace, base Cloud SQL de chaque maison (instance en marche, sauvegardes automatiques et restauration à la minute activées, dernière sauvegarde réussie de moins de 36 h, base présente), alerte « écriture refusée » de chaque maison (modèle `scripts/maison/alerte-refus-modele.js`) ; résultat rangé dans Console > Conformité | secrets GitHub `SMTP_ROBOT`, `RECAP_DESTINATAIRE` ; variables `INTERNE_WIF_FOURNISSEUR`, `INTERNE_CONTROLE_ESPACES_COMPTE`, `INTERNE_CONTROLE_ESPACES_PORTE` | « Contrôle mensuel des espaces : OK » ou « … : PROBLÈME » | aucune |

Code : `scripts/robots/` (modules ES, JavaScript simple). Partie commune : `scripts/robots/commun/` (`secrets-tri.js`, `courriel.js`, `journal.js`), à réutiliser par les autres robots (audit mensuel de la base ; le contrôle mensuel des espaces s'en sert : `scripts/robots/conformite/`). Dépendances : `scripts/robots/package.json` (versions exactes).

## Démo du devis vocal : ce que le robot fait et ne fait pas

1. Métier du passage : rotation sur la date (deux passages par mois, 19 métiers), sans fichier d'état. Lancement manuel : on peut forcer un métier.
2. Page publique : un simple `GET`, comme n'importe quel lecteur ; le robot vérifie la présence de la zone de démo, du cadre anti-robot et de l'adresse de l'API. Le JavaScript de la page n'est **jamais exécuté**.
3. Serveur public : seulement `/api/health`. Une clé anti-robot vide est un PROBLÈME (« anti-robot débranché »).
4. Catalogue publié du métier : au moins 2 articles composés.
5. Deux messages fabriqués comme le fait la page, envoyés **directement au webhook n8n** avec le secret partagé lu chez Google. Après le 1er : 1 ligne ; après le 2e : 2 lignes, total égal au dernier « total … € HT » dit par l'assistant (sinon comparé à la somme des lignes, et c'est dit), e-mail préparé présent.
6. E-mail à Jérôme. Première phrase : « Contrôle fait par GitHub sans navigateur… » (l'affichage du devis par la page et la fenêtre de l'e-mail préparé ne sont pas vérifiés). Les deux e-mails (Mac et GitHub) ont le même objet ; cette première phrase dit lequel c'est.

Jamais : de navigateur, d'envoi au serveur public, de chargement ou de contournement de l'anti-robot, de 3e message, de capture. Économie : 2 messages au plus, 3 appels HTTP au plus (une seule nouvelle tentative par passage, seulement sur coupure réseau ou délai dépassé).

Job **vert** si OK et e-mail parti ; **rouge** si PROBLÈME ou si l'e-mail n'est pas parti (GitHub prévient alors l'auteur du `cron` : second filet).

Lancement à la main : GitHub > Actions > « os - robot - démo du devis vocal » > « Run workflow ». La case « essai » (cochée par défaut) ne fait que la page, la santé et le catalogue : aucun message à l'assistant, aucun e-mail, aucun secret.

## Journal public : règles

- Le journal ne contient que des ✓/✗ avec une durée, des comptes, des codes (`E_…`) et des ordres de masquage.
- `secrets-tri.js` tourne **avant** toute installation : il masque chaque sous-valeur des secrets JSON et range les secrets dans un fichier temporaire (droits 600). Seules l'étape de tri et l'étape d'identité Google lisent des secrets.
- Tout ce qui contient l'identifiant du projet de la démo est un **secret** (le compte de service, le projet), pas une variable : les variables sont écrites en clair dans le journal.
- L'action d'identité Google est réglée avec `export_environment_variables: false` : elle n'écrit pas l'identifiant du projet dans l'environnement des étapes suivantes (il serait affiché en clair). Le robot ne reçoit que le chemin du fichier d'identité (`GOOGLE_APPLICATION_CREDENTIALS`).
- `ROBOT_WIF_FOURNISSEUR` est une **variable**, donc affichée en clair : elle contient le numéro du projet qui héberge la fédération. **La fédération est créée dans le projet du CRM** (son identifiant est déjà public). Si elle était créée ailleurs, `ROBOT_WIF_FOURNISSEUR` devrait devenir un secret.
- Le job ne tourne que sur `main` : un lancement manuel depuis une autre branche ne reçoit pas les secrets.
- Aucun artefact, aucun cache, rien dans le résumé du passage.
- **Ne jamais activer le journal de mise au point** (`ACTIONS_STEP_DEBUG`) sur ces workflows : il afficherait les ordres de masquage, donc les secrets.
- Un `cron` d'un dépôt public est désactivé par GitHub après 60 jours sans activité du dépôt (le dépôt est très actif : risque faible).

## Accès Google (fédération, sans clé)

Compte de service du robot : `roles/secretmanager.secretAccessor` sur les deux seuls secrets de la démo, rien d'autre ; fédération limitée au dépôt, à `main` et à ce workflow. Les droits Google demandent l'accord de Jérôme.

## Contrôle mensuel des espaces (A63, 30/11/2026)

Accord de Jérôme du 30/11/2026 : un compte Google dédié, en **lecture seule**, **sans clé**.

- **Compte** : `interne-controle-espaces` (projet du CRM), nom affiché « interne - conformité - contrôle mensuel des espaces ». C'est le seul compte que la porte `consoleConformiteRobot` accepte (docs/console.md section 14 ; il y était prévu sous le nom `robot-conformite`).
- **Fédération sans clé** (projet du CRM), limitée à ce dépôt, à `main` et à **ce seul fichier de workflow** ; détail dans la fiche privée. Les droits du compte lui-même ne donnent l'emprunt qu'à cette fédération ; les administrateurs du projet gardent, eux, leurs pouvoirs habituels sur le compte. Aucune clé n'existe.
- **Droits** : trois rôles de **lecture** dans le projet de chaque **maison** seulement (base Cloud SQL, alertes, comptage des appels ; noms dans la fiche privée). Rien dans le CRM, l'immeuble ni la facturation : le robot lit le plan par la porte de la Console, qui lit avec son propre compte. **Une nouvelle maison** : lui donner ces trois rôles (à ajouter à la procédure « nouvelle maison »), sinon le robot la dit « Injoignable ».
- **Deux jetons**, faits par l'action d'identité (aucun fichier d'identité, rien dans l'environnement) : un jeton d'accès (lectures Google) et un jeton d'identité dont l'audience est l'adresse de la porte, e-mail inclus.
- **Ce qui est vérifié** : la liste des espaces (seule source : la porte), les modules de chaque espace, les sauvegardes de chaque base de maison (e-mail seulement : le tableau de la Console n'a pas de colonne pour elles), l'alerte des refus de chaque maison (colonne « Alerte des refus »).
- **Ce qui ne l'est pas** (moindre droit, décision prise seule à discuter avec Jérôme) : « n8n écrit-il dans la base ? » (il faudrait lire la clé n8n de chaque espace dans Secret Manager : dépôt « Sans clé ») et « la base refuse-t-elle l'écriture ? » (il faudrait essayer d'écrire : dépôt « Non vérifié », nouveau statut gris). Ni la version par module ni le test « une porte par action » (« test absent »).
- **Verdict** : PROBLÈME si la liste ou le dépôt a échoué, si la liste est **dégradée** (notes de la Console, espace rejeté par le robot, ligne du CRM absente, base d'une maison mal formée), si une alerte des refus est en défaut ou illisible, ou si les sauvegardes d'une base sont en défaut ou illisibles (liste des bases ou des sauvegardes illisible comprise). Une liste sans aucune maison reste OK. Job rouge dans ce cas (GitHub prévient : second filet). **Une alerte « À vérifier »** (trouvée sous l'ancien nom) **laisse le verdict à OK** : c'est voulu, elle marche ; l'e-mail le dit pour qu'elle soit renommée.
- **Journal public** : chaque valeur du plan (identifiants, projets, instances, adresses n8n) est masquée dès sa lecture ; seuls des comptes et des codes (`E_PLAN_403`, `E_DEPOT_400`…) sont écrits. Les trois variables `INTERNE_*` (compte, fédération, adresse de la porte) y sont lisibles : elles ne nomment que le projet du CRM, déjà public (passer en secrets plus tard si besoin, mêmes noms).
- **Lancement à la main** : GitHub > Actions > « interne - conformité - contrôle mensuel des espaces » > « Run workflow » (depuis `main` seulement).


## Rappel des Échéances (robot Google, jamais le Mac)

Fonction planifiée `echeancesCourrielHebdo` : toutes les heures, n'agit que le lundi à 7 h de Paris. Rien ne part tant que le module, l'interrupteur de l'e-mail (éteint au départ) et le secret d'envoi de la Trésorerie `<ESPACE>_TRESORERIE_SMTP` (même boîte que l'e-mail du lundi) ne sont pas tous les trois en place. Couper cette boîte coupe les deux e-mails. Les réponses au rappel sont écartées par le Courrier (identifiant de message ou objet). Un e-mail par semaine et par espace au plus, sans aucun nom de salarié. La trace de la semaine n'est gardée que si l'e-mail est parti ou a pu partir. Échec : une ligne de journal en erreur (`echeances courriel de la semaine : echec`), qui déclenche l'alerte e-mail de `scripts/maison/alerte-courriel-echeances.js` une fois celle-ci créée dans le projet de la maison. Pas d'alerte si le secret d'envoi manque (« pas branché », simple avertissement), ni si la fonction ne passe pas du tout.
