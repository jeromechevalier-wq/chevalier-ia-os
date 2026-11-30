# Robots hors du Mac (GitHub Actions)

Règle de Jérôme du 28/11/2026 : « le Mac sera cassé demain ». Tout contrôle dont dépend la vente ou un client tourne sur GitHub ou chez Google, jamais seulement sur le Mac, et chaque robot envoie à Jérôme un e-mail récapitulatif à la fin de sa tournée (depuis la boîte de Charles, signé « Charles, assistant personnel de Jérôme Chevalier »).

Le dépôt est **public** : les journaux de GitHub Actions le sont aussi. Ce document ne contient aucun nom réel (ni adresse, ni hôte, ni identifiant de projet) : seulement des noms de secrets.

## Les robots

| Robot | Quand | Ce qu'il vérifie | Secrets et variables (par nom) | E-mail | Tâche du Mac |
|---|---|---|---|---|---|
| Démo du devis vocal (`.github/workflows/robot-demo-vocal.yml`, nom affiché « os - robot - démo du devis vocal ») | le 1er et le 16 de chaque mois, 9 h UTC (10 h à Paris l'hiver, 11 h l'été) ; et à la main | **Contrôle réduit, sans navigateur** : la page publique (lue comme un texte), le serveur public (`/api/health` : en ligne, assistant branché, **anti-robot en place**), le catalogue du métier, puis 2 messages envoyés directement au webhook n8n (lignes, total, e-mail préparé) | secrets GitHub `SMTP_ROBOT`, `RECAP_DESTINATAIRE`, `OS_DEMO_VOCAL_COMPTE`, `OS_DEMO_VOCAL_PROJET`, `OS_DEMO_VOCAL_LIENS` (facultatif) ; variables `ROBOT_WIF_FOURNISSEUR`, `OS_DEMO_VOCAL_PAGE` ; chez Google (projet de la démo) : `n8n-secret-partage` (existant) et `OS_DEMO_VOCAL_N8N_WEBHOOK` (JSON `{ adresse, entete }`) | « Démo devis vocal : OK » ou « Démo devis vocal : PROBLÈME » | `demo-devis-vocal-verifier-passage` **reste active** (c'est elle qui vérifie l'affichage du devis par la page) jusqu'à la décision de Jérôme |

Code : `scripts/robots/` (modules ES, JavaScript simple). Partie commune : `scripts/robots/commun/` (`secrets-tri.js`, `courriel.js`, `journal.js`), à réutiliser par les autres robots (audit mensuel de la base, conformité). Dépendances : `scripts/robots/package.json` (versions exactes).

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
